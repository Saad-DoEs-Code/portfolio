import { create } from 'zustand';
import { useAppStore } from './useAppStore';
import { useArena } from './arenaState';

/*
 * Mouse flight: the cursor is a virtual stick. Its offset from the centre of the screen sets the
 * turn rate (a small dead zone in the middle flies straight), the left button fires, the right
 * button boosts. Shots also lean toward the cursor, inside a small cone around the nose.
 * Opt-in (V or the mouse button in the HUD), because it turns clicks on worlds into shots.
 */

const KEY = 'orbital-mouse-flight';
const DEAD_ZONE = 0.06;
/** Cursor distance from the centre, as a share of the shorter screen side, that gives a full turn. */
const FULL_TURN = 0.36;

function load() {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** True on devices with a real mouse or trackpad. Touch screens keep the on-screen stick. */
export const finePointer = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: fine)').matches;

export const useMouseFlight = create<{ enabled: boolean; toggle: () => void; set: (v: boolean) => void }>((set, get) => ({
  enabled: finePointer && load(),
  toggle: () => get().set(!get().enabled),
  set: (enabled) => {
    if (enabled && !finePointer) return;
    try {
      localStorage.setItem(KEY, enabled ? '1' : '0');
    } catch {
      /* not saved */
    }
    if (!enabled) release();
    set({ enabled });
  },
}));

/** Live mouse state, written by pointer events and read every frame. */
export const mouse = {
  /** Cursor in normalised device coordinates (-1..1, y up). */
  ndcX: 0,
  ndcY: 0,
  /** Cursor in CSS pixels, for the reticle. */
  px: 0,
  py: 0,
  /** Over the 3D view (not over a panel or the HUD). */
  inside: false,
  fire: false,
  boost: false,
  /** Where the nose points on screen (CSS pixels), written by the scene. */
  noseX: 0,
  noseY: 0,
  noseOn: false,
  /** Steering this frame, -1..1, after the dead zone and curve. */
  yaw: 0,
  pitch: 0,
};

export function release() {
  mouse.fire = false;
  mouse.boost = false;
  mouse.inside = false;
  mouse.yaw = 0;
  mouse.pitch = 0;
}

/** Whether the mouse flies the ship right now: enabled, flying freely, nothing open on top. */
export function mouseSteering(): boolean {
  if (!useMouseFlight.getState().enabled || !mouse.inside) return false;
  const s = useAppStore.getState();
  if (s.phase !== 'flying' || s.photoMode || s.showLog || s.showHelp || s.activeGame || s.activeEmbed) return false;
  const arena = useArena.getState();
  if (arena.inArena && arena.paused) return false;
  return true;
}

/** Records the cursor and turns its offset into stick values. */
export function moveMouse(clientX: number, clientY: number, width: number, height: number) {
  mouse.px = clientX;
  mouse.py = clientY;
  mouse.ndcX = (clientX / width) * 2 - 1;
  mouse.ndcY = -((clientY / height) * 2 - 1);
  const span = Math.min(width, height) * FULL_TURN;
  const shape = (v: number) => {
    const a = Math.abs(v);
    if (a < DEAD_ZONE) return 0;
    // Gentle near the centre for fine aim, full rate at the edge of the circle.
    const t = Math.min(1, (a - DEAD_ZONE) / (1 - DEAD_ZONE));
    return Math.sign(v) * (0.35 * t + 0.65 * t * t);
  };
  mouse.yaw = -shape((clientX - width / 2) / span);
  mouse.pitch = -shape((clientY - height / 2) / span);
}
