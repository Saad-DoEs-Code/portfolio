import { useEffect, useState } from 'react';
import { controlsHelp } from '@/data/portfolio';
import { useContent } from '@/store/useContent';
import { useAppStore } from '@/store/useAppStore';
import { initialSection } from '@/hooks/useHistorySync';
import { audio } from '@/audio/AudioEngine';
import { autoLaunch } from '@/debug';

const STEPS = ['compiling shaders', 'placing worlds', 'seeding belts', 'ready'];

export function LaunchScreen() {
  const profile = useContent((s) => s.profile);
  const site = useContent((s) => s.site);
  const phase = useAppStore((s) => s.phase);
  const isTouch = useAppStore((s) => s.isTouch);
  const [step, setStep] = useState(0);
  const [sound, setSound] = useState(true);
  const [showControls, setShowControls] = useState(false);

  useEffect(() => {
    if (step >= STEPS.length - 1) return;
    const id = setTimeout(() => setStep((n) => n + 1), 450 + Math.random() * 300);
    return () => clearTimeout(id);
  }, [step]);

  const ready = step >= STEPS.length - 1 && phase === 'ready';
  const hidden = phase === 'flying' || phase === 'orbiting' || phase === 'docked';
  const progress = Math.min(100, Math.round((step / (STEPS.length - 1)) * 80 + (phase === 'ready' ? 20 : 0)));

  const launch = () => {
    const s = useAppStore.getState();
    if (s.phase !== 'ready') return;
    audio.init();
    s.setMuted(!sound);
    audio.playLaunch();
    s.setPhase('flying');
    // First flight is on autopilot to the home world so the site explains itself.
    setTimeout(() => useAppStore.getState().setTarget(initialSection()), 350);
  };

  useEffect(() => {
    if (autoLaunch && ready) launch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' && ready) launch();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, hidden, sound]);

  return (
    <div className={`menu ${hidden ? 'hidden' : ''}`} aria-hidden={hidden}>
      <div className="menu-top">
        <span>{site.menuLabel}</span>
        <span>{profile.title}</span>
      </div>

      <h1 className="menu-title">
        {profile.name}
        <span>{profile.tagline}</span>
      </h1>
      <p className="menu-sub">
        {site.menuIntro}{' '}
        {isTouch ? 'Tap one to fly there, drag to look around.' : 'Click one to fly there, or take the stick yourself.'}
      </p>

      {showControls && (
        <div className="menu-help">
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
        </div>
      )}

      <ul className="menu-list">
        <li>
          <button onClick={launch} disabled={!ready} autoFocus>
            <span className="k">01</span>
            {ready ? 'Launch' : 'Preparing'}
            {ready && !isTouch && <span className="v">enter</span>}
          </button>
        </li>
        <li>
          <button onClick={() => setShowControls((v) => !v)}>
            <span className="k">02</span>
            Controls
            <span className="v">{showControls ? 'hide' : 'show'}</span>
          </button>
        </li>
        <li>
          <button onClick={() => setSound((v) => !v)}>
            <span className="k">03</span>
            Sound
            <span className="v">{sound ? 'on' : 'off'}</span>
          </button>
        </li>
      </ul>

      <div className="menu-foot">
        <span>{ready ? 'all systems go' : `${STEPS[step]}…`}</span>
        <span className="bar">
          <i style={{ width: `${progress}%` }} />
        </span>
        <span>build 0.1</span>
      </div>
    </div>
  );
}
