import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useContent } from '@/store/useContent';
import { useAppStore, useVisibleWorlds } from '@/store/useAppStore';
import { useLayoutMode } from '@/store/useLayoutMode';
import { layoutState } from '@/store/layoutState';
import { audio } from '@/audio/AudioEngine';
import { SideProjectsSection } from './sections/SideProjectsSection';
import { LabSection } from './sections/LabSection';
import { AboutSection } from './sections/AboutSection';
import { ProjectsSection } from './sections/ProjectsSection';
import { SkillsSection } from './sections/SkillsSection';
import { ExperienceSection } from './sections/ExperienceSection';
import { ArcadeSection } from './sections/ArcadeSection';
import { BastionSection } from './sections/BastionSection';

type Snap = 'peek' | 'half' | 'full';
const ORDER: Snap[] = ['peek', 'half', 'full'];

/** Resting heights of the bottom sheet, in px, for the current window. */
function snapHeights(peek: number) {
  const vh = window.innerHeight;
  return { peek, half: Math.round(Math.max(peek + 120, vh * 0.52)), full: Math.round(vh - Math.min(64, vh * 0.08)) };
}

export function SectionPanel() {
  const worlds = useContent((s) => s.worlds);
  const phase = useAppStore((s) => s.phase);
  const docked = useAppStore((s) => (s.phase === 'docked' ? s.docked : null));
  const view = useAppStore((s) => s.view);
  const undock = useAppStore((s) => s.undock);
  const setView = useAppStore((s) => s.setView);
  const mode = useLayoutMode((s) => s.panel);
  const visible = useVisibleWorlds();
  const dockedWorld = worlds.find((w) => w.id === docked);
  const world = worlds.find((w) => w.id === (view ?? docked));
  const open = phase === 'docked' && !!dockedWorld && !!world;

  const panelRef = useRef<HTMLElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const [snap, setSnap] = useState<Snap>('half');
  const [dragH, setDragH] = useState<number | null>(null);
  const [peekH, setPeekH] = useState(150);
  const drag = useRef<{ id: number; y0: number; h0: number; lastY: number; lastT: number; vy: number; moved: boolean } | null>(null);

  useEffect(() => {
    document.body.dataset.docked = open ? '1' : '0';
    if (open) setSnap('half');
  }, [open]);

  // Peek height = the sheet's header (handle, title, tabs), measured.
  useLayoutEffect(() => {
    if (!open || mode !== 'sheet' || !headRef.current) return;
    const measure = () => headRef.current && setPeekH(Math.ceil(headRef.current.getBoundingClientRect().height) + 8);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(headRef.current);
    return () => ro.disconnect();
  }, [open, mode, world?.id]);

  // Tell the camera how much of the screen the datapad covers, so it frames the world in the rest.
  useEffect(() => {
    const el = panelRef.current;
    if (!open || !el) {
      layoutState.coverRight = 0;
      layoutState.coverBottom = 0;
      layoutState.coverLeft = 0;
      return;
    }
    const report = () => {
      const r = el.getBoundingClientRect();
      if (mode === 'side') {
        layoutState.coverRight = r.width;
        layoutState.coverBottom = 0;
        const nav = document.querySelector('.nav');
        const nr = nav && getComputedStyle(nav).flexDirection === 'column' ? nav.getBoundingClientRect() : null;
        layoutState.coverLeft = nr && nr.width > 0 ? nr.right : 0;
      } else {
        layoutState.coverLeft = 0;
        layoutState.coverRight = 0;
        // A fully raised sheet is for reading; keep the world framed as if half open.
        layoutState.coverBottom = Math.min(window.innerHeight - r.top, window.innerHeight * 0.6);
      }
    };
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    window.addEventListener('resize', report);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', report);
      layoutState.coverRight = 0;
      layoutState.coverBottom = 0;
      layoutState.coverLeft = 0;
    };
  }, [open, mode, snap, dragH]);

  if (!open || !dockedWorld || !world) return null;

  const close = () => {
    audio.playBlip();
    undock();
  };

  // ---- Bottom-sheet gestures on the header -------------------------------------------------
  const heights = snapHeights(peekH);
  const onHeadDown = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement;
    if (mode !== 'sheet' || (t.closest('button, a') && !t.closest('.sheet-handle'))) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, y0: e.clientY, h0: heights[snap], lastY: e.clientY, lastT: performance.now(), vy: 0, moved: false };
  };
  const onHeadMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const now = performance.now();
    d.vy = (e.clientY - d.lastY) / Math.max(1, now - d.lastT);
    d.lastY = e.clientY;
    d.lastT = now;
    if (Math.abs(e.clientY - d.y0) > 6) d.moved = true;
    if (d.moved) setDragH(Math.max(peekH * 0.4, Math.min(heights.full, d.h0 - (e.clientY - d.y0))));
  };
  const onHeadUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.moved) {
      // A tap on the handle area steps the sheet up (and back down from full).
      setSnap(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'half');
      setDragH(null);
      return;
    }
    const h = d.h0 - (e.clientY - d.y0);
    setDragH(null);
    if (h < peekH * 0.8 && d.vy > -0.2) return close(); // dragged below the slim bar: dismiss
    let next: Snap;
    if (d.vy < -0.6) next = ORDER[Math.min(2, ORDER.indexOf(nearest(h)) + 1)];
    else if (d.vy > 0.6) next = ORDER[Math.max(0, ORDER.indexOf(nearest(h)) - 1)];
    else next = nearest(h);
    setSnap(next);
  };
  const nearest = (h: number): Snap =>
    ORDER.reduce((best, s) => (Math.abs(heights[s] - h) < Math.abs(heights[best] - h) ? s : best), 'half' as Snap);

  const index = visible.indexOf(world) + 1;
  const body = {
    about: <AboutSection />,
    projects: <ProjectsSection />,
    skills: <SkillsSection />,
    experience: <ExperienceSection />,
    arcade: <ArcadeSection />,
    lab: <LabSection />,
    bastion: <BastionSection />,
    vault: <SideProjectsSection />,
  }[world.id];

  const sheetStyle = mode === 'sheet' ? { height: `${dragH ?? heights[snap]}px`, transition: dragH !== null ? 'none' : undefined } : undefined;

  return (
    <div className={`panel-backdrop ${mode}`}>
      <aside
        ref={panelRef}
        className={`panel ${mode === 'sheet' ? `sheet snap-${snap}` : 'side'}`}
        style={sheetStyle}
        role="dialog"
        aria-label={world.label}
      >
        <div
          className="panel-head"
          ref={headRef}
          onPointerDown={onHeadDown}
          onPointerMove={onHeadMove}
          onPointerUp={onHeadUp}
          onPointerCancel={onHeadUp}
        >
          {mode === 'sheet' && (
            <button
              className="sheet-handle"
              aria-label={snap === 'full' ? 'Lower the panel' : 'Raise the panel'}
              // Pointer taps are handled by the header gesture; this covers keyboard activation.
              onClick={(e) => e.detail === 0 && setSnap(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'half')}
            >
              <i />
            </button>
          )}
          <div className="row">
            <span className="eyebrow">Datapad · docked at {dockedWorld.name}</span>
            <button className="btn small" onClick={close} title="Undock (Esc)">
              Undock
            </button>
          </div>
          <h2>{world.label}</h2>
          <p>{world.tagline}</p>
          <div className="meta">
            <span>sec <b>{String(index).padStart(2, '0')}/{String(visible.length).padStart(2, '0')}</b></span>
            <span>body <b>{world.name}</b></span>
            <span>orbit <b>{world.orbitRadius}</b></span>
            {world.id !== dockedWorld.id && <span style={{ color: 'var(--accent)' }}>remote link</span>}
          </div>
          <div className="tabs" role="tablist">
            {visible.map((w, i) => (
              <button
                key={w.id}
                role="tab"
                aria-selected={w.id === world.id}
                className={w.id === world.id ? 'active' : ''}
                onClick={() => {
                  audio.playBlip();
                  setView(w.id);
                  if (mode === 'sheet' && snap === 'peek') setSnap('half');
                }}
              >
                <span className="n">0{i + 1}</span>
                {w.label.split(' & ')[0]}
              </button>
            ))}
          </div>
        </div>
        <div className="panel-body" key={world.id}>
          {body}
        </div>
      </aside>
    </div>
  );
}
