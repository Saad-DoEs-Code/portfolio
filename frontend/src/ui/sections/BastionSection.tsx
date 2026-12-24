import { MISSIONS, ENEMIES, DIFFICULTIES, DIFFICULTY_ORDER, resultKey } from '@/data/missions';
import { useAppStore } from '@/store/useAppStore';
import { useArena } from '@/store/arenaState';
import { formatTime } from '@/scene/TimeTrial';
import { audio } from '@/audio/AudioEngine';
import { MAX_CREDITS_PER_RUN, MAX_LEVEL, UPGRADES } from '@/data/upgrades';
import { LeaderboardList } from '../Leaderboard';

export const Stars = ({ n, of = 3 }: { n: number; of?: number }) => (
  <span className="stars" aria-label={`${n} of ${of} stars`}>
    {Array.from({ length: of }, (_, i) => (
      <i key={i} className={i < n ? 'on' : ''}>★</i>
    ))}
  </span>
);

/** Credits and the four ship upgrades. */
function Hangar() {
  const credits = useAppStore((s) => s.credits);
  const levels = useAppStore((s) => s.upgrades);
  const buy = useAppStore((s) => s.buyUpgrade);
  return (
    <article className="mission hangar">
      <div className="meta">
        <span>Hangar: upgrades carry into every mission</span>
        <span className="credits">{credits.toLocaleString()} cr</span>
      </div>
      <ul className="upgrades">
        {UPGRADES.map((u) => {
          const lvl = levels[u.id];
          const cost = lvl < MAX_LEVEL ? u.costs[lvl] : 0;
          const maxed = lvl >= MAX_LEVEL;
          return (
            <li key={u.id}>
              <div>
                <b>{u.name}</b>
                <span>{u.effect} per level</span>
              </div>
              <span className="pips" role="img" aria-label={`Level ${lvl} of ${MAX_LEVEL}`}>
                {Array.from({ length: MAX_LEVEL }, (_, i) => (
                  <i key={i} className={i < lvl ? 'on' : ''} />
                ))}
              </span>
              <button
                className="btn small"
                disabled={maxed || credits < cost}
                onClick={() => {
                  if (buy(u.id)) audio.playArtifact();
                }}
              >
                {maxed ? 'Max' : `${cost} cr`}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="difficulty-note">Every run pays credits, win or lose: one per ten points scored, up to {MAX_CREDITS_PER_RUN.toLocaleString()} a run.</p>
    </article>
  );
}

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

      <Hangar />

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
            <h3>
              {m.title} <Stars n={stars} />
            </h3>
            <p>{m.brief}</p>
            <ol className="objectives">
              {m.objectives.map((o, i) => (
                <li key={o} className={stars > i ? 'done' : ''}>
                  <Stars n={stars > i ? i + 1 : 0} of={i + 1} /> {o}
                </li>
              ))}
            </ol>
            <div className="enemy-list">
              {m.enemies.map((k) => (
                <span key={k} style={{ ['--swatch' as string]: ENEMIES[k].color }}>
                  {ENEMIES[k].name}
                </span>
              ))}
            </div>
            <div className="controls">
              {isTouch
                ? 'Stick to fly, second finger to aim, hold Fire. Shots bend slightly toward targets near your nose.'
                : 'W and S to thrust, A and D to turn, arrow keys to climb, drag to aim, Space to fire, Shift to boost and P to pause. A gamepad works too. Shielded enemies only take hits from behind.'}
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
            <details className="lb-details">
              <summary>Top pilots on {DIFFICULTIES[difficulty].label}</summary>
              <LeaderboardList mission={m.id} difficulty={difficulty} />
            </details>
          </article>
        );
      })}

      <article className="mission minor">
        <div className="meta">
          <span>Time trial in the system</span>
          {trialBest !== null && <span style={{ color: 'var(--accent)' }}>best {formatTime(trialBest)}</span>}
        </div>
        <h3>Ring trial</h3>
        <p>Undock and fly through the gold gate just ahead of the launch point, then follow the rings over the sun and back. A ghost of your best lap races you.</p>
      </article>
    </div>
  );
}
