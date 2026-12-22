import type { SideProject } from '@/data/portfolio';
import { useContent } from '@/store/useContent';

const STATUS: Record<SideProject['status'], string> = {
  shipped: 'shipped',
  prototype: 'prototype',
  abandoned: 'shelved',
  jam: 'game jam',
};

export function SideProjectsSection() {
  const sideProjects = useContent((s) => s.sideProjects);
  const site = useContent((s) => s.site);
  return (
    <div>
      {site.vaultIntro && <p className="muted">{site.vaultIntro}</p>}
      {sideProjects.map((p, i) => (
        <article key={p.id} className="project">
          <div className="meta">
            <span>{String(i + 1).padStart(2, '0')}</span>
            <span>{p.when}</span>
            <span style={{ color: p.status === 'shipped' ? 'var(--accent)' : undefined }}>{STATUS[p.status]}</span>
          </div>
          <h4>{p.title}</h4>
          <p>{p.blurb}</p>
          {p.url && (
            <div className="links">
              <a href={p.url} target="_blank" rel="noreferrer">
                Open
              </a>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
