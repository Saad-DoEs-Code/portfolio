import { useAppStore } from '@/store/useAppStore';
import { useViewMode } from '@/store/viewMode';

/**
 * Umami events (cookieless; loaded by seo.ts, link clicks are in public/analytics.js).
 * Does nothing when analytics is off or blocked. Never pass anything a visitor typed.
 */
export function track(name: string, data?: Record<string, string | number>) {
  try {
    const { umami } = window as { umami?: { track: (n: string, d?: object) => void } };
    if (umami) umami.track(name, data);
    // Umami loads after the site; hold early events until the page has finished loading.
    else if (document.readyState !== 'complete') window.addEventListener('load', () => track(name, data), { once: true });
  } catch {
    /* analytics must never break the site */
  }
}

/** Reports what visitors do in the 3D site: play, sections opened, games, missions. */
export function watchAnalytics(): () => void {
  const section = (s: ReturnType<typeof useAppStore.getState>) => (s.phase === 'docked' ? s.view ?? s.docked : null);
  const offApp = useAppStore.subscribe((s, prev) => {
    if (s.phase === 'flying' && prev.phase === 'ready') track('play-3d', { device: s.isTouch ? 'touch' : 'desktop' });
    const open = section(s);
    if (open && open !== section(prev)) track('view-section', { section: open, mode: '3d' });
    if (s.activeGame && s.activeGame !== prev.activeGame) track('play-game', { game: s.activeGame });
    if (s.missions !== prev.missions) {
      for (const [id, m] of Object.entries(s.missions)) {
        if (m.clears > (prev.missions[id]?.clears ?? 0)) track('mission-cleared', { mission: id });
      }
    }
  });
  const offMode = useViewMode.subscribe((s, prev) => {
    if (s.quickRead && !prev.quickRead) track('quick-read');
  });
  return () => {
    offApp();
    offMode();
  };
}
