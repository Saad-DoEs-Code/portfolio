"""Tests for the live pilots relay. Run with the rest: python manage.py test"""
from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed, InvalidStatus

from . import server as live
from .server import LiveServer, segment_hits


class Client:
    def __init__(self, ws):
        self.ws = ws
        self.inbox: list[dict] = []

    async def send(self, **msg):
        await self.ws.send(json.dumps(msg))

    async def expect(self, kind: str, timeout: float = 3.0, where=None) -> dict:
        """Wait for the next message of this kind (others are kept in the inbox)."""
        async def loop():
            while True:
                for i, m in enumerate(self.inbox):
                    if m.get("t") == kind and (where is None or where(m)):
                        return self.inbox.pop(i)
                self.inbox.append(json.loads(await self.ws.recv()))

        return await asyncio.wait_for(loop(), timeout)

    async def state(self, p, q=(0, 0, 0, 1), v=(0, 0, 0), f=0):
        await self.send(t="s", p=list(p), q=list(q), v=list(v), f=f)


class RelayTests(unittest.IsolatedAsyncioTestCase):
    origins: list[str] | None = None

    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.echo_file = Path(self.tmp.name) / "echoes.json"
        self.live = LiveServer(origins=self.origins, trust_proxy=False, echo_file=self.echo_file)
        self.server = await serve(self.live.handler, "127.0.0.1", 0, process_request=self.live.process_request, max_size=live.MAX_MESSAGE_BYTES, close_timeout=0.5)
        self.port = self.server.sockets[0].getsockname()[1]
        self.ticker = asyncio.create_task(self.live.tick())
        self.clients: list[Client] = []

    async def asyncTearDown(self):
        for c in self.clients:
            await c.ws.close()
        self.ticker.cancel()
        self.server.close()
        await self.server.wait_closed()
        self.tmp.cleanup()

    async def join(self, name="Tester", paint="aurora", **headers) -> tuple[Client, dict]:
        ws = await connect(f"ws://127.0.0.1:{self.port}{live.PATH}", additional_headers=headers or None)
        c = Client(ws)
        self.clients.append(c)
        await c.send(t="hello", v=live.PROTOCOL, name=name, paint=paint)
        return c, await c.expect("welcome")

    async def test_pilots_see_each_other(self):
        a, wa = await self.join("Alpha")
        b, wb = await self.join("Bravo")
        self.assertEqual(wa["name"], "Alpha")
        self.assertEqual([p["name"] for p in wb["pilots"]], ["Alpha"])
        joined = await a.expect("join")
        self.assertEqual(joined["name"], "Bravo")
        await a.state((1, 2, 3))
        await b.state((4, 5, 6), f=live.FLAG_BOOST)
        snap = await a.expect("w", where=lambda m: len(m["s"]) == 2)
        ids = {row[0]: row for row in snap["s"]}
        self.assertEqual(ids[wb["id"]][1:4], [4, 5, 6])
        self.assertEqual(ids[wb["id"]][-1], live.FLAG_BOOST)
        await b.ws.close()
        left = await a.expect("leave")
        self.assertEqual(left["id"], wb["id"])

    async def test_paint_changes_reach_others(self):
        a, _ = await self.join("Alpha")
        b, wb = await self.join("Bravo", paint="standard")
        await a.expect("join")
        await b.send(t="paint", paint="gold")
        msg = await a.expect("repaint")
        self.assertEqual((msg["id"], msg["paint"]), (wb["id"], "gold"))

    async def test_emotes_reach_others_and_are_rate_limited(self):
        a, _ = await self.join("Alpha")
        b, wb = await self.join("Bravo")
        await a.expect("join")
        await b.send(t="emote", e=1)
        await b.send(t="emote", e=2)  # too soon after the first: dropped quietly
        msg = await a.expect("emote")
        self.assertEqual((msg["id"], msg["e"]), (wb["id"], 1))
        with self.assertRaises(asyncio.TimeoutError):
            await a.expect("emote", timeout=0.4)
        for bad in (live.EMOTES, -1, "1", True):
            c, _ = await self.join()
            await c.send(t="emote", e=bad)
            with self.assertRaises(ConnectionClosed):
                await c.expect("never")

    async def test_bad_names_and_paints_fall_back(self):
        _, w = await self.join("<script>", paint="rainbow")
        self.assertTrue(w["name"].startswith("Pilot-"))
        _, w = await self.join("Nazi pilot")
        self.assertTrue(w["name"].startswith("Pilot-"))

    async def test_rejects_bad_messages(self):
        for bad in ({"t": "s", "p": [1, 2], "q": [0, 0, 0, 1], "v": [0, 0, 0]},
                    {"t": "s", "p": [1e9, 0, 0], "q": [0, 0, 0, 1], "v": [0, 0, 0]},
                    {"t": "nope"}):
            c, _ = await self.join()
            await c.ws.send(json.dumps(bad))
            with self.assertRaises(ConnectionClosed):
                await c.expect("never")
        c, _ = await self.join()
        with self.assertRaises(ConnectionClosed):
            await c.ws.send("x" * 5000)
            await c.expect("never")

    async def test_needs_a_hello_first(self):
        ws = await connect(f"ws://127.0.0.1:{self.port}{live.PATH}")
        await ws.send(json.dumps({"t": "s"}))
        with self.assertRaises(ConnectionClosed):
            await ws.recv()

    async def test_wrong_path_is_refused(self):
        with self.assertRaises(InvalidStatus):
            await connect(f"ws://127.0.0.1:{self.port}/elsewhere/")

    async def test_flooding_is_cut_off(self):
        c, _ = await self.join()
        with self.assertRaises(ConnectionClosed):
            for _ in range(live.RATE_BURST + 50):
                await c.state((0, 0, 0))
            await c.expect("never")

    async def test_per_address_limit(self):
        for _ in range(live.PER_IP):
            await self.join()
        ws = await connect(f"ws://127.0.0.1:{self.port}{live.PATH}")
        with self.assertRaises(ConnectionClosed):
            await ws.recv()

    @mock.patch.multiple(live, COUNTDOWN=0.1, RESPAWN_SECONDS=0.2, SPAWN_SHIELD_SECONDS=0.0, DAMAGE=50, FIRE_INTERVAL=0.0, CHALLENGE_COOLDOWN=0.0)
    async def test_full_duel(self):
        a, wa = await self.join("Alpha")
        b, wb = await self.join("Bravo")
        await a.state((0, 14, 0))
        await b.state((0, 14, -30))

        await a.send(t="challenge", to=wb["id"])
        await a.expect("challengeSent")
        invite = await b.expect("challenged")
        self.assertEqual(invite["name"], "Alpha")
        await b.send(t="accept", **{"from": wa["id"]})
        start_a = await a.expect("duelStart")
        await b.expect("duelStart")
        self.assertEqual(start_a["foe"]["id"], wb["id"])
        await asyncio.sleep(0.15)  # countdown

        async def shoot_until(kind):
            for _ in range(40):
                await b.state((0, 14, -30))
                await a.state((0, 14, 0))
                await a.send(t="fire", p=[0, 14, -1.5], d=[0, 0, -1])
                await asyncio.sleep(0.05)
                for m in a.inbox:
                    if m.get("t") == kind:
                        return
                try:
                    a.inbox.append(json.loads(await asyncio.wait_for(a.ws.recv(), 0.2)))
                except asyncio.TimeoutError:
                    pass
            self.fail(f"no {kind}")

        for ko in range(1, live.KOS_TO_WIN + 1):
            await shoot_until("respawn" if ko < live.KOS_TO_WIN else "duelEnd")
            if ko < live.KOS_TO_WIN:
                rs = await a.expect("respawn")
                self.assertEqual(rs["kos"][wa["id"]], ko)
                a.inbox = [m for m in a.inbox if m.get("t") != "hit"]
                await asyncio.sleep(0.05)
        end = await a.expect("duelEnd")
        self.assertEqual(end["winner"], wa["id"])
        self.assertEqual(end["reason"], "score")
        # Both ships came from one address, so the win is not ranked.
        self.assertFalse(end["ranked"])
        self.assertEqual(self.live.ladder.top(), [])
        self.assertEqual((await b.expect("duelEnd"))["winner"], wa["id"])

    @mock.patch.multiple(live, COUNTDOWN=0.05, CHALLENGE_COOLDOWN=0.0)
    async def test_leaving_mid_duel_hands_over_the_win(self):
        a, wa = await self.join("Alpha")
        b, wb = await self.join("Bravo")
        await a.state((0, 14, 0))
        await b.state((0, 14, -30))
        await a.send(t="challenge", to=wb["id"])
        await b.expect("challenged")
        await b.send(t="accept", **{"from": wa["id"]})
        start = await a.expect("duelStart")
        self.assertEqual(start["target"], live.KOS_TO_WIN)
        self.assertEqual(start["kos"], {wa["id"]: 0, wb["id"]: 0})
        await b.ws.close()
        end = await a.expect("duelEnd")
        self.assertEqual((end["winner"], end["reason"]), (wa["id"], "left"))
        self.assertIsNone(self.live.pilots[wa["id"]].duel)

    async def test_shots_outside_a_duel_do_no_damage(self):
        a, _ = await self.join("Alpha")
        b, _ = await self.join("Bravo")
        await a.state((0, 14, 0))
        await b.state((0, 14, -30))
        await a.send(t="fire", p=[0, 14, -1.5], d=[0, 0, -1])
        relayed = await b.expect("fire")
        self.assertEqual(relayed["p"], [0, 14, -1.5])
        await asyncio.sleep(0.4)
        self.assertFalse(any(m.get("t") == "hit" for m in a.inbox + b.inbox))

    @mock.patch.multiple(live, CHALLENGE_SECONDS=0.15, CHALLENGE_COOLDOWN=0.0)
    async def test_challenge_expires_and_can_be_declined(self):
        a, wa = await self.join("Alpha")
        b, wb = await self.join("Bravo")
        await a.state((0, 0, 0))
        await b.state((0, 0, 5))
        await a.send(t="challenge", to=wb["id"])
        await b.expect("challenged")
        self.assertEqual((await a.expect("expired"))["to"], wb["id"])
        await a.send(t="challenge", to=wb["id"])
        await b.expect("challenged")
        await b.send(t="decline", **{"from": wa["id"]})
        self.assertEqual((await a.expect("declined"))["by"], wb["id"])

    async def test_busy_pilots_cannot_be_challenged(self):
        a, _ = await self.join("Alpha")
        b, wb = await self.join("Bravo")
        await b.state((0, 0, 0), f=live.FLAG_AWAY)
        await asyncio.sleep(0.05)
        await a.send(t="challenge", to=wb["id"])
        self.assertIn("busy", (await a.expect("challengeFailed"))["reason"])

    @mock.patch.multiple(live, ECHO_MIN_SAMPLES=3, ECHO_SAMPLE_SECONDS=0.0)
    async def test_flight_paths_become_echoes(self):
        a, _ = await self.join("Alpha", paint="ember")
        for i in range(6):
            await a.state((i * 10, 6, 0))
        await asyncio.sleep(0.05)
        await a.ws.close()
        await asyncio.sleep(0.1)
        self.assertEqual(len(self.live.echoes.tracks), 1)
        track = self.live.echoes.tracks[0]
        self.assertEqual(track["paint"], "ember")
        self.assertNotIn("name", track)  # anonymous
        self.live.echoes.save()
        self.assertEqual(len(json.loads(self.echo_file.read_text())), 1)
        _, w = await self.join()
        self.assertEqual(len(w["echoes"]), 1)


class RaceTests(RelayTests):
    """Races reuse the relay fixture; the inherited relay tests are skipped here."""

    def gate(self, n):
        return list(live.RACE_GATES[n % len(live.RACE_GATES)])

    @mock.patch.multiple(live, RACE_LOBBY_SECONDS=0.3, RACE_COUNTDOWN=0.05, RACE_MAX_SPEED=float("inf"))
    async def test_full_race(self):
        a, wa = await self.join("Alpha")
        b, wb = await self.join("Bravo")
        await a.send(t="raceOpen")
        lobby = await b.expect("raceLobby")
        self.assertEqual(lobby["hostName"], "Alpha")
        await b.send(t="raceJoin")
        await a.expect("raceLobby", where=lambda m: len(m["entrants"]) == 2)
        start = await a.expect("raceStart")
        await b.expect("raceStart")
        self.assertEqual(start["laps"], live.RACE_LAPS)
        self.assertEqual(len(start["entrants"]), 2)
        await asyncio.sleep(0.1)  # countdown

        total = len(live.RACE_GATES) * live.RACE_LAPS
        # A gate out of order, or one the relay did not see the ship near, does not count.
        await a.state(self.gate(2))
        await a.send(t="gate", n=2)
        await a.state([500, 0, 500])
        await a.send(t="gate", n=1)
        sync = await a.expect("raceSync")
        self.assertEqual(sync["n"], 0)
        await asyncio.sleep(0.1)
        self.assertEqual(self.live.rooms[0].race.passed[wa["id"]], 0)

        for n in range(1, total + 1):
            await a.state(self.gate(n))
            await a.send(t="gate", n=n)
            await asyncio.sleep(0.01)
        finish = await b.expect("raceGate", where=lambda m: m["id"] == wa["id"] and m["n"] == total)
        self.assertEqual(finish["place"], 1)
        # Bravo gives up: the race ends with Alpha first and Bravo listed as not finishing.
        await b.send(t="raceLeave")
        end = await a.expect("raceEnd")
        self.assertEqual(end["results"][0]["id"], wa["id"])
        self.assertIsNotNone(end["results"][0]["time"])
        self.assertIsNone(end["results"][1]["time"])
        await a.expect("raceOff")
        self.assertIsNone(self.live.rooms[0].race)

    @mock.patch.multiple(live, RACE_LOBBY_SECONDS=0.3, RACE_COUNTDOWN=0.05)
    async def test_too_fast_is_ignored(self):
        a, wa = await self.join("Alpha")
        b, _ = await self.join("Bravo")
        await a.send(t="raceOpen")
        await b.send(t="raceJoin")
        await a.expect("raceStart")
        await asyncio.sleep(0.1)
        await a.state(self.gate(1))
        await a.send(t="gate", n=1)  # 70 units in a tenth of a second
        await asyncio.sleep(0.1)
        self.assertEqual(self.live.rooms[0].race.passed[wa["id"]], 0)

    @mock.patch.multiple(live, RACE_LOBBY_SECONDS=0.2)
    async def test_lobby_without_rivals_is_cancelled(self):
        a, _ = await self.join("Alpha")
        b, _ = await self.join("Bravo")
        await a.send(t="raceOpen")
        await b.expect("raceLobby")
        off = await b.expect("raceOff")
        self.assertIn("No one else", off["reason"])
        self.assertIsNone(self.live.rooms[0].race)

    async def test_racers_cannot_be_challenged(self):
        a, _ = await self.join("Alpha")
        b, wb = await self.join("Bravo")
        await b.send(t="raceOpen")
        await a.expect("raceLobby")
        await a.send(t="challenge", to=wb["id"])
        failed = await a.expect("challengeFailed")
        self.assertIn("race", failed["reason"])

    async def test_bad_gate_is_rejected(self):
        a, _ = await self.join("Alpha")
        await a.send(t="gate", n=999)
        with self.assertRaises(ConnectionClosed):
            for _ in range(5):
                await asyncio.wait_for(a.ws.recv(), 2)


for _name in [n for n in dir(RelayTests) if n.startswith("test_")]:
    setattr(RaceTests, _name, None)


class OriginTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.live = LiveServer(origins=["https://saadurrehman.tech"], trust_proxy=False, echo_file=None)
        self.server = await serve(self.live.handler, "127.0.0.1", 0, process_request=self.live.process_request)
        self.port = self.server.sockets[0].getsockname()[1]

    async def asyncTearDown(self):
        self.server.close()
        await self.server.wait_closed()

    async def test_other_sites_are_refused(self):
        url = f"ws://127.0.0.1:{self.port}{live.PATH}"
        with self.assertRaises(InvalidStatus):
            await connect(url, origin="https://evil.example")
        ws = await connect(url, origin="https://saadurrehman.tech")
        await ws.close()


class GeometryTests(unittest.TestCase):
    def test_segment_hits(self):
        self.assertTrue(segment_hits((0, 0, 0), (0, 0, -10), (0.5, 0, -5), 1))
        self.assertFalse(segment_hits((0, 0, 0), (0, 0, -10), (3, 0, -5), 1))
        self.assertFalse(segment_hits((0, 0, 0), (0, 0, -10), (0, 0, -14), 1))


class LadderTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.file = Path(self.tmp.name) / "ladder.json"
        self.live = LiveServer(origins=None, trust_proxy=False, echo_file=None, ladder_file=self.file)

    def tearDown(self):
        self.tmp.cleanup()

    def duel(self, a_ip="1.1.1.1", b_ip="2.2.2.2", a_kos=3, b_kos=1):
        a = live.Pilot(ws=mock.MagicMock(), id="a", ip=a_ip, name="Alpha")
        b = live.Pilot(ws=mock.MagicMock(), id="b", ip=b_ip, name="Bravo")
        d = live.Duel(a=a, b=b, go_at=0, ends_at=1, kos={"a": a_kos, "b": b_kos})
        a.duel = b.duel = d
        self.live.duels.add(d)
        return a, b, d

    @mock.patch.object(live.Pilot, "send")
    def test_earned_wins_are_ranked_and_saved(self, send):
        a, b, d = self.duel()
        self.live.end_duel(d, winner=a, reason="score")
        self.assertTrue(send.call_args_list[0].args[0]["ranked"])
        self.assertEqual(self.live.ladder.top(), [{"name": "Alpha", "wins": 1, "losses": 0, "kos": 3}])
        self.live.ladder.save()
        again = live.Ladder(self.file)
        self.assertEqual(again.rows["bravo"], {"name": "Bravo", "wins": 0, "losses": 1, "kos": 1})

    @mock.patch.object(live.Pilot, "send")
    def test_unearned_or_same_address_wins_do_not_count(self, send):
        a, b, d = self.duel(a_ip="9.9.9.9", b_ip="9.9.9.9")
        self.live.end_duel(d, winner=a, reason="score")
        a, b, d = self.duel(a_kos=0, b_kos=0)
        self.live.end_duel(d, winner=a, reason="forfeit")
        self.assertEqual(self.live.ladder.top(), [])
        self.assertFalse(any(c.args[0].get("ranked") for c in send.call_args_list))

    def test_bad_file_is_ignored(self):
        self.file.write_text('[{"name": "<b>", "wins": 5}, "junk", {"name": "Okay pilot", "wins": "x"}, {"name": "Good one", "wins": 2}]')
        self.assertEqual([r["name"] for r in live.Ladder(self.file).top()], ["Good one"])
        self.file.write_text("not json")
        self.assertEqual(live.Ladder(self.file).top(), [])
