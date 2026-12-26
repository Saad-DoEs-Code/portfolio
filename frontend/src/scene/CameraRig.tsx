import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { hazard } from './deepPhysics';
import { shipState, input, photoCam } from '@/store/shipState';
import { useAppStore } from '@/store/useAppStore';
import { layoutState, motion } from '@/store/layoutState';
import { combat } from '@/store/arenaState';

const FWD = new THREE.Vector3(0, 0, -1);
const offsetTarget = new THREE.Vector3();
const worldOffset = new THREE.Vector3();
const desired = new THREE.Vector3();
const lookAt = new THREE.Vector3();

/**
 * Chase camera. Everything it does is continuous: the chase offset, look-ahead distance, field of
 * view and screen framing all blend toward their targets, so changing mode (departing, orbiting,
 * docking, warping) never jolts the picture.
 */
export function CameraRig() {
  const smoothLook = useRef(new THREE.Vector3(0, 0, -10));
  const offset = useRef(new THREE.Vector3(0, 2.1, 8));
  const lookAhead = useRef(14);
  const frame = useRef({ x: 0, y: 0, vx: 0, vy: 0 });
  const first = useRef(true);
  const wasPhoto = useRef(false);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const t = state.clock.elapsedTime;
    const cam = state.camera as THREE.PerspectiveCamera;
    const s = useAppStore.getState();
    const pos = shipState.position;
    const q = shipState.quaternion;
    const docked = s.phase === 'docked';
    const orbiting = s.phase === 'orbiting';

    if (s.photoMode) {
      // Free camera orbiting the parked ship. Start from wherever the chase camera was.
      if (!wasPhoto.current) {
        wasPhoto.current = true;
        const rel = desired.subVectors(cam.position, pos);
        photoCam.distance = THREE.MathUtils.clamp(rel.length(), 2, 40);
        photoCam.yaw = Math.atan2(rel.x, rel.z);
        photoCam.pitch = Math.asin(THREE.MathUtils.clamp(rel.y / (rel.length() || 1), -0.95, 0.95));
        input.lookDX = input.lookDY = 0;
        if (cam.view) cam.clearViewOffset();
      }
      photoCam.yaw -= input.lookDX * 1.6;
      photoCam.pitch = THREE.MathUtils.clamp(photoCam.pitch + input.lookDY * 1.6, -1.3, 1.3);
      input.lookDX = input.lookDY = 0;
      const d = photoCam.distance;
      desired.set(
        pos.x + Math.sin(photoCam.yaw) * Math.cos(photoCam.pitch) * d,
        pos.y + Math.sin(photoCam.pitch) * d,
        pos.z + Math.cos(photoCam.yaw) * Math.cos(photoCam.pitch) * d,
      );
      cam.position.lerp(desired, 1 - Math.exp(-10 * dt));
      cam.lookAt(pos);
      cam.fov += (50 - cam.fov) * Math.min(1, dt * 4);
      cam.updateProjectionMatrix();
      return;
    }
    if (wasPhoto.current) {
      // Hand back to the chase camera from where the photo camera was, without a cut.
      wasPhoto.current = false;
      smoothLook.current.copy(pos);
    }

    // Where the camera wants to sit, in ship space, for the current mode.
    const warp = shipState.warping ? Math.sin(Math.min(1, shipState.warpT) * Math.PI) : 0;
    // Portrait screens see little sideways: step back so the world fits beside the ship.
    const narrow = Math.min(1.45, Math.max(1, Math.sqrt(state.size.height / Math.max(1, state.size.width))));
    // Ship destroyed in the arena: pull back and look down on the field.
    if (combat.active && combat.shipDown) offsetTarget.set(0, 9, 26);
    else if (docked) offsetTarget.set(0, 2.6, 11.5).multiplyScalar(narrow);
    else if (orbiting) offsetTarget.set(0, 3.4, 14).multiplyScalar(narrow);
    // In flight the camera keeps the same distance from the ship in ship lengths, so a smaller ship
    // means a closer camera and worlds that loom larger.
    else if (shipState.warping) offsetTarget.set(0, 2.2, 8.5 + warp * 4).multiplyScalar(shipState.scale);
    else
      offsetTarget
        .set(0, 2.1 + shipState.throttle * 0.4, 7.8 + Math.min(shipState.speed, 60) * 0.045 + shipState.warpCharge * 1.5)
        .multiplyScalar(shipState.scale);
    const blend = first.current ? 1 : 1 - Math.exp(-2.5 * dt);
    offset.current.lerp(offsetTarget, blend);
    lookAhead.current += ((docked || orbiting ? 6 : 14 * shipState.scale) - lookAhead.current) * blend;

    worldOffset.copy(offset.current).applyQuaternion(q);
    desired.copy(pos).add(worldOffset);

    // Impact shake as smooth noise (no per-frame randomness), and none at all for reduced-motion users.
    if (shipState.shake > 0.001) {
      if (!motion.reduced) {
        const k = shipState.shake * 0.45;
        desired.x += (Math.sin(t * 31.7) + Math.sin(t * 19.3 + 1.7) * 0.6) * k;
        desired.y += (Math.sin(t * 27.1 + 0.4) + Math.sin(t * 13.9 + 2.3) * 0.6) * k;
      }
      shipState.shake *= Math.exp(-6 * dt);
    }

    const follow = first.current ? 1 : 1 - Math.exp(-(docked || orbiting ? 2.2 : 5) * dt);
    cam.position.lerp(desired, follow);

    lookAt.copy(FWD).applyQuaternion(q).multiplyScalar(lookAhead.current).add(pos);
    smoothLook.current.lerp(lookAt, first.current ? 1 : 1 - Math.exp(-6 * dt));
    cam.lookAt(smoothLook.current);

    // Frame the view in the space the datapad leaves free: shift the projection by half the
    // covered size, so the world sits centred beside a side panel or above a bottom sheet.
    const fx = (layoutState.coverRight - layoutState.coverLeft) / 2;
    const fy = layoutState.coverBottom / 2;
    // A critically damped spring: the reframe eases in from rest and settles without overshoot,
    // so even a slow frame while the panel renders cannot make the picture jump.
    const f = frame.current;
    if (first.current) {
      f.x = fx;
      f.y = fy;
    } else {
      const STIFF = 14, DAMP = 2 * Math.sqrt(STIFF);
      const h = Math.min(dt, 1 / 30);
      f.vx += (STIFF * (fx - f.x) - DAMP * f.vx) * h;
      f.vy += (STIFF * (fy - f.y) - DAMP * f.vy) * h;
      f.x += f.vx * h;
      f.y += f.vy * h;
    }
    const { width, height } = state.size;
    if (Math.abs(frame.current.x) > 0.5 || Math.abs(frame.current.y) > 0.5) {
      cam.setViewOffset(width, height, frame.current.x, frame.current.y, width, height);
    } else if (cam.view) {
      cam.clearViewOffset();
    }

    // Near the black hole space itself stretches: the view widens as tides grow, and far more while falling in.
    const falling = hazard.dying?.kind === 'blackhole' ? Math.min(1, (state.clock.elapsedTime - hazard.dying.at) / 3.4) : 0;
    const tides = motion.reduced ? 0 : hazard.tidal * 14 + falling * 60;
    const targetFov =
      (docked ? 55 : orbiting ? 58 : shipState.warping ? 62 + warp * (motion.reduced ? 10 : 38) : 60 + Math.min(shipState.speed, 55) * 0.2 + shipState.warpCharge * 6) + tides;
    cam.fov += (targetFov - cam.fov) * Math.min(1, dt * (shipState.warping ? 8 : 3));
    cam.updateProjectionMatrix();
    first.current = false;
  });
  return null;
}
