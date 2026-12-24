"""
Live pilots: a small WebSocket relay that lets visitors see each other's ships and fight opt-in duels.

It runs as its own process next to Django (see deploy/systemd/portfolio-live.service), so nothing it
does can slow down or take down the main site. Everything is held in memory; the only file it writes
is a short list of recent anonymous flight paths, replayed as "echo" ships when the system is quiet.

Trust model: visitors are anonymous. The relay validates every message, caps sizes and rates, and
decides duel hits itself from the positions it has seen, so a modified client cannot deal damage.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import random
import re
import secrets
import time
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from websockets.asyncio.server import ServerConnection, broadcast, serve, unix_serve
from websockets.exceptions import ConnectionClosed
from websockets.http11 import Request, Response

log = logging.getLogger("live")

PROTOCOL = 1
PATH = "/ws/live/"

# Capacity
ROOM_SIZE = 16
MAX_PILOTS = 64
PER_IP = 6

# Messages
MAX_MESSAGE_BYTES = 1024
RATE_PER_SECOND = 40
RATE_BURST = 80
IDLE_SECONDS = 45
SNAPSHOT_SECONDS = 0.1
TICK_SECONDS = 1 / 30
SLOW_CLIENT_BYTES = 256 * 1024
WORLD_LIMIT = 400.0

# Duels
HULL = 100
DAMAGE = 10
BOLT_SPEED = 120.0
BOLT_LIFE = 1.4
# Ships are drawn at half size among the worlds (about 1.5 long); a little generous to feel fair.
HIT_RADIUS = 1.4
FIRE_INTERVAL = 0.14
COUNTDOWN = 3.0
DUEL_SECONDS = 180.0
KOS_TO_WIN = 3
RESPAWN_SECONDS = 3.0
SPAWN_SHIELD_SECONDS = 2.0
CHALLENGE_SECONDS = 20.0
CHALLENGE_COOLDOWN = 4.0
# Clients draw other ships this far in the past to smooth over network jitter.
INTERP_DELAY = 0.15
MAX_REWIND = 0.4
DUEL_ALTITUDE = 14.0

# Echoes (recorded flight paths)
ECHO_SAMPLE_SECONDS = 0.5
ECHO_MAX_SAMPLES = 240
ECHO_MIN_SAMPLES = 30
ECHO_KEEP = 24
ECHO_SEND = 3

# Quick messages: a fixed list, so there is no free text to moderate. Indexes match the client.
EMOTES = 4
EMOTE_INTERVAL = 1.5
# Duel leaderboard
LADDER_KEEP = 200
LADDER_SHOW = 10

PAINTS = {"standard", "aurora", "ember", "crimson", "gold"}
NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 _.\-]{1,15}$")
BLOCKED = ("fuck", "shit", "cunt", "nigg", "fag", "rape", "nazi", "hitler", "porn", "sex")

FLAG_BOOST = 1
FLAG_AWAY = 2
FLAG_DOCKED = 4


class Reject(Exception):
    """A message that breaks the protocol. The connection is closed with this reason."""


def clean_name(raw: Any, fallback: str) -> str:
    name = " ".join(str(raw or "").split())[:16]
    if not NAME_RE.match(name) or any(b in name.casefold().replace(" ", "") for b in BLOCKED):
        return fallback
    return name


def vec(raw: Any, n: int, limit: float) -> tuple[float, ...]:
    if not isinstance(raw, list) or len(raw) != n:
        raise Reject("bad vector")
    out = []
    for x in raw:
        if isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x) or abs(x) > limit:
            raise Reject("bad number")
        out.append(float(x))
    return tuple(out)


def norm(v: tuple[float, ...]) -> tuple[float, ...]:
    length = math.sqrt(sum(x * x for x in v))
    if length < 1e-6:
        raise Reject("zero vector")
    return tuple(x / length for x in v)


def dump(msg: dict) -> str:
    return json.dumps(msg, separators=(",", ":"))


@dataclass
class Bolt:
    shooter: "Pilot"
    target: "Pilot"
    pos: list[float]
    vel: tuple[float, ...]
    born: float
    rewind: float


@dataclass(eq=False)
class Duel:
    a: "Pilot"
    b: "Pilot"
    go_at: float
    ends_at: float
    hull: dict[str, int] = field(default_factory=dict)
    kos: dict[str, int] = field(default_factory=dict)
    down_until: dict[str, float] = field(default_factory=dict)
    shield_until: dict[str, float] = field(default_factory=dict)
    bolts: list[Bolt] = field(default_factory=list)
    over: bool = False

    def other(self, p: "Pilot") -> "Pilot":
        return self.b if p is self.a else self.a

    def public(self) -> dict:
        return {"hull": self.hull, "kos": self.kos}


@dataclass(eq=False)
class Pilot:
    ws: ServerConnection
    id: str
    ip: str
    name: str
    paint: str = "standard"
    room: "Room | None" = None
    pos: tuple[float, ...] | None = None
    quat: tuple[float, ...] = (0.0, 0.0, 0.0, 1.0)
    vel: tuple[float, ...] = (0.0, 0.0, 0.0)
    flags: int = 0
    # (server time, x, y, z) for the last second or so, to rewind targets when judging hits.
    history: deque = field(default_factory=lambda: deque(maxlen=24))
    last_seen: float = field(default_factory=time.monotonic)
    tokens: float = RATE_BURST
    tokens_at: float = field(default_factory=time.monotonic)
    last_fire: float = 0.0
    last_challenge: float = 0.0
    duel: Duel | None = None
    echo: list[list[float]] = field(default_factory=list)
    echo_at: float = 0.0
    last_emote: float = 0.0

    def card(self) -> dict:
        return {"id": self.id, "name": self.name, "paint": self.paint}

    def writable(self) -> bool:
        """Open and keeping up. A client that stops reading is skipped instead of buffering forever."""
        transport = self.ws.transport
        return transport is not None and transport.get_write_buffer_size() <= SLOW_CLIENT_BYTES

    def send(self, msg: dict) -> None:
        # broadcast() writes without awaiting and quietly skips connections that are closing.
        if self.writable():
            broadcast([self.ws], dump(msg))

    def position_at(self, t: float) -> tuple[float, ...] | None:
        """Linear interpolation of the recorded positions at server time t."""
        h = self.history
        if not h:
            return self.pos
        if t <= h[0][0]:
            return h[0][1:]
        for i in range(len(h) - 1, 0, -1):
            t0, t1 = h[i - 1][0], h[i][0]
            if t0 <= t <= t1:
                k = (t - t0) / (t1 - t0) if t1 > t0 else 1.0
                return tuple(h[i - 1][j] + (h[i][j] - h[i - 1][j]) * k for j in (1, 2, 3))
        return h[-1][1:]


@dataclass(eq=False)
class Room:
    id: int
    pilots: dict[str, Pilot] = field(default_factory=dict)

    def others(self, me: Pilot) -> list[Pilot]:
        return [p for p in self.pilots.values() if p is not me]

    def broadcast(self, msg: dict, skip: Pilot | None = None) -> None:
        text = dump(msg)
        broadcast([p.ws for p in self.pilots.values() if p is not skip and p.writable()], text)


class Echoes:
    """Recent anonymous flight paths (positions and headings only), kept in a small JSON file."""

    def __init__(self, path: Path | None):
        self.path = path
        self.tracks: list[dict] = []
        self.dirty = False
        if path and path.exists():
            try:
                data = json.loads(path.read_text("utf-8"))
                self.tracks = [t for t in data if isinstance(t, dict) and isinstance(t.get("s"), list)][-ECHO_KEEP:]
            except (OSError, ValueError):
                log.warning("Could not read %s; starting with no echoes", path)

    def add(self, paint: str, samples: list[list[float]]) -> None:
        if len(samples) < ECHO_MIN_SAMPLES:
            return
        xs = [s[0] for s in samples]
        zs = [s[2] for s in samples]
        if max(max(xs) - min(xs), max(zs) - min(zs)) < 20:
            return  # parked, not flying
        self.tracks.append({"paint": paint, "dt": ECHO_SAMPLE_SECONDS, "s": samples})
        self.tracks = self.tracks[-ECHO_KEEP:]
        self.dirty = True

    def pick(self) -> list[dict]:
        return random.sample(self.tracks, min(ECHO_SEND, len(self.tracks)))

    def save(self) -> None:
        if not self.dirty or not self.path:
            return
        self.dirty = False
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.tracks, separators=(",", ":")), "utf-8")
            os.replace(tmp, self.path)
        except OSError:
            log.exception("Could not save echoes")


class Ladder:
    """Duel wins by callsign, kept in a small JSON file. Callsigns are not accounts, so this is a
    friendly scoreboard, not a ranking anyone can rely on."""

    def __init__(self, path: Path | None):
        self.path = path
        self.rows: dict[str, dict] = {}
        self.dirty = False
        if path and path.exists():
            try:
                data = json.loads(path.read_text("utf-8"))
                for row in data if isinstance(data, list) else []:
                    if not isinstance(row, dict) or not isinstance(row.get("name"), str):
                        continue
                    name = clean_name(row["name"], "")
                    try:
                        counts = {k: max(0, int(row.get(k, 0))) for k in ("wins", "losses", "kos")}
                    except (ValueError, TypeError):
                        continue
                    if name:
                        self.rows[name.lower()] = {"name": name, **counts}
            except (OSError, ValueError):
                log.warning("Could not read %s; starting with an empty leaderboard", path)

    def row(self, name: str) -> dict:
        return self.rows.setdefault(name.lower(), {"name": name, "wins": 0, "losses": 0, "kos": 0})

    def record(self, winner: Pilot, loser: Pilot, winner_kos: int, loser_kos: int) -> None:
        w = self.row(winner.name)
        w["name"] = winner.name
        w["wins"] += 1
        w["kos"] += winner_kos
        lo = self.row(loser.name)
        lo["name"] = loser.name
        lo["losses"] += 1
        lo["kos"] += loser_kos
        if len(self.rows) > LADDER_KEEP:
            keep = sorted(self.rows.items(), key=lambda kv: (-kv[1]["wins"], -kv[1]["kos"]))[:LADDER_KEEP]
            self.rows = dict(keep)
        self.dirty = True

    def top(self) -> list[dict]:
        ranked = [r for r in self.rows.values() if r["wins"] > 0]
        ranked.sort(key=lambda r: (-r["wins"], -r["kos"], r["losses"], r["name"].lower()))
        return ranked[:LADDER_SHOW]

    def save(self) -> None:
        if not self.dirty or not self.path:
            return
        self.dirty = False
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(list(self.rows.values()), separators=(",", ":")), "utf-8")
            os.replace(tmp, self.path)
        except OSError:
            log.exception("Could not save the leaderboard")


class LiveServer:
    def __init__(
        self,
        *,
        origins: list[str] | None,
        trust_proxy: bool,
        echo_file: Path | None,
        ladder_file: Path | None = None,
    ):
        self.origins = origins
        self.trust_proxy = trust_proxy
        self.rooms: list[Room] = []
        self.pilots: dict[str, Pilot] = {}
        # challenged pilot id -> (challenger, expiry)
        self.invites: dict[str, tuple[Pilot, float]] = {}
        self.echoes = Echoes(echo_file)
        self.ladder = Ladder(ladder_file)
        self.duels: set[Duel] = set()

    # ------------------------------------------------------------------ connections

    def client_ip(self, ws: ServerConnection) -> str:
        if self.trust_proxy:
            fwd = ws.request.headers.get("X-Forwarded-For", "") if ws.request else ""
            if fwd:
                return fwd.split(",")[0].strip()
        addr = ws.remote_address
        return str(addr[0]) if isinstance(addr, tuple) and addr else "local"

    def process_request(self, ws: ServerConnection, request: Request) -> Response | None:
        if request.path.split("?")[0] != PATH:
            return ws.respond(404, "Not found\n")
        origin = request.headers.get("Origin")
        if self.origins is not None and origin not in self.origins:
            return ws.respond(403, "Origin not allowed\n")
        return None

    def room_for(self) -> Room:
        for room in self.rooms:
            if len(room.pilots) < ROOM_SIZE:
                return room
        room = Room(id=(max((r.id for r in self.rooms), default=0) + 1))
        self.rooms.append(room)
        return room

    async def handler(self, ws: ServerConnection) -> None:
        ip = self.client_ip(ws)
        if len(self.pilots) >= MAX_PILOTS:
            await ws.close(1013, "The sky is full right now")
            return
        if sum(1 for p in self.pilots.values() if p.ip == ip) >= PER_IP:
            await ws.close(1008, "Too many ships from one address")
            return
        try:
            first = await asyncio.wait_for(ws.recv(), timeout=10)
            hello = json.loads(first)
            if not isinstance(hello, dict) or hello.get("t") != "hello" or hello.get("v") != PROTOCOL:
                raise Reject("expected hello")
        except (asyncio.TimeoutError, ValueError, Reject, ConnectionClosed, TypeError):
            await ws.close(1008, "Bad hello")
            return

        pid = secrets.token_hex(4)
        while pid in self.pilots:
            pid = secrets.token_hex(4)
        me = Pilot(ws=ws, id=pid, ip=ip, name=clean_name(hello.get("name"), f"Pilot-{pid[:4].upper()}"))
        me.paint = hello.get("paint") if hello.get("paint") in PAINTS else "standard"
        room = self.room_for()
        me.room = room
        room.pilots[pid] = me
        self.pilots[pid] = me
        me.send({
            "t": "welcome",
            "id": pid,
            "name": me.name,
            "room": room.id,
            "pilots": [p.card() for p in room.others(me)],
            "echoes": self.echoes.pick(),
            "ladder": self.ladder.top(),
            "rules": {"hull": HULL, "damage": DAMAGE, "kos": KOS_TO_WIN, "seconds": DUEL_SECONDS, "boltSpeed": BOLT_SPEED},
        })
        room.broadcast({"t": "join", **me.card()}, skip=me)
        log.info("pilot %s joined room %s (%d online)", pid, room.id, len(self.pilots))

        try:
            async for raw in ws:
                if isinstance(raw, bytes) or len(raw) > MAX_MESSAGE_BYTES:
                    raise Reject("message too large")
                now = time.monotonic()
                me.tokens = min(RATE_BURST, me.tokens + (now - me.tokens_at) * RATE_PER_SECOND)
                me.tokens_at = now
                me.tokens -= 1
                if me.tokens < 0:
                    raise Reject("too many messages")
                try:
                    msg = json.loads(raw)
                except ValueError as e:
                    raise Reject("not JSON") from e
                if not isinstance(msg, dict):
                    raise Reject("not an object")
                me.last_seen = now
                self.on_message(me, msg, now)
        except Reject as e:
            await ws.close(1008, str(e))
        except ConnectionClosed:
            pass
        finally:
            self.drop(me)

    def drop(self, me: Pilot) -> None:
        if self.pilots.pop(me.id, None) is None:
            return
        if me.duel and not me.duel.over:
            self.end_duel(me.duel, winner=me.duel.other(me), reason="left")
        self.invites.pop(me.id, None)
        for target, (challenger, _) in list(self.invites.items()):
            if challenger is me:
                self.invites.pop(target, None)
                if target in self.pilots:
                    self.pilots[target].send({"t": "withdrawn", "from": me.id})
        self.finish_echo(me)
        room = me.room
        if room:
            room.pilots.pop(me.id, None)
            room.broadcast({"t": "leave", "id": me.id})
            if not room.pilots:
                self.rooms.remove(room)
        log.info("pilot %s left (%d online)", me.id, len(self.pilots))

    # ------------------------------------------------------------------ messages

    def on_message(self, me: Pilot, msg: dict, now: float) -> None:
        kind = msg.get("t")
        if kind == "s":
            self.on_state(me, msg, now)
        elif kind == "fire":
            self.on_fire(me, msg, now)
        elif kind == "challenge":
            self.on_challenge(me, str(msg.get("to", "")), now)
        elif kind == "accept":
            self.on_accept(me, str(msg.get("from", "")), now)
        elif kind == "decline":
            invite = self.invites.get(me.id)
            if invite and invite[0].id == msg.get("from"):
                self.invites.pop(me.id, None)
                invite[0].send({"t": "declined", "by": me.id})
        elif kind == "forfeit":
            if me.duel and not me.duel.over:
                self.end_duel(me.duel, winner=me.duel.other(me), reason="forfeit")
        elif kind == "name":
            name = clean_name(msg.get("name"), me.name)
            if name != me.name:
                me.name = name
                if me.room:
                    me.room.broadcast({"t": "rename", "id": me.id, "name": name})
        elif kind == "paint":
            paint = msg.get("paint")
            if paint in PAINTS and paint != me.paint:
                me.paint = paint
                if me.room:
                    me.room.broadcast({"t": "repaint", "id": me.id, "paint": paint}, skip=me)
        elif kind == "emote":
            e = msg.get("e")
            if not isinstance(e, int) or isinstance(e, bool) or not 0 <= e < EMOTES:
                raise Reject("bad emote")
            if now - me.last_emote >= EMOTE_INTERVAL and me.room:
                me.last_emote = now
                me.room.broadcast({"t": "emote", "id": me.id, "e": e}, skip=me)
        elif kind == "ping":
            me.send({"t": "pong", "n": msg.get("n") if isinstance(msg.get("n"), int) else 0})
        else:
            raise Reject("unknown message")

    def on_state(self, me: Pilot, msg: dict, now: float) -> None:
        me.pos = vec(msg.get("p"), 3, WORLD_LIMIT)
        me.quat = vec(msg.get("q"), 4, 1.01)
        me.vel = vec(msg.get("v"), 3, 1000.0)
        flags = msg.get("f", 0)
        me.flags = flags if isinstance(flags, int) and 0 <= flags < 8 else 0
        me.history.append((now, *me.pos))
        if not me.flags & FLAG_AWAY and now - me.echo_at >= ECHO_SAMPLE_SECONDS:
            me.echo_at = now
            x, y, z = me.pos
            qx, qy, qz, qw = me.quat
            me.echo.append([round(x, 1), round(y, 1), round(z, 1), round(qx, 3), round(qy, 3), round(qz, 3), round(qw, 3)])
            if len(me.echo) >= ECHO_MAX_SAMPLES:
                self.finish_echo(me)

    def finish_echo(self, me: Pilot) -> None:
        if me.echo:
            self.echoes.add(me.paint, me.echo)
            me.echo = []

    def on_fire(self, me: Pilot, msg: dict, now: float) -> None:
        if me.pos is None or me.room is None or now - me.last_fire < FIRE_INTERVAL * 0.8:
            return
        me.last_fire = now
        origin = vec(msg.get("p"), 3, WORLD_LIMIT)
        direction = norm(vec(msg.get("d"), 3, 2.0))
        # The muzzle must be on the ship we last saw (allowing for movement since then).
        if math.dist(origin, me.pos) > 12:
            return
        speed = math.sqrt(sum(x * x for x in me.vel))
        ship_v = me.vel if speed <= 60 else tuple(x * 60 / speed for x in me.vel)
        bolt_v = tuple(direction[i] * BOLT_SPEED + ship_v[i] for i in range(3))
        me.room.broadcast({"t": "fire", "id": me.id, "p": [round(x, 2) for x in origin], "v": [round(x, 1) for x in bolt_v]}, skip=me)

        duel = me.duel
        if not duel or duel.over or now < duel.go_at or now < duel.down_until.get(me.id, 0):
            return
        rtt = me.ws.latency or 0.0
        rewind = min(MAX_REWIND, rtt + INTERP_DELAY)
        duel.bolts.append(Bolt(shooter=me, target=duel.other(me), pos=list(origin), vel=bolt_v, born=now, rewind=rewind))

    def on_challenge(self, me: Pilot, to: str, now: float) -> None:
        target = self.pilots.get(to)

        def fail(reason: str) -> None:
            me.send({"t": "challengeFailed", "to": to, "reason": reason})

        if not target or target is me or target.room is not me.room:
            return fail("That pilot has left.")
        if me.duel or target.duel:
            return fail("That pilot is already in a duel." if target.duel else "Finish your duel first.")
        if target.flags & FLAG_AWAY:
            return fail("That pilot is busy right now.")
        if now - me.last_challenge < CHALLENGE_COOLDOWN:
            return fail("Wait a moment before challenging again.")
        if to in self.invites and self.invites[to][1] > now:
            return fail("That pilot is answering another challenge.")
        me.last_challenge = now
        self.invites[to] = (me, now + CHALLENGE_SECONDS)
        target.send({"t": "challenged", "from": me.id, "name": me.name, "seconds": CHALLENGE_SECONDS})
        me.send({"t": "challengeSent", "to": to, "seconds": CHALLENGE_SECONDS})

    def on_accept(self, me: Pilot, challenger_id: str, now: float) -> None:
        invite = self.invites.pop(me.id, None)
        if not invite or invite[0].id != challenger_id or invite[1] < now:
            me.send({"t": "challengeFailed", "to": challenger_id, "reason": "That challenge has expired."})
            return
        other = invite[0]
        if other.id not in self.pilots or other.duel or me.duel:
            me.send({"t": "challengeFailed", "to": challenger_id, "reason": "That pilot is no longer free."})
            return
        self.start_duel(other, me, now)

    # ------------------------------------------------------------------ duels

    def spawns(self, a: Pilot, b: Pilot) -> tuple[list[float], list[float]]:
        """Two points 50 apart, high above the orbital plane (clear of worlds and belts), facing each other."""
        pa = a.pos or (0.0, 0.0, 40.0)
        pb = b.pos or (0.0, 0.0, -40.0)
        cx, cz = (pa[0] + pb[0]) / 2, (pa[2] + pb[2]) / 2
        r = math.hypot(cx, cz)
        if r > 110:
            cx, cz = cx * 110 / r, cz * 110 / r
        if math.hypot(cx, cz) < 30:  # keep clear of the sun
            cx, cz = (cx / r * 30, cz / r * 30) if r > 1e-3 else (0.0, 45.0)
        ax, az = pb[0] - pa[0], pb[2] - pa[2]
        al = math.hypot(ax, az)
        ax, az = (ax / al, az / al) if al > 1e-3 else (1.0, 0.0)
        return [cx - ax * 25, DUEL_ALTITUDE, cz - az * 25], [cx + ax * 25, DUEL_ALTITUDE, cz + az * 25]

    def start_duel(self, a: Pilot, b: Pilot, now: float) -> None:
        for p in (a, b):
            self.invites.pop(p.id, None)
        go = now + COUNTDOWN
        duel = Duel(a=a, b=b, go_at=go, ends_at=go + DUEL_SECONDS)
        for p in (a, b):
            duel.hull[p.id] = HULL
            duel.kos[p.id] = 0
            p.duel = duel
            p.history.clear()
        self.duels.add(duel)
        sa, sb = self.spawns(a, b)
        for p, spawn, face, foe in ((a, sa, sb, b), (b, sb, sa, a)):
            p.send({
                "t": "duelStart",
                "foe": foe.card(),
                "spawn": [round(x, 2) for x in spawn],
                "face": [round(x, 2) for x in face],
                "countdown": COUNTDOWN,
                "seconds": DUEL_SECONDS,
                "target": KOS_TO_WIN,
                **duel.public(),
            })
        if a.room:
            a.room.broadcast({"t": "duelOn", "a": a.id, "b": b.id})

    def end_duel(self, duel: Duel, winner: Pilot | None, reason: str) -> None:
        if duel.over:
            return
        duel.over = True
        self.duels.discard(duel)
        # A win counts on the leaderboard if it was earned (at least one kill) against a ship from
        # a different address, so one person with two tabs cannot farm it.
        ranked = False
        if winner is not None:
            loser = duel.other(winner)
            won_kos = duel.kos.get(winner.id, 0)
            if won_kos > 0 and winner.ip != loser.ip:
                ranked = True
                self.ladder.record(winner, loser, won_kos, duel.kos.get(loser.id, 0))
        msg = {"t": "duelEnd", "winner": winner.id if winner else None, "reason": reason, "ranked": ranked, **duel.public()}
        for p in (duel.a, duel.b):
            if p.duel is duel:
                p.duel = None
            p.send(msg)
        room = duel.a.room or duel.b.room
        if room:
            room.broadcast({"t": "duelOff", "a": duel.a.id, "b": duel.b.id})
        if ranked:
            top = {"t": "ladder", "top": self.ladder.top()}
            for r in self.rooms:
                r.broadcast(top)

    def step_duel(self, duel: Duel, now: float, dt: float) -> None:
        for p in (duel.a, duel.b):
            down = duel.down_until.get(p.id)
            if down is not None and now >= down:
                del duel.down_until[p.id]
                duel.hull[p.id] = HULL
                duel.shield_until[p.id] = now + SPAWN_SHIELD_SECONDS
                foe = duel.other(p)
                fp = foe.pos or (0.0, DUEL_ALTITUDE, 0.0)
                ang = random.uniform(0, math.tau)
                spawn = [fp[0] + math.cos(ang) * 45, DUEL_ALTITUDE, fp[2] + math.sin(ang) * 45]
                r = math.hypot(spawn[0], spawn[2])
                if r > 140:
                    spawn[0], spawn[2] = spawn[0] * 140 / r, spawn[2] * 140 / r
                p.history.clear()
                msg = {"t": "respawn", "id": p.id, "spawn": [round(x, 2) for x in spawn], "face": [round(x, 2) for x in fp], **duel.public()}
                duel.a.send(msg)
                duel.b.send(msg)

        alive = []
        for bolt in duel.bolts:
            age = now - bolt.born
            if age > BOLT_LIFE:
                continue
            start = tuple(bolt.pos)
            for i in range(3):
                bolt.pos[i] += bolt.vel[i] * dt
            target = bolt.target
            tid = target.id
            if tid in duel.down_until or now < duel.shield_until.get(tid, 0):
                alive.append(bolt)
                continue
            # Judge against where the shooter saw the target, not where it is now.
            seen = target.position_at(now - bolt.rewind)
            if seen is not None and segment_hits(start, tuple(bolt.pos), seen, HIT_RADIUS):
                self.hit(duel, bolt.shooter, target, seen, now)
                continue
            alive.append(bolt)
        duel.bolts = alive

        if not duel.over and now >= duel.ends_at:
            ka, kb = duel.kos[duel.a.id], duel.kos[duel.b.id]
            self.end_duel(duel, winner=duel.a if ka > kb else duel.b if kb > ka else None, reason="time")

    def hit(self, duel: Duel, shooter: Pilot, target: Pilot, at: tuple[float, ...], now: float) -> None:
        duel.hull[target.id] = max(0, duel.hull[target.id] - DAMAGE)
        msg: dict = {"t": "hit", "id": target.id, "by": shooter.id, "p": [round(x, 2) for x in at], **duel.public()}
        if duel.hull[target.id] <= 0:
            duel.kos[shooter.id] += 1
            duel.down_until[target.id] = now + RESPAWN_SECONDS
            msg["ko"] = True
            duel.bolts = [b for b in duel.bolts if b.target is not target]
        duel.a.send(msg)
        duel.b.send(msg)
        if msg.get("ko") and target.room:
            target.room.broadcast({"t": "boom", "id": target.id, "p": msg["p"]})
        if duel.kos[shooter.id] >= KOS_TO_WIN:
            self.end_duel(duel, winner=shooter, reason="score")

    # ------------------------------------------------------------------ loop

    async def tick(self) -> None:
        last = time.monotonic()
        last_snapshot = 0.0
        last_save = time.monotonic()
        while True:
            await asyncio.sleep(TICK_SECONDS)
            now = time.monotonic()
            dt = min(0.1, now - last)
            last = now
            try:
                for duel in list(self.duels):
                    self.step_duel(duel, now, dt)
                if now - last_snapshot >= SNAPSHOT_SECONDS:
                    last_snapshot = now
                    self.snapshots()
                    self.housekeeping(now)
                if now - last_save > 30:
                    last_save = now
                    self.echoes.save()
                    self.ladder.save()
            except Exception:  # one bad tick must never stop the relay
                log.exception("tick failed")

    def snapshots(self) -> None:
        for room in self.rooms:
            states = []
            for p in room.pilots.values():
                if p.pos is None:
                    continue
                states.append([
                    p.id,
                    *(round(x, 2) for x in p.pos),
                    *(round(x, 3) for x in p.quat),
                    *(round(x, 1) for x in p.vel),
                    p.flags,
                ])
            if len(states) > 1 or (states and len(room.pilots) > 1):
                room.broadcast({"t": "w", "s": states})

    def housekeeping(self, now: float) -> None:
        for target, (challenger, expires) in list(self.invites.items()):
            if expires < now:
                self.invites.pop(target, None)
                challenger.send({"t": "expired", "to": target})
                if target in self.pilots:
                    self.pilots[target].send({"t": "withdrawn", "from": challenger.id})
        for p in list(self.pilots.values()):
            if now - p.last_seen > IDLE_SECONDS:
                asyncio.get_running_loop().create_task(p.ws.close(1000, "Idle"))
                p.last_seen = now  # close once


def segment_hits(a: tuple[float, ...], b: tuple[float, ...], c: tuple[float, ...], radius: float) -> bool:
    """Does the segment a-b pass within `radius` of point c?"""
    ab = [b[i] - a[i] for i in range(3)]
    ac = [c[i] - a[i] for i in range(3)]
    len2 = sum(x * x for x in ab)
    k = 0.0 if len2 < 1e-9 else max(0.0, min(1.0, sum(ab[i] * ac[i] for i in range(3)) / len2))
    closest = [a[i] + ab[i] * k for i in range(3)]
    return math.dist(closest, c) <= radius


async def run(*, host: str = "127.0.0.1", port: int = 8765, unix_path: str | None = None, **opts: Any) -> None:
    live = LiveServer(**opts)
    ticker = asyncio.create_task(live.tick())
    kwargs = dict(
        process_request=live.process_request,
        max_size=MAX_MESSAGE_BYTES,
        ping_interval=5,
        ping_timeout=20,
        close_timeout=3,
        compression="deflate",
    )
    try:
        if unix_path:
            async with unix_serve(live.handler, unix_path, **kwargs) as server:
                os.chmod(unix_path, 0o660)
                log.info("live relay listening on %s", unix_path)
                await server.serve_forever()
        else:
            async with serve(live.handler, host, port, **kwargs) as server:
                log.info("live relay listening on ws://%s:%s%s", host, port, PATH)
                await server.serve_forever()
    finally:
        ticker.cancel()
        live.echoes.save()
        live.ladder.save()
