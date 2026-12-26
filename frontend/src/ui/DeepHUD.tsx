import { useEffect, useRef } from 'react';
import { hazard } from '@/scene/deepPhysics';
import { motion } from '@/store/layoutState';

/*
 * What the far bodies do to the screen, and a readout of the danger:
 *  - black hole: the edges darken as tides grow; falling in fades to black
 *  - pulsar: a flash each time a beam sweeps you, and a radiation dose meter
 *  - twin suns: an orange glow and a hull temperature meter
 *  - wormhole: a violet rim, and a flash when it throws you home
 * Driven by requestAnimationFrame from the mutable `hazard` state, so React never re-renders per frame.
 */

const KIND: Record<string, string> = {
  blackhole: 'black hole',
  pulsar: 'pulsar',
  binary: 'binary stars',
  wormhole: 'wormhole',
};

const DEATH_TEXT: Record<string, string> = {
  blackhole: 'Lost beyond the event horizon',
  pulsar: 'Hull fried by radiation',
  binary: 'Burned up',
};

export function DeepHUD() {
  const veil = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLElement>(null);
  const note = useRef<HTMLSpanElement>(null);
  const meter = useRef<HTMLElement>(null);
  const meterWrap = useRef<HTMLSpanElement>(null);
  const death = useRef<HTMLDivElement>(null);
  const deathTitle = useRef<HTMLElement>(null);
  const deathCause = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let raf = 0;
    let dyingSince = 0;
    let lastDeath: object | null = null;
    let wormSeen = hazard.wormAt;
    let wormSince = -10;
    let lastText = 0;
    const loop = () => {
      const t = performance.now() / 1000;
      const v = veil.current;
      if (v) {
        const reduced = motion.reduced;
        if (hazard.wormAt !== wormSeen) {
          wormSeen = hazard.wormAt;
          wormSince = t;
        }
        const wormFlash = Math.max(0, 1 - (t - wormSince) / 1.4);
        v.style.setProperty('--tidal', hazard.tidal.toFixed(3));
        v.style.setProperty('--rad', Math.min(1, hazard.radiation).toFixed(3));
        v.style.setProperty('--beam', (reduced ? hazard.beamFlash * 0.3 : hazard.beamFlash).toFixed(3));
        v.style.setProperty('--heat', Math.min(1, hazard.heat).toFixed(3));
        v.style.setProperty('--worm', Math.max(hazard.worm * 0.6, wormFlash).toFixed(3));
        v.style.setProperty('--flicker', reduced ? '0.5' : (0.5 + 0.5 * Math.sin(t * 47) * Math.sin(t * 13)).toFixed(3));
      }

      // The end of a visit: a short card while the ship's last moments play.
      const d = death.current;
      if (d) {
        if (hazard.dying && hazard.dying !== lastDeath) {
          lastDeath = hazard.dying;
          dyingSince = t;
          if (deathTitle.current) deathTitle.current.textContent = DEATH_TEXT[hazard.dying.kind] ?? 'Ship lost';
          if (deathCause.current) deathCause.current.textContent = `${hazard.dying.cause}. Starting again from home…`;
          d.dataset.kind = hazard.dying.kind;
        }
        if (hazard.dying) {
          const age = t - dyingSince;
          d.style.display = '';
          d.style.setProperty('--fade', Math.min(1, age / (hazard.dying.kind === 'blackhole' ? 3 : 0.5)).toFixed(3));
        } else if (lastDeath) {
          lastDeath = null;
          d.style.display = 'none';
        }
      }

      // Readout, ten times a second.
      if (t - lastText > 0.1 && strip.current) {
        lastText = t;
        const b = hazard.body;
        const show = !!b && hazard.dist < b.reach && !hazard.dying;
        strip.current.style.display = show ? '' : 'none';
        if (show && b) {
          strip.current.dataset.kind = b.kind;
          if (title.current) title.current.textContent = `${b.name} · ${KIND[b.kind]} · ${Math.round(hazard.dist)} km`;
          let text = '';
          let level = -1;
          if (b.kind === 'blackhole') {
            text = hazard.trapped ? 'Past the point of no return. Even full boost cannot climb out.' : hazard.tidal > 0.35 ? 'Gravity is climbing fast. Turn away and boost.' : b.blurb;
            level = hazard.tidal;
          } else if (b.kind === 'pulsar') {
            text = hazard.dose > 0.6 ? 'Radiation critical. Get out of the beams.' : hazard.dose > 0.15 ? 'Radiation rising. Keep clear of the sweeping beams.' : b.blurb;
            level = hazard.dose;
          } else if (b.kind === 'binary') {
            text = hazard.temp > 0.6 ? 'Hull overheating. Pull away.' : hazard.temp > 0.15 ? 'Hull heating up. Do not fly too close.' : b.blurb;
            level = hazard.temp;
          } else {
            text = 'Fly into the bright centre to be thrown home.';
          }
          if (note.current) note.current.textContent = text;
          if (meterWrap.current) meterWrap.current.style.display = level >= 0 ? '' : 'none';
          if (meter.current && level >= 0) meter.current.style.width = `${Math.round(Math.min(1, level) * 100)}%`;
          strip.current.dataset.danger = level > 0.6 || hazard.trapped ? '1' : '0';
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <>
      <div className="deep-veil" ref={veil} aria-hidden="true" />
      <div className="deep-strip" ref={strip} role="status" style={{ display: 'none' }}>
        <b ref={title} />
        <span ref={note} />
        <span className="deep-meter" ref={meterWrap}>
          <i ref={meter} />
        </span>
      </div>
      <div className="deep-death" ref={death} role="alert" style={{ display: 'none' }}>
        <b ref={deathTitle} />
        <span ref={deathCause} />
      </div>
    </>
  );
}
