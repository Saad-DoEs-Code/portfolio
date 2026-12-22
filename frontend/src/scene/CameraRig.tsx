import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { shipState } from '@/store/shipState';
import { useAppStore } from '@/store/useAppStore';

const FWD = new THREE.Vector3(0, 0, -1);
const RIGHT = new THREE.Vector3(1, 0, 0);
const offset = new THREE.Vector3();
const desired = new THREE.Vector3();
const lookAt = new THREE.Vector3();
const side = new THREE.Vector3();

export function CameraRig() {
  const smoothLook = useRef(new THREE.Vector3(0, 0, -10));
  const first = useRef(true);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const cam = state.camera as THREE.PerspectiveCamera;
    const s = useAppStore.getState();
    const pos = shipState.position;
    const q = shipState.quaternion;
    const docked = s.phase === 'docked';
    const orbiting = s.phase === 'orbiting';
    const panelOpen = docked && !s.isTouch && window.innerWidth > 760;

    // Chase offset in ship space. Orbiting pulls back for a wider, cinematic pass;
    // when the datapad is open the view shifts so the world stays visible beside it.
    const warp = shipState.warping ? Math.sin(Math.min(1, shipState.warpT) * Math.PI) : 0;
    if (docked) offset.set(panelOpen ? -3.2 : 0, 2.6, 11.5);
    else if (orbiting) offset.set(0, 3.4, 14);
    else if (shipState.warping) offset.set(0, 2.2, 8.5 + warp * 4);
    else offset.set(0, 2.1 + shipState.throttle * 0.4, 7.8 + Math.min(shipState.speed, 60) * 0.045 + shipState.warpCharge * 1.5);
    offset.applyQuaternion(q);
    desired.copy(pos).add(offset);

    // Impact shake.
    if (shipState.shake > 0.001) {
      const k = shipState.shake;
      desired.x += (Math.random() - 0.5) * k * 0.9;
      desired.y += (Math.random() - 0.5) * k * 0.9;
      desired.z += (Math.random() - 0.5) * k * 0.9;
      shipState.shake *= Math.exp(-6 * dt);
    }

    const k = first.current ? 1 : 1 - Math.exp(-(docked || orbiting ? 2.2 : 5) * dt);
    cam.position.lerp(desired, k);

    lookAt.copy(FWD).applyQuaternion(q).multiplyScalar(docked || orbiting ? 6 : 14).add(pos);
    if (panelOpen) lookAt.add(side.copy(RIGHT).applyQuaternion(q).multiplyScalar(2.5));
    smoothLook.current.lerp(lookAt, first.current ? 1 : 1 - Math.exp(-6 * dt));
    cam.lookAt(smoothLook.current);

    const targetFov = docked ? 55 : orbiting ? 58 : shipState.warping ? 62 + warp * 38 : 60 + Math.min(shipState.speed, 55) * 0.2 + shipState.warpCharge * 6;
    cam.fov += (targetFov - cam.fov) * Math.min(1, dt * (shipState.warping ? 8 : 3));
    cam.updateProjectionMatrix();
    first.current = false;
  });
  return null;
}
