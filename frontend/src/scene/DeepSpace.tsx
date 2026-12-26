import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Billboard, Html } from '@react-three/drei';
import * as THREE from 'three';
import { useAppStore } from '@/store/useAppStore';
import { motion } from '@/store/layoutState';
import { noiseGLSL } from './shaders/noise';
import { glowTexture } from './textures';
import { skyState } from './Sky';
import { DEEP_BODIES, deepById, deepState, type DeepBody } from '@/data/deepSpace';
import { shipState } from '@/store/shipState';
import { hazard } from './deepPhysics';

/*
 * Deep space: landmarks far beyond the orbits, 700 to 1,000 units out. The black hole, pulsar, twin
 * suns and wormhole can be flown (or warped) to, and have their own physics (scene/deepPhysics.ts);
 * nebulae and galaxies are scenery. Nebula clouds are painted once into textures at load; galaxies are
 * point clouds; only the black hole runs a shader every frame, and only where it covers the screen.
 */

/** Seeded random, so every visitor sees the same sky. */
function rng(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
function gauss(r: () => number) {
  return Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());
}

/* ------------------------------------------- Black hole ------------------------------------------- */

const bhVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vUv = uv * 2.0 - 1.0;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const bhFragment = /* glsl */ `
${noiseGLSL}
uniform samplerCube uBg;
uniform float uHasBg;
uniform float uTime;
uniform vec3 uCenter;
uniform float uDetail;
varying vec2 vUv;
varying vec3 vWorld;

const float RH = 0.15;      // event horizon, in quad half-widths
const float EINSTEIN = 0.26; // lensing strength

vec3 diskColor(float t) {
  // t: 0 at the inner edge (hot) to 1 at the outer edge (cool)
  vec3 hot = vec3(1.0, 0.93, 0.78);
  vec3 warm = vec3(1.0, 0.56, 0.18);
  vec3 cool = vec3(0.55, 0.12, 0.06);
  return t < 0.35 ? mix(hot, warm, t / 0.35) : mix(warm, cool, (t - 0.35) / 0.65);
}

// Swirling gas: noise in coordinates that rotate faster near the hole.
float swirl(vec2 e, float d) {
  float a = atan(e.y, e.x) - uTime * 0.55 / (d + 0.15);
  vec3 p = vec3(cos(a) * d * 5.0, sin(a) * d * 5.0, d * 3.0);
  float n = snoise(p) * 0.5 + 0.5;
  if (uDetail > 0.5) n = n * 0.65 + (snoise(p * 2.7 + 4.0) * 0.5 + 0.5) * 0.35;
  return n;
}

void main() {
  vec2 uv = vUv;
  float r = length(uv);
  if (r > 1.0) discard;

  // Lensed background: what sits behind the hole appears bent around it (an Einstein ring).
  vec3 col = vec3(0.0);
  float lens = 1.0 - smoothstep(0.62, 0.98, r);
  if (uHasBg > 0.5 && lens > 0.0) {
    vec3 cam = cameraPosition;
    vec3 c = normalize(uCenter - cam);
    vec3 dir = normalize(vWorld - cam);
    vec3 off = dir - c * dot(dir, c);
    float rs = r - EINSTEIN * EINSTEIN / max(r, 1e-3);
    vec3 src = normalize(c + off * (rs / max(r, 1e-3)));
    // A point lens also magnifies: images near the Einstein ring are brighter.
    float er = EINSTEIN / max(r, 1e-3);
    float mag = clamp(1.0 / abs(1.0 - er * er * er * er), 1.0, 6.0);
    col = textureCube(uBg, src).rgb * mag * smoothstep(RH, RH * 2.4, r) * lens;
  }

  // The far half of the disk, its light bent up over the top of the hole and under the bottom:
  // a broad arch above and a thin one below, both streaked along the flow.
  float ang = atan(uv.y, uv.x);
  float up = clamp(uv.y / max(r, 1e-3), -1.0, 1.0);
  float outer = RH * (1.7 + 0.85 * max(up, 0.0) + 0.25 * max(-up, 0.0));
  float arch = smoothstep(RH * 1.18, RH * 1.32, r) * (1.0 - smoothstep(outer, outer + RH * 0.35, r));
  float flow = snoise(vec3(ang * 1.6 - uTime * 0.4, r * 46.0, 2.0)) * 0.5 + 0.5;
  float archDoppler = 0.55 + 0.75 * smoothstep(0.9, -0.9, cos(ang));
  float archT = clamp((r - RH * 1.2) / (outer - RH * 1.2), 0.0, 1.0);
  col += diskColor(0.1 + archT * 0.6) * arch * archDoppler * (0.45 + 0.6 * flow) * (1.25 - archT) * 0.9;

  // Photon ring.
  col += vec3(1.0, 0.86, 0.66) * exp(-pow((r - RH * 1.07) / (RH * 0.08), 2.0)) * 2.4;

  // Horizon.
  float horizon = 1.0 - smoothstep(RH * 0.96, RH * 1.02, r);
  col *= 1.0 - horizon;

  // Front of the disk: a thin tilted ellipse that crosses in front of the horizon.
  float tilt = 0.12;
  vec2 e = vec2(uv.x * cos(tilt) + uv.y * sin(tilt), -uv.x * sin(tilt) + uv.y * cos(tilt));
  e.y /= 0.2;
  float d = length(e);
  float band = smoothstep(RH * 1.4, RH * 1.9, d) * (1.0 - smoothstep(0.55, 0.92, d));
  // The far half of the ellipse is hidden behind the horizon.
  float behind = step(0.0, e.y) * horizon;
  if (band > 0.0) {
    float t = clamp((d - RH * 1.4) / (0.92 - RH * 1.4), 0.0, 1.0);
    float doppler = 0.45 + 1.1 * smoothstep(0.7, -0.7, e.x); // the side turning toward us is brighter
    float gas = swirl(e, d);
    vec3 disk = diskColor(t) * band * doppler * (0.35 + 0.95 * gas) * (1.6 - t);
    col += disk * (1.0 - behind);
  }

  // A faint warm glow out past the lens.
  col += vec3(1.0, 0.5, 0.2) * exp(-r * 6.5) * 0.1 * (1.0 - horizon);

  float alpha = max(lens, horizon);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function BlackHole({ position, size }: { position: [number, number, number]; size: number }) {
  const quality = useAppStore((s) => s.quality);
  const center = useMemo(() => new THREE.Vector3(...position), [position]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: bhVertex,
        fragmentShader: bhFragment,
        transparent: true,
        depthWrite: true,
        // Premultiplied: the lens region replaces what is behind it, the glow adds on top.
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: {
          uBg: { value: null },
          uHasBg: { value: 0 },
          uTime: { value: 0 },
          uCenter: { value: center },
          uDetail: { value: 1 },
        },
      }),
    [center],
  );
  useEffect(() => () => material.dispose(), [material]);

  useFrame((_, dt) => {
    const u = material.uniforms;
    u.uDetail.value = quality === 'high' ? 1 : 0;
    // The sky with its stars in, so stars behind the hole are bent into arcs and a ring.
    u.uBg.value = skyState.lensCube;
    u.uHasBg.value = skyState.lensCube ? 1 : 0;
    if (!motion.reduced) u.uTime.value += Math.min(dt, 0.05);
  });

  return (
    <Billboard position={position}>
      {/* Drawn before other see-through things and writes depth, so the stars behind it vanish into it. */}
      <mesh material={material} renderOrder={-1}>
        <planeGeometry args={[size, size]} />
      </mesh>
    </Billboard>
  );
}

/* --------------------------------------------- Galaxies --------------------------------------------- */

interface GalaxyProps {
  position: [number, number, number];
  rotation: [number, number, number];
  size: number;
  arms: number;
  seed: number;
  core: string;
  arm: string;
  /** 0 for an elliptical galaxy. */
  twist?: number;
  spin?: number;
}

function makeGalaxy(p: GalaxyProps, count: number) {
  const r = rng(p.seed);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const cCore = new THREE.Color(p.core);
  const cArm = new THREE.Color(p.arm);
  const pink = new THREE.Color('#ff6fae');
  const tmp = new THREE.Color();
  const twist = p.twist ?? 3.6;
  for (let i = 0; i < count; i++) {
    let x: number, y: number, z: number, t: number;
    const bulge = p.arms === 0 || r() < 0.22;
    if (bulge) {
      // Bulge (or a whole elliptical galaxy): a soft squashed ball.
      const s = p.arms === 0 ? 0.42 : 0.13;
      x = gauss(r) * p.size * s;
      y = gauss(r) * p.size * s * 0.6;
      z = gauss(r) * p.size * s;
      t = Math.min(1, Math.hypot(x, z) / (p.size * 0.5));
    } else {
      t = Math.pow(r(), 0.75);
      const arm = Math.floor(r() * p.arms);
      const a = (arm / p.arms) * Math.PI * 2 + t * twist + gauss(r) * 0.32 * (1.1 - t * 0.5);
      const rad = (0.08 + t * 0.92) * p.size * 0.5;
      x = Math.cos(a) * rad + gauss(r) * p.size * 0.02;
      z = Math.sin(a) * rad + gauss(r) * p.size * 0.02;
      y = gauss(r) * p.size * 0.018 * (1.2 - t);
    }
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    tmp.copy(cCore).lerp(cArm, Math.min(1, t * 1.4));
    if (!bulge && r() < 0.05) tmp.copy(pink);
    const b = (bulge ? 0.9 : 0.55) * (0.6 + r() * 0.6) * (1.15 - t * 0.6);
    col[i * 3] = tmp.r * b;
    col[i * 3 + 1] = tmp.g * b;
    col[i * 3 + 2] = tmp.b * b;
  }
  return { pos, col };
}

function Galaxy(p: GalaxyProps) {
  const quality = useAppStore((s) => s.quality);
  const high = quality === 'high';
  const count = Math.round((p.arms === 0 ? 2600 : 9000) * (high ? 1 : 0.45));
  // Generated once per galaxy (seeded) and again only if the quality setting changes the count.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const data = useMemo(() => makeGalaxy(p, count), [p.seed, count]);
  const tex = useMemo(() => glowTexture(), []);
  const spin = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (spin.current && !motion.reduced) spin.current.rotation.y += Math.min(dt, 0.05) * (p.spin ?? 0.006);
  });
  return (
    <group position={p.position} rotation={p.rotation}>
      <group ref={spin}>
        <points frustumCulled={false}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[data.pos, 3]} />
            <bufferAttribute attach="attributes-color" args={[data.col, 3]} />
          </bufferGeometry>
          <pointsMaterial
            size={high ? 2.1 : 2.4}
            sizeAttenuation={false}
            vertexColors
            map={tex}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>
      </group>
      {/* A soft glow in the plane of the disc, so the arms read as one body rather than loose dots. */}
      {p.arms > 0 && (
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[p.size * 1.05, p.size * 1.05]} />
          <meshBasicMaterial map={tex} color={p.arm} transparent opacity={0.28} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
      )}
      {/* Core glow */}
      <sprite scale={[p.size * (p.arms === 0 ? 0.7 : 0.42), p.size * (p.arms === 0 ? 0.5 : 0.42), 1]}>
        <spriteMaterial map={tex} color={p.core} transparent opacity={p.arms === 0 ? 0.45 : 0.7} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
    </group>
  );
}

/* --------------------------------------------- Nebulae --------------------------------------------- */

const bakeVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv * 2.0 - 1.0; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/** Emission cloud: domain-warped noise shaped into wisps, with a few bright rims and dark dust lanes. */
const cloudFragment = /* glsl */ `
${noiseGLSL}
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uC;
uniform float uSeed;
uniform float uStretch;
varying vec2 vUv;
void main() {
  vec2 uv = vUv * vec2(1.0, uStretch);
  vec3 q = vec3(uv, uSeed);
  // Body: a soft low-frequency shape with a wandering outline.
  float shape = fbm(q * 0.9 + 2.0, 3) * 0.5;
  float body = 1.0 - smoothstep(0.05, 0.9, length(vUv) - shape);
  body = body * body * (3.0 - 2.0 * body);
  // Detail inside the body: warped noise that varies the brightness rather than cutting holes.
  vec3 w = vec3(fbm(q * 1.3 + 1.7, 4), fbm(q * 1.3 + 9.2, 4), 0.0);
  float detail = fbm(q * 2.0 + w * 1.5, 5) * 0.5 + 0.5;
  float dens = body * mix(0.25, 1.15, smoothstep(0.2, 0.85, detail));
  // Bright ionised rims, only on the densest gas.
  float rim = pow(1.0 - abs(snoise(q * 2.2 + w * 1.4)), 14.0) * smoothstep(0.45, 0.9, dens);
  vec3 col = mix(uB, uA, smoothstep(0.15, 0.75, dens)) * dens + uC * rim * 0.25;
  // Dark dust lanes across part of the cloud.
  float dust = smoothstep(0.25, 0.6, fbm(q * 1.6 - 5.0, 4)) * body;
  col *= 1.0 - dust * 0.65;
  gl_FragColor = vec4(col, 1.0);
}
`;

/** A ring nebula: a shell of gas around a hot white dwarf. */
const ringFragment = /* glsl */ `
${noiseGLSL}
uniform float uSeed;
varying vec2 vUv;
void main() {
  vec2 uv = vUv * vec2(1.0, 1.25);
  float r = length(uv);
  float a = atan(uv.y, uv.x);
  float n = fbm(vec3(cos(a) * 2.2, sin(a) * 2.2, r * 4.0 + uSeed), 5);
  float rr = r + n * 0.08;
  float shell = exp(-pow((rr - 0.48) / 0.11, 2.0));
  float outer = exp(-pow((rr - 0.62) / 0.09, 2.0)) * 0.6;
  float inner = exp(-pow(rr / 0.42, 2.0)) * 0.35;
  vec3 col = vec3(0.25, 0.85, 1.0) * inner
    + vec3(1.0, 0.78, 0.35) * shell * (0.7 + 0.6 * n)
    + vec3(1.0, 0.25, 0.3) * outer * (0.6 + 0.8 * n);
  col += vec3(0.9, 0.95, 1.0) * exp(-r * r * 900.0) * 3.0; // the white dwarf
  col *= 1.0 - smoothstep(0.75, 1.0, r);
  gl_FragColor = vec4(col, 1.0);
}
`;

function bake(gl: THREE.WebGLRenderer, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, size: number) {
  const rt = new THREE.WebGLRenderTarget(size, size, { type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const mat = new THREE.ShaderMaterial({ vertexShader: bakeVertex, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  const sc = new THREE.Scene();
  sc.add(mesh);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const prev = gl.getRenderTarget();
  gl.setRenderTarget(rt);
  gl.clear();
  gl.render(sc, cam);
  gl.setRenderTarget(prev);
  mat.dispose();
  mesh.geometry.dispose();
  return rt;
}

interface CloudSpec {
  position: [number, number, number];
  size: number;
  rotation: number;
  opacity: number;
  ring?: boolean;
  colors?: [string, string, string];
  seed: number;
  stretch?: number;
}

function NebulaCloud({ spec }: { spec: CloudSpec }) {
  const quality = useAppStore((s) => s.quality);
  const gl = useThree((s) => s.gl);
  const rt = useMemo(() => {
    const size = quality === 'high' ? 512 : 256;
    if (spec.ring) return bake(gl, ringFragment, { uSeed: { value: spec.seed } }, size);
    const [a, b, c] = spec.colors ?? ['#ff4f8b', '#7a3cff', '#ffd2a6'];
    return bake(
      gl,
      cloudFragment,
      {
        uA: { value: new THREE.Color(a) },
        uB: { value: new THREE.Color(b) },
        uC: { value: new THREE.Color(c) },
        uSeed: { value: spec.seed },
        uStretch: { value: spec.stretch ?? 1 },
      },
      size,
    );
  }, [gl, quality, spec]);
  useEffect(() => () => rt.dispose(), [rt]);

  return (
    <Billboard position={spec.position}>
      <mesh rotation={[0, 0, spec.rotation]}>
        <planeGeometry args={[spec.size, spec.size]} />
        <meshBasicMaterial map={rt.texture} transparent opacity={spec.opacity} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
    </Billboard>
  );
}

/* ------------------------------------------- Small bodies ------------------------------------------- */

const beamVertex = /* glsl */ `
varying float vAlong;
varying float vFacing;
void main() {
  vAlong = uv.y;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  // 1 where the cone's surface faces us (its middle), 0 at its silhouette edges.
  vFacing = abs(dot(n, normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}
`;
const beamFragment = /* glsl */ `
uniform vec3 uColor;
varying float vAlong;
varying float vFacing;
void main() {
  // The narrow end (uv.y = 0) sits at the star: bright there, fading out along the beam and
  // toward the edges, so it reads as a glow rather than a solid cone.
  float a = pow(1.0 - vAlong, 2.2) * pow(vFacing, 2.5);
  gl_FragColor = vec4(uColor * a * 0.75, 1.0);
}
`;

/** A pulsar: a tiny hot star whose two beams sweep round a tilted axis. */
function Pulsar({ position }: { position: [number, number, number] }) {
  const tex = useMemo(() => glowTexture(), []);
  const spinner = useRef<THREE.Group>(null);
  const beams = useRef<THREE.Group>(null);
  const core = useRef<THREE.Sprite>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: beamVertex,
        fragmentShader: beamFragment,
        uniforms: { uColor: { value: new THREE.Color('#8fd8ff') } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame((_, dt) => {
    if (!spinner.current) return;
    const speed = motion.reduced ? 0.15 : 2.2;
    spinner.current.rotation.y += Math.min(dt, 0.05) * speed;
    deepState.pulsarSpin = speed;
    // Tell the physics where the beams point (last frame's matrix is close enough).
    if (beams.current) deepState.beamAxis.set(0, 1, 0).transformDirection(beams.current.matrixWorld);
    // The core flashes when a beam points our way.
    if (core.current) {
      const flash = Math.pow(Math.abs(Math.cos(spinner.current.rotation.y)), 24);
      const s = 30 + flash * 60;
      core.current.scale.set(s, s, 1);
    }
  });
  const BEAM = 420;
  return (
    <group position={position} rotation={[0.5, 0, 0.35]}>
      <group ref={spinner}>
        <group ref={beams} rotation={[0, 0, 0.42]}>
          {[1, -1].map((dir) => (
            <mesh key={dir} material={material} position={[0, (dir * BEAM) / 2, 0]} rotation={[dir > 0 ? 0 : Math.PI, 0, 0]}>
              {/* The narrow bottom end sits at the star; the lower beam is flipped to match. */}
              <cylinderGeometry args={[24, 0.6, BEAM, 20, 1, true]} />
            </mesh>
          ))}
        </group>
      </group>
      <sprite ref={core} scale={[30, 30, 1]}>
        <spriteMaterial map={tex} color="#d6f1ff" transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      {/* The neutron star itself: tiny, white hot. */}
      <mesh>
        <sphereGeometry args={[2.4, 24, 16]} />
        <meshBasicMaterial color="#eef8ff" toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Two stars, one blue-white and one orange, circling each other. */
function BinaryStars({ position }: { position: [number, number, number] }) {
  const tex = useMemo(() => glowTexture(), []);
  const pair = useRef<THREE.Group>(null);
  const a = useRef<THREE.Group>(null);
  const b = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (pair.current && !motion.reduced) pair.current.rotation.y += Math.min(dt, 0.05) * 0.12;
    a.current?.getWorldPosition(deepState.stars[0]);
    b.current?.getWorldPosition(deepState.stars[1]);
  });
  return (
    <group position={position} rotation={[0.35, 0, 0.2]}>
      <group ref={pair}>
        <group ref={a} position={[-14, 0, 0]}>
          <sprite scale={[30, 30, 1]}>
            <spriteMaterial map={tex} color="#bfe0ff" transparent depthWrite={false} blending={THREE.AdditiveBlending} />
          </sprite>
          <mesh>
            <sphereGeometry args={[deepState.starRadius[0], 32, 20]} />
            <meshBasicMaterial color="#e4f2ff" toneMapped={false} />
          </mesh>
        </group>
        <group ref={b} position={[22, 0, 0]}>
          <sprite scale={[22, 22, 1]}>
            <spriteMaterial map={tex} color="#ffb070" transparent depthWrite={false} blending={THREE.AdditiveBlending} />
          </sprite>
          <mesh>
            <sphereGeometry args={[deepState.starRadius[1], 32, 20]} />
            <meshBasicMaterial color="#ffd2a0" toneMapped={false} />
          </mesh>
        </group>
      </group>
      <sprite scale={[110, 70, 1]}>
        <spriteMaterial map={tex} color="#7f8fff" transparent opacity={0.12} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
    </group>
  );
}

/* --------------------------------------------- Layout --------------------------------------------- */

// The opening view looks from +z toward the sun, so the black hole and the big spiral sit in frame.
const GALAXIES: GalaxyProps[] = [
  { position: [720, 250, -480], rotation: [1.05, 0.3, 0.25], size: 330, arms: 2, seed: 11, core: '#ffd9a0', arm: '#7fa8ff' },
  { position: [-380, -140, 930], rotation: [0.1, 0.5, 0.12], size: 300, arms: 3, seed: 29, core: '#ffe6c4', arm: '#9fb4ff', twist: 4.2 },
  { position: [920, -320, 360], rotation: [0.4, 0, 0.6], size: 120, arms: 0, seed: 47, core: '#ffcf99', arm: '#ffcf99' },
  { position: [-880, 420, -260], rotation: [0.9, 0.4, 0.7], size: 150, arms: 4, seed: 63, core: '#fff0d6', arm: '#b39bff', twist: 5, spin: 0.01 },
];

const CLOUDS: CloudSpec[] = [
  { position: [180, 400, -860], size: 620, rotation: 0.4, opacity: 0.55, seed: 3.1, colors: ['#ff3f7a', '#6a2bff', '#ffd0b0'] },
  { position: [-940, -60, 260], size: 680, rotation: -0.6, opacity: 0.45, seed: 7.7, colors: ['#18c8c8', '#2457ff', '#d0fff6'], stretch: 1.4 },
  { position: [640, -260, 760], size: 560, rotation: 1.1, opacity: 0.5, seed: 12.4, colors: ['#ff7a2f', '#b0203f', '#ffe1a6'] },
  { position: [-640, 440, -40], size: 150, rotation: 0.3, opacity: 0.9, seed: 2.2, ring: true },
];

/* ------------------------------------------- Wormhole ------------------------------------------- */

const wormFragment = /* glsl */ `
${noiseGLSL}
uniform float uTime;
varying vec2 vUv;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float a = atan(vUv.y, vUv.x);
  // Arms that wind tighter toward the throat and turn over time.
  float twist = a + 3.2 / (r + 0.18) - uTime * 0.9;
  float arms = 0.5 + 0.5 * sin(twist * 3.0);
  float n = snoise(vec3(cos(twist) * r * 3.0, sin(twist) * r * 3.0, uTime * 0.2)) * 0.5 + 0.5;
  float body = smoothstep(1.0, 0.35, r) * (0.35 + 0.65 * arms * n);
  vec3 violet = vec3(0.62, 0.38, 1.0);
  vec3 blue = vec3(0.25, 0.55, 1.0);
  vec3 col = mix(blue, violet, arms) * body;
  // The throat: light from somewhere else, bright and pale.
  float throat = smoothstep(0.3, 0.0, r);
  col += vec3(0.85, 0.9, 1.0) * throat * 1.4;
  // A dark lip around the throat makes it read as a hole.
  col *= 1.0 - 0.7 * smoothstep(0.12, 0.26, r) * smoothstep(0.42, 0.26, r);
  float alpha = clamp(body + throat, 0.0, 1.0) * smoothstep(1.0, 0.8, r);
  gl_FragColor = vec4(col, alpha);
}
`;

function Wormhole({ body }: { body: DeepBody }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: bhVertex,
        fragmentShader: wormFragment,
        uniforms: { uTime: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame((state) => {
    material.uniforms.uTime.value = motion.reduced ? 0 : state.clock.elapsedTime;
  });
  const tex = useMemo(() => glowTexture(), []);
  return (
    <group position={body.position}>
      <Billboard>
        <mesh material={material}>
          <planeGeometry args={[52, 52]} />
        </mesh>
      </Billboard>
      <sprite scale={[110, 110, 1]}>
        <spriteMaterial map={tex} color="#9a7bff" transparent opacity={0.25} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
    </group>
  );
}

/* ------------------------------------------- Labels ------------------------------------------- */

/** Name and distance over each far body, so they can be found from home. */
function DeepLabel({ body }: { body: DeepBody }) {
  const dist = useRef<HTMLSpanElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const last = useRef(0);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (t - last.current < 0.25) return;
    last.current = t;
    const d = shipState.position.distanceTo(body.position);
    if (dist.current) dist.current.textContent = `${Math.round(d)} km`;
    // Hide once you are right there: the body speaks for itself.
    if (wrap.current) wrap.current.style.opacity = d < body.arrive * 0.6 || hazard.dying ? '0' : '1';
  });
  const lift = body.kind === 'blackhole' ? 140 : body.kind === 'binary' ? 50 : body.kind === 'pulsar' ? 24 : 34;
  return (
    <Html position={[body.position.x, body.position.y + lift, body.position.z]} center zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
      <div className="deep-label" ref={wrap} style={{ '--c': body.color } as React.CSSProperties}>
        <b>{body.name}</b>
        <span ref={dist} />
      </div>
    </Html>
  );
}

export function DeepSpace() {
  return (
    <group>
      {CLOUDS.map((c, i) => (
        <NebulaCloud key={i} spec={c} />
      ))}
      {GALAXIES.map((g) => (
        <Galaxy key={g.seed} {...g} />
      ))}
      <BlackHole position={deepById.abyss.position.toArray()} size={260} />
      <Pulsar position={deepById.lighthouse.position.toArray()} />
      <BinaryStars position={deepById.twins.position.toArray()} />
      <Wormhole body={deepById.gate} />
      {DEEP_BODIES.map((b) => (
        <DeepLabel key={b.id} body={b} />
      ))}
    </group>
  );
}
