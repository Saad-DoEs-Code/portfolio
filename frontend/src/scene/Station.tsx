import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { World } from '@/data/portfolio';
import { useAppStore } from '@/store/useAppStore';
import { useOrbit } from './useOrbit';
import { useWorldInteraction } from './Planet';
import { WorldLabel } from './WorldLabel';
import { hullPlatesTexture, solarCellsTexture } from './textures';

const HULL = { color: '#8a94b8', metalness: 0.75, roughness: 0.32 };
const DARK = { color: '#2b2f4a', metalness: 0.6, roughness: 0.5 };

export function Station({ world }: { world: World }) {
  const group = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Group>(null);
  const lights = useRef<THREE.Group>(null);
  const hovered = useAppStore((s) => s.hovered === world.id);
  const targeted = useAppStore((s) => s.target === world.id);
  const docked = useAppStore((s) => s.docked === world.id);
  const interaction = useWorldInteraction(world);
  // High quality: smooth curves, plated hull and real solar cells. Low: the faceted station.
  const high = useAppStore((s) => s.quality === 'high');
  const seg = high ? 48 : 12;
  const plates = high ? hullPlatesTexture() : null;
  const hull = plates ? { ...HULL, roughnessMap: plates, bumpMap: plates, bumpScale: 0.5 } : { ...HULL, flatShading: true };
  const dark = high ? DARK : { ...DARK, flatShading: true };
  const cells = high ? solarCellsTexture() : null;
  useOrbit(world, group);

  useFrame((state, dt) => {
    if (ring.current) ring.current.rotation.y += dt * world.spin;
    if (group.current) group.current.rotation.y += dt * 0.03;
    if (lights.current) {
      const t = state.clock.elapsedTime;
      lights.current.children.forEach((c, i) => {
        const m = (c as THREE.Mesh).material as THREE.MeshBasicMaterial;
        m.opacity = 0.5 + 0.5 * Math.sin(t * 3 + i * 1.3);
      });
    }
  });

  const r = world.radius;
  return (
    <group ref={group}>
      {/* Invisible click target so the station is as easy to hit as a planet */}
      <mesh {...interaction} visible={false}>
        <sphereGeometry args={[r * 1.4, 16, 16]} />
        <meshBasicMaterial />
      </mesh>

      {/* hub */}
      <mesh rotation={[0, 0, 0]}>
        <cylinderGeometry args={[r * 0.5, r * 0.55, r * 0.9, seg]} />
        <meshStandardMaterial key={String(high)} {...hull} />
      </mesh>
      <mesh position={[0, r * 0.55, 0]}>
        <cylinderGeometry args={[r * 0.2, r * 0.5, r * 0.25, seg]} />
        <meshStandardMaterial key={String(high)} {...dark} />
      </mesh>
      <mesh position={[0, -r * 0.55, 0]}>
        <cylinderGeometry args={[r * 0.5, r * 0.2, r * 0.25, seg]} />
        <meshStandardMaterial key={String(high)} {...dark} />
      </mesh>

      {/* rotating habitat ring */}
      <group ref={ring}>
        <mesh>
          <torusGeometry args={[r * 1.05, r * 0.16, high ? 24 : 8, high ? 96 : 32]} />
          <meshStandardMaterial key={String(high)} {...hull} />
        </mesh>
        {[0, 1, 2, 3].map((i) => (
          <mesh key={i} rotation={[0, (i * Math.PI) / 2, 0]} position={[Math.cos((i * Math.PI) / 2) * r * 0.5, 0, Math.sin((i * Math.PI) / 2) * r * 0.5]}>
            <boxGeometry args={[r * 1.05, r * 0.08, r * 0.08]} />
            <meshStandardMaterial key={String(high)} {...dark} />
          </mesh>
        ))}
        <group ref={lights}>
          {Array.from({ length: 12 }, (_, i) => {
            const a = (i / 12) * Math.PI * 2;
            return (
              <mesh key={i} position={[Math.cos(a) * r * 1.05, r * 0.18, Math.sin(a) * r * 1.05]}>
                <sphereGeometry args={[r * 0.045, 8, 8]} />
                <meshBasicMaterial color={i % 3 === 0 ? '#ffd166' : '#7cf5ff'} transparent toneMapped={false} />
              </mesh>
            );
          })}
        </group>
      </group>

      {/* solar panels */}
      {[-1, 1].map((s) => (
        <group key={s} position={[0, 0, s * r * 1.2]}>
          <mesh>
            <boxGeometry args={[r * 1.6, r * 0.03, r * 0.7]} />
            <meshStandardMaterial key={String(high)} color={cells ? '#ffffff' : '#142a6b'} map={cells} metalness={0.9} roughness={0.25} emissive="#0b1d4d" emissiveIntensity={cells ? 0.25 : 0.6} />
          </mesh>
          <mesh position={[0, 0, -s * r * 0.45]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[r * 0.03, r * 0.03, r * 0.5, 6]} />
            <meshStandardMaterial key={String(high)} {...dark} />
          </mesh>
        </group>
      ))}

      {/* antenna + beacon */}
      <mesh position={[0, r * 1.0, 0]}>
        <cylinderGeometry args={[r * 0.02, r * 0.02, r * 0.7, 6]} />
        <meshStandardMaterial key={String(high)} {...dark} />
      </mesh>
      <mesh position={[0, r * 1.38, 0]}>
        <sphereGeometry args={[r * 0.08, 10, 10]} />
        <meshBasicMaterial color="#7cf5ff" toneMapped={false} />
      </mesh>
      <pointLight color="#7cf5ff" intensity={40} distance={r * 8} decay={2} position={[0, r * 0.3, 0]} />

      {/* neon sign */}
      <Html position={[0, r * 1.9, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <WorldLabel world={world} hovered={hovered} targeted={targeted} docked={docked} />
      </Html>
    </group>
  );
}
