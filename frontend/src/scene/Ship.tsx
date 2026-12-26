import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useArena } from '@/store/arenaState';
import { worlds, SUN, comet, type World } from '@/data/portfolio';
import { useAppStore } from '@/store/useAppStore';
import { shipState, input, worldPositions, cometState, trialState, SHIP_SCALE } from '@/store/shipState';
import { paintById } from '@/store/progress';
import { combat, arenaFire } from '@/store/arenaState';
import { useContent } from '@/store/useContent';
import { audio } from '@/audio/AudioEngine';
import { motion } from '@/store/layoutState';
import { spawnLaser, collideAsteroids } from './Asteroids';
import { ShipModel } from './ShipModel';
import { spawnDuelBolt } from './LivePilots';
import { duel, duelFrozen, liveActions, race, raceFrozen, live } from '@/net/live';
import { DEEP_BODIES, deepById, RESPAWN, WORMHOLE_EXIT, SPACE_BOUNDS } from '@/data/deepSpace';
import { deepStep, hazard, resetHazard } from './deepPhysics';
import { mouse, mouseSteering } from '@/store/mouseFlight';
import { shotDirection } from './aim';

const worldsById: Record<string, World> = Object.fromEntries(worlds.map((w) => [w.id, w]));

const FWD = new THREE.Vector3(0, 0, -1);
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const tmpD = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const shotQuat = new THREE.Quaternion();
const shotDir = new THREE.Vector3();
const tmpM = new THREE.Matrix4();
const ORIGIN = new THREE.Vector3();

const MAX_SPEED = 26;
const BOOST_SPEED = 52;
const DRAG = 1.25;
const SHIP_RADIUS = 1.2;
/** Seconds the ship circles a world before the datapad opens. */
const ORBIT_SECONDS = 2.5;
/** How quickly queued look input (mouse/touch drags) is applied, per second. Spreads bursts over frames. */
const LOOK_SMOOTHING = 16;
/** Full-stick turn rates (rad/s) and how fast the actual rate follows the stick (1/s). */
const YAW_RATE = 2.0;
const PITCH_RATE = 1.55;
const TURN_RESPONSE = 9;
/** How fast sideways drift dies away (1/s), on top of the normal drag. */
const LATERAL_GRIP = 1.4;
/** Autopilot cruises this high above the orbital plane, clear of the asteroid belts. */
const CRUISE_ALTITUDE = 6.5;
/** Autopilot turn rate (rad/s) once fully ramped up after departing. */
const AUTOPILOT_TURN = 1.6;
/** Seconds after undocking during which a world will not recapture the ship. */
const CAPTURE_IMMUNITY = 4;
/** Warp: hold for this long while aimed at a world, then the jump takes this long. */
const WARP_CHARGE_SECONDS = 2;
const WARP_JUMP_SECONDS = 1.4;
/** A jump out to the far bodies takes longer: they are hundreds of units away. */
const WARP_DEEP_SECONDS = 2.6;
/** How long a lost ship's last moments play before it starts again (the black hole takes its time). */
const DEATH_SECONDS: Record<string, number> = { blackhole: 3.4, pulsar: 1.8, binary: 1.8 };
/** Half-angle of the cone (radians) within which a world counts as "aimed at". */
const WARP_CONE = 0.14;

function lookQuat(from: THREE.Vector3, to: THREE.Vector3, out: THREE.Quaternion) {
  tmpM.lookAt(from, to, UP);
  return out.setFromRotationMatrix(tmpM);
}

/** Radius at which the ship parks around a world. Clears rings and moons. */
export function dockRadius(w: World) {
  const ringR = w.rings ? w.rings.outer + 1.5 : 0;
  return Math.max(w.radius * 2.8, ringR) + 2;
}

/** Solid radius of a world for collisions (rings are not solid). */
function bodyRadius(w: World) {
  return w.kind === 'station' ? w.radius * 1.3 : w.radius * 1.05;
}

/**
 * Sphere collider: pushes `pos` out of the sphere and reflects `vel` against it.
 * Returns the impact speed (0 when there was no contact).
 */
function collideSphere(pos: THREE.Vector3, vel: THREE.Vector3, center: THREE.Vector3, radius: number, restitution = 0.35) {
  const d = tmpD.subVectors(pos, center);
  const dist = d.length();
  if (dist >= radius || dist < 1e-5) return 0;
  d.multiplyScalar(1 / dist);
  pos.copy(center).addScaledVector(d, radius);
  const vn = vel.dot(d);
  if (vn >= 0) return 0;
  vel.addScaledVector(d, -(1 + restitution) * vn);
  vel.multiplyScalar(0.7);
  return -vn;
}

// Gentle gravity in free flight: enough to bend a flyby and drift an idle ship, never enough to
// fight the engines. It fades out at the edge of each world's capture zone, so gravity alone never
// pulls you into orbit (that stays your choice), and near the sun's surface. Strength grows with
// size, like real surface gravity.
const SUN_PULL = 150;
const WORLD_PULL = 4;
const pull = new THREE.Vector3();
function addGravity(pos: THREE.Vector3, vel: THREE.Vector3, dt: number) {
  const towards = (center: THREE.Vector3, inner: number, mu: number) => {
    pull.subVectors(center, pos);
    const d = pull.length();
    if (d < 1e-3) return;
    const fade = THREE.MathUtils.smoothstep(d, inner, inner + 5);
    vel.addScaledVector(pull, ((mu / (d * d)) * fade * dt) / d);
  };
  towards(ORIGIN, SUN.radius + 2, SUN_PULL);
  for (const w of worlds) {
    const c = worldPositions.get(w.id);
    if (c) towards(c, dockRadius(w) + 1.5, WORLD_PULL * w.radius * w.radius * w.radius);
  }
}

const easeInOutCubic = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

export function Ship() {
  const group = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const engine = useRef<THREE.Mesh>(null);
  const exhaust = useRef<THREE.Mesh>(null);
  const engineLight = useRef<THREE.PointLight>(null);
  const dockAngle = useRef(0);
  const orbitStart = useRef(0);
  const immuneUntil = useRef(0);
  const lastBump = useRef(0);
  const prevPhase = useRef<string>('loading');
  // Banking: a critically damped spring toward a roll set by the filtered turn rate.
  const bankVel = useRef(0);
  const turnRate = useRef(0);
  const lastHeading = useRef<number | null>(null);
  // Orbit angular speed eases between the brisk pass and the slow hold instead of jumping.
  const orbitSpeed = useRef(0.55);
  // Autopilot: turn rate ramps up after departure; a held waypoint steers around obstacles.
  const turnRamp = useRef(0);
  const lastTarget = useRef<string | null>(null);
  const detour = useRef<{ id: string; side: number } | null>(null);
  const lastShot = useRef(0);
  // Turn rates ease toward the stick instead of jumping, so turns start and stop smoothly.
  const yawRate = useRef(0);
  const pitchRate = useRef(0);
  const shotSide = useRef(1);
  const warpStart = useRef(new THREE.Vector3());
  const nearWorlds = useRef(new Set<string>());
  const warpSeconds = useRef(WARP_JUMP_SECONDS);
  const deathFrom = useRef(new THREE.Vector3());
  const paint = paintById(useAppStore((st) => st.paint));

  /** Resolve the ship against the sun, every world and the asteroid belts. */
  const collide = (pos: THREE.Vector3, vel: THREE.Vector3, t: number, ignoreId: string | null, withAsteroids = true) => {
    // In the arena the system's bodies are not there; the arena resolves its own collisions.
    if (combat.active) return 0;
    const shipR = SHIP_RADIUS * shipState.scale;
    let impact = collideSphere(pos, vel, ORIGIN, SUN.radius + shipR + 0.5, 0.5);
    for (const w of worlds) {
      if (w.id === ignoreId) continue;
      const wp = worldPositions.get(w.id);
      if (!wp) continue;
      impact = Math.max(impact, collideSphere(pos, vel, wp, bodyRadius(w) + shipR));
    }
    if (withAsteroids) impact = Math.max(impact, collideAsteroids(pos, vel, shipR));
    if (cometState.mounted) impact = Math.max(impact, collideSphere(pos, vel, cometState.position, 1.1 + shipR, 0.4));
    if (impact > 0.5 && t - lastBump.current > 0.12) {
      lastBump.current = t;
      if (!motion.reduced) shipState.shake = Math.min(1, impact / 25);
      audio.playBump(impact / 20);
    }
    return impact;
  };

  /** Enter orbit around a world: brisk pass first, datapad later. */
  const capture = (w: World, pos: THREE.Vector3, t: number) => {
    const wp = worldPositions.get(w.id)!;
    dockAngle.current = Math.atan2(pos.z - wp.z, pos.x - wp.x);
    orbitStart.current = t;
    orbitSpeed.current = 0.55;
    detour.current = null;
    useAppStore.getState().dock(w.id);
    audio.playOrbitEntry(w.note);
  };

  /** Leave orbit with a push away from the world so it does not recapture us. */
  const leaveOrbit = (worldId: string | null) => {
    useAppStore.getState().undock();
    const wp = worldId ? worldPositions.get(worldId) : null;
    if (wp) {
      const out = tmpB.subVectors(shipState.position, wp).normalize();
      const fwd = tmpC.copy(FWD).applyQuaternion(shipState.quaternion);
      shipState.velocity.copy(out).multiplyScalar(10).addScaledVector(fwd, 10);
    }
    audio.playBlip();
  };

  /** Which world (if any) sits inside the warp cone ahead. Autopilot targets always count. */
  const findAimedWorld = (pos: THREE.Vector3, fwd: THREE.Vector3, targetId: string | null) => {
    if (targetId && worldPositions.has(targetId)) return targetId;
    let best: string | null = null;
    let bestAngle = WARP_CONE;
    for (const w of worlds) {
      const wp = worldPositions.get(w.id);
      if (!wp) continue;
      const to = tmpD.subVectors(wp, pos);
      const dist = to.length();
      if (dist < dockRadius(w) + 10) continue;
      const angle = Math.acos(THREE.MathUtils.clamp(to.dot(fwd) / dist, -1, 1));
      if (angle < bestAngle) {
        bestAngle = angle;
        best = w.id;
      }
    }
    // The far bodies can be warped to as well (never in a race, a duel or the arena).
    if (!race.active) {
      for (const b of DEEP_BODIES) {
        const to = tmpD.subVectors(b.position, pos);
        const dist = to.length();
        if (dist < b.arrive + 40) continue;
        const angle = Math.acos(THREE.MathUtils.clamp(to.dot(fwd) / dist, -1, 1));
        // Far away things look small, so the cone is a little wider for them.
        if (angle < bestAngle * 1.3) {
          bestAngle = angle / 1.3;
          best = b.id;
        }
      }
    }
    return best;
  };

  /** Charge the warp drive while Shift (or the touch button) is held on an aimed world. */
  const updateWarp = (pos: THREE.Vector3, fwd: THREE.Vector3, targetId: string | null, dt: number) => {
    if (combat.active || duel.active || race.active || hazard.trapped) {
      shipState.aimedWorld = null;
      shipState.warpCharge = 0;
      audio.setWarpCharge(0);
      return;
    }
    const aimed = findAimedWorld(pos, fwd, targetId);
    shipState.aimedWorld = aimed;
    const holding = (input.boost || input.warp || (mouse.boost && mouseSteering())) && aimed !== null;
    if (holding) shipState.warpCharge = Math.min(1, shipState.warpCharge + dt / WARP_CHARGE_SECONDS);
    else shipState.warpCharge = Math.max(0, shipState.warpCharge - dt * 1.5);
    audio.setWarpCharge(shipState.warpCharge);
    if (holding && shipState.warpCharge >= 1 && aimed) {
      shipState.warping = true;
      shipState.warpT = 0;
      shipState.warpTarget = aimed;
      shipState.warpCharge = 0;
      warpStart.current.copy(pos);
      warpSeconds.current = deepById[aimed] ? WARP_DEEP_SECONDS : WARP_JUMP_SECONDS;
      useAppStore.getState().setTarget(null);
      audio.playWarp(warpSeconds.current);
    }
  };

  /** Flying close to the comet nucleus counts as catching it. */
  const checkComet = (pos: THREE.Vector3) => {
    const s = useAppStore.getState();
    if (s.cometCaught || !cometState.mounted || shipState.warping || combat.active) return;
    if (pos.distanceTo(cometState.position) < comet.catchRadius) {
      s.catchComet();
      s.addScore(100);
      s.notify(`${useContent.getState().site.cometName} caught, +100`);
      audio.playArtifact();
    }
  };

  /** Soft rising tone as a world fills the screen, once per approach. */
  const flybys = (pos: THREE.Vector3) => {
    if (combat.active) return;
    for (const w of worlds) {
      const wp = worldPositions.get(w.id);
      if (!wp) continue;
      const d = wp.distanceTo(pos);
      const near = nearWorlds.current.has(w.id);
      if (!near && d < w.radius * 7 + 6 && shipState.speed > 6) {
        nearWorlds.current.add(w.id);
        audio.playFlyby(w.note);
      } else if (near && d > w.radius * 10 + 10) {
        nearWorlds.current.delete(w.id);
      }
    }
  };

  useFrame((state, rawDt) => {
    if (useArena.getState().paused) return;
    const dt = Math.min(rawDt, 0.05);
    const t = state.clock.elapsedTime;
    const s = useAppStore.getState();
    const pos = shipState.position;
    const q = shipState.quaternion;
    const vel = shipState.velocity;
    const fwd = tmpA.copy(FWD).applyQuaternion(q);
    let throttle = 0.12;

    // Leaving orbit by any route (keys, Undock button, Esc) grants a few seconds of capture immunity.
    if (s.phase === 'flying' && (prevPhase.current === 'orbiting' || prevPhase.current === 'docked')) {
      immuneUntil.current = t + CAPTURE_IMMUNITY;
    }
    prevPhase.current = s.phase;

    const active = s.phase === 'flying' || s.phase === 'orbiting' || s.phase === 'docked';

    // Photo mode holds the ship still for its portrait; a destroyed ship (arena or duel) stays down,
    // and a duel's countdown holds both ships on their marks.
    // A visit that is ending (fell into the black hole, fried, burned) plays out, then starts again.
    if (hazard.dying) {
      const d = hazard.dying;
      const age = t - d.at;
      const g = group.current;
      const body = deepById[d.kind === 'blackhole' ? 'abyss' : d.kind === 'pulsar' ? 'lighthouse' : 'twins'];
      if (d.kind === 'blackhole' && body) {
        // Spiral in, faster and faster, stretched along the fall (spaghettification).
        const k = Math.min(1, age / DEATH_SECONDS.blackhole);
        const ang = k * k * 9;
        const r = (1 - k) * deathFrom.current.distanceTo(body.position);
        tmpB.subVectors(deathFrom.current, body.position).normalize();
        tmpC.crossVectors(UP, tmpB).normalize();
        pos.copy(body.position).addScaledVector(tmpB, r * Math.cos(ang)).addScaledVector(tmpC, r * Math.sin(ang));
        lookQuat(pos, body.position, tmpQ);
        q.slerp(tmpQ, 1 - Math.exp(-3 * dt));
        if (g) {
          g.visible = true;
          g.position.copy(pos);
          g.quaternion.copy(q);
          g.scale.set(shipState.scale * (1 - k * 0.8), shipState.scale * (1 - k * 0.8), shipState.scale * (1 + k * 5));
        }
        shipState.speed = 40 + k * 900;
      } else if (g) {
        g.visible = false;
        shipState.speed = 0;
      }
      vel.set(0, 0, 0);
      shipState.boosting = false;
      audio.setThrottle(0.05, false);
      input.lookDX = input.lookDY = 0;
      if (age >= (DEATH_SECONDS[d.kind] ?? 2)) {
        // Back to the start, as on the first flight.
        pos.copy(RESPAWN);
        lookQuat(pos, ORIGIN, q);
        shipState.speed = 0;
        resetHazard();
        nearWorlds.current.clear();
        immuneUntil.current = t + CAPTURE_IMMUNITY;
        useAppStore.getState().notify('Ship lost. Back at the start');
        audio.playWarp(0.6);
        if (g) g.scale.setScalar(shipState.scale);
      }
      return;
    }

    if (s.photoMode || (combat.active && combat.shipDown) || duelFrozen() || raceFrozen()) {
      if (group.current) group.current.visible = !(combat.active && combat.shipDown) && !(duel.active && duel.downUntil > 0);
      vel.set(0, 0, 0);
      shipState.speed = 0;
      shipState.boosting = false;
      shipState.warpCharge = 0;
      audio.setWarpCharge(0);
      audio.setThrottle(0.12, false);
      if (group.current) {
        group.current.position.copy(pos);
        group.current.quaternion.copy(q);
      }
      return;
    }
    const manualInput = input.forward !== 0 || input.yaw !== 0 || input.pitch !== 0;

    if (!active) {
      // Pre-launch: drift gently so the menu background feels alive.
      pos.set(Math.sin(t * 0.1) * 2, 4 + Math.sin(t * 0.3) * 0.4, 42);
      lookQuat(pos, tmpB.set(0, 0, 0), q);
      input.lookDX = input.lookDY = 0;
    } else if (shipState.warping && shipState.warpTarget && deepById[shipState.warpTarget]) {
      // Warp out to a far body: stop at a safe distance, facing it.
      const b = deepById[shipState.warpTarget];
      shipState.warpT = Math.min(1, shipState.warpT + dt / warpSeconds.current);
      const e = easeInOutCubic(shipState.warpT);
      const end = tmpB.subVectors(warpStart.current, b.position).normalize().multiplyScalar(b.arrive).add(b.position);
      pos.lerpVectors(warpStart.current, end, e);
      lookQuat(pos, b.position, tmpQ);
      q.slerp(tmpQ, 1 - Math.exp(-4 * dt));
      vel.set(0, 0, 0);
      shipState.speed = 900 * Math.sin(shipState.warpT * Math.PI);
      if (!motion.reduced) shipState.shake = Math.max(shipState.shake, 0.18 * Math.sin(shipState.warpT * Math.PI));
      throttle = 1;
      input.lookDX = input.lookDY = 0;
      if (shipState.warpT >= 1) {
        shipState.warping = false;
        shipState.warpTarget = null;
        vel.copy(FWD).applyQuaternion(q).multiplyScalar(6);
        s.notify(`Arrived at ${b.name}`);
      }
    } else if (shipState.warping && shipState.warpTarget && worldPositions.has(shipState.warpTarget)) {
      // Warp jump: a smooth, very fast slide from where we were to just outside the target's orbit.
      const w = worldsById[shipState.warpTarget];
      const wp = worldPositions.get(w.id)!;
      shipState.warpT = Math.min(1, shipState.warpT + dt / WARP_JUMP_SECONDS);
      const e = easeInOutCubic(shipState.warpT);
      const end = tmpB.subVectors(warpStart.current, wp).normalize().multiplyScalar(dockRadius(w) + 2.5).add(wp);
      end.y = wp.y + w.radius * 0.7;
      pos.lerpVectors(warpStart.current, end, e);
      lookQuat(pos, tmpC.set(wp.x, wp.y + w.radius * 0.5, wp.z), tmpQ);
      q.slerp(tmpQ, 1 - Math.exp(-4 * dt));
      vel.set(0, 0, 0);
      shipState.speed = 600 * Math.sin(shipState.warpT * Math.PI);
      shipState.targetDistance = wp.distanceTo(pos);
      if (!motion.reduced) shipState.shake = Math.max(shipState.shake, 0.18 * Math.sin(shipState.warpT * Math.PI));
      throttle = 1;
      input.lookDX = input.lookDY = 0;
      if (shipState.warpT >= 1) {
        shipState.warping = false;
        shipState.warpTarget = null;
        nearWorlds.current.add(w.id);
        capture(w, pos, t);
      }
    } else if ((s.phase === 'orbiting' || s.phase === 'docked') && s.docked && worldPositions.has(s.docked)) {
      const w = worldsById[s.docked];
      const wp = worldPositions.get(w.id)!;
      shipState.aimedWorld = null;
      shipState.warpCharge = 0;
      audio.setWarpCharge(0);
      if (manualInput) {
        leaveOrbit(w.id);
      } else {
        const orbiting = s.phase === 'orbiting';
        // A brisk pass while entering orbit, easing into a slow hold once docked (no sudden change of speed).
        orbitSpeed.current += ((orbiting ? 0.55 : 0.12) - orbitSpeed.current) * (1 - Math.exp(-1.2 * dt));
        dockAngle.current += dt * orbitSpeed.current;
        const r = dockRadius(w);
        const desired = tmpB.set(wp.x + Math.cos(dockAngle.current) * r, wp.y + w.radius * 0.7, wp.z + Math.sin(dockAngle.current) * r);
        pos.lerp(desired, 1 - Math.exp(-1.8 * dt));
        // While orbiting, fly along the orbit; once docked, face the world.
        if (orbiting) {
          const ahead = tmpC.set(wp.x + Math.cos(dockAngle.current + 0.35) * r, wp.y + w.radius * 0.55, wp.z + Math.sin(dockAngle.current + 0.35) * r);
          lookQuat(pos, ahead, tmpQ);
        } else {
          lookQuat(pos, tmpC.set(wp.x, wp.y + w.radius * 0.1, wp.z), tmpQ);
        }
        q.slerp(tmpQ, 1 - Math.exp(-(orbiting ? 2.5 : 1.4) * dt));
        vel.set(0, 0, 0);
        shipState.speed = r * orbitSpeed.current;
        shipState.targetDistance = 0;
        input.lookDX = input.lookDY = 0;
        throttle = orbiting ? 0.45 : 0.15;
        if (orbiting && t - orbitStart.current > ORBIT_SECONDS) {
          s.setPhase('docked');
          audio.playDock(w.note);
        }
      }
    } else if (s.target && worldPositions.has(s.target) && !duel.active) {
      // Flight input takes over from the autopilot. A look drag only does once it is deliberate
      // (a real swipe, not the jitter of a tap), so tapping worlds never cancels the trip.
      if (manualInput || Math.hypot(input.lookDX, input.lookDY) > 0.22) s.setTarget(null);
      else {
        input.lookDX *= Math.exp(-3 * dt);
        input.lookDY *= Math.exp(-3 * dt);
      }
      const w = worldsById[s.target];
      const wp = worldPositions.get(w.id)!;
      if (lastTarget.current !== w.id) {
        lastTarget.current = w.id;
        turnRamp.current = 0;
        detour.current = null;
      }
      const toTarget = tmpB.subVectors(wp, pos);
      const dist = toTarget.length();
      shipState.targetDistance = dist;
      const r = dockRadius(w);

      // Cruise above the orbital plane (clear of the asteroid belts), descending as we arrive.
      const arrivalY = wp.y + w.radius * 0.7;
      const cruiseBlend = THREE.MathUtils.smoothstep(dist, r + 8, r + 30);
      const aim = tmpC.set(wp.x, THREE.MathUtils.lerp(arrivalY, CRUISE_ALTITUDE, cruiseBlend), wp.z);

      // Steer around the sun and other worlds with a held detour: once a side is chosen it is kept
      // until the straight line is clear again, so the ship never ping-pongs between two aims.
      const obstacles: { id: string; c: THREE.Vector3; r: number }[] = [{ id: 'sun', c: ORIGIN, r: SUN.radius + SHIP_RADIUS + 4 }];
      for (const other of worlds) {
        if (other.id === w.id) continue;
        const op = worldPositions.get(other.id);
        if (op) obstacles.push({ id: other.id, c: op, r: bodyRadius(other) + SHIP_RADIUS + 3 });
      }
      const blocks = (o: { c: THREE.Vector3; r: number }, margin: number) => {
        // Horizontal distance from the obstacle to the segment ship -> aim.
        const ax = aim.x - pos.x, az = aim.z - pos.z;
        const len2 = ax * ax + az * az || 1;
        const u = THREE.MathUtils.clamp(((o.c.x - pos.x) * ax + (o.c.z - pos.z) * az) / len2, 0, 1);
        const px = pos.x + ax * u - o.c.x, pz = pos.z + az * u - o.c.z;
        return Math.hypot(px, pz) < o.r + margin && u > 0.02 && u < 0.98;
      };
      if (detour.current) {
        const o = obstacles.find((x) => x.id === detour.current!.id);
        if (!o || !blocks(o, 4)) detour.current = null; // clear with a margin (hysteresis)
      }
      if (!detour.current) {
        const hit = obstacles
          .filter((o) => blocks(o, 0))
          .sort((a, b) => a.c.distanceToSquared(pos) - b.c.distanceToSquared(pos))[0];
        if (hit) {
          // Keep to the side of the line the ship is already on.
          const cross = (aim.x - pos.x) * (hit.c.z - pos.z) - (aim.z - pos.z) * (hit.c.x - pos.x);
          detour.current = { id: hit.id, side: cross >= 0 ? -1 : 1 };
        }
      }
      if (detour.current) {
        const o = obstacles.find((x) => x.id === detour.current!.id)!;
        // Aim at a point beside the obstacle, perpendicular to the direction of travel.
        const dx = aim.x - pos.x, dz = aim.z - pos.z;
        const dl = Math.hypot(dx, dz) || 1;
        const side = detour.current.side;
        aim.set(o.c.x + (-dz / dl) * side * (o.r + 8), CRUISE_ALTITUDE, o.c.z + (dx / dl) * side * (o.r + 8));
      }

      // Turn rate ramps up after departure instead of snapping to full speed.
      turnRamp.current = Math.min(1, turnRamp.current + dt * 1.4);
      lookQuat(pos, aim, tmpQ);
      q.rotateTowards(tmpQ, AUTOPILOT_TURN * turnRamp.current * dt);

      const desiredSpeed = THREE.MathUtils.clamp((dist - r) * 0.85, 3, 40);
      shipState.speed += (desiredSpeed - shipState.speed) * (1 - Math.exp(-2.2 * dt));
      fwd.copy(FWD).applyQuaternion(q);
      vel.copy(fwd).multiplyScalar(shipState.speed);
      pos.addScaledVector(vel, dt);
      // Worlds and the sun are still solid, but the autopilot threads the belts without bumping rocks.
      collide(pos, vel, t, w.id, false);
      throttle = THREE.MathUtils.clamp(shipState.speed / 40, 0.15, 1);
      flybys(pos);
      checkComet(pos);
      updateWarp(pos, fwd, w.id, dt);

      if (dist < r + 2.5 && !shipState.warping) capture(w, pos, t);
    } else {
      // Manual flight (also the fallback if a target world is not in the scene)
      if (s.target) s.setTarget(null);
      shipState.targetDistance = -1;
      lastTarget.current = null;
      // Look drags arrive in uneven bursts; apply them as a smooth stream instead of per-frame jumps.
      const k = 1 - Math.exp(-LOOK_SMOOTHING * dt);
      const lookX = input.lookDX * k;
      const lookY = input.lookDY * k;
      input.lookDX -= lookX;
      input.lookDY -= lookY;
      // Stick from keys, gamepad or touch, plus the mouse when mouse flight is on.
      const steering = mouseSteering();
      const yawIn = THREE.MathUtils.clamp(input.yaw + (steering ? mouse.yaw : 0), -1, 1);
      const pitchIn = THREE.MathUtils.clamp(input.pitch + (steering ? mouse.pitch : 0), -1, 1);
      const ease = 1 - Math.exp(-TURN_RESPONSE * dt);
      yawRate.current += (yawIn * YAW_RATE - yawRate.current) * ease;
      pitchRate.current += (pitchIn * PITCH_RATE - pitchRate.current) * ease;
      const yawAngle = yawRate.current * dt - lookX;
      const pitchAngle = pitchRate.current * dt - lookY;

      q.multiply(tmpQ.setFromAxisAngle(UP, yawAngle));
      fwd.copy(FWD).applyQuaternion(q);
      const blockedUp = fwd.y > 0.92 && pitchAngle > 0;
      const blockedDown = fwd.y < -0.92 && pitchAngle < 0;
      if (!blockedUp && !blockedDown) q.multiply(tmpQ.setFromAxisAngle(RIGHT, pitchAngle));

      // Auto-level roll so the horizon stays sane after yaw+pitch combos.
      fwd.copy(FWD).applyQuaternion(q);
      if (Math.abs(fwd.y) < 0.95) {
        const right = tmpB.copy(RIGHT).applyQuaternion(q);
        const desiredRight = tmpC.crossVectors(fwd, UP).normalize();
        const sin = tmpB.copy(right).cross(desiredRight).dot(fwd);
        const cos = right.dot(desiredRight);
        const err = Math.atan2(sin, cos);
        q.multiply(tmpQ.setFromAxisAngle(FWD, err * Math.min(1, 2.5 * dt)));
      }
      q.normalize();

      fwd.copy(FWD).applyQuaternion(q);
      // Right mouse button is boost, and boosting implies full thrust.
      const mouseBoost = steering && mouse.boost;
      const forward = mouseBoost ? 1 : input.forward;
      const boost = (input.boost || mouseBoost) && forward > 0;
      const accel = forward * (boost ? BOOST_SPEED : MAX_SPEED) * DRAG;
      vel.addScaledVector(fwd, accel * dt);
      vel.multiplyScalar(Math.exp(-DRAG * dt));
      // Grip: sideways slide bleeds off faster than forward speed, so the ship carves through a
      // turn instead of drifting wide (forward momentum still coasts as before).
      const along = vel.dot(fwd);
      tmpC.copy(vel).addScaledVector(fwd, -along).multiplyScalar(1 - Math.exp(-LATERAL_GRIP * dt));
      vel.sub(tmpC);
      // Not in a duel, a ring trial or the arena, where it would change the rules mid-run.
      const free = !duel.active && !trialState.running && !race.active && !combat.active && !useArena.getState().inArena;
      if (free) addGravity(pos, vel, dt);
      // The far bodies have their own physics, and can end the visit.
      const deep = free ? deepStep(pos, vel, dt) : null;
      pos.addScaledVector(vel, dt);
      collide(pos, vel, t, null);
      shipState.speed = vel.length();
      shipState.boosting = boost;
      throttle = 0.12 + Math.max(0, forward) * (boost ? 1 : 0.65);

      // Outer boundary, well beyond the far bodies.
      const d = pos.length();
      if (d > SPACE_BOUNDS) {
        pos.multiplyScalar(SPACE_BOUNDS / d);
        vel.multiplyScalar(0.5);
      }

      if (deep === 'wormhole') {
        // Thrown home: out above the inner system, still moving.
        pos.copy(WORMHOLE_EXIT);
        lookQuat(pos, ORIGIN, q);
        vel.copy(FWD).applyQuaternion(q).multiplyScalar(18);
        hazard.wormAt = t;
        hazard.worm = 0;
        immuneUntil.current = t + CAPTURE_IMMUNITY;
        audio.playWormhole();
        s.notify('The wormhole threw you back home.');
      } else if (deep) {
        hazard.dying = { ...deep, at: t };
        deathFrom.current.copy(pos);
        if (deep.kind !== 'blackhole') {
          live.booms.push(pos.clone());
        }
        audio.playDeath(deep.kind);
        if (!motion.reduced) shipState.shake = 1;
      }

      flybys(pos);
      checkComet(pos);
      updateWarp(pos, fwd, null, dt);

      // Orbital capture: get close to a world while flying toward it and it pulls you into orbit.
      if (t > immuneUntil.current && !shipState.warping && !trialState.running && !combat.active && !duel.active) {
        for (const w of worlds) {
          const wp = worldPositions.get(w.id);
          if (!wp) continue;
          const toWorld = tmpB.subVectors(wp, pos);
          const dw = toWorld.length();
          if (dw < dockRadius(w) + 1.5 && vel.dot(toWorld) > 0) {
            capture(w, pos, t);
            break;
          }
        }
      }
    }

    shipState.throttle = throttle;
    audio.setThrottle(throttle, shipState.boosting);

    // Fire
    if ((input.fire || (mouse.fire && mouseSteering())) && s.phase === 'flying' && !shipState.warping && t - lastShot.current > (combat.active ? combat.fireInterval : 0.15)) {
      lastShot.current = t;
      shotSide.current *= -1;
      const muzzle = tmpB.set(0.8 * shotSide.current, -0.05, -0.2).multiplyScalar(shipState.scale).applyQuaternion(q).add(pos);
      // Guns lean toward the mouse reticle (a small cone around the nose) and toward a target
      // that is nearly lined up; the shot keeps its own direction from here on.
      const shotQ = shotQuat.setFromUnitVectors(FWD, shotDirection(muzzle, q, state.camera, shotDir));
      if (combat.active) {
        if (!combat.ended) {
          arenaFire(muzzle, shotQ, vel);
          audio.playLaser();
        }
      } else if (duel.active) {
        // Duel shots fly in their own pool, checked against the foe; the relay decides what hits.
        spawnDuelBolt(muzzle, shotQ, vel);
        liveActions.fire(muzzle, shotQ);
        audio.playLaser();
      } else {
        spawnLaser(muzzle, shotQ, vel);
        liveActions.fire(muzzle, shotQ);
        audio.playLaser();
      }
    }

    // Apply to scene graph
    const g = group.current;
    if (g) {
      g.visible = true;
      g.position.copy(pos);
      g.quaternion.copy(q);
    }
    // Bank into turns. The turn rate is measured from the heading itself (so every mode banks the same
    // way), low-pass filtered, and the roll follows a critically damped spring: it can lean, never flutter.
    const hf = tmpD.copy(FWD).applyQuaternion(q);
    const heading = Math.atan2(hf.x, -hf.z);
    if (lastHeading.current !== null && dt > 0) {
      let dh = heading - lastHeading.current;
      if (dh > Math.PI) dh -= Math.PI * 2;
      if (dh < -Math.PI) dh += Math.PI * 2;
      turnRate.current += (dh / dt - turnRate.current) * (1 - Math.exp(-6 * dt));
    }
    lastHeading.current = heading;
    const bankTarget = THREE.MathUtils.clamp(turnRate.current * 0.26 + (s.phase === 'orbiting' ? -0.25 : 0), -0.4, 0.4);
    const STIFF = 30;
    bankVel.current += (STIFF * (bankTarget - shipState.bank) - 2 * Math.sqrt(STIFF) * bankVel.current) * dt;
    shipState.bank += bankVel.current * dt;
    if (body.current) body.current.rotation.z = shipState.bank;
    // Ships are small among the worlds, full size in the arena.
    const scaleTarget = useArena.getState().inArena ? 1 : SHIP_SCALE;
    shipState.scale += (scaleTarget - shipState.scale) * (1 - Math.exp(-4 * dt));
    if (Math.abs(scaleTarget - shipState.scale) < 0.002) shipState.scale = scaleTarget;
    if (g) g.scale.setScalar(shipState.scale);
    const flicker = 0.9 + Math.sin(t * 40) * 0.05 + Math.sin(t * 23) * 0.05;
    const glow = throttle + shipState.warpCharge * 0.8;
    if (engine.current) engine.current.scale.setScalar((0.5 + glow * 0.9) * flicker);
    if (exhaust.current) {
      exhaust.current.scale.set(0.8 + glow * 0.5, 0.8 + glow * 0.5, 0.6 + glow * 2.6);
      (exhaust.current.material as THREE.MeshBasicMaterial).opacity = 0.25 + glow * 0.6;
    }
    if (engineLight.current) {
      // A light does not shrink with its ship, so scale its reach and strength by hand.
      engineLight.current.intensity = (2 + glow * 10) * shipState.scale * shipState.scale;
      engineLight.current.distance = 7 * shipState.scale;
    }
  });

  return (
    <group ref={group}>
      <ShipModel paint={paint} bodyRef={body} engineRef={engine} exhaustRef={exhaust} lightRef={engineLight} withLight />
    </group>
  );
}
