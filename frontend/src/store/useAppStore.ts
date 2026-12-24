import { useMemo } from 'react';
import { create } from 'zustand';
import type { SectionId, World } from '@/data/portfolio';
import type { Difficulty } from '@/data/missions';
import { MAX_LEVEL, UPGRADES, type UpgradeId, type UpgradeLevels } from '@/data/upgrades';
import { useContent } from './useContent';

export interface MissionResult {
  best: number;
  stars: number;
  clears: number;
}

/** orbiting: captured by a world and circling it; docked: the datapad is open. */
export type Phase = 'loading' | 'ready' | 'flying' | 'orbiting' | 'docked';
export type Quality = 'low' | 'high';

interface AppState {
  phase: Phase;
  target: SectionId | null;
  docked: SectionId | null;
  /** Section shown in the datapad; defaults to the docked world, tabs can switch it without undocking. */
  view: SectionId | null;
  hovered: SectionId | null;
  muted: boolean;
  quality: Quality;
  /** True once the visitor chose a quality themselves; auto-detection then leaves it alone. */
  qualityPicked: boolean;
  isTouch: boolean;
  score: number;
  artifactFound: boolean;
  /** Ore fragments collected from asteroids. */
  fragments: number;
  /** The hidden world is revealed. */
  unlocked: boolean;
  /** Flew close enough to the comet. */
  cometCaught: boolean;
  showHelp: boolean;
  /** Worlds the visitor has docked at (Ship's Log survey). */
  visited: string[];
  /** Best ring-trial time in seconds, or null before the first finish. */
  trialBest: number | null;
  photoTaken: boolean;
  /** Best result per Bastion mission. */
  missions: Record<string, MissionResult>;
  difficulty: Difficulty;
  /** Earned in Bastion missions, spent on upgrades. */
  credits: number;
  upgrades: UpgradeLevels;
  /** Last name used on the leaderboard. */
  pilotName: string;
  /** Ship colour scheme id (see PAINTS). */
  paint: string;
  showLog: boolean;
  /** Photo mode: HUD hidden, ship frozen, camera orbits the ship. */
  photoMode: boolean;
  activeGame: string | null;
  /** An embedded demo app (Gradio, Streamlit, HF Space) shown full screen. */
  activeEmbed: { title: string; url: string } | null;
  /** Transient one-line message for the HUD; set with a timestamp so repeats re-trigger. */
  toast: { text: string; at: number } | null;

  setPhase: (p: Phase) => void;
  setTarget: (id: SectionId | null) => void;
  dock: (id: SectionId) => void;
  undock: () => void;
  setView: (id: SectionId) => void;
  setHovered: (id: SectionId | null) => void;
  toggleMuted: () => void;
  setMuted: (m: boolean) => void;
  setQuality: (q: Quality, picked?: boolean) => void;
  addScore: (n: number) => void;
  foundArtifact: () => void;
  addFragment: () => void;
  catchComet: () => void;
  setShowHelp: (v: boolean) => void;
  setShowLog: (v: boolean) => void;
  setPhotoMode: (v: boolean) => void;
  recordTrial: (seconds: number) => boolean;
  markPhotoTaken: () => void;
  /** Store a finished run; returns true if it beat the previous best score. */
  recordMission: (id: string, score: number, stars: number) => boolean;
  setPaint: (id: string) => void;
  setDifficulty: (d: Difficulty) => void;
  addCredits: (n: number) => void;
  /** Buys the next level; false if maxed or too expensive. */
  buyUpgrade: (id: UpgradeId) => boolean;
  setPilotName: (name: string) => void;
  setActiveGame: (id: string | null) => void;
  setActiveEmbed: (e: { title: string; url: string } | null) => void;
  notify: (text: string) => void;
}

const isTouchDevice =
  typeof window !== 'undefined' &&
  // The primary pointer decides: a touchscreen laptop driven by its trackpad keeps the desktop HUD.
  !!window.matchMedia?.('(pointer: coarse)').matches;

const autoQuality = (): Quality => {
  if (typeof navigator === 'undefined') return 'high';
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  if (isTouchDevice || cores <= 4 || mem <= 4) return 'low';
  return 'high';
};

/* ---------- Progress persistence (fragments, unlock, golden core) ---------- */
const SAVE_KEY = 'orbital-portfolio-progress-v1';
interface Saved {
  fragments: number;
  unlocked: boolean;
  artifactFound: boolean;
  cometCaught: boolean;
  score: number;
  visited: string[];
  trialBest: number | null;
  photoTaken: boolean;
  paint: string;
  missions: Record<string, MissionResult>;
  difficulty: Difficulty;
  credits: number;
  upgrades: UpgradeLevels;
  pilotName: string;
}
function loadProgress(): Partial<Saved> {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? (JSON.parse(raw) as Partial<Saved>) : {};
  } catch {
    return {};
  }
}
function saveProgress(s: Saved) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(s));
  } catch {
    /* private mode or blocked storage: progress just does not persist */
  }
}
const saved = loadProgress();

export const useAppStore = create<AppState>((set, get) => ({
  phase: 'loading',
  target: null,
  docked: null,
  view: null,
  hovered: null,
  muted: true,
  quality: autoQuality(),
  qualityPicked: false,
  isTouch: isTouchDevice,
  score: saved.score ?? 0,
  artifactFound: saved.artifactFound ?? false,
  fragments: saved.fragments ?? 0,
  unlocked: saved.unlocked ?? false,
  cometCaught: saved.cometCaught ?? false,
  showHelp: false,
  visited: Array.isArray(saved.visited) ? saved.visited : [],
  trialBest: typeof saved.trialBest === 'number' ? saved.trialBest : null,
  photoTaken: saved.photoTaken ?? false,
  missions: saved.missions && typeof saved.missions === 'object' ? saved.missions : {},
  difficulty: saved.difficulty === 'easy' || saved.difficulty === 'hard' ? saved.difficulty : 'normal',
  credits: typeof saved.credits === 'number' && saved.credits >= 0 ? Math.floor(saved.credits) : 0,
  upgrades: Object.fromEntries(
    UPGRADES.map((u) => {
      const lvl = Number(saved.upgrades?.[u.id]) || 0;
      return [u.id, Math.max(0, Math.min(MAX_LEVEL, Math.floor(lvl)))];
    }),
  ) as UpgradeLevels,
  pilotName: typeof saved.pilotName === 'string' ? saved.pilotName.slice(0, 16) : '',
  paint: saved.paint ?? 'standard',
  showLog: false,
  photoMode: false,
  activeGame: null,
  activeEmbed: null,
  toast: null,

  // Arriving at a world opens its datapad; the log steps aside for it.
  setPhase: (phase) => set(phase === 'docked' ? { phase, showLog: false } : { phase }),
  setTarget: (target) => set({ target, docked: null, view: null, phase: 'flying', activeGame: null }),
  dock: (id) =>
    set((s) => ({ docked: id, view: id, target: null, phase: 'orbiting', visited: s.visited.includes(id) ? s.visited : [...s.visited, id] })),
  undock: () => set({ docked: null, view: null, phase: 'flying', activeGame: null, activeEmbed: null }),
  setView: (view) => set({ view }),
  setHovered: (hovered) => set({ hovered }),
  toggleMuted: () => set((s) => ({ muted: !s.muted })),
  setMuted: (muted) => set({ muted }),
  setQuality: (quality, picked = true) => set((s) => ({ quality, qualityPicked: s.qualityPicked || picked })),
  addScore: (n) => set((s) => ({ score: s.score + n })),
  foundArtifact: () => set({ artifactFound: true }),
  addFragment: () =>
    set((s) => {
      const needed = useContent.getState().site.fragmentsToUnlock;
      const fragments = Math.min(needed, s.fragments + 1);
      const unlocked = s.unlocked || fragments >= needed;
      return { fragments, unlocked };
    }),
  catchComet: () => set({ cometCaught: true }),
  setShowHelp: (showHelp) => set(showHelp ? { showHelp, showLog: false } : { showHelp }),
  setShowLog: (showLog) => set(showLog ? { showLog, showHelp: false } : { showLog }),
  setPhotoMode: (photoMode) => set(photoMode ? { photoMode, showHelp: false, showLog: false } : { photoMode }),
  recordTrial: (seconds) => {
    const best = get().trialBest;
    const isBest = best === null || seconds < best;
    if (isBest) set({ trialBest: seconds });
    return isBest;
  },
  markPhotoTaken: () => set({ photoTaken: true }),
  recordMission: (id, score, stars) => {
    const prev = get().missions[id];
    const isBest = !prev || score > prev.best;
    set({
      missions: {
        ...get().missions,
        [id]: {
          best: Math.max(prev?.best ?? 0, score),
          stars: Math.max(prev?.stars ?? 0, stars),
          clears: (prev?.clears ?? 0) + (stars > 0 ? 1 : 0),
        },
      },
    });
    return isBest;
  },
  setPaint: (paint) => set({ paint }),
  setDifficulty: (difficulty) => set({ difficulty }),
  addCredits: (n) => set({ credits: get().credits + Math.max(0, Math.round(n)) }),
  buyUpgrade: (id) => {
    const spec = UPGRADES.find((u) => u.id === id);
    const lvl = get().upgrades[id] ?? 0;
    if (!spec || lvl >= MAX_LEVEL) return false;
    const cost = spec.costs[lvl];
    if (get().credits < cost) return false;
    set({ credits: get().credits - cost, upgrades: { ...get().upgrades, [id]: lvl + 1 } });
    return true;
  },
  setPilotName: (pilotName) => set({ pilotName: pilotName.slice(0, 16) }),
  setActiveGame: (activeGame) => set({ activeGame }),
  setActiveEmbed: (activeEmbed) => set({ activeEmbed }),
  notify: (text) => set({ toast: { text, at: Date.now() } }),
}));

useAppStore.subscribe((s, prev) => {
  if (
    s.fragments !== prev.fragments ||
    s.unlocked !== prev.unlocked ||
    s.artifactFound !== prev.artifactFound ||
    s.cometCaught !== prev.cometCaught ||
    s.score !== prev.score ||
    s.visited !== prev.visited ||
    s.trialBest !== prev.trialBest ||
    s.photoTaken !== prev.photoTaken ||
    s.paint !== prev.paint ||
    s.missions !== prev.missions ||
    s.difficulty !== prev.difficulty ||
    s.credits !== prev.credits ||
    s.upgrades !== prev.upgrades ||
    s.pilotName !== prev.pilotName
  ) {
    saveProgress({
      fragments: s.fragments,
      unlocked: s.unlocked,
      artifactFound: s.artifactFound,
      cometCaught: s.cometCaught,
      score: s.score,
      visited: s.visited,
      trialBest: s.trialBest,
      photoTaken: s.photoTaken,
      paint: s.paint,
      missions: s.missions,
      difficulty: s.difficulty,
      credits: s.credits,
      upgrades: s.upgrades,
      pilotName: s.pilotName,
    });
  }
});

/** Worlds the visitor can currently see: hidden ones only once unlocked. */
export function visibleWorlds(unlocked: boolean, all: World[] = useContent.getState().worlds): World[] {
  return all.filter((w) => !w.hidden || unlocked);
}
export const useVisibleWorlds = () => {
  const unlocked = useAppStore((s) => s.unlocked);
  const all = useContent((s) => s.worlds);
  return useMemo(() => visibleWorlds(unlocked, all), [unlocked, all]);
};
