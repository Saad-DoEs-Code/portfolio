import { useLayoutEffect } from 'react';
import { create } from 'zustand';
import { useAppStore } from './useAppStore';

/**
 * Three independent layout decisions, made from the actual screen rather than a device guess:
 *  - input: touch screens get the joystick and touch-sized controls
 *  - hud:   'wide' is the desktop instrument layout; 'compact' fits phones, tablets and small windows
 *  - panel: 'side' datapad on wide landscape screens, 'sheet' (bottom sheet) everywhere else
 * They are also written to <body data-input data-hud data-panel> for the stylesheet.
 */
export type PanelMode = 'side' | 'sheet';
export type HudMode = 'wide' | 'compact';

interface LayoutMode {
  panel: PanelMode;
  hud: HudMode;
  touch: boolean;
}

function compute(touch: boolean): LayoutMode {
  const w = window.innerWidth;
  const h = window.innerHeight;
  return {
    touch,
    panel: w >= 1000 && w > h * 1.05 ? 'side' : 'sheet',
    hud: !touch && w >= 1000 && h >= 560 ? 'wide' : 'compact',
  };
}

export const useLayoutMode = create<LayoutMode>(() => compute(useAppStore.getState().isTouch));

/** Keep the layout mode and the body attributes current as the window resizes or rotates. */
export function useLayoutModeSync() {
  // Before paint: touch sizes applied afterwards made the menu jump.
  useLayoutEffect(() => {
    const apply = () => {
      const m = compute(useAppStore.getState().isTouch);
      const cur = useLayoutMode.getState();
      if (cur.panel !== m.panel || cur.hud !== m.hud || cur.touch !== m.touch) useLayoutMode.setState(m);
      const b = document.body.dataset;
      b.input = m.touch ? 'touch' : 'mouse';
      b.hud = m.hud;
      b.panel = m.panel;
    };
    apply();
    window.addEventListener('resize', apply);
    window.addEventListener('orientationchange', apply);
    return () => {
      window.removeEventListener('resize', apply);
      window.removeEventListener('orientationchange', apply);
    };
  }, []);
}
