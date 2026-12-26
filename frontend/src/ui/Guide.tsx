import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useContent } from '@/store/useContent';
import { shipState } from '@/store/shipState';
import { useLive } from '@/net/live';

/*
 * The guided first flight. Four short steps that move on when the visitor actually does the thing,
 * not when they read it:
 *   1. on the way to the first world (the launch autopilots there): every planet is a section
 *   2. docked: read here, then undock
 *   3. flying again: take the stick yourself, or pick a world from the list
 *   4. off you go: visit every world, missions and live pilots are out there
 * Shown once per browser, and "Skip" ends it at any point.
 */

const KEY = 'orbital-guide-done-v1';
type Step = 'arrive' | 'docked' | 'fly' | 'explore' | 'done';

function seen() {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
function remember() {
  try {
    localStorage.setItem(KEY, '1');
    localStorage.setItem('orbital-portfolio-touch-hint-v1', '1'); // the guide covered the stick
  } catch {
    /* private mode: the guide shows again next visit */
  }
}

export function Guide() {
  const [step, setStep] = useState<Step>(() => (seen() ? 'done' : 'arrive'));
  const phase = useAppStore((s) => s.phase);
  const target = useAppStore((s) => s.target);
  const docked = useAppStore((s) => s.docked);
  const isTouch = useAppStore((s) => s.isTouch);
  const worlds = useContent((s) => s.worlds);
  const dueling = useLive((s) => !!s.duel);

  // The launch starts the autopilot a moment after takeoff; only a cleared target means they took over.
  const hadTarget = useRef(false);
  if (target) hadTarget.current = true;

  const finish = () => {
    remember();
    setStep('done');
  };

  // Advance on what the visitor does.
  useEffect(() => {
    if (step === 'arrive') {
      if (phase === 'docked') setStep('docked');
      else if (phase === 'flying' && !target && hadTarget.current) setStep('fly'); // took over before arriving
    } else if (step === 'docked') {
      if (phase === 'flying') setStep('fly');
    } else if (step === 'fly') {
      if (target || phase === 'docked' || phase === 'orbiting') setStep('explore');
    }
  }, [step, phase, target]);

  // "Fly" also completes once they have actually flown a little on their own.
  useEffect(() => {
    if (step !== 'fly') return;
    let flown = 0;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      if (shipState.speed > 4 && !useAppStore.getState().target) flown += (now - last) / 1000;
      last = now;
      if (flown > 1.5) setStep('explore');
    }, 200);
    return () => window.clearInterval(id);
  }, [step]);

  // The last tip goes away on its own.
  useEffect(() => {
    if (step !== 'explore') return;
    const id = window.setTimeout(finish, 9000);
    return () => window.clearTimeout(id);
  }, [step]);

  if (step === 'done' || dueling) return null;

  const first = worlds.find((w) => w.id === (target ?? docked));
  const count = worlds.filter((w) => !w.hidden).length;
  let n = 1;
  let text: JSX.Element;
  if (step === 'arrive') {
    text = (
      <>
        Flying you to <b>{first ? `${first.name}, the ${first.label} section` : 'the first world'}</b>. Every planet here is a
        section of this portfolio.
      </>
    );
  } else if (step === 'docked') {
    n = 2;
    text = (
      <>
        Docked. Read this section on the {isTouch ? 'panel' : 'right'}, then {isTouch ? <b>tap Undock</b> : <><b>press Esc</b> or Undock</>} to fly on.
      </>
    );
  } else if (step === 'fly') {
    n = 3;
    text = isTouch ? (
      <>
        Now fly yourself: <b>push the stick up</b> to go, sideways to turn. Or tap a world in the list to fly there.
      </>
    ) : (
      <>
        Now fly yourself: <b>W</b> to thrust, <b>A / D</b> to turn, or <b>V</b> to steer with the mouse. Or click a world in
        the list.
      </>
    );
  } else {
    n = 4;
    text = (
      <>
        You have got it. Visit all {count} worlds (the world list ticks them off). Missions, a ring race and other live
        pilots are out there too. {isTouch ? '' : 'Press H any time for controls.'}
      </>
    );
  }

  return (
    <div className="guide" role="status" aria-live="polite">
      <span className="guide-step">
        {n}/4
      </span>
      <p>{text}</p>
      <button type="button" className="guide-skip" onClick={finish}>
        {step === 'explore' ? 'Got it' : 'Skip guide'}
      </button>
    </div>
  );
}
