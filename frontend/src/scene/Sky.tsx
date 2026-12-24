import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useAppStore } from '@/store/useAppStore';
import { nebulaVertex, nebulaFragment } from './shaders/sky';
import { glowTexture } from './textures';

/*
 * The sky, modelled on what a real one looks like from inside a galaxy:
 * - stars follow the real brightness distribution (each magnitude fainter is about three times as
 *   many stars, ~9,000 down to naked-eye limit), with colours from black-body temperatures, and
 *   the faint ones crowd toward the galactic plane;
 * - the Milky Way is a band of unresolved stars along that plane, brightest toward the galactic
 *   centre, split by dark dust lanes;
 * - stars sit at infinity (no parallax as you fly) and do not twinkle: there is no air up here.
 * It is a made-up star system, so the constellations are its own, not Earth's.
 *
 * The nebula and Milky Way are painted once into a cube map (the scene background). A second,
 * smaller cube also holds the stars, for the black hole to bend.
 */

/** Orientation of the galaxy we sit in. Shared by the stars and the painted Milky Way. */
export const GALAXY_NORMAL = new THREE.Vector3(0.32, 0.9, 0.28).normalize();
export const GALAXY_CENTRE = (() => {
  const c = new THREE.Vector3(-0.55, 0, -0.85);
  return c.addScaledVector(GALAXY_NORMAL, -c.dot(GALAXY_NORMAL)).normalize();
})();

/** The sky with stars in it, for lensing. Written by Sky, read by the black hole. */
export const skyState = { lensCube: null as THREE.CubeTexture | null };

function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Approximate sRGB colour of a black body at temperature k (kelvin). */
function blackBody(k: number, out: THREE.Color) {
  const t = k / 100;
  let r: number, g: number, b: number;
  if (t <= 66) {
    r = 255;
    g = 99.47 * Math.log(t) - 161.12;
    b = t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  } else {
    r = 329.7 * Math.pow(t - 60, -0.1332);
    g = 288.12 * Math.pow(t - 60, -0.0755);
    b = 255;
  }
  const c = (v: number) => THREE.MathUtils.clamp(v, 0, 255) / 255;
  return out.setRGB(c(r), c(g), c(b), THREE.SRGBColorSpace);
}

// Spectral types as they appear among naked-eye stars (hot giants are over-represented: they are
// bright enough to see from far away). [share, coolest K, hottest K]
const TYPES: [number, number, number][] = [
  [0.2, 10000, 28000], // O, B
  [0.2, 7500, 10000], // A
  [0.15, 6000, 7500], // F
  [0.14, 5200, 6000], // G
  [0.23, 3800, 5200], // K
  [0.08, 2600, 3800], // M
];

function makeStars(faintest: number) {
  const r = rng(424242);
  const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());
  const BRIGHTEST = -1.4;
  // Star counts grow by ~10^0.5 per magnitude; 9,000 stars down to magnitude 7.
  const count = Math.round(9000 * Math.pow(10, 0.5 * (faintest - 7)));
  const lo = Math.pow(10, 0.5 * BRIGHTEST);
  const hi = Math.pow(10, 0.5 * faintest);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const c = new THREE.Color();
  const white = new THREE.Color(1, 1, 1);
  const v = new THREE.Vector3();
  const side = new THREE.Vector3().crossVectors(GALAXY_NORMAL, GALAXY_CENTRE);
  for (let i = 0; i < count; i++) {
    const mag = Math.log10(lo + r() * (hi - lo)) / 0.5;
    // Fainter stars crowd toward the galactic plane, and a little toward its centre.
    const inPlane = r() < THREE.MathUtils.clamp((mag - 1) / 6, 0, 1) * 0.55;
    if (inPlane) {
      const lon = r() < 0.35 ? gauss() * 0.8 : r() * Math.PI * 2;
      const lat = gauss() * 0.16;
      v.copy(GALAXY_CENTRE)
        .multiplyScalar(Math.cos(lon) * Math.cos(lat))
        .addScaledVector(side, Math.sin(lon) * Math.cos(lat))
        .addScaledVector(GALAXY_NORMAL, Math.sin(lat));
    } else {
      const z = r() * 2 - 1;
      const a = r() * Math.PI * 2;
      const s = Math.sqrt(1 - z * z);
      v.set(s * Math.cos(a), z, s * Math.sin(a));
    }
    v.normalize().toArray(pos, i * 3);

    let pick = r();
    let type = TYPES[0];
    for (const t of TYPES) {
      type = t;
      if ((pick -= t[0]) <= 0) break;
    }
    blackBody(type[1] + r() * (type[2] - type[1]), c);
    // The eye sees star colour only faintly.
    c.lerp(white, 0.4);
    // Flux relative to a magnitude 6.5 star, squashed into what a screen can show.
    const flux = Math.pow(10, -0.4 * (mag - 6.5));
    const shown = Math.min(1.6, 0.17 * Math.pow(flux, 0.55));
    c.multiplyScalar(shown).toArray(col, i * 3);
    size[i] = 1.9 + 2.6 * Math.max(0, Math.log10(flux) - 1.2);
  }
  return { pos, col, size };
}

const starVertex = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
uniform float uPixel;
varying vec3 vColor;
void main() {
  // Direction only (w = 0): stars are infinitely far, so moving the ship never shifts them.
  vec4 v = viewMatrix * vec4(position, 0.0);
  gl_Position = projectionMatrix * vec4(v.xyz, 1.0);
  gl_Position.z = gl_Position.w * 0.99999;
  gl_PointSize = max(1.0, aSize * uPixel);
  vColor = aColor;
}
`;

const starFragment = /* glsl */ `
varying vec3 vColor;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  float a = exp(-r2 * 6.0) + exp(-r2 * 2.0) * 0.18;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function starMaterial(pixel: number) {
  return new THREE.ShaderMaterial({
    vertexShader: starVertex,
    fragmentShader: starFragment,
    uniforms: { uPixel: { value: pixel } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function starGeometry(data: ReturnType<typeof makeStars>) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(data.pos, 3));
  g.setAttribute('aColor', new THREE.BufferAttribute(data.col, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(data.size, 1));
  return g;
}

function makeDust(count: number, extent: number) {
  const positions = new Float32Array(count * 3);
  const r = rng(99);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (r() * 2 - 1) * extent;
    positions[i * 3 + 1] = (r() * 2 - 1) * extent * 0.35;
    positions[i * 3 + 2] = (r() * 2 - 1) * extent;
  }
  return positions;
}

export function Sky({ nebula = true, stars = true }: { nebula?: boolean; stars?: boolean }) {
  const quality = useAppStore((s) => s.quality);
  const high = quality === 'high';
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const starData = useMemo(() => makeStars(high ? 7 : 6.2), [high]);
  const geometry = useMemo(() => starGeometry(starData), [starData]);
  const material = useMemo(() => starMaterial(1), []);
  const dust = useMemo(() => makeDust(high ? 2200 : 900, 150), [high]);
  const tex = useMemo(() => glowTexture(), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  // Point sizes are in device pixels.
  const dpr = useThree((s) => s.viewport.dpr);
  useEffect(() => {
    material.uniforms.uPixel.value = dpr;
  }, [dpr, material]);

  useEffect(() => {
    // 1. The nebula and Milky Way, painted once into the background cube.
    let bg: THREE.WebGLCubeRenderTarget | null = null;
    let bakeMat: THREE.ShaderMaterial | null = null;
    let sphere: THREE.SphereGeometry | null = null;
    if (nebula) {
      const size = high ? 1024 : 512;
      const halfFloat = gl.capabilities.isWebGL2 || gl.extensions.has('EXT_color_buffer_half_float');
      bg = new THREE.WebGLCubeRenderTarget(size, {
        type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
        generateMipmaps: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      });
      bakeMat = new THREE.ShaderMaterial({
        vertexShader: nebulaVertex,
        fragmentShader: nebulaFragment,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uColA: { value: new THREE.Color('#5a2fd6') },
          uColB: { value: new THREE.Color('#1aa6c9') },
          uColC: { value: new THREE.Color('#ff9ad5') },
          uGalN: { value: GALAXY_NORMAL },
          uGalC: { value: GALAXY_CENTRE },
          uOctaves: { value: high ? 5 : 4 },
        },
      });
      sphere = new THREE.SphereGeometry(100, 32, 16);
      const bakeScene = new THREE.Scene();
      bakeScene.add(new THREE.Mesh(sphere, bakeMat));
      new THREE.CubeCamera(0.1, 1000, bg).update(gl, bakeScene);
      scene.background = bg.texture;
      scene.backgroundIntensity = 1;
    }

    // 2. The same sky with the stars in it, smaller, for the black hole's lens.
    const lensSize = high ? 512 : 256;
    const lens = new THREE.WebGLCubeRenderTarget(lensSize, { type: THREE.UnsignedByteType, generateMipmaps: false });
    const lensScene = new THREE.Scene();
    lensScene.background = bg ? bg.texture : new THREE.Color('#020106');
    // A cube face spans 90 degrees; size the stars so they cover the same angle as on screen.
    const lensStars = starMaterial(Math.max(0.5, (lensSize / 90) * (60 / 800)));
    const pts = new THREE.Points(geometry, lensStars);
    pts.frustumCulled = false;
    if (stars) lensScene.add(pts);
    new THREE.CubeCamera(0.1, 10, lens).update(gl, lensScene);
    skyState.lensCube = lens.texture;
    lensStars.dispose();

    return () => {
      if (bg && scene.background === bg.texture) scene.background = null;
      if (skyState.lensCube === lens.texture) skyState.lensCube = null;
      bg?.dispose();
      lens.dispose();
      bakeMat?.dispose();
      sphere?.dispose();
    };
  }, [high, nebula, stars, gl, scene, geometry]);

  return (
    <group>
      {stars && <points geometry={geometry} material={material} frustumCulled={false} renderOrder={-2} />}
      {stars && (
        <points frustumCulled={false}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[dust, 3]} />
          </bufferGeometry>
          <pointsMaterial size={0.35} sizeAttenuation color="#b9c6ff" transparent opacity={0.55} depthWrite={false} map={tex} blending={THREE.AdditiveBlending} />
        </points>
      )}
    </group>
  );
}
