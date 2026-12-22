import { useAppStore } from './useAppStore';
import { useContent } from './useContent';
import { resultKey, type Difficulty } from '@/data/missions';

type AppSnapshot = ReturnType<typeof useAppStore.getState>;

/** Worlds that count toward the survey: every world on the map except the hidden one. */
export function surveyWorlds() {
  return useContent.getState().worlds.filter((w) => !w.hidden);
}

export function surveyDone(s: AppSnapshot) {
  return surveyWorlds().every((w) => s.visited.includes(w.id));
}

/** Best stars on a mission across the given difficulties. */
export function missionStars(s: AppSnapshot, missionId: string, levels: Difficulty[] = ['easy', 'normal', 'hard']) {
  return Math.max(0, ...levels.map((d) => s.missions[resultKey(missionId, d)]?.stars ?? 0));
}

export interface Badge {
  id: string;
  name: string;
  /** How to earn it, shown while it is locked. */
  hint: string;
  earned: (s: AppSnapshot) => boolean;
}

export const BADGES: Badge[] = [
  { id: 'surveyor', name: 'Surveyor', hint: 'Dock at every world on the map.', earned: surveyDone },
  {
    id: 'prospector',
    name: 'Prospector',
    hint: 'Shoot amber-veined asteroids and collect all the ore.',
    earned: (s) => s.fragments >= useContent.getState().site.fragmentsToUnlock,
  },
  { id: 'vault', name: 'Vault finder', hint: 'Find the hidden world and dock there.', earned: (s) => s.visited.includes('vault') },
  { id: 'core', name: 'Golden core', hint: 'Something golden hides in the inner belt.', earned: (s) => s.artifactFound },
  { id: 'comet', name: 'Comet chaser', hint: 'Fly close to the comet when it swings by.', earned: (s) => s.cometCaught },
  { id: 'runner', name: 'Ring runner', hint: 'Finish the ring trial. The gold gate is just ahead of the launch point.', earned: (s) => s.trialBest !== null },
  {
    id: 'defender',
    name: 'Defender',
    hint: 'Dock at Bastion and clear the Hold the Line mission.',
    earned: (s) => missionStars(s, 'hold-the-line') > 0,
  },
  { id: 'photographer', name: 'Photographer', hint: 'Save a picture in photo mode.', earned: (s) => s.photoTaken },
];

export const earnedBadges = (s: AppSnapshot) => BADGES.filter((b) => b.earned(s)).map((b) => b.id);

export interface Paint {
  id: string;
  name: string;
  hull: string;
  wing: string;
  glow: string;
  /** Requirement shown while locked. */
  unlock: string;
  unlocked: (s: AppSnapshot) => boolean;
}

export const PAINTS: Paint[] = [
  { id: 'standard', name: 'Standard', hull: '#8e86c7', wing: '#6f5fd6', glow: '#4ff2ff', unlock: '', unlocked: () => true },
  { id: 'aurora', name: 'Aurora', hull: '#5fbfa8', wing: '#1f9c83', glow: '#7dffb2', unlock: 'Earn Surveyor', unlocked: surveyDone },
  { id: 'ember', name: 'Ember', hull: '#b9785f', wing: '#c2452d', glow: '#ffb347', unlock: 'Earn Ring runner', unlocked: (s) => s.trialBest !== null },
  {
    id: 'crimson',
    name: 'Crimson',
    hull: '#a8747c',
    wing: '#8f1f33',
    glow: '#ff5d6d',
    unlock: '3 stars on Hold the Line (Normal or Hard)',
    unlocked: (s) => missionStars(s, 'hold-the-line', ['normal', 'hard']) >= 3,
  },
  { id: 'gold', name: 'Gold', hull: '#d8c38a', wing: '#c99a2e', glow: '#ffe08a', unlock: 'Earn every badge', unlocked: (s) => earnedBadges(s).length === BADGES.length },
];

export const paintById = (id: string) => PAINTS.find((p) => p.id === id) ?? PAINTS[0];

/** Announce each newly earned badge, a beat after whatever toast earned it. */
let known: Set<string> | null = null;
export function watchBadges() {
  known = new Set(earnedBadges(useAppStore.getState()));
  return useAppStore.subscribe((s) => {
    if (!known) return;
    const now = earnedBadges(s);
    const fresh = now.filter((id) => !known!.has(id));
    if (!fresh.length) return;
    fresh.forEach((id) => known!.add(id));
    fresh.forEach((id, i) => {
      const b = BADGES.find((x) => x.id === id)!;
      setTimeout(() => useAppStore.getState().notify(`Badge earned · ${b.name}`), 1800 + i * 2200);
    });
  });
}
