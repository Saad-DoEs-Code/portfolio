import { useMemo, type Ref } from 'react';
import * as THREE from 'three';
import type { Paint } from '@/store/progress';
import { useAppStore } from '@/store/useAppStore';
import { glowTexture, hullPlatesTexture } from './textures';

export interface ShipModelProps {
  paint: Paint;
  bodyRef?: Ref<THREE.Group>;
  engineRef?: Ref<THREE.Mesh>;
  exhaustRef?: Ref<THREE.Mesh>;
  lightRef?: Ref<THREE.PointLight>;
  /** Only the visitor's own ship carries a real light. More lights would recompile every material. */
  withLight?: boolean;
  /** See-through, for recorded echo flights. */
  ghost?: boolean;
}

/*
 * The ship, shared by the visitor's own ship, other pilots and echoes. Nose at -z.
 * Low quality is the faceted low-poly ship. High quality keeps the same silhouette but builds it
 * properly: a lathed fuselage, swept bevelled wings, a nozzle bell, plated metal that reflects the
 * sky, and small details (wingtip pods, thruster blocks, an antenna).
 */

// Fuselage profiles, nose to tail: [radius, z].
const NOSE: [number, number][] = [
  [0.0, -1.3],
  [0.07, -1.22],
  [0.16, -1.02],
  [0.25, -0.74],
  [0.31, -0.45],
  [0.34, -0.2],
];
const BODY: [number, number][] = [
  [0.34, -0.2],
  [0.345, 0.2],
  [0.33, 0.8],
  [0.3, 1.18],
  [0.27, 1.3],
];
const BELL: [number, number][] = [
  [0.2, 1.28],
  [0.22, 1.38],
  [0.27, 1.5],
  [0.3, 1.58],
];

/** A lathe along z. LatheGeometry spins around y with the profile rising, so map z to -y, reverse, and turn it onto z. */
function lathe(profile: [number, number][], segments: number) {
  const pts = profile.map(([r, z]) => new THREE.Vector2(r, -z)).reverse();
  const g = new THREE.LatheGeometry(pts, segments);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** Right wing: a swept, bevelled planform lying flat, root at x 0.25, tip at x 1.38. */
function wingGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0.25, -0.1);
  s.lineTo(1.38, 0.32);
  s.lineTo(1.38, 0.66);
  s.lineTo(0.25, 0.78);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.035, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.018, bevelSegments: 2, steps: 1 });
  g.rotateX(Math.PI / 2); // shape y -> z, thickness -> down
  return g;
}

/** Tail fin: shape x runs aft, y up; thickness centred on x = 0. */
function finGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0.35, 0);
  s.lineTo(1.18, 0);
  s.lineTo(1.2, 0.5);
  s.lineTo(0.95, 0.52);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, steps: 1 });
  g.rotateY(-Math.PI / 2);
  g.translate(0.015, 0, 0);
  return g;
}

let shared: ReturnType<typeof buildGeometry> | null = null;
function buildGeometry() {
  return {
    nose: lathe(NOSE, 40),
    body: lathe(BODY, 40),
    bell: lathe(BELL, 32),
    wing: wingGeometry(),
    fin: finGeometry(),
  };
}
/** Built once and shared by every ship on screen. */
function highGeometry() {
  return (shared ??= buildGeometry());
}

function HighShip({ paint, engineRef, exhaustRef, ghost }: ShipModelProps) {
  const geo = highGeometry();
  const plates = useMemo(() => {
    const t = hullPlatesTexture().clone();
    t.repeat.set(2, 1);
    t.needsUpdate = true;
    return t;
  }, []);
  const see = ghost ? { transparent: true, opacity: 0.3, depthWrite: false } : {};
  const metal = (color: string, rough = 0.38) => (
    <meshStandardMaterial color={color} metalness={0.8} roughness={rough} roughnessMap={plates} bumpMap={plates} bumpScale={0.5} {...see} />
  );
  return (
    <>
      <mesh geometry={geo.nose}>{metal('#d4d0e8', 0.32)}</mesh>
      <mesh geometry={geo.body}>{metal(paint.hull)}</mesh>
      {/* canopy: dark polished glass that mirrors the sky, in a metal frame */}
      <mesh position={[0, 0.2, -0.3]} scale={[0.52, 0.36, 1.0]}>
        <sphereGeometry args={[0.4, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#0b2b3a" emissive="#0e4f5e" emissiveIntensity={0.35} metalness={0.9} roughness={0.06} transparent opacity={ghost ? 0.3 : 0.95} depthWrite={!ghost} />
      </mesh>
      <mesh position={[0, 0.2, -0.3]} rotation={[Math.PI / 2, 0, 0]} scale={[0.52, 1.0, 1]}>
        <torusGeometry args={[0.4, 0.025, 8, 40]} />
        <meshStandardMaterial color="#2c2f45" metalness={0.8} roughness={0.4} {...see} />
      </mesh>
      {[-1, 1].map((sgn) => (
        <group key={sgn} scale={[sgn, 1, 1]}>
          <mesh geometry={geo.wing} position={[0, -0.02, 0]} rotation={[0, 0, -0.1]}>
            {metal(paint.wing, 0.42)}
          </mesh>
          {/* wingtip pod with a navigation light */}
          <mesh position={[1.38, -0.15, 0.45]} rotation={[Math.PI / 2, 0, 0]}>
            <capsuleGeometry args={[0.045, 0.42, 4, 12]} />
            {metal('#c9c4e6', 0.3)}
          </mesh>
          <mesh position={[1.38, -0.15, 0.17]}>
            <sphereGeometry args={[0.035, 10, 10]} />
            <meshBasicMaterial color={sgn < 0 ? '#ff4d6d' : '#4ff26b'} toneMapped={false} {...see} />
          </mesh>
          {/* thruster block and a flush intake */}
          <mesh position={[0.34, 0.08, 0.95]}>
            <boxGeometry args={[0.12, 0.1, 0.32]} />
            {metal('#3a3d55', 0.5)}
          </mesh>
          <mesh position={[0.28, -0.14, 0.2]} rotation={[0, 0, 0.5]}>
            <boxGeometry args={[0.1, 0.06, 0.4]} />
            <meshStandardMaterial color="#1c1e2c" metalness={0.5} roughness={0.7} {...see} />
          </mesh>
        </group>
      ))}
      <mesh geometry={geo.fin} position={[0, 0.25, 0]}>
        {metal(paint.wing, 0.42)}
      </mesh>
      {/* antenna */}
      <mesh position={[0, 0.38, 0.2]} rotation={[-0.5, 0, 0]}>
        <cylinderGeometry args={[0.006, 0.01, 0.32, 6]} />
        <meshStandardMaterial color="#d0d0d8" metalness={0.9} roughness={0.3} {...see} />
      </mesh>
      {/* nozzle bell, heat-tinted inside */}
      <mesh geometry={geo.bell}>
        <meshStandardMaterial color="#4a4038" metalness={0.9} roughness={0.45} side={THREE.DoubleSide} emissive="#5a2a10" emissiveIntensity={0.35} {...see} />
      </mesh>
      <mesh ref={engineRef} position={[0, 0, 1.42]}>
        <sphereGeometry args={[0.18, 20, 16]} />
        <meshBasicMaterial color={paint.glow} toneMapped={false} {...see} />
      </mesh>
      <mesh ref={exhaustRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 2.3]}>
        <coneGeometry args={[0.22, 1.6, 24, 1, true]} />
        <meshBasicMaterial color={paint.glow} transparent opacity={0.5} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
    </>
  );
}

function LowShip({ paint, engineRef, exhaustRef, ghost }: ShipModelProps) {
  const see = ghost ? { transparent: true, opacity: 0.3, depthWrite: false } : {};
  return (
    <>
      {/* fuselage */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -0.5]}>
        <coneGeometry args={[0.34, 1.5, 8]} />
        <meshStandardMaterial color="#c9c4e6" metalness={0.75} roughness={0.3} flatShading {...see} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.75]}>
        <cylinderGeometry args={[0.34, 0.26, 1.1, 8]} />
        <meshStandardMaterial color={paint.hull} metalness={0.8} roughness={0.35} flatShading {...see} />
      </mesh>
      {/* cockpit */}
      <mesh position={[0, 0.2, -0.25]} scale={[0.55, 0.38, 0.9]}>
        <icosahedronGeometry args={[0.4, 1]} />
        <meshStandardMaterial color="#4ff2ff" emissive="#1b6f80" emissiveIntensity={0.7} metalness={0.4} roughness={0.12} flatShading transparent opacity={ghost ? 0.3 : 0.9} depthWrite={!ghost} />
      </mesh>
      {/* wings */}
      {[-1, 1].map((sgn) => (
        <group key={sgn}>
          <mesh position={[sgn * 0.78, -0.04, 0.35]} rotation={[0, 0, sgn * -0.12]}>
            <boxGeometry args={[1.25, 0.06, 0.75]} />
            <meshStandardMaterial color={paint.wing} metalness={0.7} roughness={0.35} flatShading {...see} />
          </mesh>
          <mesh position={[sgn * 1.38, 0.02, 0.35]}>
            <boxGeometry args={[0.08, 0.28, 0.6]} />
            <meshStandardMaterial color="#c9c4e6" metalness={0.75} roughness={0.3} flatShading {...see} />
          </mesh>
          <mesh position={[sgn * 1.4, 0.18, 0.1]}>
            <octahedronGeometry args={[0.05, 0]} />
            <meshBasicMaterial color={sgn < 0 ? '#ff4d6d' : '#4ff26b'} toneMapped={false} {...see} />
          </mesh>
        </group>
      ))}
      {/* tail fin */}
      <mesh position={[0, 0.3, 0.75]} rotation={[0.25, 0, 0]}>
        <boxGeometry args={[0.06, 0.5, 0.6]} />
        <meshStandardMaterial color={paint.wing} metalness={0.7} roughness={0.35} flatShading {...see} />
      </mesh>
      {/* engine */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 1.4]}>
        <cylinderGeometry args={[0.3, 0.22, 0.3, 8, 1, true]} />
        <meshStandardMaterial color="#3a3560" metalness={0.9} roughness={0.4} side={THREE.DoubleSide} flatShading {...see} />
      </mesh>
      <mesh ref={engineRef} position={[0, 0, 1.45]}>
        <icosahedronGeometry args={[0.2, 1]} />
        <meshBasicMaterial color={paint.glow} toneMapped={false} {...see} />
      </mesh>
      <mesh ref={exhaustRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 2.2]}>
        <coneGeometry args={[0.22, 1.6, 8, 1, true]} />
        <meshBasicMaterial color={paint.glow} transparent opacity={0.5} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
    </>
  );
}

export function ShipModel(props: ShipModelProps) {
  const { paint, bodyRef, lightRef, withLight = false } = props;
  const high = useAppStore((s) => s.quality === 'high');
  const tex = useMemo(() => glowTexture(), []);
  return (
    <group ref={bodyRef}>
      {high ? <HighShip {...props} /> : <LowShip {...props} />}
      <sprite position={[0, 0, 1.6]} scale={[0.9, 0.9, 1]}>
        <spriteMaterial map={tex} color={paint.glow} transparent opacity={0.35} blending={THREE.AdditiveBlending} depthWrite={false} />
      </sprite>
      {withLight && <pointLight ref={lightRef} color={paint.glow} intensity={4} distance={7} decay={2} position={[0, 0, 1.8]} />}
    </group>
  );
}
