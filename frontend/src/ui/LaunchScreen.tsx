import { useEffect, useState } from 'react';
import { controlsHelp } from '@/data/portfolio';
import { useContent } from '@/store/useContent';
import { useAppStore } from '@/store/useAppStore';
import { initialSection } from '@/hooks/useHistorySync';
import { audio } from '@/audio/AudioEngine';
import { autoLaunch } from '@/debug';
import { useViewMode } from '@/store/viewMode';

export function LaunchScreen() {
  const profile = useContent((s) => s.profile);
  const site = useContent((s) => s.site);
  const phase = useAppStore((s) => s.phase);
  const isTouch = useAppStore((s) => s.isTouch);
  const [sound, setSound] = useState(true);
  const [showControls, setShowControls] = useState(false);

  // Ready means the first frame has been drawn and every shader compiled, not a timer.
  const ready = phase === 'ready';
  const hidden = phase === 'flying' || phase === 'orbiting' || phase === 'docked';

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

  // The same content as a normal page, for visitors short on time (or without a GPU to spare).
  const quickRead = () => {
    useAppStore.setState({ phase: 'loading', target: null });
    useViewMode.getState().setQuickRead(true);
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
      <p className="menu-pitch">
        <b>This portfolio is a game.</b> Fly a small ship through a solar system where every planet is a
        section of my work. About two minutes to see it all, and a short guide shows you how.
        {isTouch ? ' Prefer reading?' : ' In a hurry?'} <b className="soft">Quick read</b> opens it as a plain page.
      </p>
      <ul className="menu-features" aria-label="What you can do">
        <li>
          <span aria-hidden="true">◎</span>Fly to a planet to open a section
        </li>
        <li>
          <span aria-hidden="true">✦</span>Play missions, a ring race and mini-games
        </li>
        <li>
          <span aria-hidden="true">◇</span>Meet other visitors flying right now
        </li>
      </ul>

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
            {ready ? 'Play' : 'Preparing'}
            {ready && !isTouch && <span className="v">enter</span>}
          </button>
        </li>
        <li>
          <button className="secondary" onClick={quickRead}>
            Quick read
            <span className="v">plain page</span>
          </button>
        </li>
        <li>
          <button className="secondary" onClick={() => setShowControls((v) => !v)}>
            Controls
            <span className="v">{showControls ? 'hide' : 'show'}</span>
          </button>
        </li>
        <li>
          <button className="secondary" onClick={() => setSound((v) => !v)}>
            Sound
            <span className="v">{sound ? 'on' : 'off'}</span>
          </button>
        </li>
      </ul>

      <div className="menu-foot">
        <span role="status">{ready ? 'Ready' : 'Building the solar system…'}</span>
        <a href="/about/">About</a>
        {profile.socials
          .filter((s) => s.url.startsWith('https://'))
          .map((s) => (
            <a key={s.url} rel="me" href={s.url}>
              {s.label}
            </a>
          ))}
      </div>
    </div>
  );
}
