/** Hangar upgrades bought with credits earned in Bastion missions. Each has three levels. */

export type UpgradeId = 'hull' | 'shield' | 'cannons' | 'lasers';

export interface UpgradeSpec {
  id: UpgradeId;
  name: string;
  /** What one level does, in plain words. */
  effect: string;
  /** Cost of levels 1, 2 and 3. */
  costs: [number, number, number];
}

export const UPGRADES: UpgradeSpec[] = [
  { id: 'hull', name: 'Hull plating', effect: '+20 hull', costs: [250, 600, 1200] },
  { id: 'shield', name: 'Shield capacitor', effect: '+15 shield, recharges 20% faster', costs: [250, 600, 1200] },
  { id: 'cannons', name: 'Rapid cannons', effect: 'Fire 18% faster', costs: [300, 700, 1400] },
  { id: 'lasers', name: 'Focused lasers', effect: '+35% damage per shot', costs: [300, 700, 1400] },
];
export const MAX_LEVEL = 3;

export type UpgradeLevels = Record<UpgradeId, number>;
export const NO_UPGRADES: UpgradeLevels = { hull: 0, shield: 0, cannons: 0, lasers: 0 };

/** Most credits one run can pay, so a single long Survival run can't buy the whole hangar. */
export const MAX_CREDITS_PER_RUN = 1500;
/** Credits paid for a finished run. Score already includes the difficulty multiplier. */
export const creditsFor = (score: number) => Math.max(0, Math.min(MAX_CREDITS_PER_RUN, Math.round(score / 10)));

/** The ship's combat numbers with upgrades applied. */
export function shipStats(u: UpgradeLevels) {
  return {
    maxHull: 100 + 20 * u.hull,
    maxShield: 50 + 15 * u.shield,
    regen: 1 + 0.2 * u.shield,
    fireInterval: 0.15 / (1 + 0.18 * u.cannons),
    laserDamage: 1 + 0.35 * u.lasers,
  };
}
