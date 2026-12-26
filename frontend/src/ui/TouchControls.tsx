import { useEffect, useRef, useState } from 'react';
import { input } from '@/store/shipState';

/** Travel of the knob from the centre, in px. Matches the CSS base size. */
const RADIUS = 46;
/** Ignore tiny thumb movements around the centre. */
const DEAD_ZONE = 0.14;
const HINT_KEY = 'orbital-portfolio-touch-hint-v1';
const GUIDE_KEY = 'orbital-guide-done-v1';

/** Response curve: gentle near the centre for fine control, full power at the edge. */
const curve = (v: number) => {
  const a = Math.abs(v);
  if (a < DEAD_ZONE) return 0;
  const n = (a - DEAD_ZONE) / (1 - DEAD_ZONE);
  return Math.sign(v) * n * n * (3 - 2 * n) * 0.35 + Math.sign(v) * n * 0.65;
};

/**
 * Left-thumb joystick. Up thrusts, down brakes, sideways turns, all the way up boosts.
 * It captures its own finger, so a second finger anywhere on the 3D view looks around.
 */
function Joystick({ onFirstUse }: { onFirstUse: () => void }) {
  const base = useRef<HTMLDivElement>(null);
  const finger = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [boost, setBoost] = useState(false);

  const reset = () => {
    finger.current = null;
    setKnob({ x: 0, y: 0 });
    setBoost(false);
    input.forward = 0;
    input.yaw = 0;
    input.boost = false;
  };
  useEffect(() => reset, []);

  const update = (clientX: number, clientY: number) => {
    const r = base.current!.getBoundingClientRect();
    let dx = clientX - (r.left + r.width / 2);
    let dy = clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > RADIUS) {
      dx *= RADIUS / d;
      dy *= RADIUS / d;
    }
    setKnob({ x: dx, y: dy });
    const forward = curve(-dy / RADIUS);
    input.forward = forward;
    input.yaw = curve(-dx / RADIUS) * 0.85;
    const boosting = forward > 0.85 && Math.abs(dx) < RADIUS * 0.45;
    input.boost = boosting;
    setBoost(boosting);
  };

  return (
    <div
      ref={base}
      className={`joystick ${finger.current !== null ? 'active' : ''} ${boost ? 'boost' : ''}`}
      role="application"
      aria-label="Flight stick: drag up to fly, sideways to turn"
      onPointerDown={(e) => {
        if (finger.current !== null) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        finger.current = e.pointerId;
        onFirstUse();
        update(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (e.pointerId === finger.current) update(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => e.pointerId === finger.current && reset()}
      onPointerCancel={(e) => e.pointerId === finger.current && reset()}
      onLostPointerCapture={(e) => e.pointerId === finger.current && reset()}
    >
      <span className="joystick-ring" />
      <span className="joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}

/** A button that stays "held" while its finger is down, even if the finger slides a little. */
function HoldButton({ className, label, onChange }: { className?: string; label: string; onChange: (down: boolean) => void }) {
  return (
    <button
      className={className}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        onChange(true);
      }}
      onPointerUp={() => onChange(false)}
      onPointerCancel={() => onChange(false)}
      onLostPointerCapture={() => onChange(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label}
    </button>
  );
}

export function TouchControls({ canWarp, showHint = true }: { canWarp: boolean; showHint?: boolean }) {
  const [hint, setHint] = useState(() => {
    try {
      // The guided first flight teaches the stick now, so this older tip only shows once the guide
      // is out of the way and was never dismissed (the guide dismisses it when it finishes).
      return !localStorage.getItem(HINT_KEY) && !!localStorage.getItem(GUIDE_KEY);
    } catch {
      return true;
    }
  });
  const dismissHint = () => {
    if (!hint) return;
    setHint(false);
    try {
      localStorage.setItem(HINT_KEY, '1');
    } catch {
      /* private mode: show the hint again next time */
    }
  };

  // Releasing the page (switching apps, incoming call) must never leave the ship flying or firing.
  useEffect(() => {
    const stop = () => {
      input.fire = false;
      input.warp = false;
    };
    document.addEventListener('visibilitychange', stop);
    return () => document.removeEventListener('visibilitychange', stop);
  }, []);

  return (
    <div className="touch-controls">
      <Joystick onFirstUse={dismissHint} />
      {hint && showHint && (
        <button type="button" className="touch-hint" onClick={dismissHint} aria-label="Dismiss the touch controls tip">
          <b>Stick</b> to fly, <b>second finger</b> anywhere to look, <b>tap a world</b> for autopilot
        </button>
      )}
      <div className="touch-buttons">
        {canWarp && <HoldButton className="warp" label="warp" onChange={(d) => (input.warp = d)} />}
        <HoldButton className="fire" label="fire" onChange={(d) => (input.fire = d)} />
      </div>
    </div>
  );
}
