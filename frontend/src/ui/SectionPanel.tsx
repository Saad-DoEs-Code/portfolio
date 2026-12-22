import { useEffect } from 'react';
import { useContent } from '@/store/useContent';
import { useAppStore, useVisibleWorlds } from '@/store/useAppStore';
import { audio } from '@/audio/AudioEngine';
import { SideProjectsSection } from './sections/SideProjectsSection';
import { LabSection } from './sections/LabSection';
import { AboutSection } from './sections/AboutSection';
import { ProjectsSection } from './sections/ProjectsSection';
import { SkillsSection } from './sections/SkillsSection';
import { ExperienceSection } from './sections/ExperienceSection';
import { ArcadeSection } from './sections/ArcadeSection';

export function SectionPanel() {
  const worlds = useContent((s) => s.worlds);
  const phase = useAppStore((s) => s.phase);
  const docked = useAppStore((s) => (s.phase === 'docked' ? s.docked : null));
  const view = useAppStore((s) => s.view);
  const undock = useAppStore((s) => s.undock);
  const setView = useAppStore((s) => s.setView);
  const visible = useVisibleWorlds();
  const dockedWorld = worlds.find((w) => w.id === docked);
  const world = worlds.find((w) => w.id === (view ?? docked));
  useEffect(() => {
    document.body.dataset.docked = dockedWorld ? '1' : '0';
  }, [dockedWorld]);
  if (phase !== 'docked' || !dockedWorld || !world) return null;

  const index = visible.indexOf(world) + 1;
  const body = {
    about: <AboutSection />,
    projects: <ProjectsSection />,
    skills: <SkillsSection />,
    experience: <ExperienceSection />,
    arcade: <ArcadeSection />,
    lab: <LabSection />,
    vault: <SideProjectsSection />,
  }[world.id];

  return (
    <div className="panel-backdrop">
      <aside className="panel" role="dialog" aria-label={world.label}>
        <div className="panel-head">
          <div className="row">
            <span className="eyebrow">Datapad · docked at {dockedWorld.name}</span>
            <button
              className="btn small"
              onClick={() => {
                audio.playBlip();
                undock();
              }}
              title="Undock (Esc)"
            >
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
