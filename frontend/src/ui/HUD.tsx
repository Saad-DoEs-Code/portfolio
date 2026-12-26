import { useEffect, useState } from 'react';
import { Guide } from './Guide';
import { DeepHUD } from './DeepHUD';
import { finePointer, useMouseFlight } from '@/store/mouseFlight';
import { controlsHelp, type SectionId } from '@/data/portfolio';
import { useContent } from '@/store/useContent';
import { useAppStore, useVisibleWorlds } from '@/store/useAppStore';
import { TouchControls } from './TouchControls';
import { audio } from '@/audio/AudioEngine';
import { useInstruments, MiniMap, Compass, Readouts, WarpIndicator } from './Instruments';
import { PhotoBar } from './PhotoBar';
import { ArenaHUD } from './ArenaHUD';
import { useArena } from '@/store/arenaState';
import { trialState } from '@/store/shipState';
import { formatTime } from '@/scene/TimeTrial';
import { BADGES } from '@/store/progress';
import { LiveOverlay, PilotsButton } from './LiveUI';
import { useLive } from '@/net/live';

const CameraIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" />
  </svg>
);
const RING_COUNT = 9;

const SoundOn = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11 5 6 9H2v6h4l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a9 9 0 0 1 0 14" />
  </svg>
);
const SoundOff = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11 5 6 9H2v6h4l5 4z" /><path d="m22 9-6 6" /><path d="m16 9 6 6" />
  </svg>
);

export function HUD() {
  const profile = useContent((s) => s.profile);
  const worlds = useContent((s) => s.worlds);
  const snap = useInstruments();
  const phase = useAppStore((s) => s.phase);
  const target = useAppStore((s) => s.target);
  const docked = useAppStore((s) => s.docked);
  const hovered = useAppStore((s) => s.hovered);
  const muted = useAppStore((s) => s.muted);
  const quality = useAppStore((s) => s.quality);
  const isTouch = useAppStore((s) => s.isTouch);
  const showHelp = useAppStore((s) => s.showHelp);
  const toast = useAppStore((s) => s.toast);
  const showLog = useAppStore((s) => s.showLog);
  const photoMode = useAppStore((s) => s.photoMode);
  const badgeCount = useAppStore((s) => BADGES.filter((b) => b.earned(s)).length);
  const trialBest = useAppStore((s) => s.trialBest);
  const inArena = useArena((s) => s.inArena);
  const dueling = useLive((s) => !!s.duel && !s.duel.result);
  const racing = useLive((s) => !!s.race && !s.race.result);
  const duelFoe = useLive((s) => s.duel?.foe.name);
  const showPilots = useLive((s) => s.showPanel);
  const visible = useVisibleWorlds();
  const visited = useAppStore((s) => s.visited);
  const { setTarget, setHovered, toggleMuted, setQuality, setShowHelp, setShowLog, setPhotoMode } = useAppStore();
  const mouseOn = useMouseFlight((s) => s.enabled);
  const toggleMouse = useMouseFlight((s) => s.toggle);
  const [toastVisible, setToastVisible] = useState(false);

  useEffect(() => {
    if (!toast) return;
    setToastVisible(true);
    const id = setTimeout(() => setToastVisible(false), 4000);
    return () => clearTimeout(id);
  }, [toast]);

  if (phase === 'loading' || phase === 'ready') return null;

  const toastEl = toast && toastVisible && <div className="toast" key={toast.at}>{toast.text}</div>;
  if (inArena) return <ArenaHUD />;
  if (photoMode) {
    return (
      <div className="hud photo">
        <PhotoBar />
        {toastEl}
      </div>
    );
  }

  const targetWorld = worlds.find((w) => w.id === target);
  const dockedWorld = worlds.find((w) => w.id === docked);
  const status = dueling
    ? `Duel with ${duelFoe}`
    : racing
    ? 'Race: fly through the lit gates'
    : snap.warping
    ? 'warp jump'
    : dockedWorld
      ? phase === 'orbiting'
        ? `Entering orbit at ${dockedWorld.name}`
        : `Docked at ${dockedWorld.name}`
      : targetWorld
        ? `Autopilot to ${targetWorld.name}`
        : trialState.running
          ? `Ring trial: ring ${trialState.next === 0 ? RING_COUNT : trialState.next} of ${RING_COUNT}`
          : isTouch
          ? 'Manual flight. Use the stick, or tap a world'
          : 'Manual flight. Press H for controls';

  // Survey: which worlds this visitor has docked at, and a nudge toward the next one in list order.
  const survey = visible.filter((w) => !w.hidden);
  const seenCount = survey.filter((w) => visited.includes(w.id)).length;
  const next = survey.find((w) => !visited.includes(w.id) && w.id !== docked);

  const go = (id: SectionId) => {
    if (docked === id) {
      if (phase === 'orbiting') useAppStore.getState().setPhase('docked');
      return;
    }
    audio.playBlip();
    setTarget(id);
  };

  return (
    <div className={`hud${showLog ? ' log-open' : ''}${dueling || racing ? ' dueling' : ''}`}>
      <div className="hud-top">
        <div className="brand">
          <span className="name">{profile.name.split(' ')[0]}</span>
          <span className="role">{profile.title}</span>
        </div>
        <div className="hud-center">
          <Compass snap={snap} />
          <WarpIndicator snap={snap} isTouch={isTouch} />
        </div>
        <div className="hud-actions">
          <PilotsButton />
          {!dueling && (
            <button className="btn icon log-btn" title={`Ship's log (L), ${badgeCount} of ${BADGES.length} badges`} onClick={() => setShowLog(!showLog)} aria-label="Ship's log">
              LOG
              <span className="log-count">{badgeCount}</span>
            </button>
          )}
          {phase === 'flying' && !trialState.running && !dueling && (
            <button className="btn icon" title="Photo mode (P)" onClick={() => setPhotoMode(true)} aria-label="Photo mode">
              <CameraIcon />
            </button>
          )}
          {finePointer && (
            <button
              className={`btn icon mouse-btn${mouseOn ? ' on' : ''}`}
              title={mouseOn ? 'Mouse flight is on (V): click to turn it off' : 'Mouse flight (V): steer with the cursor, click to fire'}
              aria-pressed={mouseOn}
              aria-label="Mouse flight"
              onClick={toggleMouse}
            >
              <MouseIcon />
            </button>
          )}
          <button className="btn icon" title="Render quality" onClick={() => setQuality(quality === 'high' ? 'low' : 'high')} aria-label={`${quality === 'high' ? 'HQ' : 'LQ'}: render quality, switch to ${quality === 'high' ? 'low' : 'high'}`}>
            {quality === 'high' ? 'HQ' : 'LQ'}
          </button>
          <button className="btn icon" title={muted ? 'Unmute (M)' : 'Mute (M)'} onClick={() => { audio.init(); toggleMuted(); }} aria-label="Toggle sound">
            {muted ? <SoundOff /> : <SoundOn />}
          </button>
          <button className="btn icon" title="Controls (H)" onClick={() => setShowHelp(!showHelp)} aria-label="Controls">
            ?
          </button>
        </div>
      </div>

      {trialState.running && (
        <div className="trial-timer" aria-live="off">
          <b>{formatTime(trialState.elapsed)}</b>
          <span>
            ring {trialState.next === 0 ? RING_COUNT : trialState.next}/{RING_COUNT}
            {trialBest !== null && `, best ${formatTime(trialBest)}`}
          </span>
          <button
            className="trial-quit"
            onClick={() => {
              trialState.running = false;
              trialState.next = 0;
              useAppStore.getState().notify('Ring trial cancelled');
            }}
          >
            {isTouch ? 'Quit' : 'Quit (Esc)'}
          </button>
        </div>
      )}
      {showHelp && !showPilots && (
        <div className="help">
          <h3>Controls</h3>
          <table>
            <tbody>
              {(isTouch ? controlsHelp.touch : controlsHelp.desktop).map(([k, v]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>Amber-veined rocks carry ore. Collect ten fragments. Something golden is hiding in the inner belt.</p>
          <p>
            Far out past the planets: a black hole, a pulsar, twin suns and a wormhole. Each pulls on your ship in its own way; get too close and
            you start again from home. The wormhole is a shortcut back.
          </p>
        </div>
      )}

      <LiveOverlay />

      {!dueling && (
      <nav className="nav" aria-label="Destinations">
        <div className="survey">
          {seenCount === survey.length ? (
            <span>All {survey.length} worlds visited ✓</span>
          ) : (
            <>
              <span>
                Visited <b>{seenCount}/{survey.length}</b>
              </span>
              {next && !isTouch && (
                <button type="button" className="survey-next" onClick={() => go(next.id)} title={`Fly to ${next.name}`}>
                  Next: {next.label.split(' & ')[0]} ›
                </button>
              )}
            </>
          )}
        </div>
        {visible.map((w) => (
          <button
            key={w.id}
            aria-label={`${w.label}${visited.includes(w.id) ? ', visited' : ''}`}
            className={`${target === w.id ? 'active' : ''} ${docked === w.id ? 'docked' : ''} ${hovered === w.id ? 'hovered' : ''} ${w.hidden ? 'secret' : ''} ${visited.includes(w.id) ? 'seen' : ''} ${next?.id === w.id && !target ? 'next' : ''}`}
            style={{ ['--swatch' as string]: w.colors.atmosphere }}
            onClick={() => go(w.id)}
            onMouseEnter={() => setHovered(w.id)}
            onMouseLeave={() => setHovered(null)}
          >
            <b>{w.label}</b>
            <span>
              {docked === w.id
                ? phase === 'orbiting'
                  ? 'in orbit'
                  : 'docked'
                : target === w.id
                  ? 'en route'
                  : next?.id === w.id
                    ? `${w.name} · next`
                    : w.name}
            </span>
          </button>
        ))}
      </nav>
      )}

      <div className="hud-bottom">
        <MiniMap snap={snap} />
        <Readouts snap={snap} />
      </div>

      <div className="status-line">{status}</div>
      <Guide />
      <DeepHUD />
      {toastEl}

      {isTouch && phase !== 'docked' && !showLog && <TouchControls canWarp={!!snap.aimedWorld && !snap.warping} />}
    </div>
  );
}

function MouseIcon() {
  return (
    <svg width="14" height="18" viewBox="0 0 14 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="1" y="1" width="12" height="16" rx="6" />
      <path d="M7 1v6" />
    </svg>
  );
}
