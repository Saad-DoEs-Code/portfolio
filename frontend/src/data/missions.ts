/** Enemy types and the missions flown from Bastion. Numbers are tuned for the ship in Ship.tsx. */

export type EnemyType = 'swarmer' | 'gunner' | 'shielded' | 'bomber' | 'boss';

export interface EnemySpec {
  name: string;
  hp: number;
  /** Collision radius for lasers and ramming. */
  radius: number;
  speed: number;
  points: number;
  color: string;
}

export const ENEMIES: Record<EnemyType, EnemySpec> = {
  swarmer: { name: 'Swarmer', hp: 1, radius: 1.1, speed: 19, points: 50, color: '#ff4d6d' },
  gunner: { name: 'Gunner', hp: 3, radius: 1.4, speed: 13, points: 100, color: '#ffa53d' },
  shielded: { name: 'Shielded', hp: 4, radius: 1.7, speed: 8, points: 150, color: '#7c8cff' },
  bomber: { name: 'Bomber', hp: 2, radius: 1.4, speed: 10, points: 120, color: '#c86bff' },
  boss: { name: 'The Warden', hp: 110, radius: 4.4, speed: 4, points: 1500, color: '#ff3b3b' },
};

export interface WaveSpec {
  /** Each group spawns `count` enemies of `type`, one every `every` seconds, after `delay`. */
  groups: { type: EnemyType; count: number; delay?: number; every?: number }[];
}

export interface Mission {
  id: string;
  title: string;
  kind: string;
  brief: string;
  objectives: [string, string, string];
  waves: WaveSpec[];
}

export const MISSIONS: Mission[] = [
  {
    id: 'hold-the-line',
    title: 'Hold the Line',
    kind: 'Wave defence · 5 waves · boss',
    brief:
      'Raiders are coming for the relay beacon at the centre of the debris field. Shoot them down before they reach it. Bombers go straight for the beacon, so deal with them first.',
    objectives: ['Survive all five waves', 'Keep the beacon above 50%', 'Finish with your hull above 50% too'],
    waves: [
      { groups: [{ type: 'swarmer', count: 6, every: 0.7 }] },
      { groups: [{ type: 'swarmer', count: 7, every: 0.6 }, { type: 'gunner', count: 3, delay: 2.5, every: 1.4 }] },
      {
        groups: [
          { type: 'bomber', count: 3, every: 2 },
          { type: 'swarmer', count: 6, delay: 1.5, every: 0.6 },
          { type: 'gunner', count: 3, delay: 4, every: 1.4 },
        ],
      },
      {
        groups: [
          { type: 'shielded', count: 3, every: 1.6 },
          { type: 'bomber', count: 4, delay: 3, every: 1.6 },
          { type: 'gunner', count: 3, delay: 5, every: 1.2 },
          { type: 'swarmer', count: 6, delay: 7, every: 0.5 },
        ],
      },
      { groups: [{ type: 'boss', count: 1 }, { type: 'swarmer', count: 4, delay: 3, every: 0.8 }] },
    ],
  },
];

export const missionById = (id: string) => MISSIONS.find((m) => m.id === id) ?? MISSIONS[0];

/** Size of the play area around the beacon; the ship is turned back beyond it. */
export const ARENA_RADIUS = 100;
export const BEACON_RADIUS = 3;
export const PLAYER_HULL = 100;
export const PLAYER_SHIELD = 50;
export const BEACON_HP = 100;

export function starsFor(won: boolean, beacon: number, hull: number) {
  if (!won) return 0;
  if (beacon >= 50 && hull >= 50) return 3;
  if (beacon >= 50) return 2;
  return 1;
}
