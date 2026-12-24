import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { World } from '@/data/portfolio';
import { useAppStore } from '@/store/useAppStore';
import { audio } from '@/audio/AudioEngine';
import { planetVertex, planetFragment, atmosphereVertex, atmosphereFragment, ringsFragment } from './shaders/planet';
import { useOrbit } from './useOrbit';
import { sharedRock, rockMaterial } from './rockGeometry';
import { mouseSteering } from '@/store/mouseFlight';
import { WorldLabel } from './WorldLabel';

const KIND_INDEX: Record<World['kind'], number> = { terra: 0, gas: 1, lava: 2, ice: 3, station: 0 };

export function useWorldInteraction(world: World) {
  const setHovered = useAppStore((s) => s.setHovered);
  const setTarget = useAppStore((s) => s.setTarget);
  // In mouse flight a click is a shot, so worlds are picked from the list (or by flying in) instead.
  const onPointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (mouseSteering()) return;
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
    if (mouseSteering()) return;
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

const lodTmp = new THREE.Vector3();

function Moon({ distance, size, speed, offset }: { distance: number; size: number; speed: number; offset: number }) {
  const pivot = useRef<THREE.Group>(null);
  const high = useAppStore((s) => s.quality === 'high');
  // A cratered, almost round moon on high quality; the plain ball on low.
  const geo = useMemo(
    () => (high ? sharedRock({ detail: 4, seed: Math.round(offset * 10), lumpiness: 0.035, craters: 40 }) : null),
    [high, offset],
  );
  const moonMat = useMemo(() => rockMaterial({ color: '#b4b2bc', scale: 3, strength: 0.6 }), []);
  useEffect(() => () => moonMat.dispose(), [moonMat]);
  useFrame((state) => {
    if (pivot.current) pivot.current.rotation.y = offset + state.clock.elapsedTime * speed;
  });
  return (
    <group ref={pivot} rotation={[0.2, 0, 0.1]}>
      <mesh position={[distance, 0, 0]} scale={size}>
        {geo ? <primitive object={geo} attach="geometry" /> : <sphereGeometry args={[1, 20, 20]} />}
        {high ? <primitive object={moonMat} attach="material" /> : <meshStandardMaterial color="#a8a6b4" roughness={0.95} metalness={0.02} />}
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
          uRelief: { value: 0 },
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
    material.uniforms.uRelief.value = quality === 'high' ? world.radius * 0.02 : 0;
  }, [quality, material, world.radius]);

  useFrame((state, dt) => {
    material.uniforms.uTime.value = state.clock.elapsedTime;
    const want = hovered || targeted ? 1 : 0;
    const u = material.uniforms.uHover;
    u.value += (want - u.value) * Math.min(1, dt * 6);
    if (mesh.current) {
      mesh.current.rotation.y += world.spin * dt;
      if (quality === 'high') {
        const near = state.camera.position.distanceTo(mesh.current.getWorldPosition(lodTmp)) < world.radius * 7;
        mesh.current.geometry = near ? spheres.fine : spheres.mid;
      }
    }
  });

  // Sphere detail: a smooth silhouette up close on high quality, cheaper meshes at range (many tiny
  // triangles on a distant world waste a lot of fragment work), and a plain low-poly ball on low.
  const spheres = useMemo(
    () => ({
      fine: new THREE.SphereGeometry(world.radius, 128, 96),
      mid: new THREE.SphereGeometry(world.radius, 64, 48),
      low: new THREE.SphereGeometry(world.radius, 32, 24),
    }),
    [world.radius],
  );
  useEffect(() => () => Object.values(spheres).forEach((g) => g.dispose()), [spheres]);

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
        <mesh ref={mesh} material={material} geometry={quality === 'high' ? spheres.mid : spheres.low} {...interaction} />
        <mesh material={atmosphere} scale={1.16} geometry={quality === 'high' ? spheres.mid : spheres.low} />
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
