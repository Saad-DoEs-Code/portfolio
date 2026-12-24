import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard } from '@react-three/drei';
import * as THREE from 'three';
import { SUN } from '@/data/portfolio';
import { useAppStore } from '@/store/useAppStore';
import { motion } from '@/store/layoutState';
import { planetVertex } from './shaders/planet';
import { sunFragment, coronaVertex, coronaFragment } from './shaders/sky';
import { glowTexture } from './textures';
import { SunGlare } from './SunGlare';

const CORONA = SUN.radius * 2.6; // half-width of the corona quad

export function Sun() {
  const quality = useAppStore((s) => s.quality);
  const mesh = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: planetVertex,
        fragmentShader: sunFragment,
        uniforms: {
          uColorA: { value: new THREE.Color('#ff7a1a') },
          uColorB: { value: new THREE.Color(SUN.color) },
          uTime: { value: 0 },
          uOctaves: { value: 4 },
        },
      }),
    [],
  );
  const corona = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: coronaVertex,
        fragmentShader: coronaFragment,
        uniforms: { uTime: { value: 0 }, uR: { value: SUN.radius / CORONA }, uDetail: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );
  useEffect(() => {
    material.uniforms.uOctaves.value = quality === 'high' ? 4 : 3;
    corona.uniforms.uDetail.value = quality === 'high' ? 1 : 0;
  }, [quality, material, corona]);
  useEffect(
    () => () => {
      material.dispose();
      corona.dispose();
    },
    [material, corona],
  );
  const tex = useMemo(() => glowTexture(), []);

  useFrame((_, dt) => {
    // The surface keeps boiling slowly even with reduced motion, just much more gently.
    const step = Math.min(dt, 0.05) * (motion.reduced ? 0.2 : 1);
    material.uniforms.uTime.value += step;
    corona.uniforms.uTime.value += step;
    if (mesh.current) mesh.current.rotation.y += step * 0.02;
  });

  return (
    <group>
      <mesh ref={mesh} material={material}>
        <sphereGeometry args={[SUN.radius, 64, 64]} />
      </mesh>
      <Billboard>
        <mesh material={corona}>
          <planeGeometry args={[CORONA * 2, CORONA * 2]} />
        </mesh>
      </Billboard>
      <sprite scale={[SUN.radius * 6.5, SUN.radius * 6.5, 1]}>
        <spriteMaterial map={tex} color="#ff9a3c" transparent opacity={0.4} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <sprite scale={[SUN.radius * 3.2, SUN.radius * 3.2, 1]}>
        <spriteMaterial map={tex} color="#fff1c2" transparent opacity={0.6} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <pointLight color="#ffd9a0" intensity={9000} decay={2} />
      {/* Faint fill only, so ships and moons keep a readable shape on their night side. */}
      <hemisphereLight args={['#6a4dff', '#0b0620', 0.14]} />
      <SunGlare />
    </group>
  );
}
