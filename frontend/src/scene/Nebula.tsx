import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useAppStore } from '@/store/useAppStore';
import { nebulaVertex, nebulaFragment } from './shaders/sky';

/**
 * The nebula is static, so instead of running a full-screen fbm shader every
 * frame we render it once into a cube map and use that as the scene background.
 * On an integrated GPU this takes the sky from ~30 ms/frame to ~0.
 */
export function Nebula() {
  const quality = useAppStore((s) => s.quality);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);

  useEffect(() => {
    const size = quality === 'high' ? 1024 : 512;
    const halfFloat = gl.capabilities.isWebGL2 || gl.extensions.has('EXT_color_buffer_half_float');
    const rt = new THREE.WebGLCubeRenderTarget(size, {
      type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    const material = new THREE.ShaderMaterial({
      vertexShader: nebulaVertex,
      fragmentShader: nebulaFragment,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uColA: { value: new THREE.Color('#5a2fd6') },
        uColB: { value: new THREE.Color('#1aa6c9') },
        uColC: { value: new THREE.Color('#ff9ad5') },
        uOctaves: { value: quality === 'high' ? 5 : 4 },
      },
    });
    const bakeScene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), material);
    bakeScene.add(mesh);
    const cam = new THREE.CubeCamera(0.1, 1000, rt);
    cam.update(gl, bakeScene);

    scene.background = rt.texture;
    scene.backgroundIntensity = 1;

    return () => {
      if (scene.background === rt.texture) scene.background = null;
      rt.dispose();
      material.dispose();
      mesh.geometry.dispose();
    };
  }, [quality, gl, scene]);

  return null;
}
