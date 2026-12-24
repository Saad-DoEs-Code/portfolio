import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useContent } from '@/store/useContent';
import { useAppStore } from '@/store/useAppStore';
import { shipState } from '@/store/shipState';
import { audio } from '@/audio/AudioEngine';
import { sharedRock, rockMaterial } from './rockGeometry';

/* ---------- Laser pool (module-level so the ship can fire without prop drilling) ---------- */
const LASER_COUNT = 40;
const LASER_SPEED = 120;
const lasers = {
  pos: Array.from({ length: LASER_COUNT }, () => new THREE.Vector3()),
  vel: Array.from({ length: LASER_COUNT }, () => new THREE.Vector3()),
  quat: Array.from({ length: LASER_COUNT }, () => new THREE.Quaternion()),
  life: new Float32Array(LASER_COUNT),
};
const FWD = new THREE.Vector3(0, 0, -1);
const tmp = new THREE.Vector3();

export function spawnLaser(pos: THREE.Vector3, quat: THREE.Quaternion, shipVel: THREE.Vector3) {
  let i = lasers.life.findIndex((l) => l <= 0);
  if (i < 0) i = 0;
  lasers.pos[i].copy(pos);
  lasers.quat[i].copy(quat);
  lasers.vel[i].copy(FWD).applyQuaternion(quat).multiplyScalar(LASER_SPEED).add(shipVel);
  lasers.life[i] = 1.4;
}

/* ---------- Asteroid belts ---------- */
interface Belt {
  rMin: number;
  rMax: number;
  count: number;
  /** Share of rocks that carry ore. */
  ore: number;
}
const BELTS_HIGH: Belt[] = [
  { rMin: 39.5, rMax: 43.5, count: 260, ore: 0.16 },
  { rMin: 69, rMax: 74.5, count: 220, ore: 0.24 },
];
const BELTS_LOW: Belt[] = [
  { rMin: 39.5, rMax: 43.5, count: 110, ore: 0.2 },
  { rMin: 69, rMax: 74.5, count: 90, ore: 0.3 },
];

const EXPLOSIONS = 10;

/* ---------- Ore fragments: dropped by ore rocks, pulled in by the ship ---------- */
const FRAG_COUNT = 16;
const FRAG_LIFE = 45;
const fragments = {
  pos: Array.from({ length: FRAG_COUNT }, () => new THREE.Vector3()),
  vel: Array.from({ length: FRAG_COUNT }, () => new THREE.Vector3()),
  alive: new Uint8Array(FRAG_COUNT),
  born: new Float32Array(FRAG_COUNT),
};
function spawnFragment(at: THREE.Vector3, t: number) {
  let i = Array.from(fragments.alive).findIndex((a) => !a);
  if (i < 0) i = 0;
  fragments.pos[i].copy(at);
  fragments.vel[i].set((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 2);
  fragments.alive[i] = 1;
  fragments.born[i] = t;
}

/* ---------- Collision query for the ship (module-level so Ship.tsx can call it) ---------- */
interface Field {
  total: number;
  angle: Float32Array;
  radius: Float32Array;
  y: Float32Array;
  scale: Float32Array;
  alive: Uint8Array;
  artifactIndex: number;
  belts: Belt[];
}
let field: Field | null = null;
const cn = new THREE.Vector3();

/**
 * Sphere-vs-sphere test of the ship against every live asteroid near its belt.
 * Pushes `pos` out of any overlap and reflects `vel`. Returns the impact speed, or 0.
 */
export function collideAsteroids(pos: THREE.Vector3, vel: THREE.Vector3, shipR: number): number {
  if (!field) return 0;
  const r = Math.hypot(pos.x, pos.z);
  const near = field.belts.some((b) => r > b.rMin - 4 && r < b.rMax + 4) && Math.abs(pos.y) < 5;
  if (!near) return 0;
  let impact = 0;
  for (let k = 0; k < field.total; k++) {
    if (!field.alive[k] || k === field.artifactIndex) continue;
    const a = field.angle[k];
    const cx = Math.cos(a) * field.radius[k];
    const cz = Math.sin(a) * field.radius[k];
    const cy = field.y[k];
    const rad = Math.max(field.scale[k * 3], field.scale[k * 3 + 1], field.scale[k * 3 + 2]) * 0.95 + shipR;
    const dx = pos.x - cx;
    const dy = pos.y - cy;
    const dz = pos.z - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= rad * rad || d2 < 1e-6) continue;
    const d = Math.sqrt(d2);
    cn.set(dx / d, dy / d, dz / d);
    pos.set(cx + cn.x * rad, cy + cn.y * rad, cz + cn.z * rad);
    const vn = vel.dot(cn);
    if (vn < 0) {
      impact = Math.max(impact, -vn);
      vel.addScaledVector(cn, -1.4 * vn);
      vel.multiplyScalar(0.75);
    }
  }
  return impact;
}

export function Asteroids() {
  const quality = useAppStore((s) => s.quality);
  const belts = quality === 'high' ? BELTS_HIGH : BELTS_LOW;
  const total = belts.reduce((n, b) => n + b.count, 0);

  const rocks = useRef<THREE.InstancedMesh>(null);
  const laserMesh = useRef<THREE.InstancedMesh>(null);
  const fragMesh = useRef<THREE.InstancedMesh>(null);
  const artifact = useRef<THREE.Mesh>(null);
  const explosionGroup = useRef<THREE.Group>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const rockMat = useMemo(() => rockMaterial({ scale: 1.6, strength: 1 }), []);
  useEffect(() => () => rockMat.dispose(), [rockMat]);

  const data = useMemo(() => {
    const angle = new Float32Array(total);
    const radius = new Float32Array(total);
    const y = new Float32Array(total);
    const speed = new Float32Array(total);
    const scale = new Float32Array(total * 3);
    const spin = new Float32Array(total);
    const ore = new Uint8Array(total);
    const axis = Array.from({ length: total }, () => new THREE.Vector3().randomDirection());
    const alive = new Uint8Array(total).fill(1);
    const respawn = new Float32Array(total);
    let i = 0;
    for (const b of belts) {
      for (let k = 0; k < b.count; k++, i++) {
        angle[i] = Math.random() * Math.PI * 2;
        radius[i] = b.rMin + Math.random() * (b.rMax - b.rMin);
        y[i] = (Math.random() - 0.5) * 2.2;
        speed[i] = (0.01 + Math.random() * 0.012) * (b.rMin < 50 ? 1 : 0.7);
        const base = 0.25 + Math.pow(Math.random(), 2) * 1.1;
        scale[i * 3] = base * (0.7 + Math.random() * 0.6);
        scale[i * 3 + 1] = base * (0.7 + Math.random() * 0.6);
        scale[i * 3 + 2] = base * (0.7 + Math.random() * 0.6);
        spin[i] = (Math.random() - 0.5) * 1.2;
        ore[i] = Math.random() < b.ore ? 1 : 0;
      }
    }
    const d = { angle, radius, y, speed, scale, spin, ore, axis, alive, respawn, artifactIndex: Math.floor(belts[0].count * 0.37) };
    field = { total, angle, radius, y, scale, alive, artifactIndex: d.artifactIndex, belts };
    if (import.meta.env.DEV) (window as unknown as { __asteroids: Field & { ore: Uint8Array } }).__asteroids = { ...field, ore };
    return d;
  }, [belts, total]);

  const explosions = useMemo(
    () => Array.from({ length: EXPLOSIONS }, () => ({ t: 1, pos: new THREE.Vector3(), color: new THREE.Color('#ffb86b'), size: 1 })),
    [],
  );

  useEffect(() => {
    const m = rocks.current;
    if (!m) return;
    const c = new THREE.Color();
    for (let i = 0; i < total; i++) {
      const g = 0.35 + Math.random() * 0.35;
      // Ore rocks carry a warm amber vein tint so a sharp eye can pick them out.
      if (data.ore[i]) c.setRGB(g * 1.35, g * 0.95, g * 0.55);
      else c.setRGB(g * 1.05, g * 0.95, g * 1.1);
      m.setColorAt(i, c);
    }
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [total, data]);

  const boom = (pos: THREE.Vector3, color: string, size: number) => {
    const e = explosions.reduce((best, x) => (x.t > best.t ? x : best), explosions[0]);
    e.t = 0;
    e.pos.copy(pos);
    e.color.set(color);
    e.size = size;
  };

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const t = state.clock.elapsedTime;
    const m = rocks.current;
    const store = useAppStore.getState();

    // Asteroids
    if (m) {
      for (let i = 0; i < total; i++) {
        if (!data.alive[i]) {
          if (t > data.respawn[i]) data.alive[i] = 1;
          else {
            dummy.scale.setScalar(0);
            dummy.updateMatrix();
            m.setMatrixAt(i, dummy.matrix);
            continue;
          }
        }
        data.angle[i] += data.speed[i] * dt;
        const a = data.angle[i];
        dummy.position.set(Math.cos(a) * data.radius[i], data.y[i], Math.sin(a) * data.radius[i]);
        dummy.quaternion.setFromAxisAngle(data.axis[i], t * data.spin[i]);
        if (i === data.artifactIndex) {
          dummy.scale.setScalar(0);
        } else {
          dummy.scale.set(data.scale[i * 3], data.scale[i * 3 + 1], data.scale[i * 3 + 2]);
        }
        dummy.updateMatrix();
        m.setMatrixAt(i, dummy.matrix);
      }
      m.instanceMatrix.needsUpdate = true;
    }

    // Artifact
    const ai = data.artifactIndex;
    if (artifact.current) {
      const a = data.angle[ai];
      artifact.current.visible = !store.artifactFound;
      artifact.current.position.set(Math.cos(a) * data.radius[ai], data.y[ai], Math.sin(a) * data.radius[ai]);
      artifact.current.rotation.y = t * 1.2;
      artifact.current.rotation.x = Math.sin(t) * 0.4;
    }

    // Lasers + collisions
    const lm = laserMesh.current;
    for (let i = 0; i < LASER_COUNT; i++) {
      if (lasers.life[i] <= 0) {
        if (lm) {
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          lm.setMatrixAt(i, dummy.matrix);
        }
        continue;
      }
      lasers.life[i] -= dt;
      lasers.pos[i].addScaledVector(lasers.vel[i], dt);
      const p = lasers.pos[i];

      // Only test asteroids when the laser is near a belt.
      const r = Math.hypot(p.x, p.z);
      const nearBelt = belts.some((b) => r > b.rMin - 3 && r < b.rMax + 3) && Math.abs(p.y) < 4;
      if (nearBelt) {
        if (!store.artifactFound) {
          const a = data.angle[ai];
          tmp.set(Math.cos(a) * data.radius[ai], data.y[ai], Math.sin(a) * data.radius[ai]);
          if (tmp.distanceToSquared(p) < 2.2) {
            lasers.life[i] = 0;
            store.foundArtifact();
            store.addScore(250);
            store.notify('Golden core recovered, +250');
            boom(tmp, '#ffd166', 4);
            audio.playArtifact();
            continue;
          }
        }
        for (let k = 0; k < total; k++) {
          if (!data.alive[k] || k === ai) continue;
          const a = data.angle[k];
          const dx = Math.cos(a) * data.radius[k] - p.x;
          const dz = Math.sin(a) * data.radius[k] - p.z;
          const dy = data.y[k] - p.y;
          const rad = Math.max(data.scale[k * 3], data.scale[k * 3 + 2]) + 0.45;
          if (dx * dx + dy * dy + dz * dz < rad * rad) {
            data.alive[k] = 0;
            data.respawn[k] = t + 25;
            lasers.life[i] = 0;
            store.addScore(10);
            tmp.set(Math.cos(a) * data.radius[k], data.y[k], Math.sin(a) * data.radius[k]);
            boom(tmp, data.ore[k] ? '#f0b453' : '#ffb86b', 0.8 + rad);
            if (data.ore[k]) spawnFragment(tmp, t);
            audio.playExplosion();
            break;
          }
        }
      }

      if (lm) {
        dummy.position.copy(lasers.pos[i]);
        dummy.quaternion.copy(lasers.quat[i]);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        lm.setMatrixAt(i, dummy.matrix);
      }
    }
    if (lm) lm.instanceMatrix.needsUpdate = true;

    // Fragments: drift, get pulled toward the ship, get collected.
    const fm = fragMesh.current;
    const ship = shipState.position;
    for (let i = 0; i < FRAG_COUNT; i++) {
      if (!fragments.alive[i] || t - fragments.born[i] > FRAG_LIFE) {
        fragments.alive[i] = 0;
        if (fm) {
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          fm.setMatrixAt(i, dummy.matrix);
        }
        continue;
      }
      const p = fragments.pos[i];
      const v = fragments.vel[i];
      const toShip = tmp.subVectors(ship, p);
      const d = toShip.length();
      if (d < 9 && !shipState.warping) {
        v.addScaledVector(toShip.multiplyScalar(1 / Math.max(d, 0.001)), 40 * dt);
      }
      v.multiplyScalar(Math.exp(-1.5 * dt));
      p.addScaledVector(v, dt);
      if (d < 2.2 && !shipState.warping) {
        fragments.alive[i] = 0;
        const before = useAppStore.getState();
        before.addFragment();
        const after = useAppStore.getState();
        audio.playPickup(after.fragments);
        if (after.unlocked && !before.unlocked) {
          after.notify('Vault located. A new world is on your map');
          audio.playArtifact();
        } else {
          after.notify(`Ore fragment ${after.fragments}/${useContent.getState().site.fragmentsToUnlock}`);
        }
        continue;
      }
      if (fm) {
        const age = t - fragments.born[i];
        const bob = Math.sin(t * 3 + i) * 0.15;
        dummy.position.set(p.x, p.y + bob, p.z);
        dummy.rotation.set(t * 1.5, t * 2.1 + i, 0);
        const s = age < 0.3 ? age / 0.3 : age > FRAG_LIFE - 2 ? (FRAG_LIFE - age) / 2 : 1;
        dummy.scale.setScalar(0.35 * Math.max(0, s));
        dummy.updateMatrix();
        fm.setMatrixAt(i, dummy.matrix);
      }
    }
    if (fm) fm.instanceMatrix.needsUpdate = true;

    // Explosions
    const eg = explosionGroup.current;
    if (eg) {
      explosions.forEach((e, i) => {
        const mesh = eg.children[i] as THREE.Mesh;
        if (e.t >= 1) {
          mesh.visible = false;
          return;
        }
        e.t += dt * 2.2;
        mesh.visible = true;
        mesh.position.copy(e.pos);
        const s = e.size * (0.3 + e.t * 2.2);
        mesh.scale.setScalar(s);
        const mat = mesh.material as THREE.MeshBasicMaterial;
        mat.color.copy(e.color);
        mat.opacity = (1 - e.t) * 0.9;
      });
    }
  });

  return (
    <group>
      <instancedMesh ref={rocks} args={[undefined, undefined, total]} frustumCulled={false}>
        {quality === 'high' ? (
          <primitive object={sharedRock({ detail: 2, seed: 4, lumpiness: 0.32, craters: 9, stretch: 1.25 })} attach="geometry" />
        ) : (
          <dodecahedronGeometry args={[1, 0]} />
        )}
        {quality === 'high' ? <primitive object={rockMat} attach="material" /> : <meshStandardMaterial roughness={0.95} metalness={0.05} flatShading />}
      </instancedMesh>

      <instancedMesh ref={laserMesh} args={[undefined, undefined, LASER_COUNT]} frustumCulled={false}>
        <cylinderGeometry args={[0.035, 0.035, 1.4, 6]} onUpdate={(g) => g.rotateX(Math.PI / 2)} />
        <meshBasicMaterial color="#7cf5ff" toneMapped={false} transparent opacity={0.95} blending={THREE.AdditiveBlending} depthWrite={false} />
      </instancedMesh>

      <instancedMesh ref={fragMesh} args={[undefined, undefined, FRAG_COUNT]} frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#f0b453" emissive="#f0b453" emissiveIntensity={1.6} metalness={0.6} roughness={0.3} />
      </instancedMesh>

      <mesh ref={artifact}>
        <octahedronGeometry args={[0.9, 0]} />
        <meshStandardMaterial color="#ffd166" emissive="#ffb000" emissiveIntensity={1.8} metalness={0.9} roughness={0.2} />
      </mesh>

      <group ref={explosionGroup}>
        {explosions.map((_, i) => (
          <mesh key={i} visible={false}>
            <sphereGeometry args={[1, 16, 16]} />
            <meshBasicMaterial color="#ffb86b" transparent opacity={0.8} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/**
 * The live rock closest to the line from `origin` along `dir` (unit), within `cone` radians and
 * `range`. Writes its centre into `out`. Used by the gentle aim assist.
 */
export function rockNearLine(origin: THREE.Vector3, dir: THREE.Vector3, cone: number, range: number, out: THREE.Vector3): boolean {
  if (!field) return false;
  let best = cone;
  let found = false;
  for (let k = 0; k < field.total; k++) {
    if (!field.alive[k] || k === field.artifactIndex) continue;
    const a = field.angle[k];
    const x = Math.cos(a) * field.radius[k] - origin.x;
    const y = field.y[k] - origin.y;
    const z = Math.sin(a) * field.radius[k] - origin.z;
    const d = Math.hypot(x, y, z);
    if (d > range || d < 2) continue;
    const ahead = (x * dir.x + y * dir.y + z * dir.z) / d;
    if (ahead < 0.95) continue;
    // Angle to the rock's edge, not its centre, so big rocks are easier to lock.
    const angle = Math.acos(Math.min(1, ahead)) - Math.atan(field.scale[k * 3] / d);
    if (angle < best) {
      best = angle;
      found = true;
      out.set(x + origin.x, y + origin.y, z + origin.z);
    }
  }
  return found;
}
