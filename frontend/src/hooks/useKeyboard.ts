import { useEffect } from 'react';
import { input, trialState } from '@/store/shipState';
import { useAppStore } from '@/store/useAppStore';
import { useArena } from '@/store/arenaState';

const held = new Set<string>();

/** Rebuilds the flight input from the keys held right now. Also used when a gamepad goes idle. */
export function recompute() {
  input.forward = (held.has('KeyW') ? 1 : 0) - (held.has('KeyS') ? 1 : 0);
  input.yaw = (held.has('KeyA') || held.has('ArrowLeft') ? 1 : 0) - (held.has('KeyD') || held.has('ArrowRight') ? 1 : 0);
  input.pitch = (held.has('ArrowUp') || held.has('KeyR') ? 1 : 0) - (held.has('ArrowDown') || held.has('KeyF') ? 1 : 0);
  input.boost = held.has('ShiftLeft') || held.has('ShiftRight');
  input.fire = held.has('Space');
}

function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

export function useKeyboard() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      const s = useAppStore.getState();
      const arena = useArena.getState();
      if (arena.inArena && e.code === 'KeyP') {
        arena.setPaused(!arena.paused);
        return;
      }
      if (arena.inArena && e.code === 'KeyL') return;
      if (e.code === 'Escape') {
        if (arena.inArena) arena.leave();
        else if (s.photoMode) s.setPhotoMode(false);
        else if (s.showLog) s.setShowLog(false);
        else if (s.activeGame) s.setActiveGame(null);
        else if (s.activeEmbed) s.setActiveEmbed(null);
        else if (s.showHelp) s.setShowHelp(false);
        else if (s.phase === 'docked' || s.phase === 'orbiting') s.undock();
        else if (s.target) s.setTarget(null);
        else if (trialState.running) {
          trialState.running = false;
          trialState.next = 0;
          s.notify('Ring trial cancelled');
        }
        return;
      }
      if (e.code === 'KeyH') {
        s.setShowHelp(!s.showHelp);
        return;
      }
      if (e.code === 'KeyL' && s.phase !== 'loading' && s.phase !== 'ready' && !s.photoMode) {
        s.setShowLog(!s.showLog);
        return;
      }
      if (e.code === 'KeyP') {
        if (s.photoMode) s.setPhotoMode(false);
        else if (s.phase === 'flying' && !trialState.running && !s.activeGame && !s.activeEmbed) s.setPhotoMode(true);
        return;
      }
      if (e.code === 'KeyM') {
        s.toggleMuted();
        return;
      }
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      held.add(e.code);
      recompute();
    };
    const up = (e: KeyboardEvent) => {
      held.delete(e.code);
      recompute();
    };
    const blur = () => {
      held.clear();
      recompute();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);
}
