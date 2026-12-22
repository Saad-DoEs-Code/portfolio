import { useMemo } from 'react';
import * as THREE from 'three';
import { useAppStore } from '@/store/useAppStore';
import { glowTexture } from './textures';

function makeStars(count: number, rMin: number, rMax: number) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = [
    new THREE.Color('#ffffff'),
    new THREE.Color('#dfe9ff'),
    new THREE.Color('#9fe8ff'),
    new THREE.Color('#ffe2b0'),
    new THREE.Color('#d9c4ff'),
  ];
  for (let i = 0; i < count; i++) {
    const r = rMin + Math.random() * (rMax - rMin);
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    const c = palette[Math.floor(Math.random() * palette.length)];
    const b = 0.5 + Math.random() * 0.5;
    colors[i * 3] = c.r * b;
    colors[i * 3 + 1] = c.g * b;
    colors[i * 3 + 2] = c.b * b;
  }
  return { positions, colors };
}

function makeDust(count: number, extent: number) {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() * 2 - 1) * extent;
    positions[i * 3 + 1] = (Math.random() * 2 - 1) * extent * 0.35;
    positions[i * 3 + 2] = (Math.random() * 2 - 1) * extent;
  }
  return positions;
}

export function Starfield() {
  const quality = useAppStore((s) => s.quality);
  const high = quality === 'high';
  const stars = useMemo(() => makeStars(high ? 7000 : 3000, 900, 1400), [high]);
  const bigStars = useMemo(() => makeStars(high ? 220 : 120, 850, 1300), [high]);
  const dust = useMemo(() => makeDust(high ? 2200 : 900, 150), [high]);
  const tex = useMemo(() => glowTexture(), []);

  return (
    <group>
      <points frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[stars.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[stars.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial size={2.2} sizeAttenuation={false} vertexColors transparent opacity={0.9} depthWrite={false} map={tex} blending={THREE.AdditiveBlending} />
      </points>
      <points frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[bigStars.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[bigStars.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial size={6} sizeAttenuation={false} vertexColors transparent opacity={0.9} depthWrite={false} map={tex} blending={THREE.AdditiveBlending} />
      </points>
      <points frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[dust, 3]} />
        </bufferGeometry>
        <pointsMaterial size={0.35} sizeAttenuation color="#b9c6ff" transparent opacity={0.55} depthWrite={false} map={tex} blending={THREE.AdditiveBlending} />
      </points>
    </group>
  );
}
