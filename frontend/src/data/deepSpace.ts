import * as THREE from 'three';

/*
 * Bodies far beyond the planets that you can fly (or warp) to. Each has its own physics near it,
 * handled in scene/deepPhysics.ts, and its own way of ending a careless visit. The sun and the
 * planets keep their gentle rules.
 */

export type DeepKind = 'blackhole' | 'pulsar' | 'binary' | 'wormhole';

export interface DeepBody {
  id: string;
  name: string;
  kind: DeepKind;
  position: THREE.Vector3;
  /** Marker colour on the compass and map. */
  color: string;
  /** Gravity strength (acceleration = mu / r²). */
  mu: number;
  /** Inside this radius the visit ends (event horizon, neutron star surface, a star's photosphere). */
  fatal: number;
  /** Effects (sound, screen, warnings) start inside this radius. */
  reach: number;
  /** A warp jump stops this far out, safely outside the worst of it. */
  arrive: number;
  /** One line for the warning strip. */
  blurb: string;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export const DEEP_BODIES: DeepBody[] = [
  {
    id: 'abyss',
    name: 'Abyss',
    kind: 'blackhole',
    position: v(-560, 150, -600),
    color: '#ff9b4a',
    mu: 90000,
    fatal: 20,
    reach: 340,
    arrive: 240,
    blurb: 'Black hole. Past the glowing ring nothing comes back, not even light.',
  },
  {
    id: 'lighthouse',
    name: 'Lighthouse',
    kind: 'pulsar',
    position: v(430, -170, -660),
    color: '#8fd8ff',
    mu: 26000,
    fatal: 7,
    reach: 260,
    arrive: 150,
    blurb: 'Pulsar. A spinning neutron star; its two beams fry anything they sweep.',
  },
  {
    id: 'twins',
    name: 'Twin Suns',
    kind: 'binary',
    position: v(-160, -330, -770),
    color: '#ffc58a',
    mu: 14000,
    fatal: 9,
    reach: 120,
    arrive: 150,
    blurb: 'Binary stars circling each other. Their pull swings you around; their heat burns.',
  },
  {
    id: 'gate',
    name: 'Wormhole',
    kind: 'wormhole',
    position: v(760, 90, 460),
    color: '#c79bff',
    mu: 5000,
    fatal: 9,
    reach: 90,
    arrive: 60,
    blurb: 'Wormhole. Fly into the middle and it drops you back home.',
  },
];

export const deepById = Object.fromEntries(DEEP_BODIES.map((b) => [b.id, b])) as Record<string, DeepBody>;

/** Where a lost ship starts again: just ahead of the launch point, as on the first flight. */
export const RESPAWN = v(0, 6, 46);
/** Where the wormhole lets you out: above the inner system, facing the sun. */
export const WORMHOLE_EXIT = v(0, 14, 78);
/** How far from the sun a ship may roam. */
export const SPACE_BOUNDS = 1350;

/** Live state of the moving parts, written by the scenery each frame and read by the physics. */
export const deepState = {
  /** Pulsar beam axis in world space (both beams lie along ±this). */
  beamAxis: new THREE.Vector3(0, 1, 0),
  /** The two stars of the binary, in world space. */
  stars: [new THREE.Vector3(), new THREE.Vector3()],
  starRadius: [8, 6],
  /** Rotation of the pulsar per second, for the ticking sound. */
  pulsarSpin: 2.2,
};
