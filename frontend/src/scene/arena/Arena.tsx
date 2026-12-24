import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useAppStore } from '@/store/useAppStore';
import { shipState } from '@/store/shipState';
import { motion } from '@/store/layoutState';
import { paintById } from '@/store/progress';
import { audio } from '@/audio/AudioEngine';
import {
  ARENA_RADIUS,
  BEACON_HP,
  BEACON_RADIUS,
  ENEMIES,
  missionById,
  survivalBossScale,
  survivalWave,
  type EnemyType,
} from '@/data/missions';
import { combat, COUNTDOWN, finishRun, say, useArena, type Enemy } from '@/store/arenaState';

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, -1);
const ORIGIN = new THREE.Vector3();
const SHIP_R = 1.2;
const t1 = new THREE.Vector3();
const t2 = new THREE.Vector3();
const t3 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const m1 = new THREE.Matrix4();
const s1 = new THREE.Vector3();
const c1 = new THREE.Color();
const c2 = new THREE.Color();
const WHITE = new THREE.Color('#ffffff');
const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** Instances drawn per enemy type, and the most of one type alive at once. */
const PER_TYPE = 24;
/** When the boss last called in swarmers; -1 until it is enraged. Reset whenever a boss spawns. */
let rageAt = -1;

/* ------------------------------------------- Debris ------------------------------------------- */

interface Rock {
  pos: THREE.Vector3;
  r: number;
  rot: THREE.Euler;
}
/** A fixed field of wreckage: cover to fight around, kept out of the spawn lane and the beacon's ring. */
function makeDebris(count: number): Rock[] {
  const rocks: Rock[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  while (rocks.length < count) {
    const a = rnd() * Math.PI * 2;
    const d = 18 + rnd() * 72;
    const pos = new THREE.Vector3(Math.cos(a) * d, (rnd() - 0.5) * 26, Math.sin(a) * d);
    // Keep the start lane (ship starts at z=42 facing the beacon) clear.
    if (Math.abs(pos.x) < 8 && pos.z > 10 && pos.z < 55) continue;
    const r = 0.8 + rnd() * rnd() * 3.4;
    if (rocks.some((o) => o.pos.distanceTo(pos) < o.r + r + 3)) continue;
    rocks.push({ pos, r, rot: new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3) });
  }
  return rocks;
}

/* ---------------------------------------- Enemy behaviour ---------------------------------------- */

function lookAlong(e: Enemy, dir: THREE.Vector3, rate: number, dt: number) {
  if (dir.lengthSq() < 1e-6) return;
  // Object space faces -z, the same as the player's ship.
  m1.lookAt(ORIGIN, dir, UP);
  q1.setFromRotationMatrix(m1);
  e.quat.rotateTowards(q1, rate * dt);
}

function steer(e: Enemy, desired: THREE.Vector3, accel: number, dt: number) {
  e.vel.lerp(desired, 1 - Math.exp(-accel * dt));
  e.pos.addScaledVector(e.vel, dt);
}

function shoot(from: THREE.Vector3, dir: THREE.Vector3, speed: number, dmg: number) {
  const b = combat.bolts.find((x) => x.life <= 0);
  if (!b) return;
  b.pos.copy(from);
  b.vel.copy(dir).normalize().multiplyScalar(speed);
  b.life = 4.5;
  b.dmg = dmg;
}

function blast(at: THREE.Vector3, size: number, color: string) {
  let b = combat.blasts.find((x) => !x.live);
  if (!b) b = combat.blasts.reduce((o, x) => (x.age > o.age ? x : o), combat.blasts[0]);
  b.pos.copy(at);
  b.age = 0;
  b.size = size;
  b.color.set(color);
  b.live = true;
}

/** Room in the enemy pool, and in that type's instanced mesh, for one more. */
function canSpawn(type: EnemyType) {
  let free = 0;
  let same = 0;
  for (const e of combat.enemies) {
    if (!e.alive) free++;
    else if (e.type === type) same++;
  }
  return free > 0 && (type === 'boss' || same < PER_TYPE);
}

function spawn(type: EnemyType, near?: THREE.Vector3) {
  if (!canSpawn(type)) return;
  const e = combat.enemies.find((x) => !x.alive);
  if (!e) return;
  const spec = ENEMIES[type];
  if (near) {
    e.pos.copy(near).add(t1.set(rand(-4, 4), rand(-3, 3), rand(-4, 4)));
  } else {
    // Arrive from the edge of the field, on the side away from the player when possible.
    let a = rand(0, Math.PI * 2);
    const p = shipState.position;
    if (Math.hypot(Math.cos(a) * 82 - p.x, Math.sin(a) * 82 - p.z) < 40) a += Math.PI;
    e.pos.set(Math.cos(a) * 82, type === 'boss' ? 8 : rand(-12, 12), Math.sin(a) * 82);
  }
  e.type = type;
  e.alive = true;
  e.hp =
    type === 'boss'
      ? Math.round(combat.tune.bossHp * (combat.mode === 'survival' ? survivalBossScale(combat.wave) : 1))
      : spec.hp;
  e.vel.set(0, 0, 0);
  e.quat.setFromRotationMatrix(m1.lookAt(e.pos, ORIGIN, UP));
  e.cd = rand(1, 2.4) * combat.tune.fireDelay;
  e.cd2 = rand(0.8, 1.6) * combat.tune.fireDelay;
  e.age = 0;
  e.dir = Math.random() < 0.5 ? -1 : 1;
  e.flash = 0;
  if (type === 'boss') {
    combat.bossHp = e.hp;
    combat.bossMax = e.hp;
    rageAt = -1;
  }
}

function hitPlayer(raw: number) {
  if (combat.shipDown || combat.ended) return;
  const dmg = raw * combat.tune.damage;
  const absorbed = Math.min(combat.shield, dmg);
  combat.shield -= absorbed;
  combat.hull -= dmg - absorbed;
  combat.lastHit = combat.t;
  combat.hitFlash = Math.min(1, combat.hitFlash + 0.5 + dmg / 30);
  if (!motion.reduced) shipState.shake = Math.min(1, shipState.shake + dmg / 30);
  audio.playBump(dmg / 12);
  if (combat.hull <= 0) {
    combat.hull = 0;
    combat.shipDown = true;
    blast(shipState.position, 5, '#ffb347');
    audio.playExplosion();
    say('Ship destroyed', 3, true);
    finishRun(false);
  }
}

function kill(e: Enemy, scored: boolean) {
  e.alive = false;
  const spec = ENEMIES[e.type];
  // Rams and bomber impacts happen right next to the ship or beacon: keep those blasts small.
  blast(e.pos, e.type === 'boss' ? 9 : spec.radius * (scored ? 2.2 : 1.1), spec.color);
  audio.playExplosion();
  if (!scored) return;
  combat.combo = combat.t - combat.lastKill < 2.5 ? combat.combo + 1 : 1;
  combat.lastKill = combat.t;
  const mult = Math.min(4, 1 + Math.floor((combat.combo - 1) / 3));
  combat.score += Math.round(spec.points * mult * combat.tune.score);
  combat.kills += 1;
  if (e.type === 'boss') {
    combat.bossHp = 0;
    // A chain of blasts across the hull.
    for (let i = 0; i < 4; i++) setTimeout(() => blast(t1.copy(e.pos).add(t2.set(rand(-4, 4), rand(-3, 3), rand(-4, 4))), 6, '#ffb347'), 120 * (i + 1));
    say('The Warden is down', 2.5, true);
  }
}

function startWave(n: number) {
  const mission = missionById(combat.missionId);
  const spec = mission.mode === 'survival' ? survivalWave(n) : mission.waves[n - 1];
  const low = useAppStore.getState().quality === 'low';
  combat.wave = n;
  combat.waveState = 'fighting';
  combat.queue = [];
  for (const g of spec.groups) {
    const count = g.type === 'boss' ? g.count : Math.max(1, Math.round(g.count * combat.tune.count * (low ? 0.8 : 1)));
    for (let i = 0; i < count; i++) combat.queue.push({ type: g.type, at: combat.t + (g.delay ?? 0) + i * (g.every ?? 0) });
  }
  combat.queue.sort((a, b) => a.at - b.at);
  const boss = spec.groups.some((g) => g.type === 'boss');
  say(boss ? `Wave ${n}, boss incoming` : `Wave ${n}`, 2.4, true);
  audio.playDock(boss ? 196 : 329.63);
}

/* --------------------------------------------- Scene --------------------------------------------- */

const TYPES: Exclude<EnemyType, 'boss'>[] = ['swarmer', 'gunner', 'shielded', 'bomber'];
const RADAR = 8;

export function Arena() {
  const quality = useAppStore((s) => s.quality);
  const glow = paintById(useAppStore((s) => s.paint)).glow;
  const debris = useMemo(() => makeDebris(quality === 'low' ? 40 : 70), [quality]);
  const geo = useMemo(
    () => ({
      swarmer: new THREE.ConeGeometry(0.75, 2.4, 4).rotateX(-Math.PI / 2),
      bomber: new THREE.CapsuleGeometry(0.8, 1.6, 4, 10).rotateX(Math.PI / 2),
      dome: new THREE.SphereGeometry(2, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2.4).rotateX(-Math.PI / 2).translate(0, 0, -0.6),
    }),
    [],
  );
  // Passed in as props, so R3F does not own them: free them when the arena closes.
  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo]);

  const typeMeshes = useRef<Record<string, THREE.InstancedMesh | null>>({});
  const shieldDomes = useRef<THREE.InstancedMesh>(null);
  const debrisMesh = useRef<THREE.InstancedMesh>(null);
  const boltMesh = useRef<THREE.InstancedMesh>(null);
  const laserMesh = useRef<THREE.InstancedMesh>(null);
  const radarMesh = useRef<THREE.InstancedMesh>(null);
  const blastMeshes = useRef<(THREE.Mesh | null)[]>([]);
  const boss = useRef<THREE.Group>(null);
  const bossRing = useRef<THREE.Mesh>(null);
  const bossCore = useRef<THREE.MeshStandardMaterial>(null);
  const beaconMat = useRef<THREE.MeshStandardMaterial>(null);
  const beaconCrystal = useRef<THREE.Mesh>(null);
  const beaconLight = useRef<THREE.PointLight>(null);
  const boundary = useRef<THREE.MeshBasicMaterial>(null);
  const lastBump = useRef(0);
  const lastWarn = useRef(-10);

  useLayoutEffect(() => {
    const mesh = debrisMesh.current;
    if (!mesh) return;
    debris.forEach((r, i) => {
      m1.compose(r.pos, q1.setFromEuler(r.rot), s1.setScalar(r.r));
      mesh.setMatrixAt(i, m1);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [debris]);

  // Give every instanced mesh its per-instance colour buffer before the first draw.
  useLayoutEffect(() => {
    const meshes = [...TYPES.map((k) => typeMeshes.current[k]), radarMesh.current];
    for (const mesh of meshes) {
      if (!mesh) continue;
      for (let i = 0; i < mesh.instanceMatrix.count; i++) mesh.setColorAt(i, WHITE);
      mesh.count = 0;
    }
    for (const mesh of [shieldDomes.current, boltMesh.current, laserMesh.current]) if (mesh) mesh.count = 0;
  }, []);

  useFrame((state, rawDt) => {
    if (!combat.active || useArena.getState().paused) return;
    // A new run starts at t = 0: clear timers left over from the previous one.
    if (combat.t === 0) {
      lastBump.current = -10;
      lastWarn.current = -10;
    }
    const dt = Math.min(rawDt, 0.05);
    const t = (combat.t += dt);
    const ship = shipState.position;
    const shipVel = shipState.velocity;
    const ended = combat.ended;
    const status = useArena.getState().status;

    /* ---- flow: countdown, waves, breaks ---- */
    if (status === 'countdown' && t >= COUNTDOWN) useArena.getState().setStatus('playing');
    if (!ended) {
      if (combat.waveState === 'countdown' && t >= COUNTDOWN) startWave(1);
      else if (combat.waveState === 'fighting') {
        while (combat.queue.length && combat.queue[0].at <= t) {
          // A full pool waits: the enemy arrives a moment later instead of being dropped.
          if (!canSpawn(combat.queue[0].type)) {
            combat.queue.forEach((q) => (q.at = Math.max(q.at, t + 0.5)));
            break;
          }
          spawn(combat.queue.shift()!.type);
        }
        if (!combat.queue.length && !combat.enemies.some((e) => e.alive)) {
          combat.cleared = combat.wave;
          if (combat.wave >= combat.totalWaves) {
            say('Mission complete', 3, true);
            finishRun(true);
          } else {
            const survival = combat.mode === 'survival';
            const bonus = Math.round((survival ? 150 : 200) * combat.wave * combat.tune.score);
            combat.score += bonus;
            combat.shield = combat.maxShield;
            if (survival) combat.hull = Math.min(combat.maxHull, combat.hull + 20);
            combat.waveState = 'break';
            combat.breakUntil = t + 4;
            say(`Wave ${combat.wave} cleared, +${bonus}${survival ? ', hull patched' : ''}`, 2.6, true);
            audio.playArtifact();
          }
        }
      } else if (combat.waveState === 'break' && t >= combat.breakUntil) startWave(combat.wave + 1);
    }

    /* ---- player: shield regen, debris, beacon and boundary ---- */
    if (!ended && t - combat.lastHit > combat.tune.regenDelay) combat.shield = Math.min(combat.maxShield, combat.shield + combat.tune.regenRate * combat.regen * dt);
    combat.hitFlash = Math.max(0, combat.hitFlash - dt * 2.2);
    if (!combat.shipDown) {
      const pushOut = (center: THREE.Vector3, radius: number) => {
        const d = t1.subVectors(ship, center);
        const len = d.length();
        if (len >= radius || len < 1e-4) return;
        d.multiplyScalar(1 / len);
        ship.copy(center).addScaledVector(d, radius);
        const vn = shipVel.dot(d);
        if (vn < 0) {
          shipVel.addScaledVector(d, -1.4 * vn);
          shipVel.multiplyScalar(0.7);
          if (-vn > 10 && t - lastBump.current > 0.5) {
            lastBump.current = t;
            hitPlayer(Math.round(-vn / 5));
          } else if (-vn > 2) audio.playBump(-vn / 25);
        }
      };
      for (const r of debris) if (Math.abs(r.pos.x - ship.x) < r.r + 3 && Math.abs(r.pos.z - ship.z) < r.r + 3) pushOut(r.pos, r.r * 0.9 + SHIP_R);
      pushOut(ORIGIN, BEACON_RADIUS + 1.6 + SHIP_R);
      const d = ship.length();
      combat.outOfBounds = d > ARENA_RADIUS - 6;
      if (d > ARENA_RADIUS) {
        ship.multiplyScalar(ARENA_RADIUS / d);
        const out = t1.copy(ship).normalize();
        const vn = shipVel.dot(out);
        if (vn > 0) shipVel.addScaledVector(out, -1.6 * vn);
        if (t - lastWarn.current > 3) {
          lastWarn.current = t;
          say('Turn back, you are at the edge of the combat zone', 2);
        }
      }
    }

    /* ---- enemies ---- */
    let bossAlive = false;
    for (const e of combat.enemies) {
      if (!e.alive) continue;
      e.age += dt;
      e.flash = Math.max(0, e.flash - dt * 6);
      const spec = ENEMIES[e.type];
      const speed = spec.speed * combat.tune.speed;
      const toShip = t2.subVectors(ship, e.pos);
      const dShip = toShip.length();
      if (ended) {
        // After the run: everyone drifts to a stop.
        e.vel.multiplyScalar(Math.exp(-1.5 * dt));
        e.pos.addScaledVector(e.vel, dt);
        if (e.type === 'boss') bossAlive = true;
        continue;
      }
      switch (e.type) {
        case 'swarmer': {
          const wobble = t1.set(Math.sin(e.age * 3 + e.dir), Math.cos(e.age * 2.3), Math.sin(e.age * 2.7)).multiplyScalar(4);
          const desired = t3.copy(toShip).normalize().multiplyScalar(speed).add(wobble);
          steer(e, desired, 2.2, dt);
          lookAlong(e, e.vel, 6, dt);
          if (dShip < spec.radius + SHIP_R + 0.3) {
            hitPlayer(14);
            kill(e, false);
          }
          break;
        }
        case 'gunner': {
          const radial = t1.copy(toShip).normalize();
          const tangent = t3.crossVectors(radial, UP).multiplyScalar(e.dir * speed);
          tangent.addScaledVector(radial, THREE.MathUtils.clamp((dShip - 24) * 0.7, -speed, speed));
          tangent.y += (ship.y - e.pos.y) * 0.6;
          steer(e, tangent, 1.4, dt);
          lookAlong(e, toShip, 3, dt);
          e.cd -= dt;
          if (e.cd <= 0 && dShip < 60) {
            e.cd = rand(2, 2.8) * combat.tune.fireDelay;
            const lead = t1.copy(ship).addScaledVector(shipVel, (dShip / 34) * 0.6).sub(e.pos);
            shoot(e.pos, lead, 34, 7);
          }
          break;
        }
        case 'shielded': {
          // Turns slowly toward the player and advances shield-first: get behind it.
          lookAlong(e, toShip, 0.85, dt);
          const fwd = t1.copy(FWD).applyQuaternion(e.quat);
          steer(e, fwd.multiplyScalar(dShip > 14 ? speed : 1.5), 1.2, dt);
          e.cd -= dt;
          if (e.cd <= 0 && dShip < 55 && fwd.normalize().dot(t3.copy(toShip).normalize()) > 0.93) {
            e.cd = rand(2.3, 3) * combat.tune.fireDelay;
            shoot(t3.copy(e.pos).addScaledVector(fwd, 2), fwd, 30, 8);
          }
          break;
        }
        case 'bomber': {
          if (combat.mode === 'survival') {
            // No beacon to hit: bombers dive at the ship instead.
            steer(e, t1.copy(toShip).normalize().multiplyScalar(speed * 1.2), 1, dt);
            lookAlong(e, e.vel, 2, dt);
            if (dShip < spec.radius + SHIP_R + 0.4) {
              hitPlayer(20);
              kill(e, false);
            }
            break;
          }
          const toBeacon = t1.copy(ORIGIN).sub(e.pos);
          const d = toBeacon.length();
          steer(e, toBeacon.normalize().multiplyScalar(speed), 1, dt);
          lookAlong(e, e.vel, 2, dt);
          if (d < BEACON_RADIUS + 1.8) {
            combat.beacon = Math.max(0, combat.beacon - 12 * combat.tune.damage);
            kill(e, false);
            say('Beacon hit', 1.6);
            if (!motion.reduced) shipState.shake = Math.max(shipState.shake, 0.25);
          }
          break;
        }
        case 'boss': {
          bossAlive = true;
          const enraged = e.hp < combat.bossMax * 0.5;
          // Circles the beacon at a distance, always facing the player.
          const ang = Math.atan2(e.pos.z, e.pos.x) + 0.1 * dt;
          const target = t1.set(Math.cos(ang) * 30, 7 + Math.sin(e.age * 0.6) * 3, Math.sin(ang) * 30);
          steer(e, target.sub(e.pos).multiplyScalar(0.8).clampLength(0, 12), 1.2, dt);
          lookAlong(e, toShip, 1.2, dt);
          e.cd -= dt;
          e.cd2 -= dt;
          if (e.cd <= 0) {
            e.cd = (enraged ? 2.1 : 3.2) * combat.tune.fireDelay;
            const n = 16;
            for (let i = 0; i < n; i++) {
              const a = (i / n) * Math.PI * 2 + e.age;
              shoot(e.pos, t3.set(Math.cos(a), Math.sin(e.age * 1.7 + i) * 0.15, Math.sin(a)), 16, 8);
            }
          }
          if (e.cd2 <= 0 && dShip < 90) {
            e.cd2 = (enraged ? 0.9 : 1.3) * combat.tune.fireDelay;
            const aim = t3.copy(ship).addScaledVector(shipVel, dShip / 30 * 0.5).sub(e.pos).normalize();
            for (const off of [-0.08, 0, 0.08]) shoot(e.pos, t2.copy(aim).applyAxisAngle(UP, off), 30, 6);
          }
          if (enraged && (rageAt < 0 || t - rageAt > 9)) {
            if (rageAt < 0) say('The Warden is enraged', 2);
            rageAt = t;
            for (let i = 0; i < 3; i++) spawn('swarmer', e.pos);
          }
          // Ramming the boss hurts.
          if (dShip < spec.radius + SHIP_R) {
            const out = t1.subVectors(ship, e.pos).normalize();
            ship.copy(e.pos).addScaledVector(out, spec.radius + SHIP_R);
            shipVel.addScaledVector(out, 14);
            if (t - lastBump.current > 0.6) {
              lastBump.current = t;
              hitPlayer(8);
            }
          }
          break;
        }
      }
      // Never leave the field.
      if (e.pos.length() > ARENA_RADIUS + 15) e.pos.setLength(ARENA_RADIUS + 15);
    }
    combat.bossHp = bossAlive ? combat.enemies.find((e) => e.alive && e.type === 'boss')?.hp ?? 0 : 0;

    /* ---- enemy bolts ---- */
    for (const b of combat.bolts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      b.pos.addScaledVector(b.vel, dt);
      if (!combat.shipDown && b.pos.distanceToSquared(ship) < 1.6 * 1.6) {
        b.life = 0;
        hitPlayer(b.dmg);
      } else if (b.pos.lengthSq() < (BEACON_RADIUS + 0.5) ** 2) b.life = 0; // the beacon's shell stops stray bolts
    }

    /* ---- player lasers ---- */
    for (const l of combat.lasers) {
      if (l.life <= 0) continue;
      l.life -= dt;
      l.prev.copy(l.pos);
      l.pos.addScaledVector(l.vel, dt);
      const seg = t1.subVectors(l.pos, l.prev);
      const segLen2 = seg.lengthSq() || 1;
      for (const e of combat.enemies) {
        if (!e.alive) continue;
        const r = ENEMIES[e.type].radius;
        const u = THREE.MathUtils.clamp(t2.subVectors(e.pos, l.prev).dot(seg) / segLen2, 0, 1);
        const closest = t3.copy(l.prev).addScaledVector(seg, u);
        if (closest.distanceToSquared(e.pos) > r * r) continue;
        l.life = 0;
        if (e.type === 'shielded') {
          // Hits on the front dish are deflected.
          const front = t2.copy(FWD).applyQuaternion(e.quat);
          const fromHit = closest.sub(e.pos).normalize();
          if (front.dot(fromHit) > 0.3) {
            blast(t3.copy(e.pos).addScaledVector(front, r), 0.8, '#9fdcff');
            audio.playBump(0.25);
            break;
          }
        }
        e.hp -= combat.laserDamage;
        e.flash = 1;
        if (e.hp <= 0) kill(e, true);
        break;
      }
      // Lasers stop on wreckage and the beacon.
      if (l.life > 0 && l.pos.lengthSq() < BEACON_RADIUS * BEACON_RADIUS) l.life = 0;
    }

    /* ---- beacon ---- */
    if (!ended && combat.mode === 'defend' && combat.beacon <= 0) {
      blast(ORIGIN, 10, '#ff5d5d');
      say('Beacon lost', 3, true);
      finishRun(false);
    }

    /* =============================== draw =============================== */
    const time = state.clock.elapsedTime;
    for (const type of TYPES) {
      const mesh = typeMeshes.current[type];
      if (!mesh) continue;
      let n = 0;
      const base = c1.set(ENEMIES[type].color);
      for (const e of combat.enemies) {
        if (!e.alive || e.type !== type || n >= PER_TYPE) continue;
        const pulse = type === 'bomber' ? 1 + Math.sin(e.age * 8) * 0.06 : 1;
        mesh.setMatrixAt(n, m1.compose(e.pos, e.quat, s1.setScalar(pulse)));
        mesh.setColorAt(n, c2.copy(base).lerp(WHITE, e.flash));
        if (type === 'shielded' && shieldDomes.current) shieldDomes.current.setMatrixAt(n, m1);
        n++;
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (type === 'shielded' && shieldDomes.current) {
        shieldDomes.current.count = n;
        shieldDomes.current.instanceMatrix.needsUpdate = true;
      }
    }

    const bossE = combat.enemies.find((e) => e.alive && e.type === 'boss');
    if (boss.current) {
      boss.current.visible = !!bossE;
      if (bossE) {
        boss.current.position.copy(bossE.pos);
        boss.current.quaternion.copy(bossE.quat);
        if (bossRing.current) bossRing.current.rotation.z = time * (bossE.hp < combat.bossMax * 0.5 ? 2.2 : 0.9);
        if (bossCore.current) bossCore.current.emissiveIntensity = 0.6 + bossE.flash * 2.5;
      }
    }

    const bm = boltMesh.current;
    if (bm) {
      let n = 0;
      for (const b of combat.bolts) {
        if (b.life <= 0) continue;
        bm.setMatrixAt(n++, m1.makeTranslation(b.pos.x, b.pos.y, b.pos.z));
      }
      bm.count = n;
      bm.instanceMatrix.needsUpdate = true;
    }

    const lm = laserMesh.current;
    if (lm) {
      let n = 0;
      for (const l of combat.lasers) {
        if (l.life <= 0) continue;
        q1.setFromUnitVectors(FWD, t1.copy(l.vel).normalize());
        lm.setMatrixAt(n++, m1.compose(l.pos, q1, s1.set(1, 1, 1)));
      }
      lm.count = n;
      lm.instanceMatrix.needsUpdate = true;
    }

    combat.blasts.forEach((b, i) => {
      const mesh = blastMeshes.current[i];
      if (!mesh) return;
      if (b.live) b.age += dt;
      if (b.age > 0.7) b.live = false;
      mesh.visible = b.live;
      if (!b.live) return;
      const k = b.age / 0.7;
      mesh.position.copy(b.pos);
      mesh.scale.setScalar(b.size * (0.3 + Math.sqrt(k)));
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.color.copy(b.color).lerp(WHITE, Math.max(0, 0.6 - k));
      mat.opacity = (1 - k) * 0.9;
    });

    // Radar: chevrons around the ship point at the nearest enemies that are not right in front.
    const rm = radarMesh.current;
    if (rm) {
      const shipFwd = t2.copy(FWD).applyQuaternion(shipState.quaternion);
      const list = combat.enemies
        .filter((e) => e.alive && !combat.shipDown)
        .map((e) => ({ e, d: e.pos.distanceTo(ship) }))
        .filter(({ e, d }) => d > 8 && t1.subVectors(e.pos, ship).dot(shipFwd) / d < 0.9)
        .sort((a, b) => (a.e.type === 'bomber' ? -1 : 0) - (b.e.type === 'bomber' ? -1 : 0) || a.d - b.d)
        .slice(0, RADAR);
      list.forEach(({ e }, i) => {
        const dir = t1.subVectors(e.pos, ship).normalize();
        const pos = t3.copy(ship).addScaledVector(dir, 3.4);
        q1.setFromUnitVectors(UP, dir);
        rm.setMatrixAt(i, m1.compose(pos, q1, s1.setScalar(1)));
        rm.setColorAt(i, c1.set(ENEMIES[e.type].color));
      });
      rm.count = list.length;
      rm.instanceMatrix.needsUpdate = true;
      if (rm.instanceColor) rm.instanceColor.needsUpdate = true;
    }

    const health = combat.beacon / BEACON_HP;
    if (beaconMat.current) beaconMat.current.emissive.set('#4ff2ff').lerp(c1.set('#ff3b3b'), 1 - health);
    if (beaconCrystal.current) {
      beaconCrystal.current.rotation.y = time * 0.6;
      beaconCrystal.current.visible = combat.beacon > 0;
    }
    if (beaconLight.current) {
      beaconLight.current.color.set('#4ff2ff').lerp(c1.set('#ff3b3b'), 1 - health);
      beaconLight.current.intensity = combat.beacon > 0 ? 60 + Math.sin(time * 3) * 12 : 0;
    }
    if (boundary.current) {
      boundary.current.opacity = THREE.MathUtils.smoothstep(ship.length(), ARENA_RADIUS - 30, ARENA_RADIUS) * 0.22;
    }
  });

  const low = quality === 'low';
  return (
    <group>
      <ambientLight intensity={0.35} />
      <hemisphereLight args={['#6a4dff', '#0b0620', 0.5]} />
      <directionalLight position={[80, 120, 60]} intensity={2.4} color="#ffe2c0" />

      {/* A gas giant and a wrecked ring hang in the distance, clear of the black hole up and to the left. */}
      <mesh position={[150, -260, -620]}>
        <sphereGeometry args={[170, 48, 32]} />
        <meshStandardMaterial color="#4a1e2a" emissive="#2a0a14" emissiveIntensity={0.6} roughness={0.9} />
      </mesh>
      <mesh position={[120, -90, -420]} rotation={[1.2, 0.3, 0.4]}>
        <torusGeometry args={[110, 4, 8, 96, Math.PI * 1.25]} />
        <meshStandardMaterial color="#6a6478" emissive="#221c30" emissiveIntensity={0.8} metalness={0.5} roughness={0.6} />
      </mesh>

      {/* Beacon */}
      <group>
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -2.2, 0]}>
          <torusGeometry args={[BEACON_RADIUS + 1, 0.35, 10, 48]} />
          <meshStandardMaterial color="#8a94b8" metalness={0.8} roughness={0.3} />
        </mesh>
        <mesh position={[0, -2.6, 0]}>
          <cylinderGeometry args={[BEACON_RADIUS, BEACON_RADIUS + 0.6, 0.8, 24]} />
          <meshStandardMaterial color="#2b2f4a" metalness={0.8} roughness={0.4} />
        </mesh>
        <mesh ref={beaconCrystal} position={[0, 0.8, 0]} scale={[1, 1.7, 1]}>
          <octahedronGeometry args={[1.8, 0]} />
          <meshStandardMaterial ref={beaconMat} color="#9fdcff" emissive="#4ff2ff" emissiveIntensity={1.4} metalness={0.2} roughness={0.15} />
        </mesh>
        <pointLight ref={beaconLight} color="#4ff2ff" intensity={60} distance={40} decay={2} position={[0, 2, 0]} />
      </group>

      {/* Debris */}
      <instancedMesh ref={debrisMesh} args={[undefined, undefined, debris.length]} frustumCulled={false}>
        <dodecahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#6a6475" roughness={0.95} flatShading />
      </instancedMesh>

      {/* Enemies */}
      <instancedMesh ref={(m) => (typeMeshes.current.swarmer = m)} args={[geo.swarmer, undefined, PER_TYPE]} frustumCulled={false}>
        <meshStandardMaterial color="#ffffff" emissive="#5a0a1a" metalness={0.4} roughness={0.4} flatShading />
      </instancedMesh>
      <instancedMesh ref={(m) => (typeMeshes.current.gunner = m)} args={[undefined, undefined, PER_TYPE]} frustumCulled={false}>
        <cylinderGeometry args={[1.4, 0.7, 0.6, 8]} />
        <meshStandardMaterial color="#ffffff" emissive="#4a2400" metalness={0.6} roughness={0.35} flatShading />
      </instancedMesh>
      <instancedMesh ref={(m) => (typeMeshes.current.shielded = m)} args={[undefined, undefined, PER_TYPE]} frustumCulled={false}>
        <boxGeometry args={[1.6, 1.6, 2.2]} />
        <meshStandardMaterial color="#ffffff" emissive="#141a4a" metalness={0.7} roughness={0.3} />
      </instancedMesh>
      <instancedMesh ref={shieldDomes} args={[geo.dome, undefined, PER_TYPE]} frustumCulled={false}>
        <meshBasicMaterial color="#7cc8ff" transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={(m) => (typeMeshes.current.bomber = m)} args={[geo.bomber, undefined, PER_TYPE]} frustumCulled={false}>
        <meshStandardMaterial color="#ffffff" emissive="#3a0a4a" metalness={0.5} roughness={0.4} />
      </instancedMesh>

      {/* The Warden */}
      <group ref={boss} visible={false}>
        <mesh>
          <icosahedronGeometry args={[3.2, 1]} />
          <meshStandardMaterial ref={bossCore} color="#3a2a34" emissive="#ff3b3b" emissiveIntensity={0.6} metalness={0.8} roughness={0.35} flatShading />
        </mesh>
        <mesh ref={bossRing}>
          <torusGeometry args={[4.8, 0.32, 8, 40]} />
          <meshBasicMaterial color="#ff5d5d" toneMapped={false} />
        </mesh>
        <mesh position={[0, 0, -3.1]}>
          <sphereGeometry args={[0.8, 16, 12]} />
          <meshBasicMaterial color="#ffd36b" toneMapped={false} />
        </mesh>
        <pointLight color="#ff5d5d" intensity={50} distance={30} decay={2} />
      </group>

      {/* Bolts and lasers */}
      <instancedMesh ref={boltMesh} args={[undefined, undefined, 140]} frustumCulled={false}>
        <sphereGeometry args={[0.38, low ? 6 : 10, low ? 6 : 8]} />
        <meshBasicMaterial color="#ff6b6b" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={laserMesh} args={[undefined, undefined, 40]} frustumCulled={false}>
        <boxGeometry args={[0.1, 0.1, 2.2]} />
        <meshBasicMaterial color={glow} toneMapped={false} />
      </instancedMesh>

      {/* Explosions */}
      {combat.blasts.map((_, i) => (
        <mesh key={i} ref={(m) => (blastMeshes.current[i] = m)} visible={false}>
          <sphereGeometry args={[1, 14, 10]} />
          <meshBasicMaterial transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}

      {/* Radar chevrons */}
      <instancedMesh ref={radarMesh} args={[undefined, undefined, RADAR]} frustumCulled={false}>
        <coneGeometry args={[0.16, 0.55, 3]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.8} depthWrite={false} toneMapped={false} />
      </instancedMesh>

      {/* Edge of the combat zone, visible only as you approach it */}
      <mesh>
        <sphereGeometry args={[ARENA_RADIUS, 32, 20]} />
        <meshBasicMaterial ref={boundary} color="#ff5d5d" wireframe transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}
