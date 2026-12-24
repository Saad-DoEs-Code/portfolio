import * as THREE from 'three';
import { create } from 'zustand';
import {
  ARENA_RADIUS,
  BEACON_HP,
  ENEMIES,
  PLAYER_HULL,
  PLAYER_SHIELD,
  DIFFICULTIES,
  missionById,
  resultKey,
  starsFor,
  survivalStars,
  type Difficulty,
  type DifficultySpec,
  type EnemyType,
} from '@/data/missions';
import { useAppStore } from './useAppStore';
import { creditsFor, shipStats } from '@/data/upgrades';
import { shipState, input, trialState, worldPositions } from './shipState';
import { audio } from '@/audio/AudioEngine';

/* ---------------------------------------------------------------------------------------------
 * Per-frame combat data. Plain mutable objects, like shipState: they change every frame, so they
 * live outside React. The Arena scene component advances them; the HUD polls them a few times a second.
 * ------------------------------------------------------------------------------------------- */

export interface Enemy {
  type: EnemyType;
  alive: boolean;
  hp: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  /** Weapon cooldowns, seconds. */
  cd: number;
  cd2: number;
  age: number;
  /** Orbit direction for circling enemies, +1 or -1. */
  dir: number;
  /** Hit flash, 1 on hit, fades to 0. */
  flash: number;
}
export interface Bolt {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  dmg: number;
}
export interface Laser {
  pos: THREE.Vector3;
  prev: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
}
export interface Blast {
  pos: THREE.Vector3;
  age: number;
  size: number;
  color: THREE.Color;
  live: boolean;
}

const MAX_ENEMIES = 48;
const MAX_BOLTS = 140;
const MAX_LASERS = 40;
const MAX_BLASTS = 16;
export const LASER_SPEED = 120;
/** Seconds of countdown before wave 1. */
export const COUNTDOWN = 3.2;

const v = () => new THREE.Vector3();
export const combat = {
  active: false,
  missionId: 'hold-the-line',
  mode: 'defend' as 'defend' | 'survival',
  difficulty: 'normal' as Difficulty,
  /** Ship numbers for this run, from the hangar upgrades. */
  maxHull: PLAYER_HULL,
  maxShield: PLAYER_SHIELD,
  regen: 1,
  fireInterval: 0.15,
  laserDamage: 1,
  /** Tuning for the current run. */
  tune: DIFFICULTIES.normal as DifficultySpec,
  /** Seconds since the arena opened. */
  t: 0,
  enemies: Array.from({ length: MAX_ENEMIES }, (): Enemy => ({
    type: 'swarmer', alive: false, hp: 0, pos: v(), vel: v(), quat: new THREE.Quaternion(), cd: 0, cd2: 0, age: 0, dir: 1, flash: 0,
  })),
  bolts: Array.from({ length: MAX_BOLTS }, (): Bolt => ({ pos: v(), vel: v(), life: 0, dmg: 0 })),
  lasers: Array.from({ length: MAX_LASERS }, (): Laser => ({ pos: v(), prev: v(), vel: v(), life: 0 })),
  blasts: Array.from({ length: MAX_BLASTS }, (): Blast => ({ pos: v(), age: 0, size: 1, color: new THREE.Color(), live: false })),
  hull: PLAYER_HULL,
  shield: PLAYER_SHIELD,
  beacon: BEACON_HP,
  lastHit: -99,
  /** Red screen-edge flash when the player is hit, 0..1. */
  hitFlash: 0,
  score: 0,
  combo: 0,
  lastKill: -99,
  kills: 0,
  wave: 0,
  /** Waves fully cleared this run. */
  cleared: 0,
  /** Infinity in survival. */
  totalWaves: 1,
  queue: [] as { type: EnemyType; at: number }[],
  waveState: 'countdown' as 'countdown' | 'fighting' | 'break' | 'over',
  breakUntil: 0,
  message: { text: '', until: 0, big: false },
  bossHp: 0,
  bossMax: 1,
  shipDown: false,
  outOfBounds: false,
  ended: false,
  endedAt: 0,
};

export const comboMultiplier = () => Math.min(4, 1 + Math.floor(Math.max(0, combat.combo - 1) / 3));
export const aliveCount = () => combat.enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0) + combat.queue.length;

export function say(text: string, seconds = 2.2, big = false) {
  combat.message = { text, until: combat.t + seconds, big };
}

/* ------------------------------------------- UI state ------------------------------------------- */

export type ArenaStatus = 'idle' | 'countdown' | 'playing' | 'won' | 'lost';
export interface ArenaResult {
  missionId: string;
  mode: 'defend' | 'survival';
  won: boolean;
  /** Credits paid for this run. */
  credits: number;
  cleared: number;
  base: number;
  beaconBonus: number;
  hullBonus: number;
  score: number;
  stars: number;
  isBest: boolean;
  best: number;
  difficulty: Difficulty;
  wave: number;
  kills: number;
  seconds: number;
}

interface ArenaUI {
  inArena: boolean;
  missionId: string;
  status: ArenaStatus;
  /** Black fade over the screen while switching between the system and the arena. */
  fading: boolean;
  result: ArenaResult | null;
  /** Frozen mid-mission: the simulation and the ship stop until resumed. */
  paused: boolean;
  setPaused: (paused: boolean) => void;
  launch: (missionId: string) => void;
  /** Back to the solar system, docked at Bastion with the mission board open. */
  leave: () => void;
  setStatus: (s: ArenaStatus) => void;
}

const FADE_MS = 480;
let switching = false;
const base = () => window.location.pathname + window.location.search;

export const useArena = create<ArenaUI>((set, get) => ({
  inArena: false,
  missionId: 'hold-the-line',
  status: 'idle',
  fading: false,
  result: null,
  paused: false,

  setPaused: (paused) => {
    const { inArena, status } = get();
    if (paused && (!inArena || (status !== 'countdown' && status !== 'playing'))) return;
    set({ paused });
  },

  launch: (missionId) => {
    if (switching) return;
    switching = true;
    const app = useAppStore.getState();
    app.setShowLog(false);
    app.setPhotoMode(false);
    app.setShowHelp(false);
    trialState.running = false;
    set({ fading: true });
    audio.playWarp(0.9);
    // Leave the datapad first; the history entry it added is dropped before the arena adds its own.
    if (app.phase === 'docked' || app.phase === 'orbiting') app.undock();
    setTimeout(() => {
      resetCombat(missionId);
      placeShip(new THREE.Vector3(0, 3, 42), new THREE.Quaternion());
      useAppStore.getState().setTarget(null);
      set({ inArena: true, missionId, status: 'countdown', result: null, paused: false });
      if (window.history.state?.orbital !== 'arena') window.history.pushState({ orbital: 'arena' }, '', `${base()}#bastion-${missionId}`);
      setTimeout(() => {
        set({ fading: false });
        switching = false;
      }, 120);
    }, FADE_MS);
  },

  leave: () => {
    if (switching || !get().inArena) return;
    switching = true;
    set({ fading: true });
    setTimeout(() => {
      combat.active = false;
      set({ inArena: false, status: 'idle', result: null, paused: false });
      if (window.history.state?.orbital === 'arena') window.history.replaceState(null, '', base());
      // Reappear beside Bastion with the mission board open.
      const wp = worldPositions.get('bastion');
      const at = wp ? wp.clone().add(new THREE.Vector3(0, 4, 12)) : new THREE.Vector3(0, 4, 42);
      placeShip(at, new THREE.Quaternion());
      const app = useAppStore.getState();
      app.dock('bastion');
      app.setPhase('docked');
      setTimeout(() => {
        set({ fading: false });
        switching = false;
      }, 160);
    }, FADE_MS);
  },

  setStatus: (status) => set({ status }),
}));

// The browser's Back button leaves the arena instead of the site.
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    if (useArena.getState().inArena) useArena.getState().leave();
  });
}

function placeShip(pos: THREE.Vector3, quat: THREE.Quaternion) {
  shipState.position.copy(pos);
  shipState.quaternion.copy(quat);
  shipState.velocity.set(0, 0, 0);
  shipState.speed = 0;
  shipState.warping = false;
  shipState.warpCharge = 0;
  input.lookDX = input.lookDY = 0;
}

function resetCombat(missionId: string) {
  const mission = missionById(missionId);
  combat.difficulty = useAppStore.getState().difficulty;
  combat.tune = DIFFICULTIES[combat.difficulty];
  const stats = shipStats(useAppStore.getState().upgrades);
  combat.maxHull = stats.maxHull;
  combat.maxShield = stats.maxShield;
  combat.regen = stats.regen;
  combat.fireInterval = stats.fireInterval;
  combat.laserDamage = stats.laserDamage;
  combat.active = true;
  combat.missionId = mission.id;
  combat.mode = mission.mode;
  combat.t = 0;
  combat.enemies.forEach((e) => (e.alive = false));
  combat.bolts.forEach((b) => (b.life = 0));
  combat.lasers.forEach((l) => (l.life = 0));
  combat.blasts.forEach((b) => (b.live = false));
  combat.hull = combat.maxHull;
  combat.shield = combat.maxShield;
  combat.beacon = BEACON_HP;
  combat.lastHit = -99;
  combat.hitFlash = 0;
  combat.score = 0;
  combat.combo = 0;
  combat.lastKill = -99;
  combat.kills = 0;
  combat.wave = 0;
  combat.cleared = 0;
  combat.totalWaves = mission.mode === 'survival' ? Infinity : mission.waves.length;
  combat.queue = [];
  combat.waveState = 'countdown';
  combat.breakUntil = 0;
  combat.message = { text: '', until: 0, big: false };
  combat.bossHp = 0;
  combat.bossMax = 1;
  combat.shipDown = false;
  combat.outOfBounds = false;
  combat.ended = false;
  combat.endedAt = 0;
}

/** Called once when a run ends: scores it, saves the best and shows the results. */
export function finishRun(won: boolean) {
  if (combat.ended) return;
  combat.ended = true;
  combat.endedAt = combat.t;
  combat.waveState = 'over';
  combat.queue = [];
  const beacon = Math.max(0, Math.round(combat.beacon));
  const hull = Math.max(0, Math.round(combat.hull));
  const survival = combat.mode === 'survival';
  const beaconBonus = won && !survival ? Math.round(beacon * 10 * combat.tune.score) : 0;
  // Hull bonus is measured against the base hull, so plating upgrades don't inflate it.
  const hullBonus = won && !survival ? Math.round(Math.min(hull, PLAYER_HULL) * 5 * combat.tune.score) : 0;
  const score = combat.score + beaconBonus + hullBonus;
  const stars = survival ? survivalStars(combat.cleared) : starsFor(won, beacon, Math.min(hull, PLAYER_HULL));
  const credits = creditsFor(score);
  const app = useAppStore.getState();
  app.addCredits(credits);
  const key = resultKey(combat.missionId, combat.difficulty);
  const isBest = app.recordMission(key, score, stars);
  const best = useAppStore.getState().missions[key]?.best ?? score;
  useArena.setState({
    status: won ? 'won' : 'lost',
    result: {
      missionId: combat.missionId,
      mode: combat.mode,
      won,
      credits,
      cleared: combat.cleared,
      base: combat.score,
      beaconBonus,
      hullBonus,
      score,
      stars,
      isBest,
      best,
      difficulty: combat.difficulty,
      wave: combat.wave,
      kills: combat.kills,
      seconds: Math.max(0, combat.t - COUNTDOWN),
    },
  });
  if (won || stars > 0) audio.playArtifact();
}

/* ------------------------------------------- Weapons ------------------------------------------- */

const FWD = new THREE.Vector3(0, 0, -1);
const tmpDir = new THREE.Vector3();
const tmpTo = new THREE.Vector3();

/** Fire one laser from the muzzle; bends gently toward an enemy close to the crosshair. */
export function arenaFire(muzzle: THREE.Vector3, quat: THREE.Quaternion, shipVel: THREE.Vector3) {
  const dir = tmpDir.copy(FWD).applyQuaternion(quat);
  let best: Enemy | null = null;
  // Half-angle of the aim-assist cone: wider on easier settings.
  let bestAngle = combat.tune.assist;
  for (const e of combat.enemies) {
    if (!e.alive) continue;
    const to = tmpTo.subVectors(e.pos, muzzle);
    const d = to.length();
    if (d > 110 || d < 2) continue;
    const angle = Math.acos(THREE.MathUtils.clamp(to.dot(dir) / d, -1, 1)) - Math.atan(ENEMIES[e.type].radius / d);
    if (angle < bestAngle) {
      bestAngle = angle;
      best = e;
    }
  }
  if (best) {
    const d = best.pos.distanceTo(muzzle);
    dir.copy(best.pos).addScaledVector(best.vel, d / LASER_SPEED).sub(muzzle).normalize();
  }
  let slot = combat.lasers.find((l) => l.life <= 0);
  if (!slot) slot = combat.lasers[0];
  slot.pos.copy(muzzle);
  slot.prev.copy(muzzle);
  slot.vel.copy(dir).multiplyScalar(LASER_SPEED).add(shipVel);
  slot.life = 1.1;
}

export { ARENA_RADIUS };

// Switching tabs or apps mid-fight pauses instead of letting the run die in the background.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) useArena.getState().setPaused(true);
  });
}
