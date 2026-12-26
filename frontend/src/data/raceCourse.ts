import * as THREE from 'three';

/*
 * The multiplayer race course: a loop around the inner system, high over the planets, with one
 * dive through the outer asteroid belt. Gate 0 is the start and finish line. Must match RACE_GATES
 * in backend/live/server.py, which checks every gate a racer claims.
 */
export const RACE_GATES: [number, number, number][] = [
  [0, 16, 75],
  [-60, 22, 110],
  [-130, 30, 80],
  [-150, 18, 0],
  [-51, 1, -51],
  [0, 20, -120],
  [90, 40, -110],
  [150, 25, -30],
  [120, 10, 50],
  [60, 14, 95],
];
export const RACE_GATE_R = 5;
/** A pass counts if the ship crosses the gate's plane this close to its centre. */
export const RACE_PASS_R = RACE_GATE_R + 0.8;

/** Gate centres and the direction each faces (along the course). */
export const raceGates = RACE_GATES.map((g, i) => {
  const c = new THREE.Vector3(...g);
  const prev = new THREE.Vector3(...RACE_GATES[(i - 1 + RACE_GATES.length) % RACE_GATES.length]);
  const next = new THREE.Vector3(...RACE_GATES[(i + 1) % RACE_GATES.length]);
  const normal = next.sub(prev).normalize();
  return { c, normal };
});
