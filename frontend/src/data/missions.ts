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
  /** 'defend' protects the beacon through fixed waves; 'survival' runs generated waves until the ship is lost. */
  mode: 'defend' | 'survival';
  brief: string;
  objectives: [string, string, string];
  /** Fixed waves for 'defend' missions. Survival waves come from survivalWave(). */
  waves: WaveSpec[];
  /** Enemies the briefing lists. */
  enemies: EnemyType[];
}

export const MISSIONS: Mission[] = [
  {
    id: 'hold-the-line',
    title: 'Hold the Line',
    kind: 'Wave defence · 5 waves · boss',
    mode: 'defend',
    enemies: ['swarmer', 'gunner', 'shielded', 'bomber', 'boss'],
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
  {
    id: 'survival',
    title: 'Endless Survival',
    kind: 'Score attack · endless waves · leaderboard',
    mode: 'survival',
    enemies: ['swarmer', 'gunner', 'bomber', 'shielded', 'boss'],
    brief:
      'No beacon this time, just you. Waves keep coming and keep growing, with the Warden back every fifth wave. Bombers dive at your ship. Each cleared wave patches 20 hull.',
    objectives: ['Clear 5 waves', 'Clear 10 waves', 'Clear 15 waves'],
    waves: [],
  },
];

/** Survival wave n (1-based): more and tougher enemies as n grows, a boss every fifth wave. */
export function survivalWave(n: number): WaveSpec {
  const groups: WaveSpec['groups'] = [];
  const pace = Math.max(0.3, 0.75 - n * 0.03);
  if (n % 5 === 0) {
    groups.push({ type: 'boss', count: 1 });
    groups.push({ type: 'swarmer', count: 3 + n / 5, delay: 3, every: 0.8 });
    if (n >= 10) groups.push({ type: 'gunner', count: Math.floor(n / 5), delay: 8, every: 1.5 });
    return { groups };
  }
  groups.push({ type: 'swarmer', count: Math.min(16, 4 + n * 1.5), every: pace });
  if (n >= 2) groups.push({ type: 'gunner', count: Math.min(9, Math.floor(n * 0.8)), delay: 2.5, every: pace * 2 });
  if (n >= 3) groups.push({ type: 'bomber', count: Math.min(8, Math.floor((n - 1) * 0.6)), delay: 4, every: pace * 2.2 });
  if (n >= 4) groups.push({ type: 'shielded', count: Math.min(6, Math.floor((n - 2) * 0.5)), delay: 6, every: pace * 2.5 });
  return { groups };
}

/** Boss health in survival grows each time it returns. */
export const survivalBossScale = (n: number) => 0.7 + 0.25 * (n / 5 - 1);

export const missionById = (id: string) => MISSIONS.find((m) => m.id === id) ?? MISSIONS[0];

/** Size of the play area around the beacon; the ship is turned back beyond it. */
export const ARENA_RADIUS = 100;
export const BEACON_RADIUS = 3;
export const PLAYER_HULL = 100;
export const PLAYER_SHIELD = 50;
export const BEACON_HP = 100;

export type Difficulty = 'easy' | 'normal' | 'hard';

export interface DifficultySpec {
  label: string;
  blurb: string;
  /** Damage taken by the ship and the beacon. */
  damage: number;
  /** Multiplies enemy weapon cooldowns: higher means slower fire. */
  fireDelay: number;
  /** Share of each wave's enemies that actually spawn. */
  count: number;
  /** Enemy movement speed. */
  speed: number;
  bossHp: number;
  /** Seconds without a hit before the shield recharges, and recharge per second. */
  regenDelay: number;
  regenRate: number;
  /** Aim-assist half-angle, radians. */
  assist: number;
  /** Score multiplier, so harder runs rank higher. */
  score: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultySpec> = {
  easy: {
    label: 'Easy',
    blurb: 'Fewer, slower enemies that hit softly. Strong aim assist.',
    damage: 0.45, fireDelay: 1.6, count: 0.65, speed: 0.8, bossHp: 60, regenDelay: 1.5, regenRate: 24, assist: 0.17, score: 0.5,
  },
  normal: {
    label: 'Normal',
    blurb: 'A fair fight for most pilots.',
    damage: 0.7, fireDelay: 1.25, count: 0.85, speed: 0.92, bossHp: 85, regenDelay: 2, regenRate: 18, assist: 0.14, score: 1,
  },
  hard: {
    label: 'Hard',
    blurb: 'Full waves, full damage, little help.',
    damage: 1, fireDelay: 1, count: 1, speed: 1, bossHp: 110, regenDelay: 2.5, regenRate: 14, assist: 0.11, score: 1.5,
  },
};
export const DIFFICULTY_ORDER: Difficulty[] = ['easy', 'normal', 'hard'];
/** Where a mission's best result is saved: one record per difficulty. */
export const resultKey = (missionId: string, d: Difficulty) => `${missionId}:${d}`;

/** Survival stars come from waves cleared: 5, 10 and 15. */
export const survivalStars = (cleared: number) => (cleared >= 15 ? 3 : cleared >= 10 ? 2 : cleared >= 5 ? 1 : 0);

export function starsFor(won: boolean, beacon: number, hull: number) {
  if (!won) return 0;
  if (beacon >= 50 && hull >= 50) return 3;
  if (beacon >= 50) return 2;
  return 1;
}
