import { useEffect } from 'react';
import { input, trialState } from '@/store/shipState';
import { useAppStore } from '@/store/useAppStore';
import { useArena } from '@/store/arenaState';
import { aimedPilot, duel, liveActions, useLive } from '@/net/live';
import { finePointer, useMouseFlight } from '@/store/mouseFlight';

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
      const lv = useLive.getState();
      const launched = s.phase !== 'loading' && s.phase !== 'ready';
      if (lv.invite && (e.code === 'KeyY' || e.code === 'KeyN')) {
        if (e.code === 'KeyY') liveActions.accept();
        else liveActions.decline();
        return;
      }
      if (e.code === 'KeyJ' && lv.lobby && lv.myId && !lv.lobby.entrants.some((p) => p.id === lv.myId)) {
        liveActions.joinRace();
        return;
      }
      if (e.code === 'KeyO' && launched && !arena.inArena && !s.photoMode) {
        lv.setShowPanel(!lv.showPanel);
        if (!lv.showPanel) s.setShowHelp(false);
        return;
      }
      // Quick messages to other pilots.
      if (launched && !arena.inArena && lv.status === 'online' && /^Digit[1-4]$/.test(e.code)) {
        liveActions.emote(Number(e.code.slice(5)) - 1);
        return;
      }
      if (e.code === 'KeyC' && launched && !arena.inArena && !lv.duel && !lv.outgoing) {
        const p = aimedPilot();
        if (p) liveActions.challenge(p.id);
        return;
      }
      // A duel keeps the visitor in open flight: no log, photo mode or undocking shortcuts.
      if (duel.active && (e.code === 'KeyL' || e.code === 'KeyP')) return;
      if (e.code === 'Escape') {
        if (lv.showPanel) lv.setShowPanel(false);
        else if (duel.active) return;
        else if (arena.inArena) arena.leave();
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
      if (e.code === 'KeyV' && finePointer) {
        const mf = useMouseFlight.getState();
        mf.toggle();
        s.notify(mf.enabled ? 'Mouse flight off' : 'Mouse flight on: steer with the cursor, click to fire, right-click to boost');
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
