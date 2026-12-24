import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { live, duel, now, useLive, EMOTES, INTERP_DELAY, type EchoTrack, type RemotePilot } from '@/net/live';
import { paintById } from '@/store/progress';
import { shipState, SHIP_SCALE } from '@/store/shipState';
import { useAppStore } from '@/store/useAppStore';
import { ShipModel } from './ShipModel';

const FLAG_BOOST = 1;
const FLAG_AWAY = 2;
const FWD = new THREE.Vector3(0, 0, -1);
const Z = new THREE.Vector3(0, 0, 1);
const tmpV = new THREE.Vector3();
const tmpW = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const HIT_RADIUS = 2.1;
const BOLT_LIFE = 1.4;
const BOLT_SPEED = 120;
/** Beyond this, a remote ship's name tag has faded out. */
const TAG_RANGE = 130;

/* ------------------------------------------------------------------ bolt pools */

interface Bolt {
  pos: THREE.Vector3;
  prev: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  color: THREE.Color;
  /** Shooter id for other pilots' shots; null for the visitor's own duel shots. */
  owner: string | null;
}
const makePool = (n: number): Bolt[] =>
  Array.from({ length: n }, () => ({ pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, color: new THREE.Color(), owner: null }));
const REMOTE_BOLTS = 64;
const MY_BOLTS = 32;
const remoteBolts = makePool(REMOTE_BOLTS);
const myBolts = makePool(MY_BOLTS);
const FOE_COLOR = new THREE.Color('#ff5d6d');
const MY_COLOR = new THREE.Color('#7cf5ff');

function freeSlot(pool: Bolt[]) {
  let best = 0;
  for (let i = 0; i < pool.length; i++) {
    if (pool[i].life <= 0) return pool[i];
    if (pool[i].life < pool[best].life) best = i;
  }
  return pool[best];
}

/** The visitor's own shot during a duel. */
export function spawnDuelBolt(pos: THREE.Vector3, quat: THREE.Quaternion, shipVel: THREE.Vector3) {
  const b = freeSlot(myBolts);
  b.pos.copy(pos);
  b.prev.copy(pos);
  const speed = shipVel.length();
  b.vel.copy(FWD).applyQuaternion(quat).multiplyScalar(BOLT_SPEED).addScaledVector(shipVel, speed > 60 ? 60 / speed : 1);
  b.life = BOLT_LIFE;
  b.color.copy(MY_COLOR);
  b.owner = null;
}

/* ------------------------------------------------------------------ interpolation */

/** Cubic Hermite between two samples, using their velocities as tangents: smooth curves, not corners. */
function hermite(out: THREE.Vector3, p0: THREE.Vector3, v0: THREE.Vector3, p1: THREE.Vector3, v1: THREE.Vector3, k: number, span: number) {
  const k2 = k * k;
  const k3 = k2 * k;
  const h00 = 2 * k3 - 3 * k2 + 1;
  const h10 = k3 - 2 * k2 + k;
  const h01 = -2 * k3 + 3 * k2;
  const h11 = k3 - k2;
  out.set(
    h00 * p0.x + h10 * v0.x * span + h01 * p1.x + h11 * v1.x * span,
    h00 * p0.y + h10 * v0.y * span + h01 * p1.y + h11 * v1.y * span,
    h00 * p0.z + h10 * v0.z * span + h01 * p1.z + h11 * v1.z * span,
  );
  return out;
}

/** Pose of a remote pilot slightly in the past. Returns the latest flags, or -1 if there is nothing to show. */
function samplePilot(p: RemotePilot, t: number): number {
  const s = p.samples;
  if (!s.length) return -1;
  const last = s[s.length - 1];
  if (t - last.t > 3) return -1; // gone quiet
  while (s.length > 2 && s[1].t < t - 1) s.shift();
  if (t <= s[0].t) {
    p.pos.copy(s[0].p);
    p.quat.copy(s[0].q);
    p.speed = s[0].v.length();
    return s[0].f;
  }
  for (let i = s.length - 1; i > 0; i--) {
    const a = s[i - 1];
    const b = s[i];
    if (t >= a.t && t <= b.t) {
      const span = b.t - a.t || 0.1;
      const k = (t - a.t) / span;
      // A teleport (respawn, warp end) would bend the curve wildly; just cut to it.
      if (a.p.distanceToSquared(b.p) > 80 * 80) p.pos.copy(k < 0.5 ? a.p : b.p);
      else hermite(p.pos, a.p, a.v, b.p, b.v, k, span);
      p.quat.slerpQuaternions(a.q, b.q, k);
      p.speed = tmpV.lerpVectors(a.v, b.v, k).length();
      return b.f;
    }
  }
  // Ahead of the newest sample: coast along its velocity briefly, then hold.
  const ahead = Math.min(t - last.t, 0.25);
  p.pos.copy(last.p).addScaledVector(last.v, ahead);
  p.quat.copy(last.q);
  p.speed = last.v.length();
  return last.f;
}

/* ------------------------------------------------------------------ ships */

function useEngine() {
  const engine = useRef<THREE.Mesh>(null);
  const exhaust = useRef<THREE.Mesh>(null);
  const body = useRef<THREE.Group>(null);
  const bank = useRef({ heading: null as number | null, rate: 0, roll: 0, vel: 0 });
  const update = (q: THREE.Quaternion, throttle: number, t: number, dt: number) => {
    const flicker = 0.9 + Math.sin(t * 40) * 0.05 + Math.sin(t * 23) * 0.05;
    if (engine.current) engine.current.scale.setScalar((0.5 + throttle * 0.9) * flicker);
    if (exhaust.current) {
      exhaust.current.scale.set(0.8 + throttle * 0.5, 0.8 + throttle * 0.5, 0.6 + throttle * 2.6);
      (exhaust.current.material as THREE.MeshBasicMaterial).opacity = 0.25 + throttle * 0.6;
    }
    // Same banking as the visitor's own ship: lean into turns, measured from the heading.
    const b = bank.current;
    const f = tmpW.copy(FWD).applyQuaternion(q);
    const heading = Math.atan2(f.x, -f.z);
    if (b.heading !== null && dt > 0) {
      let dh = heading - b.heading;
      if (dh > Math.PI) dh -= Math.PI * 2;
      if (dh < -Math.PI) dh += Math.PI * 2;
      b.rate += (dh / dt - b.rate) * (1 - Math.exp(-6 * dt));
    }
    b.heading = heading;
    const target = THREE.MathUtils.clamp(b.rate * 0.26, -0.4, 0.4);
    b.vel += (30 * (target - b.roll) - 2 * Math.sqrt(30) * b.vel) * dt;
    b.roll += b.vel * dt;
    if (body.current) body.current.rotation.z = b.roll;
  };
  return { engine, exhaust, body, update };
}

function RemoteShip({ id, paint, name }: { id: string; paint: string; name: string }) {
  const say = useLive((s) => s.emotes[id]);
  const group = useRef<THREE.Group>(null);
  const tag = useRef<HTMLDivElement>(null);
  const { engine, exhaust, body, update } = useEngine();
  const p = useMemo(() => paintById(paint), [paint]);

  useFrame((state, rawDt) => {
    const g = group.current;
    const pilot = live.pilots.get(id);
    if (!g || !pilot) return;
    const flags = samplePilot(pilot, now() - INTERP_DELAY);
    pilot.visible = flags >= 0 && !(flags & FLAG_AWAY) && !pilot.down;
    g.visible = pilot.visible;
    // drei's Html ignores the group's visibility, so hide the tag itself.
    // In a duel the target bracket marks the foe, so its tag steps aside.
    const foe = duel.active && duel.foeId === id;
    if (tag.current) tag.current.style.display = pilot.visible && !foe ? '' : 'none';
    if (!pilot.visible) return;
    g.position.copy(pilot.pos);
    g.quaternion.copy(pilot.quat);
    const throttle = flags & FLAG_BOOST ? 1 : THREE.MathUtils.clamp(pilot.speed / 40, 0.15, 0.8);
    update(pilot.quat, throttle, state.clock.elapsedTime, Math.min(rawDt, 0.05));

    const el = tag.current;
    if (el) {
      const d = pilot.pos.distanceTo(shipState.position);
      el.style.opacity = String(THREE.MathUtils.clamp(1 - (d - 50) / (TAG_RANGE - 50), 0, 1));
    }
  });

  return (
    <group ref={group} visible={false} scale={SHIP_SCALE}>
      <ShipModel paint={p} bodyRef={body} engineRef={engine} exhaustRef={exhaust} />
      <Html position={[0, 1.6, 0]} center zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
        <div ref={tag} className="pilot-tag" style={{ ['--glow' as string]: p.glow }}>
          {say && (
            <b className="pilot-say" key={say.at}>
              {EMOTES[say.e]}
            </b>
          )}
          <span>{name}</span>
        </div>
      </Html>
    </group>
  );
}

/* ------------------------------------------------------------------ echoes */

function catmull(out: THREE.Vector3, s: number[][], i: number, k: number) {
  const at = (j: number) => s[Math.max(0, Math.min(s.length - 1, j))];
  const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
  const k2 = k * k, k3 = k2 * k;
  for (let c = 0; c < 3; c++) {
    const v = 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * k + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * k2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * k3);
    out.setComponent(c, v);
  }
  return out;
}

/** A recorded flight from an earlier visitor, replayed as a faint ship. */
function EchoShip({ track, delay }: { track: EchoTrack; delay: number }) {
  const group = useRef<THREE.Group>(null);
  const { engine, exhaust, body, update } = useEngine();
  const p = useMemo(() => paintById(track.paint), [track.paint]);
  const play = useRef({ start: now() + delay });
  const mats = useRef<{ m: THREE.Material; base: number }[]>([]);
  const qa = useMemo(() => new THREE.Quaternion(), []);
  const qb = useMemo(() => new THREE.Quaternion(), []);
  const pos = useMemo(() => new THREE.Vector3(), []);
  const prev = useMemo(() => new THREE.Vector3(), []);
  const tag = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list: { m: THREE.Material; base: number }[] = [];
    group.current?.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m && !list.some((x) => x.m === m)) list.push({ m, base: m.opacity });
    });
    mats.current = list;
  }, []);

  useFrame((state, rawDt) => {
    const g = group.current;
    if (!g) return;
    const s = track.s;
    const duration = (s.length - 1) * track.dt;
    const tt = now() - play.current.start;
    const hide = () => {
      g.visible = false;
      if (tag.current) tag.current.style.display = 'none';
    };
    if (tt < 0 || s.length < 4) return hide();
    if (tt > duration) {
      // Rest a while, then fly the path again.
      play.current.start = now() + 4 + Math.random() * 10;
      return hide();
    }
    if (tag.current) tag.current.style.display = '';
    const u = tt / track.dt;
    const i = Math.min(s.length - 2, Math.floor(u));
    const k = u - i;
    prev.copy(pos);
    catmull(pos, s, i, k);
    const a = s[i], b = s[i + 1];
    qa.set(a[3], a[4], a[5], a[6]).normalize();
    qb.set(b[3], b[4], b[5], b[6]).normalize();
    tmpQ.slerpQuaternions(qa, qb, k);
    g.visible = true;
    g.position.copy(pos);
    g.quaternion.copy(tmpQ);
    const dt = Math.min(rawDt, 0.05);
    const speed = dt > 0 ? prev.distanceTo(pos) / dt : 0;
    update(tmpQ, THREE.MathUtils.clamp(speed / 40, 0.15, 0.8), state.clock.elapsedTime, dt);
    const alpha = THREE.MathUtils.clamp(Math.min(tt / 1.5, (duration - tt) / 1.5), 0, 1);
    for (const { m, base } of mats.current) m.opacity = base * alpha;
  });

  return (
    <group ref={group} visible={false} scale={SHIP_SCALE}>
      <ShipModel paint={p} bodyRef={body} engineRef={engine} exhaustRef={exhaust} ghost />
      <Html position={[0, 1.5, 0]} center zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}>
        <div ref={tag} className="pilot-tag echo" style={{ display: 'none' }}>
          <span>echo</span>
        </div>
      </Html>
    </group>
  );
}

/* ------------------------------------------------------------------ effects */

const SPARK_COLOR = new THREE.Color('#ffe2a8');
function Bolts() {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const all = useMemo(() => [...remoteBolts, ...myBolts], []);

  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    for (let i = 0; i < all.length; i++) m.setColorAt(i, MY_COLOR);
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [all]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const m = mesh.current;
    // New shots from other pilots.
    while (live.shots.length) {
      const shot = live.shots.shift()!;
      const pilot = live.pilots.get(shot.id);
      if (!pilot?.visible) continue;
      const b = freeSlot(remoteBolts);
      // Start from where the ship is drawn, so the shot leaves its guns rather than a point ahead of it.
      b.pos.copy(pilot.pos).addScaledVector(tmpV.copy(shot.v).normalize(), 1);
      b.prev.copy(b.pos);
      b.vel.copy(shot.v);
      b.life = BOLT_LIFE;
      b.owner = shot.id;
      if (duel.active && shot.id === duel.foeId) b.color.copy(FOE_COLOR);
      else b.color.set(paintById(pilot.paint).glow);
    }
    const foe = duel.active && duel.foeId ? live.pilots.get(duel.foeId) : undefined;
    let colors = false;
    for (let i = 0; i < all.length; i++) {
      const b = all[i];
      if (b.life > 0) {
        b.life -= dt;
        b.prev.copy(b.pos);
        b.pos.addScaledVector(b.vel, dt);
        // Visual only: a bolt that reaches its target vanishes. The relay decides real hits.
        if (b.owner === null && foe?.visible && segmentNear(b.prev, b.pos, foe.pos)) {
          b.life = 0;
          live.sparks.push(foe.pos.clone().lerp(b.pos, 0.5));
        } else if (b.owner !== null && b.owner === duel.foeId && segmentNear(b.prev, b.pos, shipState.position)) {
          b.life = 0;
        }
      }
      if (!m) continue;
      if (b.life <= 0) {
        dummy.scale.setScalar(0);
      } else {
        dummy.position.copy(b.pos);
        dummy.quaternion.setFromUnitVectors(Z, tmpV.copy(b.vel).normalize());
        dummy.scale.setScalar(1);
        m.setColorAt(i, b.color);
        colors = true;
      }
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    if (m) {
      m.instanceMatrix.needsUpdate = true;
      if (colors && m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, all.length]} frustumCulled={false}>
      <cylinderGeometry args={[0.04, 0.04, 1.5, 6]} onUpdate={(g) => g.rotateX(Math.PI / 2)} />
      <meshBasicMaterial toneMapped={false} transparent opacity={0.95} blending={THREE.AdditiveBlending} depthWrite={false} />
    </instancedMesh>
  );
}

function segmentNear(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) {
  const ab = tmpW.subVectors(b, a);
  const len2 = ab.lengthSq();
  const k = len2 < 1e-9 ? 0 : THREE.MathUtils.clamp(tmpV.subVectors(c, a).dot(ab) / len2, 0, 1);
  return tmpV.copy(a).addScaledVector(ab, k).distanceTo(c) <= HIT_RADIUS;
}

/* Explosions and hit sparks: one particle system, one draw call. */
const MAX_PARTICLES = 480;
const FIRE_HOT = new THREE.Color('#fff1c9');
const FIRE = new THREE.Color('#ff9a4d');
const EMBER = new THREE.Color('#d8452a');
const DEBRIS = new THREE.Color('#ffd08a');

const particleVertex = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  uniform float uScale;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    // World-size particles, capped so a blast right at the camera cannot fill the screen.
    gl_PointSize = min(aSize * uScale / max(0.1, -mv.z), 220.0);
    vAlpha = aAlpha;
    vColor = aColor;
  }
`;
const particleFragment = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    float glow = exp(-d * d * 4.0);
    if (d > 1.0 || vAlpha < 0.01) discard;
    gl_FragColor = vec4(vColor * glow * vAlpha, 1.0);
  }
`;

function Particles() {
  const sys = useMemo(() => {
    const pos = new Float32Array(MAX_PARTICLES * 3);
    const color = new Float32Array(MAX_PARTICLES * 3);
    const size = new Float32Array(MAX_PARTICLES);
    const alpha = new Float32Array(MAX_PARTICLES);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(color, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      vertexShader: particleVertex,
      fragmentShader: particleFragment,
      uniforms: { uScale: { value: 400 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const p = {
      vel: Array.from({ length: MAX_PARTICLES }, () => new THREE.Vector3()),
      age: new Float32Array(MAX_PARTICLES).fill(1),
      life: new Float32Array(MAX_PARTICLES).fill(1),
      size0: new Float32Array(MAX_PARTICLES),
      grow: new Float32Array(MAX_PARTICLES),
      drag: new Float32Array(MAX_PARTICLES),
      c0: Array.from({ length: MAX_PARTICLES }, () => new THREE.Color()),
      c1: Array.from({ length: MAX_PARTICLES }, () => new THREE.Color()),
      next: 0,
    };
    return { geo, mat, pos, color, size, alpha, p };
  }, []);
  useEffect(() => () => {
    sys.geo.dispose();
    sys.mat.dispose();
  }, [sys]);

  const emit = (at: THREE.Vector3, speed: number, life: number, size: number, grow: number, drag: number, c0: THREE.Color, c1: THREE.Color) => {
    const { p, pos } = sys;
    const i = p.next;
    p.next = (p.next + 1) % MAX_PARTICLES;
    pos[i * 3] = at.x;
    pos[i * 3 + 1] = at.y;
    pos[i * 3 + 2] = at.z;
    p.vel[i].randomDirection().multiplyScalar(speed * (0.35 + Math.random() * 0.65));
    p.age[i] = 0;
    p.life[i] = life * (0.75 + Math.random() * 0.5);
    p.size0[i] = size * (0.7 + Math.random() * 0.6);
    p.grow[i] = grow;
    p.drag[i] = drag;
    p.c0[i].copy(c0);
    p.c1[i].copy(c1);
  };

  useFrame(({ size: viewport, camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    // Keep particle sizes in world units whatever the window height and field of view.
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 60;
    sys.mat.uniforms.uScale.value = viewport.height / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    while (live.sparks.length) {
      const at = live.sparks.shift()!;
      emit(at, 0, 0.18, 3, 2, 0, FIRE_HOT, FIRE);
      for (let k = 0; k < 10; k++) emit(at, 22, 0.35, 0.35, 0, 3, SPARK_COLOR, FIRE);
    }
    while (live.booms.length) {
      const at = live.booms.shift()!;
      emit(at, 0, 0.35, 20, 1.5, 0, FIRE_HOT, FIRE);
      for (let k = 0; k < 22; k++) emit(at, 9, 1.2, 4.5, 1.8, 2.2, FIRE, EMBER);
      for (let k = 0; k < 40; k++) emit(at, 32, 1.3, 0.6, 0, 1.2, DEBRIS, EMBER);
    }
    const { p, pos, color, size, alpha, geo } = sys;
    const c = tmpColor;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (p.age[i] >= 1) {
        if (alpha[i] !== 0) alpha[i] = 0;
        continue;
      }
      p.age[i] += dt / p.life[i];
      const a = Math.min(1, p.age[i]);
      const v = p.vel[i];
      v.multiplyScalar(Math.exp(-p.drag[i] * dt));
      pos[i * 3] += v.x * dt;
      pos[i * 3 + 1] += v.y * dt;
      pos[i * 3 + 2] += v.z * dt;
      size[i] = p.size0[i] * (1 + p.grow[i] * a);
      alpha[i] = (1 - a) * (1 - a);
      c.copy(p.c0[i]).lerp(p.c1[i], a);
      color[i * 3] = c.r;
      color[i * 3 + 1] = c.g;
      color[i * 3 + 2] = c.b;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aColor.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;
  });

  return <points geometry={sys.geo} material={sys.mat} frustumCulled={false} />;
}
const tmpColor = new THREE.Color();

/** Where the duel foe sits on screen, for the HUD's edge marker. */
type ScreenSpot = typeof duel.screen;

/** Where a pilot sits on screen (or which way to turn), for the HUD's markers. */
function track(sc: ScreenSpot, pilot: RemotePilot | undefined, camera: THREE.Camera) {
  if (!pilot || !pilot.visible) {
    sc.onScreen = false;
    sc.distance = 0;
    return;
  }
  sc.distance = pilot.pos.distanceTo(shipState.position);
  const rel = tmpV.copy(pilot.pos).applyMatrix4(camera.matrixWorldInverse);
  sc.behind = rel.z > 0;
  const ndc = tmpW.copy(pilot.pos).project(camera);
  sc.x = sc.behind ? -ndc.x : ndc.x;
  sc.y = sc.behind ? -ndc.y : ndc.y;
  sc.onScreen = !sc.behind && Math.abs(ndc.x) < 0.95 && Math.abs(ndc.y) < 0.92;
}

function FoeTracker() {
  useFrame(({ camera }) => {
    track(duel.screen, duel.active && duel.foeId ? live.pilots.get(duel.foeId) : undefined, camera);
    const b = live.beacon;
    const on = !!b.id && now() < b.until && !duel.active;
    track(b.screen, on && b.id ? live.pilots.get(b.id) : undefined, camera);
  });
  return null;
}

/* ------------------------------------------------------------------ root */

export function LivePilots() {
  const roster = useLive((s) => s.roster);
  const status = useLive((s) => s.status);
  const launched = useAppStore((s) => s.phase !== 'loading' && s.phase !== 'ready');
  // Echoes keep a quiet system company, and step aside once real pilots are about.
  const inDuel = useLive((s) => !!s.duel);
  // Not during a duel, where a faint ship could be mistaken for the foe.
  const showEchoes = status === 'online' && roster.length < 2 && launched && !inDuel;
  const echoes = showEchoes ? live.echoes : [];
  return (
    <group>
      {roster.map((p) => (
        <RemoteShip key={p.id} id={p.id} paint={p.paint} name={p.name} />
      ))}
      {echoes.map((track, i) => (
        <EchoShip key={`echo-${i}-${track.s.length}`} track={track} delay={2 + i * 9} />
      ))}
      <Bolts />
      <Particles />
      <FoeTracker />
    </group>
  );
}
