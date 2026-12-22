import { useMemo } from 'react';
import * as THREE from 'three';
import { useContent } from '@/store/useContent';

function circle(radius: number, segments = 256) {
  const pts = new Float32Array(segments * 3);
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts[i * 3] = Math.cos(a) * radius;
    pts[i * 3 + 1] = Math.sin(a * 2.0) * radius * 0.03;
    pts[i * 3 + 2] = Math.sin(a) * radius;
  }
  return pts;
}

export function Orbits() {
  const worlds = useContent((s) => s.worlds);
  const rings = useMemo(() => worlds.map((w) => ({ id: w.id, pts: circle(w.orbitRadius), color: w.colors.atmosphere })), [worlds]);
  return (
    <group>
      {rings.map((r) => (
        <lineLoop key={r.id}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[r.pts, 3]} />
          </bufferGeometry>
          <lineBasicMaterial color={r.color} transparent opacity={0.14} depthWrite={false} blending={THREE.AdditiveBlending} />
        </lineLoop>
      ))}
    </group>
  );
}
