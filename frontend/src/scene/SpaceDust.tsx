import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { shipState } from '@/store/shipState';
import { useAppStore } from '@/store/useAppStore';
import { motion } from '@/store/layoutState';

/*
 * Space dust: specks in a box that follows the camera (each wraps round when it falls out the
 * back), drawn as short streaks along the ship's velocity. Empty space has nothing else to show
 * speed against, so this is what makes flying fast feel fast. One draw call, moved on the GPU.
 */

const BOX = 70;

const vertex = /* glsl */ `
attribute float aEnd;
uniform vec3 uCam;
uniform vec3 uVel;
uniform float uBox;
uniform float uStretch;
varying float vFade;
void main() {
  vec3 rel = mod(position - uCam + uBox * 0.5, uBox) - uBox * 0.5;
  vec3 w = uCam + rel - uVel * uStretch * aEnd;
  float d = length(rel);
  vFade = (1.0 - smoothstep(uBox * 0.22, uBox * 0.48, d)) * smoothstep(2.0, 5.0, d) * (1.0 - aEnd * 0.85);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;

const fragment = /* glsl */ `
uniform float uAlpha;
varying float vFade;
void main() {
  gl_FragColor = vec4(vec3(0.72, 0.8, 1.0) * vFade * uAlpha, 1.0);
}
`;

function makeGeometry(count: number) {
  const pos = new Float32Array(count * 6);
  const end = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = Math.random() * BOX;
    const y = Math.random() * BOX;
    const z = Math.random() * BOX;
    pos.set([x, y, z, x, y, z], i * 6);
    end[i * 2 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  return g;
}

export function SpaceDust() {
  const high = useAppStore((s) => s.quality === 'high');
  const geometry = useMemo(() => makeGeometry(high ? 700 : 350), [high]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        uniforms: {
          uCam: { value: new THREE.Vector3() },
          uVel: { value: new THREE.Vector3() },
          uBox: { value: BOX },
          uStretch: { value: 0.06 },
          uAlpha: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ camera }, dt) => {
    const u = material.uniforms;
    u.uCam.value.copy(camera.position);
    u.uVel.value.copy(shipState.velocity);
    const speed = shipState.velocity.length();
    // Invisible when drifting, clear at cruise, strongest on boost; the warp has its own streaks.
    const want = shipState.warping ? 0 : THREE.MathUtils.smoothstep(speed, 4, 40) * (motion.reduced ? 0.35 : 0.7);
    u.uAlpha.value += (want - u.uAlpha.value) * (1 - Math.exp(-dt * 6));
  });

  return <lineSegments geometry={geometry} material={material} frustumCulled={false} />;
}
