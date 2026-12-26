import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { useAppStore } from '@/store/useAppStore';
import { shipState, trialState } from '@/store/shipState';
import { audio } from '@/audio/AudioEngine';
import { race } from '@/net/live';

/**
 * Ring time trial. Ring 0 is the start and finish gate, just ahead of the launch point. The course
 * loops over the sun and around the inner system, high above the orbital plane so it never meets a
 * world or the asteroid belts.
 */
const COURSE: [number, number, number][] = [
  [0, 9, 30],
  [0, 15, 0],
  [0, 12, -28],
  [18, 10, -40],
  [38, 12, -22],
  [42, 10, 6],
  [34, 9, 34],
  [16, 11, 52],
  [-6, 10, 52],
];
const RING_R = 3.6;
/** A pass counts if the ship crosses the ring's plane this close to its centre. */
const PASS_R = RING_R + 0.7;
const GIVE_UP_SECONDS = 150;
const SAMPLE_SECONDS = 0.1;
const GHOST_KEY = 'orbital-portfolio-ghost-v1';

const GOLD = new THREE.Color('#f0b55a');
const CYAN = new THREE.Color('#4ff2ff');
const DIM = new THREE.Color('#b8b0e0');

interface Ghost {
  time: number;
  /** Flat samples: x, y, z, qx, qy, qz, qw every SAMPLE_SECONDS. */
  s: number[];
}
function loadGhost(): Ghost | null {
  try {
    const g = JSON.parse(localStorage.getItem(GHOST_KEY) ?? 'null') as Ghost | null;
    return g && Array.isArray(g.s) && g.s.length >= 14 ? g : null;
  } catch {
    return null;
  }
}
function saveGhost(g: Ghost) {
  try {
    localStorage.setItem(GHOST_KEY, JSON.stringify(g));
  } catch {
    /* storage full or blocked: the ghost just does not persist */
  }
}

export const formatTime = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
};

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const FWD = new THREE.Vector3(0, 0, -1);

export function TimeTrial() {
  const rings = useMemo(() => {
    const pts = COURSE.map((p) => new THREE.Vector3(...p));
    return pts.map((c, i) => {
      const prev = pts[(i - 1 + pts.length) % pts.length];
      const next = pts[(i + 1) % pts.length];
      const normal = new THREE.Vector3().subVectors(next, prev).normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      return { c, normal, quat };
    });
  }, []);
  const ringMats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const ringMeshes = useRef<(THREE.Mesh | null)[]>([]);
  const ghostRef = useRef<THREE.Group>(null);
  const arrowRef = useRef<THREE.Group>(null);
  const prevPos = useRef(new THREE.Vector3().copy(shipState.position));
  const ghost = useRef<Ghost | null>(loadGhost());
  const samples = useRef<number[]>([]);
  const nextSample = useRef(0);

  /** Did the ship cross ring i's plane, forwards, inside the ring, since last frame? */
  const crossed = (i: number, from: THREE.Vector3, to: THREE.Vector3) => {
    const { c, normal } = rings[i];
    const a = tmp.subVectors(from, c).dot(normal);
    const b = tmp.subVectors(to, c).dot(normal);
    if (!(a < 0 && b >= 0)) return false;
    const hit = tmp2.lerpVectors(from, to, a / (a - b));
    return hit.distanceTo(c) < PASS_R;
  };

  const record = (force = false) => {
    if (!force && trialState.elapsed < nextSample.current) return;
    nextSample.current += SAMPLE_SECONDS;
    const p = shipState.position;
    const q = shipState.quaternion;
    samples.current.push(
      +p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2),
      +q.x.toFixed(3), +q.y.toFixed(3), +q.z.toFixed(3), +q.w.toFixed(3),
    );
  };

  const stop = (message?: string) => {
    trialState.running = false;
    trialState.next = 0;
    if (message) useAppStore.getState().notify(message);
  };

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const t = state.clock.elapsedTime;
    const s = useAppStore.getState();
    const pos = shipState.position;
    const from = prevPos.current;
    // Not during a multiplayer race (its first gate shares the same sky).
    const flying = s.phase === 'flying' && !s.target && !shipState.warping && !s.photoMode && !race.active;

    if (trialState.running) {
      if (!flying) stop('Ring trial cancelled');
      else if (trialState.elapsed > GIVE_UP_SECONDS) stop('Ring trial timed out');
    }

    if (flying && from.distanceToSquared(pos) < 400) {
      if (!trialState.running) {
        if (crossed(0, from, pos)) {
          trialState.running = true;
          trialState.next = 1;
          trialState.elapsed = 0;
          trialState.lastTime = null;
          samples.current = [];
          nextSample.current = 0;
          record(true);
          s.notify('Ring trial: go');
          audio.playBlip();
        }
      } else {
        trialState.elapsed += dt;
        record();
        if (crossed(trialState.next, from, pos)) {
          if (trialState.next === 0) {
            const time = trialState.elapsed;
            record(true);
            const isBest = s.recordTrial(time);
            trialState.lastTime = time;
            if (isBest) {
              ghost.current = { time, s: samples.current };
              saveGhost(ghost.current);
              audio.playArtifact();
            } else {
              audio.playDock();
            }
            const best = useAppStore.getState().trialBest ?? time;
            stop(isBest ? `Lap ${formatTime(time)}, new best` : `Lap ${formatTime(time)}, best ${formatTime(best)}`);
          } else {
            audio.playPickup(trialState.next);
            trialState.next = (trialState.next + 1) % rings.length;
          }
        }
      }
    }
    from.copy(pos);

    // Rings: the gate glows gold while idle; during a run the next ring is bright and the rest recede.
    const pulse = 0.5 + 0.5 * Math.sin(t * 5);
    rings.forEach((_, i) => {
      const mat = ringMats.current[i];
      const mesh = ringMeshes.current[i];
      if (!mat || !mesh) return;
      let color = DIM;
      let opacity = 0.14;
      let scale = 1;
      if (!trialState.running) {
        if (i === 0) {
          color = GOLD;
          opacity = 0.75 + pulse * 0.25;
          scale = 1 + pulse * 0.04;
        }
      } else {
        const ahead = (i - trialState.next + rings.length) % rings.length;
        if (ahead === 0) {
          color = i === 0 ? GOLD : CYAN;
          opacity = 0.85 + pulse * 0.15;
          scale = 1 + pulse * 0.06;
        } else if (ahead === 1) {
          color = CYAN;
          opacity = 0.35;
        } else if (i !== 0 && (trialState.next === 0 || i < trialState.next)) {
          opacity = 0.05; // already flown
        }
      }
      mat.color.copy(color);
      mat.opacity = opacity;
      mesh.scale.setScalar(scale);
    });

    // A chevron just ahead of the ship points at the next ring.
    const arrow = arrowRef.current;
    if (arrow) {
      arrow.visible = trialState.running;
      if (trialState.running) {
        const fwd = tmp.copy(FWD).applyQuaternion(shipState.quaternion);
        arrow.position.copy(pos).addScaledVector(fwd, 5).y += 1.3;
        arrow.lookAt(rings[trialState.next].c);
      }
    }

    // The ghost replays the best lap in step with the current one.
    const g = ghostRef.current;
    const best = ghost.current;
    if (g) {
      const show = trialState.running && !!best;
      g.visible = show;
      if (show && best) {
        const n = best.s.length / 7;
        const f = Math.min(n - 1, trialState.elapsed / SAMPLE_SECONDS);
        const i0 = Math.floor(f);
        const i1 = Math.min(n - 1, i0 + 1);
        const k = f - i0;
        const a = i0 * 7;
        const b = i1 * 7;
        g.position.set(
          best.s[a] + (best.s[b] - best.s[a]) * k,
          best.s[a + 1] + (best.s[b + 1] - best.s[a + 1]) * k,
          best.s[a + 2] + (best.s[b + 2] - best.s[a + 2]) * k,
        );
        qa.set(best.s[a + 3], best.s[a + 4], best.s[a + 5], best.s[a + 6]).normalize();
        qb.set(best.s[b + 3], best.s[b + 4], best.s[b + 5], best.s[b + 6]).normalize();
        g.quaternion.slerpQuaternions(qa, qb, k);
      }
    }
  });

  return (
    <group>
      {rings.map((r, i) => (
        <group key={i} position={r.c} quaternion={r.quat}>
          <mesh ref={(m) => (ringMeshes.current[i] = m)}>
            <torusGeometry args={[RING_R, i === 0 ? 0.28 : 0.2, 10, 48]} />
            <meshBasicMaterial
              ref={(m) => (ringMats.current[i] = m)}
              color={i === 0 ? GOLD : DIM}
              transparent
              opacity={0.2}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}
      <Html position={[COURSE[0][0], COURSE[0][1] + RING_R + 1.4, COURSE[0][2]]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <TrialLabel />
      </Html>
      <group ref={arrowRef} visible={false}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.28, 0.8, 4]} />
          <meshBasicMaterial color={CYAN} transparent opacity={0.85} toneMapped={false} depthWrite={false} />
        </mesh>
      </group>
      <group ref={ghostRef} visible={false}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -0.2]}>
          <coneGeometry args={[0.34, 2.4, 8]} />
          <meshBasicMaterial color="#b8b0e0" transparent opacity={0.28} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh position={[0, -0.04, 0.35]}>
          <boxGeometry args={[2.8, 0.05, 0.7]} />
          <meshBasicMaterial color="#b8b0e0" transparent opacity={0.22} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

function TrialLabel() {
  const launched = useAppStore((s) => s.phase === 'flying' || s.phase === 'orbiting' || s.phase === 'docked');
  const best = useAppStore((s) => s.trialBest);
  return (
    <div className="trial-label" style={{ visibility: launched ? 'visible' : 'hidden' }}>
      <b>Ring trial</b>
      <span>{best === null ? 'fly through to start' : `best ${formatTime(best)}`}</span>
    </div>
  );
}
