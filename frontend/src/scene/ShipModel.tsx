import { useMemo, type Ref } from 'react';
import * as THREE from 'three';
import type { Paint } from '@/store/progress';
import { glowTexture } from './textures';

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

/** The ship mesh, shared by the visitor's own ship, other pilots and echoes. */
export function ShipModel({ paint, bodyRef, engineRef, exhaustRef, lightRef, withLight = false, ghost = false }: ShipModelProps) {
  const tex = useMemo(() => glowTexture(), []);
  const see = ghost ? { transparent: true, opacity: 0.3, depthWrite: false } : {};
  return (
    <group ref={bodyRef}>
      {/* fuselage */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -0.5]}>
        <coneGeometry args={[0.34, 1.5, 10]} />
        <meshStandardMaterial color="#c9c4e6" metalness={0.75} roughness={0.3} {...see} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.75]}>
        <cylinderGeometry args={[0.34, 0.26, 1.1, 10]} />
        <meshStandardMaterial color={paint.hull} metalness={0.8} roughness={0.35} {...see} />
      </mesh>
      {/* cockpit */}
      <mesh position={[0, 0.2, -0.25]} scale={[0.55, 0.38, 0.9]}>
        <sphereGeometry args={[0.4, 20, 16]} />
        <meshStandardMaterial color="#4ff2ff" emissive="#1b6f80" emissiveIntensity={0.7} metalness={0.4} roughness={0.12} transparent opacity={ghost ? 0.3 : 0.9} depthWrite={!ghost} />
      </mesh>
      {/* wings */}
      {[-1, 1].map((sgn) => (
        <group key={sgn}>
          <mesh position={[sgn * 0.78, -0.04, 0.35]} rotation={[0, 0, sgn * -0.12]}>
            <boxGeometry args={[1.25, 0.06, 0.75]} />
            <meshStandardMaterial color={paint.wing} metalness={0.7} roughness={0.35} {...see} />
          </mesh>
          <mesh position={[sgn * 1.38, 0.02, 0.35]}>
            <boxGeometry args={[0.08, 0.28, 0.6]} />
            <meshStandardMaterial color="#c9c4e6" metalness={0.75} roughness={0.3} {...see} />
          </mesh>
          <mesh position={[sgn * 1.4, 0.18, 0.1]}>
            <sphereGeometry args={[0.05, 8, 8]} />
            <meshBasicMaterial color={sgn < 0 ? '#ff4d6d' : '#4ff26b'} toneMapped={false} {...see} />
          </mesh>
        </group>
      ))}
      {/* tail fin */}
      <mesh position={[0, 0.3, 0.75]} rotation={[0.25, 0, 0]}>
        <boxGeometry args={[0.06, 0.5, 0.6]} />
        <meshStandardMaterial color={paint.wing} metalness={0.7} roughness={0.35} {...see} />
      </mesh>
      {/* engine */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 1.4]}>
        <cylinderGeometry args={[0.3, 0.22, 0.3, 12, 1, true]} />
        <meshStandardMaterial color="#3a3560" metalness={0.9} roughness={0.4} side={THREE.DoubleSide} {...see} />
      </mesh>
      <mesh ref={engineRef} position={[0, 0, 1.45]}>
        <sphereGeometry args={[0.2, 12, 12]} />
        <meshBasicMaterial color={paint.glow} toneMapped={false} {...see} />
      </mesh>
      <mesh ref={exhaustRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 2.2]}>
        <coneGeometry args={[0.22, 1.6, 10, 1, true]} />
        <meshBasicMaterial color={paint.glow} transparent opacity={0.5} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <sprite position={[0, 0, 1.6]} scale={[0.9, 0.9, 1]}>
        <spriteMaterial map={tex} color={paint.glow} transparent opacity={0.35} blending={THREE.AdditiveBlending} depthWrite={false} />
      </sprite>
      {withLight && <pointLight ref={lightRef} color={paint.glow} intensity={4} distance={7} decay={2} position={[0, 0, 1.8]} />}
    </group>
  );
}
