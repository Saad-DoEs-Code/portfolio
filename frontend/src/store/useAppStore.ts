import { useMemo } from 'react';
import { create } from 'zustand';
import type { SectionId, World } from '@/data/portfolio';
import { useContent } from './useContent';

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
  setQuality: (q: Quality) => void;
  addScore: (n: number) => void;
  foundArtifact: () => void;
  addFragment: () => void;
  catchComet: () => void;
  setShowHelp: (v: boolean) => void;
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

export const useAppStore = create<AppState>((set) => ({
  phase: 'loading',
  target: null,
  docked: null,
  view: null,
  hovered: null,
  muted: true,
  quality: autoQuality(),
  isTouch: isTouchDevice,
  score: saved.score ?? 0,
  artifactFound: saved.artifactFound ?? false,
  fragments: saved.fragments ?? 0,
  unlocked: saved.unlocked ?? false,
  cometCaught: saved.cometCaught ?? false,
  showHelp: false,
  activeGame: null,
  activeEmbed: null,
  toast: null,

  setPhase: (phase) => set({ phase }),
  setTarget: (target) => set({ target, docked: null, view: null, phase: 'flying', activeGame: null }),
  dock: (id) => set({ docked: id, view: id, target: null, phase: 'orbiting' }),
  undock: () => set({ docked: null, view: null, phase: 'flying', activeGame: null, activeEmbed: null }),
  setView: (view) => set({ view }),
  setHovered: (hovered) => set({ hovered }),
  toggleMuted: () => set((s) => ({ muted: !s.muted })),
  setMuted: (muted) => set({ muted }),
  setQuality: (quality) => set({ quality }),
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
  setShowHelp: (showHelp) => set({ showHelp }),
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
    s.score !== prev.score
  ) {
    saveProgress({ fragments: s.fragments, unlocked: s.unlocked, artifactFound: s.artifactFound, cometCaught: s.cometCaught, score: s.score });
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
