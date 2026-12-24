import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { comet as C } from '@/data/portfolio';
import { useAppStore } from '@/store/useAppStore';
import { cometState } from '@/store/shipState';
import { useContent } from '@/store/useContent';
import { glowTexture } from './textures';
import { sharedRock, rockMaterial } from './rockGeometry';

/* ---------- Orbit ---------- */
const tmp = new THREE.Vector3();
const rotInc = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), C.inclination);
const rotArg = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), C.argPeriapsis);

/** Position on the comet's ellipse at time t (Kepler's equation, sun at the focus). */
export function cometPosition(t: number, out: THREE.Vector3): THREE.Vector3 {
  const n = (Math.PI * 2) / C.periodSeconds;
  const M = (C.phase + n * t) % (Math.PI * 2);
  let E = M;
  for (let i = 0; i < 6; i++) E = E - (E - C.e * Math.sin(E) - M) / (1 - C.e * Math.cos(E));
  const nu = 2 * Math.atan2(Math.sqrt(1 + C.e) * Math.sin(E / 2), Math.sqrt(1 - C.e) * Math.cos(E / 2));
  const r = C.a * (1 - C.e * Math.cos(E));
  out.set(r * Math.cos(nu), 0, r * Math.sin(nu));
  out.applyQuaternion(rotArg).applyQuaternion(rotInc);
  return out;
}

/** Polyline of the orbit for the mini-map, in XZ. */
export function cometOrbitPath(segments = 140): [number, number][] {
  const pts: [number, number][] = [];
  const n = (Math.PI * 2) / C.periodSeconds;
  for (let i = 0; i <= segments; i++) {
    // Sample evenly in eccentric anomaly so the far end is not starved of points.
    const E = (i / segments) * Math.PI * 2;
    const M = E - C.e * Math.sin(E);
    const t = (M - C.phase) / n;
    cometPosition(t, tmp);
    pts.push([tmp.x, tmp.z]);
  }
  return pts;
}

/* ---------- Tail particles ---------- */
const ION = new THREE.Color('#8fd3e8');
const DUST = new THREE.Color('#e8d6b3');

export function Comet() {
  const quality = useAppStore((s) => s.quality);
  const count = quality === 'high' ? 1600 : 800;
  const high = quality === 'high';
  const nucleusMat = useMemo(() => rockMaterial({ color: '#8a8780', scale: 2, strength: 1, emissive: '#6fb6d6', emissiveIntensity: 0.06 }), []);
  const nucleus = useRef<THREE.Mesh>(null);
  const glow = useRef<THREE.Sprite>(null);
  const points = useRef<THREE.Points>(null);
  const group = useRef<THREE.Group>(null);
  const tex = useMemo(() => glowTexture(), []);
  const emitAcc = useRef(0);
  const cursor = useRef(0);

  const buf = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const age = new Float32Array(count).fill(1e9);
    const life = new Float32Array(count).fill(1);
    const base = new Float32Array(count * 3);
    return { positions, colors, vel, age, life, base };
  }, [count]);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const t = state.clock.elapsedTime;
    const pos = cometPosition(t, cometState.position);
    cometState.mounted = true;
    const r = pos.length();
    // Brightest near the sun; nearly dormant at aphelion.
    const activity = THREE.MathUtils.clamp((55 / r) * (55 / r), 0.04, 1.6);
    cometState.activity = activity;

    if (group.current) group.current.position.copy(pos);
    if (nucleus.current) {
      nucleus.current.rotation.y += dt * 0.6;
      nucleus.current.rotation.x += dt * 0.25;
    }
    if (glow.current) {
      const s = 4 + activity * 6;
      glow.current.scale.set(s, s, 1);
      (glow.current.material as THREE.SpriteMaterial).opacity = 0.25 + Math.min(1, activity) * 0.55;
    }

    // Emit: tail streams away from the sun. Ion particles are fast and straight; dust is slow and lags.
    const antiSun = tmp.copy(pos).normalize();
    emitAcc.current += dt * (70 + activity * 260);
    const { positions, colors, vel, age, life, base } = buf;
    while (emitAcc.current >= 1) {
      emitAcc.current -= 1;
      const i = cursor.current;
      cursor.current = (cursor.current + 1) % count;
      const dust = Math.random() < 0.4;
      const speed = (dust ? 1.5 + Math.random() * 2.5 : 5 + Math.random() * 9) * (0.4 + activity);
      const spread = dust ? 0.7 : 0.2;
      positions[i * 3] = pos.x + (Math.random() - 0.5) * 1.2;
      positions[i * 3 + 1] = pos.y + (Math.random() - 0.5) * 1.2;
      positions[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 1.2;
      vel[i * 3] = antiSun.x * speed + (Math.random() - 0.5) * spread;
      vel[i * 3 + 1] = antiSun.y * speed + (Math.random() - 0.5) * spread;
      vel[i * 3 + 2] = antiSun.z * speed + (Math.random() - 0.5) * spread;
      age[i] = 0;
      life[i] = (dust ? 5 : 3) + Math.random() * 3;
      const c = dust ? DUST : ION;
      base[i * 3] = c.r;
      base[i * 3 + 1] = c.g;
      base[i * 3 + 2] = c.b;
    }
    // Integrate and fade.
    for (let i = 0; i < count; i++) {
      if (age[i] > life[i]) {
        colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = 0;
        continue;
      }
      age[i] += dt;
      positions[i * 3] += vel[i * 3] * dt;
      positions[i * 3 + 1] += vel[i * 3 + 1] * dt;
      positions[i * 3 + 2] += vel[i * 3 + 2] * dt;
      const k = age[i] / life[i];
      const fade = k < 0.1 ? k / 0.1 : 1 - (k - 0.1) / 0.9;
      const b = fade * (0.35 + Math.min(1, activity) * 0.65);
      colors[i * 3] = base[i * 3] * b;
      colors[i * 3 + 1] = base[i * 3 + 1] * b;
      colors[i * 3 + 2] = base[i * 3 + 2] * b;
    }
    const geo = points.current?.geometry;
    if (geo) {
      (geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }
  });

  return (
    <>
      <group ref={group}>
        <mesh ref={nucleus} scale={high ? 0.75 : 1}>
          {high ? (
            <primitive object={sharedRock({ detail: 4, seed: 21, lumpiness: 0.22, craters: 10, stretch: 1.6 })} attach="geometry" />
          ) : (
            <icosahedronGeometry args={[0.9, 1]} />
          )}
          {/* Real comet nuclei are dark as soot; the glow comes from the coma around them. */}
          {high ? (
            <primitive object={nucleusMat} attach="material" />
          ) : (
            <meshStandardMaterial color="#cfd8e6" emissive="#6fb6d6" emissiveIntensity={0.35} roughness={0.7} metalness={0.1} flatShading />
          )}
        </mesh>
        <sprite ref={glow} scale={[4, 4, 1]}>
          <spriteMaterial map={tex} color="#bfe9ff" transparent opacity={0.5} depthWrite={false} blending={THREE.AdditiveBlending} />
        </sprite>
        <pointLight color="#9fdcff" intensity={14} distance={16} decay={2} />
        <Html position={[0, 2.2, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
          <CometLabel />
        </Html>
      </group>
      <points ref={points} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[buf.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[buf.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial size={1.1} sizeAttenuation vertexColors transparent opacity={0.6} depthWrite={false} map={tex} blending={THREE.AdditiveBlending} />
      </points>
    </>
  );
}

function CometLabel() {
  const launched = useAppStore((s) => s.phase === 'flying' || s.phase === 'orbiting' || s.phase === 'docked');
  const caught = useAppStore((s) => s.cometCaught);
  const name = useContent((s) => s.site.cometName);
  return (
    <div
      style={{
        visibility: launched ? 'visible' : 'hidden',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        whiteSpace: 'nowrap',
        userSelect: 'none',
        opacity: 0.75,
        textShadow: '0 1px 2px rgba(0,0,0,0.9), 0 0 10px rgba(0,0,0,0.8)',
      }}
    >
      <span style={{ fontFamily: 'var(--display)', fontWeight: 600, textTransform: 'uppercase', fontSize: 15, letterSpacing: '0.08em', color: caught ? 'var(--accent)' : 'var(--accent-2)' }}>
        {name.toUpperCase()}
      </span>
      <span style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--ink-2)' }}>
        {caught ? 'caught' : 'comet'}
      </span>
    </div>
  );
}
