import type { Demo, ExperienceItem, Game, Profile, Project, SideProject, SiteText, SkillGroup } from '@/data/portfolio';

/** Base URL of the Django back end. Empty in development (Vite proxies /api, /play, /media). */
export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') ?? '';

export const apiUrl = (path: string) => (path.startsWith('http') ? path : `${API_BASE}${path}`);

export interface Showcase {
  games: Game[];
  demos: Demo[];
}

export async function fetchShowcase(signal?: AbortSignal): Promise<Showcase> {
  const res = await fetch(apiUrl('/api/showcase/'), { signal });
  if (!res.ok) throw new Error(`showcase ${res.status}`);
  const data = (await res.json()) as Showcase;
  // Resolve relative media and play paths against the API origin for production deploys.
  const fix = (u?: string) => (u ? apiUrl(u) : undefined);
  return {
    games: data.games.map((g) => ({ ...g, playUrl: fix(g.playUrl), cover: fix(g.cover), downloadUrl: fix(g.downloadUrl) || undefined, videoUrl: g.videoUrl || undefined })),
    demos: data.demos.map((d) => ({ ...d, cover: fix(d.cover) })),
  };
}

/** Wording and colours of a world from the admin; geometry stays in portfolio.ts. */
export interface WorldText {
  id: string;
  name: string;
  label: string;
  tagline: string;
  colors: { a: string; b: string; c: string; atmosphere: string };
}

/** /api/content/: every section is null until it has rows in the admin, so the site keeps its fallback. */
export interface ContentPayload {
  profile: Profile | null;
  site: SiteText | null;
  worlds: WorldText[] | null;
  projects: Project[] | null;
  skills: SkillGroup[] | null;
  experience: ExperienceItem[] | null;
  sideProjects: SideProject[] | null;
  games: Game[];
  demos: Demo[];
}

export async function fetchContent(signal?: AbortSignal): Promise<ContentPayload> {
  const res = await fetch(apiUrl('/api/content/'), { signal });
  if (!res.ok) throw new Error(`content ${res.status}`);
  const data = (await res.json()) as ContentPayload;
  const fix = (u?: string) => (u ? apiUrl(u) : undefined);
  return {
    ...data,
    profile: data.profile && {
      ...data.profile,
      avatar: fix(data.profile.avatar),
      resumeUrl: fix(data.profile.resumeUrl),
    },
    projects: data.projects && data.projects.map((p) => ({ ...p, image: fix(p.image) })),
    games: data.games.map((g) => ({ ...g, playUrl: fix(g.playUrl), cover: fix(g.cover), downloadUrl: fix(g.downloadUrl) || undefined, videoUrl: g.videoUrl || undefined })),
    demos: data.demos.map((d) => ({ ...d, cover: fix(d.cover) })),
  };
}

export interface StreamHandlers {
  onEvent: (event: string, data: string) => void;
}

/**
 * POST JSON and read a text/event-stream response. Rejects with the server's message on 4xx/5xx.
 * Resolves when the stream ends.
 */
export async function postStream(path: string, body: unknown, handlers: StreamHandlers, signal?: AbortSignal) {
  const res = await fetch(apiUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    let message = `The demo server answered with an error (${res.status}). Try again in a minute.`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      /* not JSON */
    }
    throw new Error(message);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      let event = 'message';
      const data: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event: ')) event = line.slice(7);
        else if (line.startsWith('data: ')) data.push(line.slice(6));
      }
      handlers.onEvent(event, data.join('\n'));
    }
  }
}

/* ------------------------------------------- Leaderboard ------------------------------------------- */

export interface LeaderboardEntry {
  id: number;
  name: string;
  score: number;
  wave: number;
  won: boolean;
  date: string;
}

async function readError(res: Response) {
  try {
    const data = await res.json();
    if (data && typeof data.error === 'string') return data.error;
  } catch {
    /* not JSON */
  }
  return `Leaderboard unavailable (${res.status})`;
}

export async function fetchLeaderboard(mission: string, difficulty: string, signal?: AbortSignal): Promise<LeaderboardEntry[]> {
  const q = new URLSearchParams({ mission, difficulty });
  const res = await fetch(apiUrl(`/api/leaderboard/?${q}`), { signal });
  if (!res.ok) throw new Error(await readError(res));
  return ((await res.json()) as { entries: LeaderboardEntry[] }).entries;
}

export interface ScoreSubmission {
  mission: string;
  difficulty: string;
  name: string;
  score: number;
  wave: number;
  seconds: number;
  won: boolean;
}

export async function submitScore(body: ScoreSubmission): Promise<{ id: number; rank: number; entries: LeaderboardEntry[] }> {
  const res = await fetch(apiUrl('/api/leaderboard/'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

/** /api/cv/: the CV compiled now from the portfolio, LinkedIn export, GitHub and itch.io, curated for a role. */
export interface CvEntry {
  org: string;
  role: string;
  period: string;
  location?: string;
  summary?: string;
  note?: string;
  bullets: string[];
}
export interface CvProject {
  title: string;
  kind: 'project' | 'game' | 'repo';
  subtitle: string;
  year: string;
  summary: string;
  bullets: string[];
  url: string;
  source: string;
}
export interface CvSource {
  id: string;
  label: string;
  ok: boolean;
  updated: string | null;
  count: number;
  note: string;
}
export interface CvData {
  role: { key: string; label: string; custom: boolean; query: string; matched: boolean };
  suggestions: { key: string; label: string }[];
  generatedAt: string;
  summarySource: 'ai' | 'template';
  sources: CvSource[];
  header: { name: string; title: string; location: string; email: string; links: { label: string; url: string }[] };
  headline: string;
  summary: string;
  skills: { group: string; items: string[] }[];
  experience: CvEntry[];
  projects: CvProject[];
  moreRepos: { title: string; url: string; summary: string }[];
  education: CvEntry[];
  awards: { title: string; org: string; period: string; note: string }[];
  certifications: { name: string; by: string; when: string; url: string }[];
  languages: string[];
}

export async function fetchCv(role: string, signal?: AbortSignal): Promise<CvData> {
  const res = await fetch(apiUrl(`/api/cv/?role=${encodeURIComponent(role)}`), { signal });
  if (res.status === 429) throw new Error('Too many CV requests. Try again in a few minutes.');
  if (!res.ok) throw new Error(`The CV could not be built (${res.status}).`);
  return (await res.json()) as CvData;
}

/** The AI-worded summary, if it passes the server's fact check; may take a few seconds. */
export async function fetchCvSummary(role: string, signal?: AbortSignal): Promise<Pick<CvData, 'summary' | 'summarySource'>> {
  const res = await fetch(apiUrl(`/api/cv/summary/?role=${encodeURIComponent(role)}`), { signal });
  if (!res.ok) throw new Error(`summary ${res.status}`);
  return (await res.json()) as Pick<CvData, 'summary' | 'summarySource'>;
}

export const cvPdfUrl = (role: string, download = false) =>
  apiUrl(`/api/cv/pdf/?role=${encodeURIComponent(role)}${download ? '&download=1' : ''}`);
