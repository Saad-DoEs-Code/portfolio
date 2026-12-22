import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import type { World } from '@/data/portfolio';
import { worldPositions } from '@/store/shipState';

/** Shared orbit math so the ship can predict where a world is right now. */
export function orbitPosition(world: World, t: number, out: THREE.Vector3): THREE.Vector3 {
  const a = world.startAngle + t * world.orbitSpeed;
  return out.set(Math.cos(a) * world.orbitRadius, Math.sin(a * 2.0) * world.orbitRadius * 0.03, Math.sin(a) * world.orbitRadius);
}

export function useOrbit(world: World, ref: React.RefObject<THREE.Group>) {
  const pos = useMemo(() => {
    const v = orbitPosition(world, 0, new THREE.Vector3());
    worldPositions.set(world.id, v);
    return v;
  }, [world]);
  useFrame((state) => {
    orbitPosition(world, state.clock.elapsedTime, pos);
    ref.current?.position.copy(pos);
  });
}
