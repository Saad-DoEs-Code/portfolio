import { MISSIONS, ENEMIES, DIFFICULTIES, DIFFICULTY_ORDER, resultKey } from '@/data/missions';
import { useAppStore } from '@/store/useAppStore';
import { useArena } from '@/store/arenaState';
import { formatTime } from '@/scene/TimeTrial';
import { audio } from '@/audio/AudioEngine';

export const Stars = ({ n, of = 3 }: { n: number; of?: number }) => (
  <span className="stars" aria-label={`${n} of ${of} stars`}>
    {Array.from({ length: of }, (_, i) => (
      <i key={i} className={i < n ? 'on' : ''}>★</i>
    ))}
  </span>
);

/** Bastion's datapad: the mission board. */
export function BastionSection() {
  const results = useAppStore((s) => s.missions);
  const isTouch = useAppStore((s) => s.isTouch);
  const trialBest = useAppStore((s) => s.trialBest);
  const launch = useArena((s) => s.launch);
  const difficulty = useAppStore((s) => s.difficulty);
  const setDifficulty = useAppStore((s) => s.setDifficulty);

  return (
    <div className="missions">
      <p className="muted">
        Bastion runs combat drills for passing pilots. Pick a mission and you are taken to a debris field outside the system. Your score and stars are saved in this
        browser.
      </p>

      {MISSIONS.map((m) => {
        const r = results[resultKey(m.id, difficulty)];
        const stars = r?.stars ?? 0;
        return (
          <article key={m.id} className="mission">
            <div className="meta">
              <span>{m.kind}</span>
              {r && (
                <span style={{ color: 'var(--accent)' }}>
                  best on {DIFFICULTIES[difficulty].label.toLowerCase()} {r.best.toLocaleString()}
                </span>
              )}
            </div>
            <h4>
              {m.title} <Stars n={stars} />
            </h4>
            <p>{m.brief}</p>
            <ol className="objectives">
              {m.objectives.map((o, i) => (
                <li key={o} className={stars > i ? 'done' : ''}>
                  <Stars n={stars > i ? i + 1 : 0} of={i + 1} /> {o}
                </li>
              ))}
            </ol>
            <div className="enemy-list">
              {(['swarmer', 'gunner', 'shielded', 'bomber', 'boss'] as const).map((k) => (
                <span key={k} style={{ ['--swatch' as string]: ENEMIES[k].color }}>
                  {ENEMIES[k].name}
                </span>
              ))}
            </div>
            <div className="controls">
              {isTouch
                ? 'Stick to fly · second finger to aim · hold Fire. Shots bend slightly toward targets near your nose.'
                : 'W/S thrust · A/D turn · ↑/↓ climb · drag to aim · Space to fire · Shift to boost. Shielded enemies only take hits from behind.'}
            </div>
            <div className="difficulty" role="radiogroup" aria-label="Difficulty">
              {DIFFICULTY_ORDER.map((d) => {
                const best = results[resultKey(m.id, d)];
                return (
                  <button
                    key={d}
                    role="radio"
                    aria-checked={difficulty === d}
                    className={difficulty === d ? 'active' : ''}
                    onClick={() => {
                      audio.playBlip();
                      setDifficulty(d);
                    }}
                  >
                    <b>{DIFFICULTIES[d].label}</b>
                    <Stars n={best?.stars ?? 0} />
                  </button>
                );
              })}
            </div>
            <p className="difficulty-note">
              {DIFFICULTIES[difficulty].blurb} Score ×{DIFFICULTIES[difficulty].score}.
            </p>
            <div className="actions">
              <button
                className="btn primary"
                onClick={() => {
                  audio.init();
                  audio.playBlip();
                  launch(m.id);
                }}
              >
                {r ? 'Fly again' : 'Launch mission'}
              </button>
            </div>
          </article>
        );
      })}

      <article className="mission minor">
        <div className="meta">
          <span>Time trial · in the system</span>
          {trialBest !== null && <span style={{ color: 'var(--accent)' }}>best {formatTime(trialBest)}</span>}
        </div>
        <h4>Ring trial</h4>
        <p>Undock and fly through the gold gate just ahead of the launch point, then follow the rings over the sun and back. A ghost of your best lap races you.</p>
      </article>
    </div>
  );
}
