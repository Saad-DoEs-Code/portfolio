import { useEffect, useRef, useState } from 'react';
import type { Demo } from '@/data/portfolio';
import { postStream } from '@/api/client';
import { useShowcase } from '@/store/useShowcase';
import { useAppStore } from '@/store/useAppStore';
import { audio } from '@/audio/AudioEngine';
import { track } from '@/analytics';
import { Markdown } from './Markdown';

export function LabSection() {
  const demos = useShowcase((s) => s.demos);
  const source = useShowcase((s) => s.source);
  const site = useShowcase((s) => s.site);
  const [openId, setOpenId] = useState<string | null>(demos[0]?.id ?? null);

  useEffect(() => {
    if (!demos.find((d) => d.id === openId)) setOpenId(demos[0]?.id ?? null);
  }, [demos, openId]);

  return (
    <div>
      {site.labIntro && <p className="muted">{site.labIntro}</p>}
      <p className="privacy-note">
        What you type, and the text of any page you scrape, is sent to the model provider shown on each demo to write the
        reply. This site does not save it.
      </p>
      {source === 'static' && (
        <p className="offline-note">The demo server is offline right now. You can read about each demo, but they won't run.</p>
      )}
      {demos.map((d) => (
        <article key={d.id} className={`demo ${openId === d.id ? 'open' : ''}`}>
          <button className="demo-head" onClick={() => setOpenId(openId === d.id ? null : d.id)} aria-expanded={openId === d.id}>
            <div className="meta">
              <span>{d.kind === 'chat' ? 'llm chat' : d.kind === 'scraper' ? 'scraper' : 'hosted app'}</span>
              {d.provider && d.provider !== 'mock' && <span>{d.provider === 'anthropic' ? 'claude' : d.provider}</span>}
              {d.model && d.provider !== 'mock' && <span>{d.model}</span>}
            </div>
            <h3>{d.title}</h3>
            <p>{d.tagline}</p>
          </button>
          {openId === d.id && (
            <div className="demo-body">
              {d.description && <p className="muted small">{d.description}</p>}
              {d.kind === 'chat' && <ChatDemo demo={d} disabled={source !== 'api'} />}
              {d.kind === 'scraper' && <ScraperDemo demo={d} disabled={source !== 'api'} />}
              {d.kind === 'embed' && <EmbedDemo demo={d} />}
              <div className="foot">
                <span className="tag">{d.tags.join(', ')}</span>
                {d.sourceUrl && (
                  <a href={d.sourceUrl} target="_blank" rel="noreferrer">
                    Source
                  </a>
                )}
              </div>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

function ChatDemo({ demo, disabled }: { demo: Demo; disabled: boolean }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [messages]);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy || disabled) return;
    track('run-demo', { demo: demo.id });
    setError(null);
    setNotice(null);
    setInput('');
    // Only completed turns go back to the server; a failed reply is dropped from history.
    const history = [...messages.filter((m) => m.content), { role: 'user' as const, content: q }];
    setMessages([...history, { role: 'assistant', content: '' }]);
    setBusy(true);
    audio.playBlip();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await postStream(
        `/api/demos/${demo.id}/chat/`,
        { messages: history },
        {
          onEvent: (event, data) => {
            if (event === 'delta') {
              setMessages((m) => {
                const next = m.slice();
                const last = next[next.length - 1];
                next[next.length - 1] = { ...last, content: last.content + data };
                return next;
              });
            } else if (event === 'error') setError(data);
            else if (event === 'notice') setNotice(data);
          },
        },
        ctrl.signal,
      );
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    } finally {
      setBusy(false);
      setMessages((m) => (m.length && !m[m.length - 1].content ? m.slice(0, -1) : m));
    }
  };

  return (
    <div className="chat">
      <div className="chat-log" ref={logRef} aria-live="polite">
        {messages.length === 0 && <p className="chat-empty">Ask a question, or try one of these:</p>}
        {messages.map((m, i) => (
          <div key={i} className={`bubble ${m.role}`}>
            {m.role === 'assistant' ? <Markdown text={m.content || '…'} /> : m.content}
          </div>
        ))}
      </div>
      {messages.length === 0 && demo.starters.length > 0 && (
        <div className="starters">
          {demo.starters.map((s) => (
            <button key={s} className="btn small" onClick={() => send(s)} disabled={disabled || busy}>
              {s}
            </button>
          ))}
        </div>
      )}
      {error && <p className="demo-error">{error}</p>}
      {notice && <p className="demo-notice">{notice}</p>}
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={disabled ? 'Demo server offline' : 'Type a question'}
          maxLength={2000}
          disabled={disabled}
        />
        {busy ? (
          <button type="button" className="btn" onClick={() => abortRef.current?.abort()}>
            Stop
          </button>
        ) : (
          <button type="submit" className="btn primary" disabled={disabled || !input.trim()}>
            Send
          </button>
        )}
      </form>
    </div>
  );
}

interface PageInfo {
  url: string;
  title: string;
  description: string;
  headings: string[];
  links: { href: string; text: string }[];
  linkCount: number;
  wordCount: number;
  truncated: boolean;
}

function ScraperDemo({ demo, disabled }: { demo: Demo; disabled: boolean }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState<PageInfo | null>(null);
  const [summary, setSummary] = useState('');
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() || busy || disabled) return;
    track('run-demo', { demo: demo.id });
    setBusy(true);
    setPage(null);
    setSummary('');
    setError(null);
    audio.playBlip();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await postStream(
        `/api/demos/${demo.id}/scrape/`,
        { url },
        {
          onEvent: (event, data) => {
            if (event === 'page') setPage(JSON.parse(data) as PageInfo);
            else if (event === 'delta') setSummary((s) => s + data);
            else if (event === 'error') setError(data);
          },
        },
        ctrl.signal,
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="scraper">
      <form className="chat-input" onSubmit={run}>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={disabled ? 'Demo server offline' : 'Address of a public web page'}
          inputMode="url"
          disabled={disabled}
        />
        <button type="submit" className="btn primary" disabled={disabled || busy || !url.trim()}>
          {busy ? 'Scraping…' : 'Scrape'}
        </button>
      </form>
      {error && <p className="demo-error">{error}</p>}
      {page && (
        <div className="scrape-result">
          <div className="scrape-stats">
            <span>
              words <b>{page.wordCount.toLocaleString()}</b>
            </span>
            <span>
              links <b>{page.linkCount}</b>
            </span>
            <span>
              headings <b>{page.headings.length}</b>
            </span>
          </div>
          <h5>{page.title || 'Untitled page'}</h5>
          {page.description && <p className="muted small">{page.description}</p>}
          {summary && (
            <div className="scrape-summary">
              <div className="eyebrow">summary</div>
              <Markdown text={summary} />
            </div>
          )}
          {busy && !summary && <p className="muted small">Summarising…</p>}
          {page.headings.length > 0 && (
            <details>
              <summary>Headings</summary>
              <ul>
                {page.headings.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </details>
          )}
          {page.links.length > 0 && (
            <details>
              <summary>First links</summary>
              <ul>
                {page.links.map((l) => (
                  <li key={l.href}>
                    <a href={l.href} target="_blank" rel="noreferrer nofollow">
                      {l.text}
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {page.truncated && <p className="demo-notice">Long page: only the first part was summarised.</p>}
        </div>
      )}
    </div>
  );
}

function EmbedDemo({ demo }: { demo: Demo }) {
  const setActiveEmbed = useAppStore((s) => s.setActiveEmbed);
  if (!demo.embedUrl) return <p className="muted small">Not linked yet.</p>;
  return (
    <div className="actions">
      <button className="btn primary" onClick={() => setActiveEmbed({ title: demo.title, url: demo.embedUrl! })}>
        Launch app
      </button>
      <a className="btn" href={demo.embedUrl} target="_blank" rel="noreferrer">
        New tab
      </a>
    </div>
  );
}
