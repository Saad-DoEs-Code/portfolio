import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { raceGates, RACE_GATE_R, RACE_PASS_R } from '@/data/raceCourse';
import { shipState } from '@/store/shipState';
import { useAppStore } from '@/store/useAppStore';
import { race, liveActions, useLive } from '@/net/live';
import { audio } from '@/audio/AudioEngine';

/*
 * The multiplayer race, as drawn and flown on this screen. Gates only show while a race is open or
 * running. Passing the next gate is detected here (crossing its plane inside the ring) and claimed
 * with the relay, which checks it against where it saw the ship.
 */

const CYAN = new THREE.Color('#7de8ff');
const GOLD = new THREE.Color('#ffd27a');
const DIM = new THREE.Color('#8a8fb8');
const FWD = new THREE.Vector3(0, 0, -1);
const Z = new THREE.Vector3(0, 0, 1);
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const proj = new THREE.Vector3();

export function Race() {
  const show = useLive((s) => !!s.lobby || !!s.race);
  const quats = useMemo(() => raceGates.map((g) => new THREE.Quaternion().setFromUnitVectors(Z, g.normal)), []);
  const mats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const arrow = useRef<THREE.Group>(null);
  const prev = useRef(new THREE.Vector3().copy(shipState.position));

  const crossed = (i: number, from: THREE.Vector3, to: THREE.Vector3) => {
    const { c, normal } = raceGates[i];
    const a = tmp.subVectors(from, c).dot(normal);
    const b = tmp.subVectors(to, c).dot(normal);
    if (!(a < 0 && b >= 0)) return false;
    return tmp2.lerpVectors(from, to, a / (a - b)).distanceTo(c) < RACE_PASS_R;
  };

  useFrame((state) => {
    const pos = shipState.position;
    const from = prev.current;
    const n = raceGates.length;
    const total = race.laps * race.gatesPerLap;
    const nextIndex = (race.passed + 1) % n;
    const running = race.active && !race.finished && performance.now() / 1000 >= race.goAt;

    if (running && from.distanceToSquared(pos) < 900 && crossed(nextIndex, from, pos)) {
      race.passed += 1;
      liveActions.gate(race.passed);
      const lapDone = race.passed % n === 0;
      if (race.passed >= total) audio.playArtifact();
      else if (lapDone) {
        audio.playDock();
        useAppStore.getState().notify(`Lap ${race.passed / n} done. Last lap!`);
      } else audio.playPickup(race.passed % 6);
    }
    from.copy(pos);

    // Gates: the next one is bright, the one after is faint, the start gate is gold.
    const t = state.clock.elapsedTime;
    const pulse = 0.5 + 0.5 * Math.sin(t * 5);
    for (let i = 0; i < n; i++) {
      const mat = mats.current[i];
      const mesh = meshes.current[i];
      if (!mat || !mesh) continue;
      let color = i === 0 ? GOLD : DIM;
      let opacity = i === 0 ? 0.7 : 0.3;
      let scale = 1;
      if (race.active && !race.finished) {
        const ahead = (i - nextIndex + n) % n;
        if (ahead === 0) {
          color = i === 0 ? GOLD : CYAN;
          opacity = 0.85 + pulse * 0.15;
          scale = 1 + pulse * 0.06;
        } else if (ahead === 1) {
          color = CYAN;
          opacity = 0.35;
        } else {
          opacity = 0.12;
        }
      }
      mat.color.copy(color);
      mat.opacity = opacity;
      mesh.scale.setScalar(scale);
    }

    // A chevron ahead of the ship, and the next gate's place on screen for the HUD marker.
    const target = raceGates[nextIndex].c;
    const a = arrow.current;
    if (a) {
      a.visible = race.active && !race.finished;
      if (a.visible) {
        const fwd = tmp.copy(FWD).applyQuaternion(shipState.quaternion);
        a.position.copy(pos).addScaledVector(fwd, 5).y += 1.3;
        a.lookAt(target);
      }
    }
    const sc = race.screen;
    if (race.active && !race.finished) {
      proj.copy(target).project(state.camera);
      const behind = proj.z > 1;
      sc.behind = behind;
      sc.x = behind ? -proj.x : proj.x;
      sc.y = behind ? -proj.y : proj.y;
      sc.onScreen = !behind && Math.abs(proj.x) < 0.92 && Math.abs(proj.y) < 0.88;
      sc.distance = target.distanceTo(pos);
    } else sc.distance = 0;
  });

  if (!show) return null;
  return (
    <group>
      {raceGates.map((g, i) => (
        <group key={i} position={g.c} quaternion={quats[i]}>
          <mesh ref={(m) => (meshes.current[i] = m)}>
            <torusGeometry args={[RACE_GATE_R, i === 0 ? 0.4 : 0.28, 10, 56]} />
            <meshBasicMaterial ref={(m) => (mats.current[i] = m)} color={i === 0 ? GOLD : DIM} transparent opacity={0.3} depthWrite={false} toneMapped={false} />
          </mesh>
        </group>
      ))}
      <group ref={arrow} visible={false}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.28, 0.8, 4]} />
          <meshBasicMaterial color={CYAN} transparent opacity={0.85} toneMapped={false} depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}
