import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SUN } from '@/data/portfolio';
import { useAppStore } from '@/store/useAppStore';
import { planetVertex } from './shaders/planet';
import { sunFragment } from './shaders/sky';
import { glowTexture } from './textures';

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
  useEffect(() => {
    material.uniforms.uOctaves.value = quality === 'high' ? 4 : 3;
  }, [quality, material]);
  const tex = useMemo(() => glowTexture(), []);

  useFrame((state, dt) => {
    material.uniforms.uTime.value = state.clock.elapsedTime;
    if (mesh.current) mesh.current.rotation.y += dt * 0.02;
  });

  return (
    <group>
      <mesh ref={mesh} material={material}>
        <sphereGeometry args={[SUN.radius, 64, 64]} />
      </mesh>
      <sprite scale={[SUN.radius * 6.5, SUN.radius * 6.5, 1]}>
        <spriteMaterial map={tex} color="#ff9a3c" transparent opacity={0.55} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <sprite scale={[SUN.radius * 3.2, SUN.radius * 3.2, 1]}>
        <spriteMaterial map={tex} color="#fff1c2" transparent opacity={0.8} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <pointLight color="#ffd9a0" intensity={9000} decay={2} />
      <hemisphereLight args={['#6a4dff', '#0b0620', 0.45]} />
    </group>
  );
}
