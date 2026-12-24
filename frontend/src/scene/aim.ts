import * as THREE from 'three';
import { combat } from '@/store/arenaState';
import { mouse, mouseSteering } from '@/store/mouseFlight';
import { shipState } from '@/store/shipState';
import { duel, live } from '@/net/live';
import { rockNearLine } from './Asteroids';

const FWD = new THREE.Vector3(0, 0, -1);
/** How far guns can swing toward the mouse reticle, either side of the nose (radians, ~9°). */
export const GIMBAL = 0.16;
/** Distance ahead of the ship that the reticle aims at when nothing is under it. */
export const AIM_RANGE = 60;
/** Aim assist: a target this close to the aim line (radians, ~2.5°) pulls the shot onto it. */
const ASSIST = 0.045;
const SHOT_SPEED = 120;

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const fwd = new THREE.Vector3();
const point = new THREE.Vector3();
const axis = new THREE.Vector3();
const target = new THREE.Vector3();
const lead = new THREE.Vector3();

/** Keeps `dir` within `cone` radians of `around` (both unit vectors). */
function clampCone(dir: THREE.Vector3, around: THREE.Vector3, cone: number) {
  const angle = dir.angleTo(around);
  if (angle <= cone) return dir;
  axis.crossVectors(around, dir);
  if (axis.lengthSq() < 1e-10) return dir.copy(around);
  axis.normalize();
  return dir.copy(around).applyAxisAngle(axis, cone);
}

/** Where the mouse reticle points in the world, AIM_RANGE beyond the ship. */
export function reticlePoint(camera: THREE.Camera, out: THREE.Vector3) {
  ndc.set(mouse.ndcX, mouse.ndcY);
  ray.setFromCamera(ndc, camera);
  const reach = camera.position.distanceTo(shipState.position) + AIM_RANGE;
  return out.copy(ray.ray.origin).addScaledVector(ray.ray.direction, reach);
}

/**
 * Direction for a shot from `muzzle`: the nose, swung toward the mouse reticle in mouse flight,
 * then pulled onto a duel foe or rock that is almost lined up (leading a moving foe).
 * The arena does its own assist, so there only the gimbal applies.
 */
export function shotDirection(muzzle: THREE.Vector3, quat: THREE.Quaternion, camera: THREE.Camera, out: THREE.Vector3) {
  fwd.copy(FWD).applyQuaternion(quat);
  out.copy(fwd);
  if (mouseSteering()) {
    out.subVectors(reticlePoint(camera, point), muzzle).normalize();
    clampCone(out, fwd, GIMBAL);
  }
  if (combat.active) return out;

  let found = false;
  if (duel.active && duel.foeId) {
    const foe = live.pilots.get(duel.foeId);
    if (foe?.visible && !foe.down) {
      const d = foe.pos.distanceTo(muzzle);
      const v = foe.samples[foe.samples.length - 1]?.v;
      target.copy(foe.pos);
      if (v) target.addScaledVector(v, d / SHOT_SPEED);
      lead.subVectors(target, muzzle);
      // Lock on the edge of the ship, not just its centre.
      found = d < 160 && lead.angleTo(out) - Math.atan(1 / d) < ASSIST;
    }
  } else if (rockNearLine(muzzle, out, ASSIST, 110, target)) {
    lead.subVectors(target, muzzle);
    found = true;
  }
  if (found) out.copy(lead.normalize());
  return out;
}
