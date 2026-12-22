import { useState } from 'react';
import type { Project } from '@/data/portfolio';
import { useContent } from '@/store/useContent';
import { useAppStore } from '@/store/useAppStore';

export function ProjectsSection() {
  const projects = useContent((s) => s.projects);
  // Filters come from the projects themselves, in the order they first appear.
  const ENGINES: Array<'All' | Project['engine']> = ['All', ...new Set(projects.map((p) => p.engine))];
  const [filter, setFilter] = useState<'All' | Project['engine']>('All');
  const setTarget = useAppStore((s) => s.setTarget);
  const list = projects.filter((p) => filter === 'All' || p.engine === filter);

  return (
    <div>
      <div className="filters">
        {ENGINES.map((e) => (
          <button key={e} className={filter === e ? 'active' : ''} onClick={() => setFilter(e)}>
            {e}
          </button>
        ))}
      </div>
      {list.map((p, i) => (
        <article key={p.id} className="project">
          <div className="meta">
            <span>{String(i + 1).padStart(2, '0')}</span>
            <span>{p.year}</span>
            <span>{p.engine}</span>
            {p.featured && <span style={{ color: 'var(--accent)' }}>Featured</span>}
          </div>
          <h4>{p.title}</h4>
          <div className="role">{p.role}</div>
          {p.image && <img src={p.image} alt="" loading="lazy" />}
          <p>{p.summary}</p>
          <ul>
            {p.highlights.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
          <div className="foot">
            <span className="tag">{p.tags.join(', ')}</span>
            {p.links && (
              <div className="links">
                {p.links.map((l) =>
                  l.url === '#arcade' ? (
                    <a key={l.label} href="#arcade" onClick={(e) => { e.preventDefault(); setTarget('arcade'); }}>
                      {l.label}
                    </a>
                  ) : (
                    <a key={l.label} href={l.url} target="_blank" rel="noreferrer">
                      {l.label}
                    </a>
                  ),
                )}
              </div>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
