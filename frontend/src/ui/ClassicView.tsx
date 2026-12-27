import { useEffect, useState } from 'react';
import type { SectionId } from '@/data/portfolio';
import { useContent } from '@/store/useContent';
import { useVisibleWorlds } from '@/store/useAppStore';
import { sectionFromHash } from '@/hooks/useHistorySync';
import { SideProjectsSection } from './sections/SideProjectsSection';
import { LabSection } from './sections/LabSection';
import { AboutSection } from './sections/AboutSection';
import { ProjectsSection } from './sections/ProjectsSection';
import { SkillsSection } from './sections/SkillsSection';
import { ExperienceSection } from './sections/ExperienceSection';
import { ArcadeSection } from './sections/ArcadeSection';
import { CvView } from './CvView';
import { track } from '@/analytics';

const isCvHash = () => window.location.hash.replace(/^#\/?/, '').toLowerCase() === 'cv';

/** Missions need the 3D view, so the plain page leaves Bastion out. */
const BODIES: Partial<Record<SectionId, () => JSX.Element>> = {
  about: AboutSection,
  projects: ProjectsSection,
  skills: SkillsSection,
  experience: ExperienceSection,
  arcade: ArcadeSection,
  lab: LabSection,
  vault: SideProjectsSection,
};

/** True when this browser can create a WebGL context at all. */
export function canUseWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/**
 * The whole portfolio without the 3D solar system, for browsers where WebGL is off or broken
 * (locked-down work machines, old phones, some remote desktops). Same content, plain page.
 */
export function ClassicView({ reason, onPlay }: { reason: string; onPlay?: () => void }) {
  const profile = useContent((s) => s.profile);
  const visible = useVisibleWorlds().filter((w) => BODIES[w.id]);
  const [id, setId] = useState<SectionId>(() => sectionFromHash() ?? 'about');
  const [cv, setCv] = useState(isCvHash);
  const world = visible.find((w) => w.id === id) ?? visible[0];

  useEffect(() => {
    document.body.dataset.classic = '1';
    const onHash = () => {
      setId(sectionFromHash() ?? 'about');
      setCv(isCvHash());
    };
    window.addEventListener('hashchange', onHash);
    return () => {
      delete document.body.dataset.classic;
      window.removeEventListener('hashchange', onHash);
    };
  }, []);

  const shown = cv ? 'cv' : world.id;
  useEffect(() => track('view-section', { section: shown, mode: 'plain' }), [shown]);

  const Body = BODIES[world.id] ?? AboutSection;
  return (
    <div className="classic">
      <header className="classic-head">
        <div className="brand">
          <h1 className="name">{profile.name}</h1>
          <span className="role">{profile.title}</span>
        </div>
        <p className="classic-note">
          {reason}
          {onPlay && (
            <button type="button" className="btn primary classic-play" onClick={onPlay}>
              Play the 3D version
            </button>
          )}
        </p>
        <nav className="tabs" role="tablist">
          {visible.map((w) => (
            <a
              key={w.id}
              role="tab"
              href={`#${w.id}`}
              aria-selected={!cv && w.id === world.id}
              className={!cv && w.id === world.id ? 'active' : ''}
            >
              {w.label.split(' & ')[0]}
            </a>
          ))}
          <a role="tab" href="#cv" aria-selected={cv} className={cv ? 'active' : ''}>
            CV
          </a>
        </nav>
      </header>
      {cv ? (
        <main className="panel-body classic-body" key="cv">
          <h2>CV</h2>
          <p className="muted">Built just now from this site, GitHub, LinkedIn and itch.io, and tailored to the role you type.</p>
          <CvView />
        </main>
      ) : (
        <main className="panel-body classic-body" key={world.id}>
          <h2>{world.label}</h2>
          <p className="muted">{world.tagline}</p>
          <Body />
        </main>
      )}
      <footer className="classic-note">
        <a href="/about/">Everything about {profile.name} on one page</a>
      </footer>
    </div>
  );
}
