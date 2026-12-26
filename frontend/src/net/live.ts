import * as THREE from 'three';
import { create } from 'zustand';
import { shipState, trialState } from '@/store/shipState';
import { useAppStore } from '@/store/useAppStore';
import { useArena, combat } from '@/store/arenaState';
import { audio } from '@/audio/AudioEngine';
import { motion } from '@/store/layoutState';

/* ---------------------------------------------------------------------------------------------
 * Live pilots: other visitors' ships, recorded "echo" flights and opt-in duels.
 *
 * One WebSocket to the relay (backend/live). Frame-rate data (remote ship samples, bolts, the duel
 * clock) lives in plain mutable objects like shipState; the HUD reads a small zustand store.
 * Everything here degrades quietly: if the relay is down the site is exactly the single-player one.
 * ------------------------------------------------------------------------------------------- */

const PROTOCOL = 1;
const SEND_INTERVAL = 100;
/** Draw other ships this far in the past so there are always two samples to blend between. */
export const INTERP_DELAY = 0.15;
const HIDDEN_GRACE_MS = 20_000;
const OPT_OUT_KEY = 'orbital-live-off';
export const DUEL_CREDITS = 40;

const FLAG_BOOST = 1;
const FLAG_AWAY = 2;
const FLAG_DOCKED = 4;

export interface Sample {
  t: number;
  p: THREE.Vector3;
  q: THREE.Quaternion;
  v: THREE.Vector3;
  f: number;
}
export interface RemotePilot {
  id: string;
  name: string;
  paint: string;
  samples: Sample[];
  /** Interpolated pose, written by the scene each frame. */
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  speed: number;
  visible: boolean;
  /** Hidden while destroyed in a duel, until the respawn. */
  down: boolean;
}
export interface EchoTrack {
  paint: string;
  dt: number;
  /** [x, y, z, qx, qy, qz, qw] */
  s: number[][];
}
export interface Shot {
  id: string;
  p: THREE.Vector3;
  v: THREE.Vector3;
}

export const now = () => performance.now() / 1000;

/** Quick messages. A fixed list (the relay checks the index), so there is no free text to moderate. */
export const EMOTES = ['Hello!', 'Follow me', 'Nice flying', 'Good game'] as const;
export const FOLLOW_ME = 1;
const EMOTE_SECONDS = 4;
const BEACON_SECONDS = 10;

/** Mutable, per-frame live data. */
export const live = {
  id: null as string | null,
  pilots: new Map<string, RemotePilot>(),
  echoes: [] as EchoTrack[],
  /** Shots from other pilots, drained by the scene. */
  shots: [] as Shot[],
  /** Explosions to show, drained by the scene. */
  booms: [] as THREE.Vector3[],
  /** Impact sparks (duel hits), drained by the scene. */
  sparks: [] as THREE.Vector3[],
  /** A pilot who said "Follow me": shown with an edge marker until `until` (local time). */
  beacon: { id: null as string | null, until: 0, screen: { x: 0, y: 0, onScreen: false, behind: false, distance: 0 } },
};

/** The duel as the ship and scene see it. */
export const duel = {
  active: false,
  foeId: null as string | null,
  /** Local time the fight starts (end of countdown). */
  goAt: 0,
  endsAt: 0,
  /** Local time I come back after being destroyed; 0 while alive. */
  downUntil: 0,
  /** Brief invulnerability after a respawn. */
  shieldUntil: 0,
  /** Hit flash for the HUD, 1 on a hit, fades out. */
  hurt: 0,
  /** Short centre-screen message ("Bravo destroyed"), shown until the given local time. */
  banner: { text: '', until: 0 },
  /** Where the foe sits on screen, written by the scene for the HUD's edge marker. */
  screen: { x: 0, y: 0, onScreen: false, behind: false, distance: 0 },
};
export const duelFrozen = () => duel.active && (now() < duel.goAt || duel.downUntil > 0);

export const RACE_CREDITS = 30;
/** The race as the ship and scene see it. */
export const race = {
  active: false,
  goAt: 0,
  endsAt: 0,
  laps: 2,
  gatesPerLap: 10,
  /** Gates I have passed (0 on the grid); the next one is gates[(passed + 1) % gatesPerLap]. */
  passed: 0,
  finished: false,
  /** Where the next gate sits on screen, for the HUD's edge marker. */
  screen: { x: 0, y: 0, onScreen: false, behind: false, distance: 0 },
};
export const raceFrozen = () => race.active && now() < race.goAt;

export type LiveStatus = 'off' | 'connecting' | 'online' | 'offline' | 'full';
export interface RosterEntry {
  id: string;
  name: string;
  paint: string;
}
export interface DuelView {
  foe: RosterEntry;
  goAt: number;
  endsAt: number;
  kosToWin: number;
  hull: Record<string, number>;
  kos: Record<string, number>;
  /** Set when it is over: winner id (or null for a draw), why, and whether it counts on the leaderboard. */
  result: { winner: string | null; reason: string; ranked: boolean } | null;
}
export interface RaceLobby {
  host: string;
  hostName: string;
  entrants: RosterEntry[];
  closesAt: number;
  laps: number;
  max: number;
}
export interface RaceRow {
  id: string;
  name: string;
  gates: number;
  time: number | null;
  place?: number;
}
export interface RaceView {
  goAt: number;
  endsAt: number;
  laps: number;
  total: number;
  rows: RaceRow[];
  /** Set when it is over. */
  result: RaceRow[] | null;
}
export interface JoinNote {
  id: string;
  name: string;
  at: number;
}
export interface LadderRow {
  name: string;
  wins: number;
  losses: number;
  kos: number;
}

interface LiveStore {
  status: LiveStatus;
  enabled: boolean;
  myId: string | null;
  myName: string;
  roster: RosterEntry[];
  /** Pilots currently in a duel (with anyone). */
  dueling: string[];
  invite: { from: string; name: string; expires: number } | null;
  outgoing: { to: string; expires: number } | null;
  duel: DuelView | null;
  maxHull: number;
  showPanel: boolean;
  /** Top duelists by wins, from the relay. */
  ladder: LadderRow[];
  /** Latest quick message per pilot (mine too), cleared after a few seconds. */
  emotes: Record<string, { e: number; at: number }>;
  /** An open race lobby in this system (anyone can join until it closes). */
  lobby: RaceLobby | null;
  /** My race, once it has started. */
  race: RaceView | null;
  /** Pilots in a race right now (mine or someone else's). */
  racing: string[];
  /** Recent arrivals, shown as short cards. */
  joins: JoinNote[];
  setEnabled: (on: boolean) => void;
  setShowPanel: (v: boolean) => void;
}

const optedOut = () => {
  try {
    return localStorage.getItem(OPT_OUT_KEY) === '1';
  } catch {
    return false;
  }
};

export const useLive = create<LiveStore>((set) => ({
  status: 'off',
  enabled: !optedOut(),
  myId: null,
  myName: '',
  roster: [],
  dueling: [],
  invite: null,
  outgoing: null,
  duel: null,
  maxHull: 100,
  showPanel: false,
  ladder: [],
  emotes: {},
  lobby: null,
  race: null,
  racing: [],
  joins: [],
  setEnabled: (enabled) => {
    try {
      if (enabled) localStorage.removeItem(OPT_OUT_KEY);
      else localStorage.setItem(OPT_OUT_KEY, '1');
    } catch {
      /* storage blocked: the choice lasts for this visit */
    }
    set({ enabled });
    if (enabled) connection.start();
    else connection.stop();
  },
  setShowPanel: (showPanel) => set({ showPanel }),
}));

const v3 = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/* ------------------------------------------------------------------ connection */

class Connection {
  private ws: WebSocket | null = null;
  private wanted = false;
  private retry = 0;
  private retryTimer = 0;
  private sendTimer = 0;
  private hiddenTimer = 0;
  private lastSent = { t: 0, p: new THREE.Vector3(Infinity, 0, 0), f: -1 };
  private prevPos = new THREE.Vector3();
  private prevAt = 0;

  start() {
    if (this.wanted || !useLive.getState().enabled) return;
    this.wanted = true;
    document.addEventListener('visibilitychange', this.onVisibility);
    this.open();
  }

  stop() {
    this.wanted = false;
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.close();
    useLive.setState({ status: 'off' });
  }

  private onVisibility = () => {
    window.clearTimeout(this.hiddenTimer);
    if (document.hidden) {
      // A background tab stops drawing; let go of the slot if it stays hidden.
      this.hiddenTimer = window.setTimeout(() => this.close(), HIDDEN_GRACE_MS);
    } else if (this.wanted && !this.ws) {
      this.retry = 0;
      this.open();
    }
  };

  private url() {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    return `${scheme}://${location.host}/ws/live/`;
  }

  private open() {
    if (this.ws || !this.wanted || document.hidden) return;
    window.clearTimeout(this.retryTimer);
    useLive.setState({ status: 'connecting' });
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url());
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      const s = useAppStore.getState();
      this.send({ t: 'hello', v: PROTOCOL, name: s.pilotName || undefined, paint: s.paint });
    };
    ws.onmessage = (e) => {
      try {
        onMessage(JSON.parse(e.data as string));
      } catch (err) {
        if (import.meta.env.DEV) console.warn('live: bad message', err);
      }
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ws = null;
      window.clearInterval(this.sendTimer);
      resetWorld();
      if (!this.wanted) return;
      if (e.code === 1013) useLive.setState({ status: 'full' });
      else useLive.setState({ status: 'offline' });
      // A policy close (bad message, too many tabs) will not fix itself quickly.
      this.scheduleRetry(e.code === 1008 ? 60 : undefined);
    };
  }

  private scheduleRetry(seconds?: number) {
    if (!this.wanted || document.hidden) return;
    const wait = seconds ?? Math.min(30, 2 ** this.retry) + Math.random();
    this.retry++;
    this.retryTimer = window.setTimeout(() => this.open(), wait * 1000);
  }

  private close() {
    window.clearInterval(this.sendTimer);
    window.clearTimeout(this.retryTimer);
    const ws = this.ws;
    this.ws = null;
    if (ws) ws.close(1000);
    resetWorld();
  }

  welcomed() {
    this.retry = 0;
    window.clearInterval(this.sendTimer);
    this.prevAt = 0;
    this.sendTimer = window.setInterval(() => this.sendState(), SEND_INTERVAL);
  }

  send(msg: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  get online() {
    return this.ws?.readyState === WebSocket.OPEN && !!live.id;
  }

  private sendState() {
    const s = useAppStore.getState();
    const t = now();
    const pos = shipState.position;
    const away =
      document.hidden || useArena.getState().inArena || s.photoMode || !(s.phase === 'flying' || s.phase === 'orbiting' || s.phase === 'docked');
    let f = 0;
    if (away) f |= FLAG_AWAY;
    if (shipState.boosting) f |= FLAG_BOOST;
    if (s.phase === 'orbiting' || s.phase === 'docked') f |= FLAG_DOCKED;
    // Velocity from the path itself, so orbits and autopilot (which move the ship directly) extrapolate well.
    const dt = this.prevAt ? t - this.prevAt : 0;
    const vel = dt > 0.02 ? new THREE.Vector3().subVectors(pos, this.prevPos).divideScalar(dt) : new THREE.Vector3();
    if (vel.lengthSq() > 1000 * 1000) vel.setLength(999);
    this.prevPos.copy(pos);
    this.prevAt = t;
    // Parked ships only need a heartbeat.
    const still = pos.distanceToSquared(this.lastSent.p) < 0.0004 && f === this.lastSent.f;
    if (still && t - this.lastSent.t < 0.5) return;
    this.lastSent.t = t;
    this.lastSent.p.copy(pos);
    this.lastSent.f = f;
    const q = shipState.quaternion;
    this.send({ t: 's', p: [r2(pos.x), r2(pos.y), r2(pos.z)], q: [r3(q.x), r3(q.y), r3(q.z), r3(q.w)], v: [r2(vel.x), r2(vel.y), r2(vel.z)], f });
  }
}

export const connection = new Connection();

// A new paint from the Ship's Log shows on other screens too.
useAppStore.subscribe((s, prev) => {
  if (s.paint !== prev.paint) connection.send({ t: 'paint', paint: s.paint });
});

/* ------------------------------------------------------------------ messages */

function upsertRoster(p: RosterEntry) {
  if (p.id === live.id) return;
  if (!live.pilots.has(p.id)) {
    live.pilots.set(p.id, {
      ...p,
      samples: [],
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      speed: 0,
      visible: false,
      down: false,
    });
  }
  syncRoster();
}

function syncRoster() {
  useLive.setState({ roster: [...live.pilots.values()].map(({ id, name, paint }) => ({ id, name, paint })) });
}

function resetWorld() {
  live.id = null;
  live.pilots.clear();
  live.shots.length = 0;
  if (duel.active) finishDuelLocally();
  race.active = false;
  useLive.setState({ myId: null, roster: [], dueling: [], invite: null, outgoing: null, duel: null, lobby: null, race: null, racing: [], joins: [] });
}

type Msg = Record<string, unknown> & { t: string };

function onMessage(m: Msg) {
  const store = useLive.getState();
  switch (m.t) {
    case 'welcome': {
      live.id = m.id as string;
      live.pilots.clear();
      live.echoes = (m.echoes as EchoTrack[]) ?? [];
      const rules = m.rules as { hull: number };
      useLive.setState({
        status: 'online',
        myId: live.id,
        myName: m.name as string,
        maxHull: rules?.hull ?? 100,
        ladder: Array.isArray(m.ladder) ? (m.ladder as LadderRow[]) : [],
      });
      for (const p of m.pilots as RosterEntry[]) upsertRoster(p);
      syncRoster();
      connection.welcomed();
      // Say so when others are already here, once per visit (not on every reconnect).
      const others = (m.pilots as RosterEntry[]).length;
      if (others > 0 && !greeted) {
        useAppStore.getState().notify(`${others} other pilot${others === 1 ? ' is' : 's are'} flying here right now. Open Pilots (O) to say hi.`);
        audio.playJoin();
      }
      greeted = true;
      break;
    }
    case 'join': {
      const card = m as unknown as RosterEntry;
      upsertRoster(card);
      noteJoin(card);
      break;
    }
    case 'leave':
      live.pilots.delete(m.id as string);
      syncRoster();
      break;
    case 'repaint': {
      const p = live.pilots.get(m.id as string);
      if (p) p.paint = m.paint as string;
      syncRoster();
      break;
    }
    case 'rename': {
      const p = live.pilots.get(m.id as string);
      if (p) p.name = m.name as string;
      if (m.id === live.id) useLive.setState({ myName: m.name as string });
      syncRoster();
      break;
    }
    case 'w': {
      const t = now();
      for (const row of m.s as (string | number)[][]) {
        const [id, px, py, pz, qx, qy, qz, qw, vx, vy, vz, f] = row as [string, ...number[]];
        if (id === live.id) continue;
        const p = live.pilots.get(id);
        if (!p) continue;
        p.samples.push({
          t,
          p: new THREE.Vector3(px, py, pz),
          q: new THREE.Quaternion(qx, qy, qz, qw).normalize(),
          v: new THREE.Vector3(vx, vy, vz),
          f,
        });
        if (p.samples.length > 12) p.samples.shift();
      }
      break;
    }
    case 'fire':
      if (live.shots.length < 64) live.shots.push({ id: m.id as string, p: v3(m.p as number[]), v: v3(m.v as number[]) });
      break;
    case 'boom': {
      // Someone else's duel: the destroyed ship vanishes until it comes back.
      const p = live.pilots.get(m.id as string);
      if (p && m.id !== duel.foeId) {
        live.booms.push(v3(m.p as number[]));
        p.down = true;
        window.setTimeout(() => (p.down = false), 3000);
      }
      break;
    }
    case 'duelOn':
    case 'duelOff': {
      const ids = new Set(store.dueling);
      for (const id of [m.a, m.b] as string[]) m.t === 'duelOn' ? ids.add(id) : ids.delete(id);
      useLive.setState({ dueling: [...ids] });
      break;
    }
    case 'challenged': {
      const seconds = m.seconds as number;
      useLive.setState({ invite: { from: m.from as string, name: m.name as string, expires: now() + seconds } });
      audio.playBlip();
      break;
    }
    case 'withdrawn':
      if (store.invite?.from === m.from) useLive.setState({ invite: null });
      break;
    case 'challengeSent':
      useLive.setState({ outgoing: { to: m.to as string, expires: now() + (m.seconds as number) } });
      break;
    case 'challengeFailed':
      useLive.setState({ outgoing: null });
      useAppStore.getState().notify(m.reason as string);
      break;
    case 'declined':
    case 'expired': {
      const name = live.pilots.get((m.by ?? m.to) as string)?.name ?? 'The pilot';
      useLive.setState({ outgoing: null });
      useAppStore.getState().notify(m.t === 'declined' ? `${name} declined the duel` : `${name} did not answer`);
      break;
    }
    case 'duelStart':
      startDuel(m);
      break;
    case 'hit':
      onHit(m);
      break;
    case 'respawn':
      onRespawn(m);
      break;
    case 'duelEnd':
      endDuel(m);
      break;
    case 'ladder':
      if (Array.isArray(m.top)) useLive.setState({ ladder: m.top as LadderRow[] });
      break;
    case 'emote': {
      const id = m.id as string;
      const e = m.e as number;
      if (!live.pilots.has(id) || !(e >= 0 && e < EMOTES.length)) break;
      showEmote(id, e);
      if (e === FOLLOW_ME) {
        live.beacon.id = id;
        live.beacon.until = now() + BEACON_SECONDS;
      }
      break;
    }
    case 'raceLobby': {
      const lobby: RaceLobby = {
        host: m.host as string,
        hostName: m.hostName as string,
        entrants: m.entrants as RosterEntry[],
        closesAt: now() + (m.closes as number),
        laps: m.laps as number,
        max: m.max as number,
      };
      const fresh = !store.lobby;
      useLive.setState({ lobby });
      if (fresh && lobby.host !== live.id) audio.playJoin();
      break;
    }
    case 'raceFailed':
      useAppStore.getState().notify(m.reason as string);
      break;
    case 'raceOff':
      if (store.lobby && m.reason && store.lobby.entrants.some((e) => e.id === live.id)) useAppStore.getState().notify(m.reason as string);
      useLive.setState({ lobby: null, racing: [] });
      break;
    case 'raceOn':
      useLive.setState({ lobby: null, racing: m.ids as string[] });
      break;
    case 'raceStart':
      startRace(m);
      break;
    case 'raceGate':
      onRaceGate(m);
      break;
    case 'raceSync':
      // The relay did not count a gate: go back to its count, so the right gate lights up again.
      if (race.active && typeof m.n === 'number' && m.n < race.passed) race.passed = m.n;
      break;
    case 'raceLeft': {
      const v = useLive.getState().race;
      if (v) useLive.setState({ race: { ...v, rows: v.rows.map((r) => (r.id === m.id ? { ...r, time: null, gates: -1 } : r)) } });
      break;
    }
    case 'raceEnd':
      endRace(m);
      break;
    case 'pong':
      break;
  }
}

/* ------------------------------------------------------------------ arrivals */

let greeted = false;
const JOIN_SECONDS = 7;

function noteJoin(card: RosterEntry) {
  const at = now();
  useLive.setState((s) => ({ joins: [...s.joins.filter((j) => j.id !== card.id), { id: card.id, name: card.name, at }].slice(-3) }));
  audio.playJoin();
  window.setTimeout(() => useLive.setState((s) => ({ joins: s.joins.filter((j) => j.at !== at) })), JOIN_SECONDS * 1000);
}

/* ------------------------------------------------------------------ races */

/** Get out of anything that would get in the way of a race. */
function clearStage() {
  const s = useAppStore.getState();
  if (s.phase === 'docked' || s.phase === 'orbiting') s.undock();
  if (s.target) s.setTarget(null);
  if (s.photoMode) s.setPhotoMode(false);
  if (s.showLog) s.setShowLog(false);
  if (s.showHelp) s.setShowHelp(false);
  if (s.activeGame) s.setActiveGame(null);
  if (s.activeEmbed) s.setActiveEmbed(null);
  trialState.running = false;
  trialState.next = 0;
}

function startRace(m: Msg) {
  clearStage();
  const t = now();
  race.active = true;
  race.goAt = t + (m.countdown as number);
  race.endsAt = race.goAt + (m.seconds as number);
  race.laps = m.laps as number;
  race.gatesPerLap = m.gates as number;
  race.passed = 0;
  race.finished = false;
  placeShip(m.grid as number[], m.face as number[]);
  const entrants = m.entrants as RosterEntry[];
  useLive.setState({
    lobby: null,
    showPanel: false,
    invite: null,
    race: {
      goAt: race.goAt,
      endsAt: race.endsAt,
      laps: race.laps,
      total: race.laps * race.gatesPerLap,
      rows: entrants.map((e) => ({ id: e.id, name: e.name, gates: 0, time: null })),
      result: null,
    },
  });
  audio.playWarp(0.8);
}

function onRaceGate(m: Msg) {
  const v = useLive.getState().race;
  if (!v) return;
  const id = m.id as string;
  const rows = v.rows.map((r) => (r.id === id ? { ...r, gates: m.n as number, time: (m.time as number) ?? r.time, place: (m.place as number) ?? r.place } : r));
  useLive.setState({ race: { ...v, rows } });
  if (id === live.id && typeof m.place === 'number') {
    race.finished = true;
    const place = m.place as number;
    useAppStore.getState().notify(place === 1 ? `You won the race in ${(m.time as number).toFixed(1)} s` : `Finished ${ordinal(place)} in ${(m.time as number).toFixed(1)} s`);
    if (place === 1) audio.playArtifact();
    else audio.playDock();
  } else if (id !== live.id && typeof m.place === 'number' && m.place === 1) {
    const name = v.rows.find((r) => r.id === id)?.name ?? 'A pilot';
    useAppStore.getState().notify(`${name} won the race`);
  }
}

function endRace(m: Msg) {
  const v = useLive.getState().race;
  race.active = false;
  const results = (m.results as RaceRow[]).map((r, i) => ({ ...r, place: r.time !== null ? i + 1 : undefined }));
  if (!v) return;
  // Credits for a win against at least one other starter.
  if (results[0]?.id === live.id && results[0].time !== null && results.length > 1) useAppStore.getState().addCredits(RACE_CREDITS);
  useLive.setState({ race: { ...v, rows: results, result: results } });
  window.setTimeout(() => {
    if (useLive.getState().race?.result === results) useLive.setState({ race: null });
  }, 8000);
}

export function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/* ------------------------------------------------------------------ duels */

const UP = new THREE.Vector3(0, 1, 0);
const tmpM = new THREE.Matrix4();

/** Put the ship at a point, nose toward another, at rest. */
function placeShip(at: number[], face: number[]) {
  shipState.position.set(at[0], at[1], at[2]);
  tmpM.lookAt(shipState.position, v3(face), UP);
  shipState.quaternion.setFromRotationMatrix(tmpM);
  shipState.velocity.set(0, 0, 0);
  shipState.speed = 0;
  shipState.warping = false;
  shipState.warpCharge = 0;
}

function startDuel(m: Msg) {
  // Clear the stage: a duel needs open flight.
  clearStage();

  const foe = m.foe as RosterEntry;
  const t = now();
  duel.active = true;
  duel.foeId = foe.id;
  duel.goAt = t + (m.countdown as number);
  duel.endsAt = duel.goAt + (m.seconds as number);
  duel.downUntil = 0;
  duel.shieldUntil = 0;
  duel.hurt = 0;
  placeShip(m.spawn as number[], m.face as number[]);
  const p = live.pilots.get(foe.id);
  if (p) p.down = false;
  useLive.setState({
    invite: null,
    outgoing: null,
    showPanel: false,
    duel: {
      foe,
      goAt: duel.goAt,
      endsAt: duel.endsAt,
      kosToWin: m.target as number,
      hull: m.hull as Record<string, number>,
      kos: m.kos as Record<string, number>,
      result: null,
    },
  });
  audio.playWarp(0.8);
}

function updateScores(m: Msg) {
  const d = useLive.getState().duel;
  if (!d) return;
  useLive.setState({ duel: { ...d, hull: m.hull as Record<string, number>, kos: m.kos as Record<string, number> } });
}

function onHit(m: Msg) {
  updateScores(m);
  const at = v3(m.p as number[]);
  if (m.id === live.id) {
    duel.hurt = 1;
    if (!motion.reduced) shipState.shake = Math.max(shipState.shake, m.ko ? 0.9 : 0.35);
    audio.playBump(m.ko ? 1.4 : 0.6);
    live.sparks.push(shipState.position.clone());
    if (m.ko) {
      duel.downUntil = now() + 3;
      live.booms.push(shipState.position.clone());
      audio.playExplosion();
    }
  } else {
    live.sparks.push(at);
    if (m.ko) {
      const p = live.pilots.get(m.id as string);
      if (p) {
        p.down = true;
        live.booms.push(p.pos.clone());
      }
      audio.playExplosion();
      duel.banner = { text: `${p?.name ?? 'Foe'} destroyed`, until: now() + 1.6 };
    }
  }
}

function onRespawn(m: Msg) {
  updateScores(m);
  if (m.id === live.id) {
    duel.downUntil = 0;
    duel.shieldUntil = now() + 2;
    placeShip(m.spawn as number[], m.face as number[]);
    audio.playWarp(0.6);
  } else {
    const p = live.pilots.get(m.id as string);
    if (p) {
      p.down = false;
      // Jump straight to the new spot instead of sliding there from the wreck.
      p.samples.length = 0;
    }
  }
}

function endDuel(m: Msg) {
  const d = useLive.getState().duel;
  finishDuelLocally();
  if (!d) return;
  const result = { winner: m.winner as string | null, reason: m.reason as string, ranked: m.ranked === true };
  useLive.setState({ duel: { ...d, hull: m.hull as Record<string, number>, kos: m.kos as Record<string, number>, result } });
  // Credits need a real fight: a forfeit or walk-out before any kill pays nothing.
  const earned = !!live.id && result.winner === live.id && ((m.kos as Record<string, number>)[live.id] ?? 0) > 0;
  if (earned) useAppStore.getState().addCredits(DUEL_CREDITS);
  if (result.winner === live.id) audio.playArtifact();
  window.setTimeout(() => {
    if (useLive.getState().duel?.result === result) useLive.setState({ duel: null });
  }, 5000);
}

function showEmote(id: string, e: number) {
  const at = now();
  useLive.setState((s) => ({ emotes: { ...s.emotes, [id]: { e, at } } }));
  window.setTimeout(() => {
    useLive.setState((s) => {
      if (s.emotes[id]?.at !== at) return s;
      const rest = { ...s.emotes };
      delete rest[id];
      return { emotes: rest };
    });
  }, EMOTE_SECONDS * 1000);
}

let lastEmote = 0;

function finishDuelLocally() {
  duel.active = false;
  duel.foeId = null;
  duel.downUntil = 0;
  const foe = useLive.getState().duel?.foe;
  const p = foe && live.pilots.get(foe.id);
  if (p) p.down = false;
}

/* ------------------------------------------------------------------ actions */

export const liveActions = {
  challenge(id: string) {
    connection.send({ t: 'challenge', to: id });
  },
  accept() {
    const inv = useLive.getState().invite;
    if (inv) connection.send({ t: 'accept', from: inv.from });
  },
  decline() {
    const inv = useLive.getState().invite;
    if (inv) connection.send({ t: 'decline', from: inv.from });
    useLive.setState({ invite: null });
  },
  forfeit() {
    if (duel.active) connection.send({ t: 'forfeit' });
  },
  /** Open a race lobby (or join the open one). */
  openRace() {
    connection.send({ t: 'raceOpen' });
  },
  joinRace() {
    connection.send({ t: 'raceJoin' });
  },
  leaveRace() {
    connection.send({ t: 'raceLeave' });
    if (race.active) {
      race.active = false;
      useLive.setState({ race: null });
    }
  },
  /** Tell the relay I passed my next gate (it checks where it last saw me). */
  gate(n: number) {
    connection.send({ t: 'gate', n });
  },
  rename(name: string) {
    connection.send({ t: 'name', name });
  },
  /** Say one of the quick messages to everyone in this system. */
  emote(e: number) {
    if (!connection.online || !live.id || !(e >= 0 && e < EMOTES.length)) return;
    // The relay drops messages closer together than this, so do not pretend they were sent.
    if (now() - lastEmote < 1.6) return;
    lastEmote = now();
    connection.send({ t: 'emote', e });
    showEmote(live.id, e);
  },
  /** Every shot is shown to the room; only shots in a duel can hit anyone. */
  fire(muzzle: THREE.Vector3, quat: THREE.Quaternion) {
    if (!connection.online || combat.active) return;
    const d = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
    connection.send({ t: 'fire', p: [r2(muzzle.x), r2(muzzle.y), r2(muzzle.z)], d: [r3(d.x), r3(d.y), r3(d.z)] });
  },
};

if (import.meta.env.DEV) Object.assign(window, { __live: live, __duel: duel, __race: race, __useLive: useLive, __liveActions: liveActions });

/** The pilot the nose is pointed at (close and roughly ahead), for the "challenge" shortcut. */
export function aimedPilot(maxRange = 120, cone = 0.22): RemotePilot | null {
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(shipState.quaternion);
  const to = new THREE.Vector3();
  let best: RemotePilot | null = null;
  let bestAngle = cone;
  for (const p of live.pilots.values()) {
    if (!p.visible) continue;
    to.subVectors(p.pos, shipState.position);
    const d = to.length();
    if (d > maxRange || d < 1) continue;
    const angle = Math.acos(THREE.MathUtils.clamp(to.dot(fwd) / d, -1, 1));
    if (angle < bestAngle) {
      bestAngle = angle;
      best = p;
    }
  }
  return best;
}

/** Latest flags of a pilot: away (arena, photo mode, hidden tab) or parked at a world. */
export function pilotStatus(p: RemotePilot): 'flying' | 'docked' | 'busy' {
  const f = p.samples[p.samples.length - 1]?.f ?? 0;
  if (f & FLAG_AWAY) return 'busy';
  if (f & FLAG_DOCKED) return 'docked';
  return 'flying';
}
