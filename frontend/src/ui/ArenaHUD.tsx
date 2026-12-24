import { useEffect, useState } from 'react';
import { BEACON_HP, DIFFICULTIES, missionById } from '@/data/missions';
import { aliveCount, combat, comboMultiplier, COUNTDOWN, useArena } from '@/store/arenaState';
import { useAppStore } from '@/store/useAppStore';
import { formatTime } from '@/scene/TimeTrial';
import { audio } from '@/audio/AudioEngine';
import { TouchControls } from './TouchControls';
import { Stars } from './sections/BastionSection';
import { SubmitScore } from './Leaderboard';

/** What the combat HUD shows; read from the per-frame combat state a dozen times a second. */
function readCombat() {
  return {
    t: combat.t,
    hull: combat.hull,
    shield: combat.shield,
    beacon: combat.beacon,
    score: combat.score,
    mult: comboMultiplier(),
    wave: combat.wave,
    total: combat.totalWaves,
    left: aliveCount(),
    breakLeft: combat.waveState === 'break' ? Math.ceil(combat.breakUntil - combat.t) : 0,
    message: combat.t < combat.message.until ? combat.message : null,
    bossHp: combat.bossHp,
    bossMax: combat.bossMax,
    hitFlash: combat.hitFlash,
    maxHull: combat.maxHull,
    maxShield: combat.maxShield,
    survival: combat.mode === 'survival',
    outOfBounds: combat.outOfBounds,
  };
}

function Bar({ label, value, max, tone }: { label: string; value: number; max: number; tone: string }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className={`bar ${tone} ${pct < 30 ? 'low' : ''}`}>
      <span className="bar-label">{label}</span>
      <span className="bar-track">
        <i style={{ transform: `scaleX(${pct / 100})` }} />
      </span>
      <b>{Math.ceil(value)}</b>
    </div>
  );
}

export function ArenaHUD() {
  const status = useArena((s) => s.status);
  const result = useArena((s) => s.result);
  const missionId = useArena((s) => s.missionId);
  const isTouch = useAppStore((s) => s.isTouch);
  const muted = useAppStore((s) => s.muted);
  const paused = useArena((s) => s.paused);
  const [c, setC] = useState(readCombat);

  useEffect(() => {
    const id = setInterval(() => setC(readCombat()), 1000 / 15);
    return () => clearInterval(id);
  }, []);

  const mission = missionById(missionId);
  const countdown = status === 'countdown' ? Math.max(1, Math.ceil(COUNTDOWN - c.t)) : 0;
  const over = status === 'won' || status === 'lost';
  const { leave, launch, setPaused } = useArena.getState();

  return (
    <div className="hud arena-hud">
      <div className="hit-vignette" style={{ opacity: c.hitFlash * 0.9 }} />

      <div className="arena-top">
        <div className="arena-title">
          <span className="name">{mission.title}</span>
          <span className="role">
            {DIFFICULTIES[combat.difficulty].label}, {c.wave ? (c.survival ? `wave ${c.wave}` : `wave ${c.wave} of ${c.total}`) : 'get ready'}, {`${c.left} hostile${c.left === 1 ? '' : 's'}`}
          </span>
        </div>
        <div className="arena-score">
          <b>{c.score.toLocaleString()}</b>
          {c.mult > 1 && <span className="mult">×{c.mult}</span>}
        </div>
        <div className="hud-actions">
          <button className="btn icon" title={muted ? 'Unmute (M)' : 'Mute (M)'} onClick={() => { audio.init(); useAppStore.getState().toggleMuted(); }} aria-label="Toggle sound">
            {muted ? 'OFF' : 'SND'}
          </button>
          {!over && (
            <button className="btn small" onClick={() => setPaused(!paused)} title="Pause (P)">
              {paused ? 'Resume' : isTouch ? 'Pause' : 'Pause (P)'}
            </button>
          )}
          <button className="btn small" onClick={leave} title="Leave the mission (Esc)">
            {isTouch ? 'Leave' : 'Leave (Esc)'}
          </button>
        </div>
      </div>

      {c.bossHp > 0 && !over && (
        <div className="boss-bar">
          <span>The Warden</span>
          <span className="bar-track">
            <i style={{ transform: `scaleX(${c.bossHp / c.bossMax})` }} />
          </span>
        </div>
      )}

      <div className="arena-bars">
        <Bar label="Hull" value={c.hull} max={c.maxHull} tone="hull" />
        <Bar label="Shield" value={c.shield} max={c.maxShield} tone="shield" />
        {!c.survival && <Bar label="Beacon" value={c.beacon} max={BEACON_HP} tone="beacon" />}
      </div>

      {countdown > 0 && !paused && (
        <div className="arena-center">
          <b className="count" key={countdown}>{countdown}</b>
          <span>{c.survival ? 'Survive as long as you can' : 'Protect the beacon'}</span>
        </div>
      )}
      {!countdown && !over && !paused && c.message && (
        <div className={`arena-center ${c.message.big ? '' : 'small'}`} key={c.message.text}>
          <b>{c.message.text}</b>
          {c.breakLeft > 0 && <span>next wave in {c.breakLeft}</span>}
        </div>
      )}

      {paused && !over && (
        <div className="arena-results arena-paused" role="dialog" aria-label="Paused">
          <h2>Paused</h2>
          <p>{isTouch ? 'The run is frozen until you resume.' : 'The run is frozen. Press P to resume or Esc to leave.'}</p>
          <div className="actions">
            <button className="btn primary" onClick={() => setPaused(false)} autoFocus>
              Resume
            </button>
            <button className="btn" onClick={leave}>
              Leave mission
            </button>
          </div>
        </div>
      )}

      {over && result && (
        <div className="arena-results" role="dialog" aria-label="Mission results">
          <span className="eyebrow">
            {mission.title}, {DIFFICULTIES[result.difficulty].label}
          </span>
          <h2>{result.mode === 'survival' ? `Survived ${result.cleared} wave${result.cleared === 1 ? '' : 's'}` : result.won ? 'Mission complete' : 'Mission failed'}</h2>
          <Stars n={result.stars} />
          <table>
            <tbody>
              <tr><td>Combat score</td><td>{result.base.toLocaleString()}</td></tr>
              {result.won && <tr><td>Beacon bonus</td><td>+{result.beaconBonus.toLocaleString()}</td></tr>}
              {result.won && <tr><td>Hull bonus</td><td>+{result.hullBonus.toLocaleString()}</td></tr>}
              <tr className="total"><td>Score</td><td>{result.score.toLocaleString()}</td></tr>
              <tr><td>Best</td><td>{result.isBest ? 'new best' : result.best.toLocaleString()}</td></tr>
              <tr>
                <td>Reached</td>
                <td>
                  wave {result.wave}
                  {result.mode === 'survival' ? '' : ` of ${c.total}`}, {result.kills} kills, {formatTime(result.seconds)}
                </td>
              </tr>
              <tr className="earned"><td>Credits</td><td>+{result.credits.toLocaleString()} cr</td></tr>
            </tbody>
          </table>
          <SubmitScore key={`${result.missionId}-${result.score}-${result.seconds}`} result={result} />
          <div className="actions">
            <button className="btn primary" onClick={() => launch(missionId)}>Fly again</button>
            <button className="btn" onClick={leave}>Back to Bastion</button>
          </div>
          <div className="results-difficulty">
            {result.mode === 'defend' && result.won && result.difficulty !== 'hard' && (
              <button
                className="link"
                onClick={() => {
                  useAppStore.getState().setDifficulty(result.difficulty === 'easy' ? 'normal' : 'hard');
                  launch(missionId);
                }}
              >
                Try {result.difficulty === 'easy' ? 'Normal' : 'Hard'} →
              </button>
            )}
            {result.mode === 'defend' && !result.won && result.difficulty !== 'easy' && (
              <button
                className="link"
                onClick={() => {
                  useAppStore.getState().setDifficulty(result.difficulty === 'hard' ? 'normal' : 'easy');
                  launch(missionId);
                }}
              >
                Try {result.difficulty === 'hard' ? 'Normal' : 'Easy'} instead →
              </button>
            )}
          </div>
        </div>
      )}

      {!over && c.outOfBounds && <div className="bounds-warning">Edge of the combat zone</div>}
      {isTouch && !over && <TouchControls canWarp={false} showHint={false} />}
    </div>
  );
}

/** Black fade used when jumping between the solar system and the arena. */
export function ArenaFade() {
  const fading = useArena((s) => s.fading);
  return <div className={`arena-fade ${fading ? 'on' : ''}`} aria-hidden />;
}
