import * as THREE from 'three';

/**
 * How big ships are among the worlds. Worlds stay put; ships (yours, other pilots', echoes) are
 * drawn at this scale in the solar system so planets dwarf them. The arena keeps scale 1, so its
 * combat is unchanged.
 */
export const SHIP_SCALE = 0.5;

/**
 * Mutable, frame-rate data shared between the ship, camera, HUD and audio.
 * Lives outside React state on purpose: it changes every frame.
 */
export const shipState = {
  position: new THREE.Vector3(0, 4, 42),
  quaternion: new THREE.Quaternion(),
  velocity: new THREE.Vector3(),
  speed: 0,
  throttle: 0,
  boosting: false,
  /** Distance to the current autopilot target, or -1. */
  targetDistance: -1,
  /** Camera shake amount, 0..1, decays every frame. */
  shake: 0,
  /** Current roll of the ship's body in radians (banking into turns). */
  bank: 0,
  /** World the nose is pointed at (within the warp cone), or null. */
  aimedWorld: null as string | null,
  /** Warp charge while Shift is held on an aimed world, 0..1. */
  warpCharge: 0,
  /** Set while the jump itself is playing out. */
  warping: false,
  /** Jump progress 0..1. */
  warpT: 0,
  warpTarget: null as string | null,
  /** Current ship scale (eases between SHIP_SCALE and 1 when entering or leaving the arena). */
  scale: SHIP_SCALE,
};

/** Keyboard / touch input state, polled by the ship controller every frame. */
export const input = {
  forward: 0, // -1..1
  yaw: 0, // -1..1
  pitch: 0, // -1..1
  boost: false,
  fire: false,
  /** Touch warp button; keyboard uses boost (Shift). */
  warp: false,
  lookDX: 0,
  lookDY: 0,
};

/** Current world-space positions of every world, written by the Planet components. */
export const worldPositions = new Map<string, THREE.Vector3>();

/** Comet nucleus state, written by the Comet component every frame. */
export const cometState = {
  position: new THREE.Vector3(0, 0, 1000),
  /** 0 far out, ~1.5 at perihelion. Drives tail length and glow. */
  activity: 0,
  mounted: false,
};

/** Ring time trial, advanced by the TimeTrial component every frame. */
export const trialState = {
  running: false,
  /** Index of the next ring to fly through (0 = the start/finish gate). */
  next: 0,
  /** Seconds since the start gate. */
  elapsed: 0,
  /** Lap time of the last finish, shown briefly. */
  lastTime: null as number | null,
};

/** Photo-mode camera, orbiting the ship. Drags and wheel/pinch write here. */
export const photoCam = {
  yaw: 0,
  pitch: 0.25,
  distance: 9,
};
