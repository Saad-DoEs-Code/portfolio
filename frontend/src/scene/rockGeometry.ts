import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { noiseGLSL } from './shaders/noise';

/*
 * Procedural rock and moon shapes for high quality: a subdivided sphere pushed in and out by
 * layered noise, then pitted with impact craters (a bowl with a raised rim). Built once per shape
 * on the CPU; smooth normals come from welding the shared vertices.
 */

function hash(x: number, y: number, z: number, seed: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed, 144665);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Smooth 3D value noise in [-1, 1]. */
function noise(x: number, y: number, z: number, seed: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fy = y - yi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const c = (dx: number, dy: number, dz: number) => hash(xi + dx, yi + dy, zi + dz, seed);
  const lerp = THREE.MathUtils.lerp;
  const x00 = lerp(c(0, 0, 0), c(1, 0, 0), u);
  const x10 = lerp(c(0, 1, 0), c(1, 1, 0), u);
  const x01 = lerp(c(0, 0, 1), c(1, 0, 1), u);
  const x11 = lerp(c(0, 1, 1), c(1, 1, 1), u);
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w) * 2 - 1;
}

function fbm(x: number, y: number, z: number, seed: number, octaves: number) {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x * f, y * f, z * f, seed + i * 17);
    f *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

export interface RockOptions {
  /** Icosahedron subdivisions: 3 for asteroids, 5 for moons. */
  detail: number;
  seed: number;
  /** How lumpy: 0.3 for a rubble-pile asteroid, 0.04 for a round moon. */
  lumpiness: number;
  craters: number;
  /** Stretch along x (comets and many asteroids are elongated). */
  stretch?: number;
}

export function rockGeometry({ detail, seed, lumpiness, craters, stretch = 1 }: RockOptions): THREE.BufferGeometry {
  let geo: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo = mergeVertices(geo);

  // Crater centres scattered over the sphere, many small and a few large.
  const r = (i: number) => hash(i, seed, 7, 99);
  const pits = Array.from({ length: craters }, (_, i) => {
    const z = r(i * 3) * 2 - 1;
    const a = r(i * 3 + 1) * Math.PI * 2;
    const s = Math.sqrt(1 - z * z);
    return {
      c: new THREE.Vector3(s * Math.cos(a), z, s * Math.sin(a)),
      size: 0.08 + Math.pow(r(i * 3 + 2), 3) * 0.42,
    };
  });

  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  // Grey shade per vertex (multiplied with the material or instance colour): crater floors darker,
  // fresh rims brighter, plus blotches of different rock.
  const shade = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).normalize();
    let h = fbm(p.x * 1.7, p.y * 1.7, p.z * 1.7, seed, 5) * lumpiness;
    h += fbm(p.x * 6, p.y * 6, p.z * 6, seed + 5, 3) * lumpiness * 0.25;
    for (const pit of pits) {
      const d = p.distanceTo(pit.c) / pit.size;
      if (d < 1) h -= (1 - d * d) * pit.size * 0.32; // bowl
      else if (d < 1.5) h += Math.pow(1 - (d - 1) / 0.5, 2) * pit.size * 0.1; // rim
    }
    let rim = 0;
    let floor = 0;
    for (const pit of pits) {
      const d = p.distanceTo(pit.c) / pit.size;
      if (d < 0.8) floor = Math.max(floor, 1 - d / 0.8);
      else if (d > 0.9 && d < 1.3) rim = Math.max(rim, 1 - Math.abs(d - 1.1) / 0.2);
    }
    const blotch = fbm(p.x * 3.1, p.y * 3.1, p.z * 3.1, seed + 11, 3);
    const g = THREE.MathUtils.clamp(0.82 + blotch * 0.35 - floor * 0.22 + rim * 0.14, 0.35, 1.1);
    shade[i * 3] = g;
    shade[i * 3 + 1] = g * 0.98;
    shade[i * 3 + 2] = g * 0.95;
    p.multiplyScalar(1 + h);
    p.x *= stretch;
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

const cache = new Map<string, THREE.BufferGeometry>();

/** Same as rockGeometry, but shared between everything that asks for the same shape. */
export function sharedRock(o: RockOptions) {
  const key = JSON.stringify(o);
  let g = cache.get(key);
  if (!g) {
    g = rockGeometry(o);
    cache.set(key, g);
  }
  return g;
}

/**
 * A rock material for high quality: standard PBR plus fine relief (grit and small pits) from
 * noise on the object's own coordinates, so it sticks to the rock as it tumbles. The relief bends
 * the normal with screen-space derivatives, so no texture is needed.
 */
export function rockMaterial(opts: { color?: string; scale?: number; strength?: number; emissive?: string; emissiveIntensity?: number } = {}) {
  const m = new THREE.MeshStandardMaterial({
    color: opts.color ?? '#ffffff',
    roughness: 0.96,
    metalness: 0.02,
    vertexColors: true,
    emissive: opts.emissive ?? '#000000',
    emissiveIntensity: opts.emissiveIntensity ?? 0,
  });
  const scale = (opts.scale ?? 5).toFixed(2);
  const strength = (opts.strength ?? 1).toFixed(3);
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRockPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${noiseGLSL}\nvarying vec3 vRockPos;\nfloat rockH;`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  {
    vec3 q = vRockPos * ${scale};
    float grit = snoise(q * 5.0) * 0.3;
    // small pits where a broad noise peaks
    float broad = snoise(q * 1.7);
    float pits = smoothstep(0.55, 0.85, broad) * -0.9;
    rockH = broad * 0.35 + grit + pits;
    diffuseColor.rgb *= 0.78 + 0.3 * clamp(rockH + 0.4, 0.0, 1.0);
  }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
  {
    vec3 pos = -vViewPosition;
    vec3 dpdx = dFdx(pos);
    vec3 dpdy = dFdy(pos);
    float h = rockH * ${strength} * 0.02;
    float dhdx = dFdx(h);
    float dhdy = dFdy(h);
    vec3 r1 = cross(dpdy, normal);
    vec3 r2 = cross(normal, dpdx);
    float det = dot(dpdx, r1);
    vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
    normal = normalize(abs(det) * normal - grad);
  }`,
      );
  };
  return m;
}
