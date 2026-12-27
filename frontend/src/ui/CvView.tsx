import { useEffect, useRef, useState } from 'react';
import { cvPdfUrl, fetchCv, fetchCvSummary, type CvData, type CvSource } from '@/api/client';
import { track } from '@/analytics';

const ROLE_MAX = 60;

/** The role in the address (?role=Backend+Engineer), so a tailored CV can be shared as a link. */
function roleFromUrl(): string {
  return new URLSearchParams(location.search).get('role')?.slice(0, ROLE_MAX) ?? '';
}

function writeRole(role: string) {
  const url = new URL(location.href);
  if (role) url.searchParams.set('role', role);
  else url.searchParams.delete('role');
  history.replaceState(history.state, '', url.toString().replace('read=', 'read'));
}

function shareLink(role: string): string {
  const url = new URL(location.origin + location.pathname);
  url.searchParams.set('read', '');
  if (role) url.searchParams.set('role', role);
  url.hash = 'cv';
  return url.toString().replace('read=', 'read');
}

function ago(iso: string | null): string {
  if (!iso) return '';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function SourceChip({ s }: { s: CvSource }) {
  const state = s.ok ? 'ok' : s.updated ? 'stale' : 'off';
  const when = s.ok ? ago(s.updated) : s.note || 'Not set up';
  return (
    <li className={`cv-source ${state}`} title={s.note || undefined}>
      <span className="dot" aria-hidden />
      {s.label}
      <span className="when">{s.ok ? `updated ${when}` : when}</span>
    </li>
  );
}

/**
 * The CV, compiled by the server at this moment from every source and tailored to the role typed
 * here. Nothing is written by hand for each role: the engine ranks real entries and lays them out.
 */
export function CvView() {
  const [role, setRole] = useState(roleFromUrl);
  const [draft, setDraft] = useState(role);
  const [cv, setCv] = useState<CvData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const ctl = new AbortController();
    setLoading(true);
    setError('');
    writeRole(role);
    fetchCv(role, ctl.signal)
      .then((d) => {
        setCv(d);
        // Only which known role matched, never the words someone typed.
        track('view-cv', { role: d.role.custom ? 'custom' : d.role.key });
        // The CV shows at once; the AI wording of the summary follows if it passes the fact check.
        if (d.summarySource === 'template') {
          fetchCvSummary(role, ctl.signal)
            .then((s) => {
              if (s.summarySource === 'ai') setCv((c) => (c ? { ...c, ...s } : c));
            })
            .catch(() => undefined);
        }
      })
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setError(e.message);
      })
      .finally(() => {
        if (!ctl.signal.aborted) setLoading(false);
      });
    return () => ctl.abort();
  }, [role]);

  const pick = (r: string) => {
    const clean = r.trim().slice(0, ROLE_MAX);
    setDraft(clean);
    setRole(clean);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareLink(role));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      input.current?.focus();
    }
  };

  return (
    <div className="cv-view">
      <form
        className="cv-ask"
        onSubmit={(e) => {
          e.preventDefault();
          pick(draft);
        }}
      >
        <label htmlFor="cv-role">Tailor this CV for a role</label>
        <div className="cv-ask-row">
          <input
            id="cv-role"
            ref={input}
            value={draft}
            maxLength={ROLE_MAX}
            placeholder="e.g. Backend Engineer, Game Developer, AI Engineer"
            onChange={(e) => setDraft(e.target.value)}
            autoComplete="off"
          />
          <button type="submit" className="btn primary" disabled={loading && draft === role}>
            {loading && draft === role ? 'Building…' : 'Build CV'}
          </button>
        </div>
        <div className="cv-chips" aria-label="Suggested roles">
          {(cv?.suggestions ?? []).map((s) => (
            <button
              key={s.key}
              type="button"
              aria-pressed={cv?.role.key === s.key}
              className={`chip ${cv?.role.key === s.key ? 'on' : ''}`}
              onClick={() => pick(s.label)}
            >
              {s.label}
            </button>
          ))}
          {role && (
            <button type="button" className="chip ghost" onClick={() => pick('')}>
              General
            </button>
          )}
        </div>
      </form>

      {error && <p className="cv-error" role="alert">{error}</p>}

      {cv && (
        <>
          <div className="cv-actions">
            <a className="btn primary" href={cvPdfUrl(role, true)} download>
              Download PDF
            </a>
            <a className="btn" href={cvPdfUrl(role)} target="_blank" rel="noreferrer">
              Open PDF
            </a>
            <button type="button" className="btn" onClick={copy}>
              {copied ? 'Link copied' : 'Copy link'}
            </button>
          </div>
          {cv.role.custom && !cv.role.matched && (
            <p className="cv-note">
              Nothing in the record matches “{cv.role.query}” closely, so this is the general CV.
            </p>
          )}

          <article className={`cv-paper ${loading ? 'busy' : ''}`} aria-busy={loading}>
            <header>
              <h3 className="cv-name">{cv.header.name}</h3>
              <p className="cv-headline">{cv.headline}</p>
              <p className="cv-contact">
                {[cv.header.location, cv.header.email].filter(Boolean).join('  ·  ')}
                {cv.header.links.map((l) => (
                  <a key={l.url} href={l.url} target="_blank" rel="noreferrer">
                    {l.label}
                  </a>
                ))}
              </p>
            </header>

            {cv.summary && (
              <section>
                <h4>Summary</h4>
                <p>{cv.summary}</p>
              </section>
            )}

            {cv.skills.length > 0 && (
              <section>
                <h4>Skills</h4>
                {cv.skills.map((g) => (
                  <p key={g.group} className="cv-skill">
                    <b>{g.group}:</b> {g.items.join(', ')}
                  </p>
                ))}
              </section>
            )}

            {cv.experience.length > 0 && (
              <section>
                <h4>Experience</h4>
                {cv.experience.map((w) => (
                  <div key={w.org + w.role} className="cv-entry">
                    <div className="cv-row">
                      <b>{w.role}</b>
                      {w.org && <span className="org"> · {w.org}</span>}
                      <span className="when">{w.period}</span>
                    </div>
                    {w.summary && <p className="cv-sub">{w.summary}</p>}
                    {w.bullets.length > 0 && (
                      <ul>
                        {w.bullets.map((b) => (
                          <li key={b}>{b}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </section>
            )}

            {cv.projects.length > 0 && (
              <section>
                <h4>Selected projects</h4>
                {cv.projects.map((p) => (
                  <div key={p.title} className="cv-entry">
                    <div className="cv-row">
                      <b>
                        {p.url ? (
                          <a href={p.url} target="_blank" rel="noreferrer">
                            {p.title}
                          </a>
                        ) : (
                          p.title
                        )}
                      </b>
                      <span className="when">{p.year}</span>
                    </div>
                    {p.subtitle && <p className="cv-sub">{p.subtitle}</p>}
                    {p.summary && <p>{p.summary}</p>}
                    {p.bullets.length > 0 && (
                      <ul>
                        {p.bullets.map((b) => (
                          <li key={b}>{b}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </section>
            )}

            {cv.moreRepos.length > 0 && (
              <section>
                <h4>More on GitHub</h4>
                <ul>
                  {cv.moreRepos.map((r) => (
                    <li key={r.url}>
                      <a href={r.url} target="_blank" rel="noreferrer">
                        {r.title}
                      </a>
                      : {r.summary}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {cv.education.length > 0 && (
              <section>
                <h4>Education</h4>
                {cv.education.map((e) => (
                  <div key={e.org + e.role} className="cv-entry">
                    <div className="cv-row">
                      <b>{e.role || e.org}</b>
                      {e.role && <span className="org"> · {e.org}</span>}
                      <span className="when">{e.period}</span>
                    </div>
                    {e.note && <p className="cv-sub">{e.note}</p>}
                  </div>
                ))}
              </section>
            )}

            {cv.certifications.length > 0 && (
              <section>
                <h4>Certifications</h4>
                <ul>
                  {cv.certifications.map((c) => (
                    <li key={c.name}>
                      {c.url ? (
                        <a href={c.url} target="_blank" rel="noreferrer">
                          {c.name}
                        </a>
                      ) : (
                        c.name
                      )}
                      {[c.by, c.when].filter(Boolean).length > 0 && ` - ${[c.by, c.when].filter(Boolean).join(', ')}`}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {cv.awards.length > 0 && (
              <section>
                <h4>Awards</h4>
                <ul>
                  {cv.awards.map((a) => (
                    <li key={a.title}>
                      <b>{a.title}</b>
                      {a.org && `, ${a.org}`}
                      {a.period && ` (${a.period})`}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {cv.languages.length > 0 && (
              <section>
                <h4>Languages</h4>
                <p>{cv.languages.join(', ')}</p>
              </section>
            )}
          </article>

          <footer className="cv-foot">
            <p>
              Compiled {ago(cv.generatedAt)} from live sources.{' '}
              {cv.summarySource === 'ai'
                ? 'Summary worded by AI from these facts and checked so it adds no claims.'
                : 'Summary built from these facts.'}
            </p>
            <ul className="cv-sources">
              {cv.sources.map((s) => (
                <SourceChip key={s.id} s={s} />
              ))}
            </ul>
          </footer>
        </>
      )}
    </div>
  );
}
