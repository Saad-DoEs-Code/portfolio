/**
 * Screen-space facts the 3D scene needs from the HTML layout, updated outside React state
 * because the camera reads them every frame.
 */
export const layoutState = {
  /** Pixels covered by the datapad: a side panel covers `right`, a bottom sheet covers `bottom`. */
  coverRight: 0,
  coverBottom: 0,
  /** Pixels on the left taken by the destination list (wide HUD only), so framing avoids it too. */
  coverLeft: 0,
};

const reduceQuery = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : undefined;

/** The visitor asked their OS for less motion: no camera shake, gentler effects. */
export const motion = {
  reduced: !!reduceQuery?.matches,
};
reduceQuery?.addEventListener?.('change', (e) => {
  motion.reduced = e.matches;
});
