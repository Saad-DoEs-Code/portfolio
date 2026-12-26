import * as THREE from 'three';
import { DEEP_BODIES, deepState, type DeepBody, type DeepKind } from '@/data/deepSpace';
import { audio } from '@/audio/AudioEngine';
import { motion } from '@/store/layoutState';
import { shipState } from '@/store/shipState';

/*
 * Physics near the far bodies. Called every frame of free flight.
 *  - Black hole: gravity that grows as 1/r², a slow swirl (frame dragging), tidal stretch on the
 *    camera, and a point of no return where even full boost cannot climb out. Cross the horizon
 *    and the visit is over.
 *  - Pulsar: strong gravity near the neutron star, and two radiation beams sweeping round. Each
 *    sweep that catches you adds a dose; too much and the hull is fried. Its ticks are the beams.
 *  - Twin suns: two stars pulling you between them, and heat that builds the closer you fly.
 *  - Wormhole: a gentle pull, and the middle sends you home.
 * Results go into `hazard`, which the camera, the overlay, the HUD and the sound read.
 */

/** Full boost accelerates at about this much (MAX boost speed × drag), so a pull above it is a trap. */
const BOOST_ACCEL = 65;
/** Half-angle of a pulsar beam's deadly core (radians). */
const BEAM_CONE = 0.075;
const BEAM_LENGTH = 440;

export interface Death {
  kind: DeepKind;
  cause: string;
}

export const hazard = {
  /** The body whose influence is strongest right now, if any. */
  body: null as DeepBody | null,
  dist: Infinity,
  /** 0..1 strength of each effect. */
  tidal: 0,
  radiation: 0,
  heat: 0,
  worm: 0,
  /** Accumulated pulsar dose and hull temperature, 0..1 (1 is the end). */
  dose: 0,
  temp: 0,
  /** Gravity is stronger than full boost: falling in whatever you do. */
  trapped: false,
  /** Flash of a beam sweep, decays quickly (for the screen). */
  beamFlash: 0,
  /** Set while a visit is ending: what happened and when. */
  dying: null as (Death & { at: number }) | null,
  /** Set for a moment after the wormhole, for the overlay. */
  wormAt: -10,
};

const to = new THREE.Vector3();
const tangent = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
let lastBeamAngle = Math.PI;
let beamClosing = false;

function pull(pos: THREE.Vector3, vel: THREE.Vector3, centre: THREE.Vector3, mu: number, dt: number, soft = 4) {
  to.subVectors(centre, pos);
  const d2 = to.lengthSq() + soft * soft;
  const a = mu / d2;
  vel.addScaledVector(to.normalize(), a * dt);
  return a;
}

export function resetHazard() {
  hazard.body = null;
  hazard.dist = Infinity;
  hazard.tidal = hazard.radiation = hazard.heat = hazard.worm = 0;
  hazard.dose = hazard.temp = 0;
  hazard.trapped = false;
  hazard.beamFlash = 0;
  hazard.dying = null;
  audio.setHazard(0, 0, 0, 0);
}

/**
 * One step near the far bodies. Returns 'wormhole' when the ship should be sent home, a Death when
 * the visit ends, or null.
 */
export function deepStep(pos: THREE.Vector3, vel: THREE.Vector3, dt: number): 'wormhole' | Death | null {
  let strongest = 0;
  hazard.body = null;
  hazard.dist = Infinity;
  hazard.trapped = false;
  let tidal = 0;
  let radiation = 0;
  let heat = 0;
  let worm = 0;
  let result: 'wormhole' | Death | null = null;

  for (const b of DEEP_BODIES) {
    const d = pos.distanceTo(b.position);
    if (d > b.reach * 2.2) continue;
    const near = THREE.MathUtils.clamp((b.reach - d) / (b.reach - b.fatal), 0, 1);
    if (near > strongest || (!hazard.body && d < b.reach)) {
      strongest = near;
      hazard.body = b;
      hazard.dist = d;
    }

    if (b.kind === 'blackhole') {
      const a = pull(pos, vel, b.position, b.mu, dt, 2);
      // Frame dragging: space itself swirls round the hole, faster near it.
      tangent.crossVectors(UP, to).normalize();
      vel.addScaledVector(tangent, a * 0.18 * dt);
      tidal = Math.max(tidal, near * near);
      if (a > BOOST_ACCEL) hazard.trapped = true;
      if (d < b.fatal) result = { kind: 'blackhole', cause: `Crossed the event horizon of ${b.name}` };
    } else if (b.kind === 'pulsar') {
      pull(pos, vel, b.position, b.mu, dt, 3);
      // Radiation: inside either beam (they point both ways along the axis), within its length.
      to.subVectors(pos, b.position);
      const along = Math.abs(to.dot(deepState.beamAxis)) / Math.max(d, 1e-3);
      const angle = Math.acos(Math.min(1, along));
      const inRange = d < BEAM_LENGTH;
      const strength = inRange ? Math.pow(1 - d / BEAM_LENGTH, 1.3) : 0;
      // Ticks: one each time a beam sweeps past our direction, louder when close.
      // (the moment the angle stops shrinking and starts growing again).
      if (angle < lastBeamAngle) beamClosing = true;
      else if (beamClosing) {
        beamClosing = false;
        if (inRange && lastBeamAngle < 0.5 && d < b.reach * 1.6) audio.pulsarTick(0.25 + strength);
      }
      lastBeamAngle = angle;
      if (inRange && angle < BEAM_CONE) {
        hazard.dose += strength * 4 * dt;
        hazard.beamFlash = 1;
        radiation = Math.max(radiation, 0.5 + strength * 0.5);
        if (!motion.reduced) shipState.shake = Math.max(shipState.shake, 0.4 * strength);
      }
      // A steady glow of radiation close to the star itself.
      const glow = THREE.MathUtils.clamp((60 - d) / 50, 0, 1);
      hazard.dose += glow * 0.35 * dt;
      radiation = Math.max(radiation, glow * 0.6);
      if (hazard.dose >= 1) result = { kind: 'pulsar', cause: `Fried by the beams of ${b.name}` };
      if (d < b.fatal) result = { kind: 'pulsar', cause: `Crushed on the surface of ${b.name}` };
    } else if (b.kind === 'binary') {
      deepState.stars.forEach((star, i) => {
        const r = deepState.starRadius[i];
        const ds = pos.distanceTo(star);
        pull(pos, vel, star, b.mu * (i === 0 ? 0.6 : 0.4), dt, r);
        const h = THREE.MathUtils.clamp((r + 55 - ds) / 55, 0, 1);
        heat = Math.max(heat, h);
        if (ds < r * 1.15) result = { kind: 'binary', cause: `Flew into one of the ${b.name}` };
      });
    } else if (b.kind === 'wormhole') {
      pull(pos, vel, b.position, b.mu, dt, 3);
      worm = Math.max(worm, near);
      if (d < b.fatal) result = 'wormhole';
    }
  }

  // Dose and heat fade away once you are clear.
  if (radiation === 0) hazard.dose = Math.max(0, hazard.dose - dt * 0.08);
  hazard.temp = THREE.MathUtils.clamp(hazard.temp + (heat > 0.15 ? heat * heat * 0.45 : -0.12) * dt, 0, 1);
  if (hazard.temp >= 1 && !result) result = { kind: 'binary', cause: 'The hull melted in the heat of the Twin Suns' };
  hazard.beamFlash = Math.max(0, hazard.beamFlash - dt * 4);

  // Ease the screen effects so they never flicker.
  const k = 1 - Math.exp(-6 * dt);
  hazard.tidal += (tidal - hazard.tidal) * k;
  hazard.radiation += (Math.max(radiation, hazard.dose * 0.6) - hazard.radiation) * k;
  hazard.heat += (Math.max(heat, hazard.temp) - hazard.heat) * k;
  hazard.worm += (worm - hazard.worm) * k;
  if (hazard.tidal > 0.02 && !motion.reduced) shipState.shake = Math.max(shipState.shake, hazard.tidal * 0.35);
  audio.setHazard(hazard.tidal, hazard.radiation, hazard.heat, hazard.worm);
  return result;
}

if (import.meta.env.DEV && typeof window !== 'undefined') Object.assign(window, { __hazard: hazard, __deep: deepState });
