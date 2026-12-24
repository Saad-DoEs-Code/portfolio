import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { World } from '@/data/portfolio';
import { useAppStore } from '@/store/useAppStore';
import { audio } from '@/audio/AudioEngine';
import { planetVertex, planetFragment, atmosphereVertex, atmosphereFragment, ringsFragment } from './shaders/planet';
import { useOrbit } from './useOrbit';
import { WorldLabel } from './WorldLabel';

const KIND_INDEX: Record<World['kind'], number> = { terra: 0, gas: 1, lava: 2, ice: 3, station: 0 };

export function useWorldInteraction(world: World) {
  const setHovered = useAppStore((s) => s.setHovered);
  const setTarget = useAppStore((s) => s.setTarget);
  const onPointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHovered(world.id);
    document.body.style.cursor = 'pointer';
  };
  const onPointerOut = () => {
    setHovered(null);
    document.body.style.cursor = '';
  };
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 6) return; // it was a drag, not a click
    const s = useAppStore.getState();
    if (s.phase === 'loading' || s.phase === 'ready') return;
    if (s.docked === world.id) {
      // Tapping the world you're circling opens its datapad without waiting for the orbit pass.
      if (s.phase === 'orbiting') s.setPhase('docked');
      return;
    }
    audio.playBlip();
    setTarget(world.id);
  };
  return { onPointerOver, onPointerOut, onClick };
}

function Moon({ distance, size, speed, offset }: { distance: number; size: number; speed: number; offset: number }) {
  const pivot = useRef<THREE.Group>(null);
  useFrame((state) => {
    if (pivot.current) pivot.current.rotation.y = offset + state.clock.elapsedTime * speed;
  });
  return (
    <group ref={pivot} rotation={[0.2, 0, 0.1]}>
      <mesh position={[distance, 0, 0]}>
        <sphereGeometry args={[size, 20, 20]} />
        <meshStandardMaterial color="#9a9ab0" roughness={0.9} metalness={0.05} />
      </mesh>
    </group>
  );
}

export function Planet({ world }: { world: World }) {
  const group = useRef<THREE.Group>(null);
  const mesh = useRef<THREE.Mesh>(null);
  const quality = useAppStore((s) => s.quality);
  const hovered = useAppStore((s) => s.hovered === world.id);
  const targeted = useAppStore((s) => s.target === world.id);
  const docked = useAppStore((s) => s.docked === world.id);
  const interaction = useWorldInteraction(world);
  useOrbit(world, group);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: planetVertex,
        fragmentShader: planetFragment,
        uniforms: {
          uColorA: { value: new THREE.Color(world.colors.a) },
          uColorB: { value: new THREE.Color(world.colors.b) },
          uColorC: { value: new THREE.Color(world.colors.c) },
          uAtmo: { value: new THREE.Color(world.colors.atmosphere) },
          uTime: { value: 0 },
          uSeed: { value: world.seed },
          uKind: { value: KIND_INDEX[world.kind] },
          uOctaves: { value: 5 },
          uHover: { value: 0 },
          uRingInner: { value: world.rings?.inner ?? 0 },
          uRingOuter: { value: world.rings?.outer ?? 0 },
        },
      }),
    [world],
  );

  const atmosphere = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: atmosphereVertex,
        fragmentShader: atmosphereFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.FrontSide,
        uniforms: {
          uColor: { value: new THREE.Color(world.colors.atmosphere) },
          uPower: { value: world.kind === 'gas' ? 3.2 : 4.0 },
          uIntensity: { value: world.kind === 'gas' ? 1.25 : 1.3 },
        },
      }),
    [world],
  );

  const rings = useMemo(
    () =>
      world.rings
        ? new THREE.ShaderMaterial({
            vertexShader: planetVertex,
            fragmentShader: ringsFragment,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            uniforms: {
              uInner: { value: world.rings.inner },
              uOuter: { value: world.rings.outer },
              uColor: { value: new THREE.Color(world.rings.color) },
              uSeed: { value: world.seed },
              uPlanetRadius: { value: world.radius },
            },
          })
        : null,
    [world],
  );

  useEffect(() => {
    material.uniforms.uOctaves.value = quality === 'high' ? 5 : 3;
  }, [quality, material]);

  useFrame((state, dt) => {
    material.uniforms.uTime.value = state.clock.elapsedTime;
    const want = hovered || targeted ? 1 : 0;
    const u = material.uniforms.uHover;
    u.value += (want - u.value) * Math.min(1, dt * 6);
    if (mesh.current) mesh.current.rotation.y += world.spin * dt;
  });

  const moons = useMemo(() => {
    const n = world.moons ?? 0;
    return Array.from({ length: n }, (_, i) => ({
      distance: world.radius * (1.9 + i * 0.7) + (world.rings ? world.rings.outer - world.radius : 0),
      size: world.radius * (0.14 + i * 0.05),
      speed: 0.35 - i * 0.1,
      offset: i * 2.1 + world.seed,
    }));
  }, [world]);

  return (
    <group ref={group}>
      <group rotation={[world.tilt, 0, 0]}>
        <mesh ref={mesh} material={material} {...interaction}>
          <sphereGeometry args={[world.radius, 64, 64]} />
        </mesh>
        <mesh material={atmosphere} scale={1.16}>
          <sphereGeometry args={[world.radius, 48, 48]} />
        </mesh>
        {rings && world.rings && (
          <mesh material={rings} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[world.rings.inner, world.rings.outer, 160, 1]} />
          </mesh>
        )}
      </group>
      {moons.map((m, i) => (
        <Moon key={i} {...m} />
      ))}
      <Html position={[0, world.radius * 1.35 + 0.8, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <WorldLabel world={world} hovered={hovered} targeted={targeted} docked={docked} />
      </Html>
    </group>
  );
}
