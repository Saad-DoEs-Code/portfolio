import { useAppStore } from '@/store/useAppStore';
import { useContent } from '@/store/useContent';
import { BADGES, PAINTS } from '@/store/progress';
import { formatTime } from '@/scene/TimeTrial';
import { audio } from '@/audio/AudioEngine';
import type { SectionId } from '@/data/portfolio';

/** Progress at a glance: worlds surveyed, badges, the ring trial and ship paints. */
export function ShipLog() {
  const state = useAppStore();
  const worlds = useContent((s) => s.worlds);
  const survey = worlds.filter((w) => !w.hidden);
  const surveyed = survey.filter((w) => state.visited.includes(w.id)).length;
  const earned = BADGES.filter((b) => b.earned(state));

  const fly = (id: SectionId) => {
    audio.playBlip();
    state.setShowLog(false);
    state.setTarget(id);
  };

  return (
    <div className="ship-log" role="dialog" aria-label="Ship's log">
      <div className="log-head">
        <h3>Ship's log</h3>
        <button className="btn small" onClick={() => state.setShowLog(false)} aria-label="Close the log">
          Close
        </button>
      </div>

      <section>
        <h4>
          Worlds surveyed <b>{surveyed}/{survey.length}</b>
        </h4>
        <div className="log-worlds">
          {survey.map((w) => {
            const done = state.visited.includes(w.id);
            return (
              <button
                key={w.id}
                className={done ? 'done' : ''}
                style={{ ['--swatch' as string]: w.colors.atmosphere }}
                onClick={() => fly(w.id)}
                title={done ? `${w.name}: surveyed` : `Fly to ${w.name}`}
              >
                {w.label}
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h4>
          Badges <b>{earned.length}/{BADGES.length}</b>
        </h4>
        <ul className="log-badges">
          {BADGES.map((b) => {
            const got = b.earned(state);
            return (
              <li key={b.id} className={got ? 'got' : ''}>
                <span className="mark" aria-hidden>{got ? '◆' : '◇'}</span>
                <span>
                  <b>{b.name}</b>
                  {!got && <small>{b.hint}</small>}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h4>
          Ring trial <b>{state.trialBest === null ? 'not flown' : `best ${formatTime(state.trialBest)}`}</b>
        </h4>
        <p>Fly through the gold gate just ahead of the launch point, then follow the rings over the sun and back. A ghost of your best lap races you.</p>
      </section>

      <section>
        <h4>Ship paint</h4>
        <div className="log-paints">
          {PAINTS.map((p) => {
            const open = p.unlocked(state);
            const active = state.paint === p.id;
            return (
              <button
                key={p.id}
                className={`${active ? 'active' : ''}`}
                disabled={!open}
                onClick={() => state.setPaint(p.id)}
                title={open ? p.name : p.unlock}
                aria-pressed={active}
              >
                <span className="swatch" style={{ background: `linear-gradient(135deg, ${p.wing} 0 55%, ${p.glow} 55% 100%)` }} />
                <span>
                  <b>{p.name}</b>
                  <small>{open ? (active ? 'fitted' : 'unlocked') : p.unlock}</small>
                </span>
              </button>
            );
          })}
        </div>
      </section>
      <p className="log-foot">Progress is saved in this browser.</p>
    </div>
  );
}

/** The log floats above the HUD and the datapad, on its own layer. */
export function ShipLogLayer() {
  const show = useAppStore((s) => s.showLog && (s.phase === 'flying' || s.phase === 'orbiting' || s.phase === 'docked') && !s.photoMode);
  if (!show) return null;
  return (
    <div className="log-layer">
      <ShipLog />
    </div>
  );
}
