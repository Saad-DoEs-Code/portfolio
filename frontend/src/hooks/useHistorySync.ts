import { useEffect } from 'react';
import type { SectionId } from '@/data/portfolio';
import { useAppStore } from '@/store/useAppStore';
import { useContent } from '@/store/useContent';

/** The section named in the address (e.g. saadurrehman.tech/#projects), if it is one the visitor can reach. */
export function sectionFromHash(): SectionId | null {
  const id = decodeURIComponent(window.location.hash.replace(/^#\/?/, '')).toLowerCase();
  if (!id) return null;
  const s = useAppStore.getState();
  const w = useContent.getState().worlds.find((x) => x.id === id);
  if (!w || (w.hidden && !s.unlocked)) return null;
  return w.id;
}

/** Where the first flight goes: a linked section, or the home world. */
export const initialSection = (): SectionId => sectionFromHash() ?? 'about';

/**
 * Makes the browser's Back button and the address bar behave like a website:
 *  - opening a section adds one history entry, and the address shows that section (#projects);
 *  - Back closes an open game first, then the section, instead of leaving the site;
 *  - switching tabs inside the datapad updates the address without adding entries.
 */
export function useHistorySync() {
  useEffect(() => {
    const base = () => window.location.pathname + window.location.search;
    let pushed = false;

    const unsub = useAppStore.subscribe((s, prev) => {
      const open = s.phase === 'docked' && !!s.docked;
      const wasOpen = prev.phase === 'docked' && !!prev.docked;
      const section = s.view ?? s.docked;
      if (open && !wasOpen) {
        window.history.pushState({ orbital: 'dock' }, '', `${base()}#${section}`);
        pushed = true;
      } else if (open && section !== (prev.view ?? prev.docked)) {
        window.history.replaceState(window.history.state, '', `${base()}#${section}`);
      } else if (!open && wasOpen) {
        if (pushed && window.history.state?.orbital === 'dock') {
          pushed = false;
          window.history.back(); // undocked from the UI: drop the entry we added
        } else {
          window.history.replaceState(window.history.state, '', base());
        }
      }
    });

    const onPop = () => {
      const s = useAppStore.getState();
      if (s.activeGame || s.activeEmbed) {
        // Back closes the game/demo window and keeps the section open.
        s.setActiveGame(null);
        s.setActiveEmbed(null);
        window.history.pushState({ orbital: 'dock' }, '', `${base()}#${s.view ?? s.docked}`);
        pushed = true;
        return;
      }
      pushed = false;
      if (s.phase === 'docked' || s.phase === 'orbiting') s.undock();
      if (window.location.hash) window.history.replaceState(window.history.state, '', base());
    };
    window.addEventListener('popstate', onPop);
    return () => {
      unsub();
      window.removeEventListener('popstate', onPop);
    };
  }, []);
}
