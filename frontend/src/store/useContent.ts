import { create } from 'zustand';
import {
  demos as staticDemos,
  experience as staticExperience,
  games as staticGames,
  profile as staticProfile,
  projects as staticProjects,
  sideProjects as staticSideProjects,
  siteText as staticSite,
  skills as staticSkills,
  worlds as staticWorlds,
  type Demo,
  type ExperienceItem,
  type Game,
  type Profile,
  type Project,
  type SideProject,
  type SiteText,
  type SkillGroup,
  type World,
} from '@/data/portfolio';
import { fetchContent, type WorldText } from '@/api/client';

/**
 * Everything the site displays. Starts as the built-in content in portfolio.ts (the offline fallback)
 * and is replaced section by section with what you entered in the Django admin.
 */
interface ContentState {
  profile: Profile;
  site: SiteText;
  worlds: World[];
  projects: Project[];
  skills: SkillGroup[];
  experience: ExperienceItem[];
  sideProjects: SideProject[];
  games: Game[];
  demos: Demo[];
  /** 'api' once the back end answered; 'static' means we are showing the built-in fallback. */
  source: 'loading' | 'api' | 'static';
  load: () => Promise<void>;
}

/** Apply admin wording and colours onto the built-in worlds; orbits and physics stay as coded. */
function mergeWorlds(base: World[], overrides: WorldText[] | null): World[] {
  if (!overrides) return base;
  const byId = new Map(overrides.map((w) => [w.id, w]));
  return base.map((w) => {
    const o = byId.get(w.id);
    return o ? { ...w, name: o.name, label: o.label, tagline: o.tagline, colors: { ...o.colors } } : w;
  });
}

function applyDocumentMeta(profile: Profile, site: SiteText) {
  // Unchanged identity: keep the search-friendly title index.html was written with.
  if (profile.name !== staticProfile.name || profile.title !== staticProfile.title)
    document.title = `${profile.name}, ${profile.title.split(/·| and /)[0].trim() || 'portfolio'}`;
  if (site.metaDescription) {
    document.querySelector('meta[name="description"]')?.setAttribute('content', site.metaDescription);
  }
}

/** Generous: the first load overlaps shader compilation, which can block the main thread for seconds. */
const TIMEOUT_MS = 20_000;
/** While offline, try again on this schedule so the content comes alive once the back end is up. */
const RETRY_MS = [5_000, 15_000, 30_000, 60_000];

let inFlight: Promise<void> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let attempt = 0;

export const useContent = create<ContentState>((set, get) => ({
  profile: staticProfile,
  site: staticSite,
  worlds: staticWorlds,
  projects: staticProjects,
  skills: staticSkills,
  experience: staticExperience,
  sideProjects: staticSideProjects,
  games: staticGames,
  demos: staticDemos,
  source: 'loading',
  load: () => {
    // One request at a time (React's dev mode runs mount effects twice), and never after success.
    if (get().source === 'api') return Promise.resolve();
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
      try {
        const data = await fetchContent(ctrl.signal);
        const cur = get();
        const profile = data.profile ?? cur.profile;
        const site = data.site ?? cur.site;
        set({
          profile,
          site,
          worlds: mergeWorlds(staticWorlds, data.worlds),
          projects: data.projects ?? cur.projects,
          skills: data.skills ?? cur.skills,
          experience: data.experience ?? cur.experience,
          sideProjects: data.sideProjects ?? cur.sideProjects,
          games: data.games,
          demos: data.demos,
          source: 'api',
        });
        // Without admin copy, keep the title and description index.html was written with.
        if (data.profile) applyDocumentMeta(profile, site);
        attempt = 0;
      } catch {
        // A failure must never downgrade a successful load.
        if (get().source !== 'api') {
          set({ source: 'static' });
          if (!retryTimer) {
            const delay = RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)];
            attempt += 1;
            retryTimer = setTimeout(() => {
              retryTimer = null;
              void get().load();
            }, delay);
          }
        }
      } finally {
        clearTimeout(timer);
        inFlight = null;
      }
    })();
    return inFlight;
  },
}));

if (import.meta.env.DEV) (window as unknown as { __content: typeof useContent }).__content = useContent;
