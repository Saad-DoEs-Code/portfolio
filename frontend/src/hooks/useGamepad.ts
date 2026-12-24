import { useEffect } from 'react';
import { input } from '@/store/shipState';
import { useArena } from '@/store/arenaState';
import { recompute } from './useKeyboard';

const DEAD = 0.18;
const axis = (v: number) => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));

/**
 * Standard-mapping gamepads (Xbox, PlayStation, most others):
 * left stick fly, right stick look, RT or A fire, LT or LB boost, d-pad up/down climb, Start pause.
 * The pad only writes input while it is in use, so the keyboard keeps working alongside it.
 */
export function useGamepad() {
  useEffect(() => {
    if (!('getGamepads' in navigator)) return;
    let raf = 0;
    let active = false;
    let startWas = false;
    let last = performance.now();
    const poll = (now: number) => {
      raf = requestAnimationFrame(poll);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const pad = [...navigator.getGamepads()].find((p) => p && p.connected && p.mapping === 'standard');
      if (!pad) {
        if (active) recompute();
        active = false;
        return;
      }
      const b = (i: number) => pad.buttons[i]?.value ?? 0;
      const lx = axis(pad.axes[0] ?? 0);
      const ly = axis(pad.axes[1] ?? 0);
      const rx = axis(pad.axes[2] ?? 0);
      const ry = axis(pad.axes[3] ?? 0);
      const fire = b(7) > 0.3 || b(0) > 0.5;
      const boost = b(6) > 0.3 || b(4) > 0.5;
      const climb = b(12) - b(13);
      const start = b(9) > 0.5;
      if (start && !startWas) {
        const arena = useArena.getState();
        if (arena.inArena) arena.setPaused(!arena.paused);
      }
      startWas = start;
      const used = lx || ly || rx || ry || fire || boost || climb;
      if (!used) {
        if (active) recompute();
        active = false;
        return;
      }
      active = true;
      input.forward = -ly;
      input.yaw = -lx;
      input.pitch = climb;
      input.fire = fire;
      input.boost = boost;
      // Same units as a mouse drag, scaled by frame time so look speed is frame-rate independent.
      input.lookDX += rx * 2.4 * dt;
      input.lookDY += ry * 2.4 * dt;
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  }, []);
}
