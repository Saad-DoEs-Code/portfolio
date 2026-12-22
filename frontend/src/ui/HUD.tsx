import { useEffect, useState } from 'react';
import { controlsHelp, type SectionId } from '@/data/portfolio';
import { useContent } from '@/store/useContent';
import { useAppStore, useVisibleWorlds } from '@/store/useAppStore';
import { input } from '@/store/shipState';
import { audio } from '@/audio/AudioEngine';
import { useInstruments, MiniMap, Compass, Readouts, WarpIndicator } from './Instruments';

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
  const visible = useVisibleWorlds();
  const { setTarget, setHovered, toggleMuted, setQuality, setShowHelp } = useAppStore();
  const [toastVisible, setToastVisible] = useState(false);

  useEffect(() => {
    if (!toast) return;
    setToastVisible(true);
    const id = setTimeout(() => setToastVisible(false), 4000);
    return () => clearTimeout(id);
  }, [toast]);

  if (phase === 'loading' || phase === 'ready') return null;

  const targetWorld = worlds.find((w) => w.id === target);
  const dockedWorld = worlds.find((w) => w.id === docked);
  const status = snap.warping
    ? 'warp jump'
    : dockedWorld
      ? phase === 'orbiting'
        ? `entering orbit · ${dockedWorld.name}`
        : `docked · ${dockedWorld.name}`
      : targetWorld
        ? `autopilot · ${targetWorld.name}`
        : isTouch
          ? 'manual · tap a world'
          : 'manual · H for controls';

  const go = (id: SectionId) => {
    if (docked === id) return;
    audio.playBlip();
    setTarget(id);
  };

  return (
    <div className="hud">
      <div className="hud-top">
        <div className="brand">
          <span className="name">{profile.name}</span>
          <span className="role">{profile.title}</span>
        </div>
        <div className="hud-center">
          <Compass snap={snap} />
          <WarpIndicator snap={snap} isTouch={isTouch} />
        </div>
        <div className="hud-actions">
          <button className="btn icon" title="Render quality" onClick={() => setQuality(quality === 'high' ? 'low' : 'high')} aria-label="Toggle quality">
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

      {showHelp && (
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
        </div>
      )}

      <nav className="nav" aria-label="Destinations">
        {visible.map((w, i) => (
          <button
            key={w.id}
            className={`${target === w.id ? 'active' : ''} ${docked === w.id ? 'docked' : ''} ${hovered === w.id ? 'hovered' : ''} ${w.hidden ? 'secret' : ''}`}
            style={{ ['--swatch' as string]: w.colors.atmosphere }}
            onClick={() => go(w.id)}
            onMouseEnter={() => setHovered(w.id)}
            onMouseLeave={() => setHovered(null)}
          >
            <span className="idx">0{i + 1}</span>
            <b>{w.label}</b>
            <span>{docked === w.id ? (phase === 'orbiting' ? 'in orbit' : 'docked') : target === w.id ? 'en route' : w.name}</span>
          </button>
        ))}
      </nav>

      <div className="hud-bottom">
        <MiniMap snap={snap} />
        <Readouts snap={snap} />
      </div>

      <div className="status-line">{status}</div>
      {toast && toastVisible && <div className="toast" key={toast.at}>{toast.text}</div>}

      {isTouch && (
        <div className="touch-controls">
          {snap.aimedWorld && !snap.warping && (
            <button
              className="warp"
              onPointerDown={(e) => { e.preventDefault(); input.warp = true; }}
              onPointerUp={() => { input.warp = false; }}
              onPointerCancel={() => { input.warp = false; }}
              onPointerLeave={() => { input.warp = false; }}
            >
              warp
            </button>
          )}
          <button
            onPointerDown={(e) => { e.preventDefault(); input.fire = true; }}
            onPointerUp={() => { input.fire = false; }}
            onPointerCancel={() => { input.fire = false; }}
            onPointerLeave={() => { input.fire = false; }}
          >
            fire
          </button>
          <button
            onPointerDown={(e) => { e.preventDefault(); input.forward = 1; }}
            onPointerUp={() => { input.forward = 0; }}
            onPointerCancel={() => { input.forward = 0; }}
            onPointerLeave={() => { input.forward = 0; }}
          >
            thrust
          </button>
        </div>
      )}
    </div>
  );
}
