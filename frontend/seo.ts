/**
 * Everything search engines read, generated at build time from src/data/portfolio.ts:
 *   - JSON-LD (who Saad ur Rehman is, and which profiles are his) in the home page and /about/
 *   - /about/, a plain HTML page with the full portfolio text, no JavaScript needed
 *   - /sitemap.xml and /robots.txt
 *
 * The 3D site hides most text behind canvas and clicks, so /about/ is what crawlers can actually read.
 */
import type { Plugin } from 'vite';
import { experience, profile, projects, sideProjects, skills } from './src/data/portfolio';

export const SITE = 'https://saadurrehman.tech';
const PERSON_ID = `${SITE}/#person`;
const FULL_NAME = profile.fullName ?? profile.name;
const JOB = 'Python Automation Engineer';
// The home page targets the short name, /about/ the full one. (Google drops a leading "About <site name> |".)
const ABOUT_TITLE = `${FULL_NAME}, ${JOB} in Multan, Pakistan`;
const ABOUT_DESCRIPTION =
  `${FULL_NAME} (Saad) is a Python automation engineer and software developer from Multan, Pakistan. ` +
  'Projects, skills, experience and contact.';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const webProfiles = profile.socials.filter((s) => s.url.startsWith('https://'));

const person = {
  '@type': 'Person',
  '@id': PERSON_ID,
  name: profile.name,
  alternateName: [FULL_NAME, 'Saad', 'Saad-DoEs-Code'],
  givenName: 'Saad',
  jobTitle: JOB,
  description: profile.bio[0],
  url: `${SITE}/`,
  email: `mailto:${profile.email}`,
  homeLocation: {
    '@type': 'Place',
    address: { '@type': 'PostalAddress', addressLocality: 'Multan', addressCountry: 'PK' },
  },
  alumniOf: {
    '@type': 'CollegeOrUniversity',
    name: 'University of Engineering and Technology, Lahore',
    url: 'https://uet.edu.pk/',
  },
  knowsAbout: ['Python', 'Web scraping', 'Browser automation', 'Data pipelines', 'Django', 'Selenium', 'OCR', 'React', 'Unity'],
  sameAs: webProfiles.map((s) => s.url),
};

const website = {
  '@type': 'WebSite',
  '@id': `${SITE}/#website`,
  url: `${SITE}/`,
  name: profile.name,
  alternateName: ['saadurrehman.tech', FULL_NAME],
  inLanguage: 'en',
  publisher: { '@id': PERSON_ID },
};

const profilePage = (updated: string) => ({
  '@type': 'ProfilePage',
  '@id': `${SITE}/about/`,
  url: `${SITE}/about/`,
  name: ABOUT_TITLE,
  isPartOf: { '@id': website['@id'] },
  mainEntity: { '@id': PERSON_ID },
  ...(updated && { dateModified: updated }),
});

const jsonLd = (...graph: object[]) =>
  `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>`;

const list = (items: string[]) => (items.length ? `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '');
const links = (items: { label: string; url: string }[] = [], title: string) =>
  items.map((l) => `<p><a href="${esc(l.url)}">${esc(title)}: ${esc(l.label)}</a></p>`).join('');

function aboutPage(updated: string): string {
  const project = (p: (typeof projects)[number]) => `
      <article>
        <h3>${esc(p.title)}</h3>
        <p class="meta">${esc(p.year)} · ${esc(p.role)}</p>
        <p>${esc(p.summary)}</p>
        ${list(p.highlights)}
        <p class="meta">${p.tags.map(esc).join(' · ')}</p>
        ${links(p.links, p.title)}
      </article>`;
  const job = (e: (typeof experience)[number]) => `
      <article>
        <h3>${esc(e.role)}</h3>
        <p class="meta">${esc(e.org)} · ${esc(e.period)}</p>
        ${e.summary ? `<p>${esc(e.summary)}</p>` : ''}
        ${list(e.bullets ?? [])}
      </article>`;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0b0914" />
    <title>${esc(ABOUT_TITLE)}</title>
    <meta name="description" content="${esc(ABOUT_DESCRIPTION)}" />
    <link rel="canonical" href="${SITE}/about/" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <meta property="og:type" content="profile" />
    <meta property="og:site_name" content="${esc(profile.name)}" />
    <meta property="og:url" content="${SITE}/about/" />
    <meta property="og:title" content="${esc(ABOUT_TITLE)}" />
    <meta property="og:description" content="${esc(ABOUT_DESCRIPTION)}" />
    <meta property="og:image" content="${SITE}/og-image.jpg" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="preload" href="/assets/fonts/barlow-condensed-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="/assets/fonts/ibm-plex-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin />
    <style>
      @font-face { font-family: 'Barlow Condensed'; font-weight: 600; font-display: swap; src: url('/assets/fonts/barlow-condensed-latin-600-normal.woff2') format('woff2'); }
      @font-face { font-family: 'IBM Plex Sans'; font-weight: 400; font-display: swap; src: url('/assets/fonts/ibm-plex-sans-latin-400-normal.woff2') format('woff2'); }
      @font-face { font-family: 'IBM Plex Sans'; font-weight: 600; font-display: swap; src: url('/assets/fonts/ibm-plex-sans-latin-600-normal.woff2') format('woff2'); }
      @font-face { font-family: 'IBM Plex Mono'; font-weight: 400; font-display: swap; src: url('/assets/fonts/ibm-plex-mono-latin-400-normal.woff2') format('woff2'); }
      * { box-sizing: border-box; }
      body { margin: 0; background: #0b0914; color: #ebe5d8; font: 16px/1.6 'IBM Plex Sans', system-ui, sans-serif; }
      main { max-width: 760px; margin: 0 auto; padding: clamp(1.5rem, 6vw, 4rem) 1.25rem; }
      h1, h2, h3 { font-family: 'Barlow Condensed', 'Arial Narrow', sans-serif; line-height: 1.1; margin: 0; }
      h1 { font-size: clamp(2.8rem, 11vw, 5rem); text-transform: uppercase; }
      h2 { font-size: 2.1rem; margin-top: 3rem; padding-top: 1.25rem; border-top: 1px solid rgba(235, 229, 216, 0.28); }
      h3 { font-size: 1.45rem; margin-top: 1.75rem; }
      a { color: #f0b453; }
      .lead { font-size: 1.15rem; }
      .meta { font: 13px/1.5 'IBM Plex Mono', monospace; color: #a9a2b3; margin: 0.35rem 0; }
      nav { display: flex; flex-wrap: wrap; gap: 0.5rem 1.5rem; margin: 1.25rem 0; }
      dt { font-weight: 600; margin-top: 0.6rem; }
      dd { margin: 0; color: #a9a2b3; }
      li { margin: 0.25rem 0; }
    </style>
    ${jsonLd(profilePage(updated), person, website)}
  </head>
  <body>
    <main>
      <header>
        <h1>${esc(FULL_NAME)}</h1>
        <p class="lead">${esc(profile.title)}. ${esc(profile.location)}.</p>
        <nav aria-label="Profiles">
          <a href="/">3D portfolio</a>
          ${webProfiles.map((s) => `<a rel="me" href="${esc(s.url)}">${esc(s.label)}</a>`).join('\n          ')}
          <a href="mailto:${esc(profile.email)}">Email</a>
        </nav>
        <p>I also go by ${esc(profile.name)}, or just Saad.</p>
        ${profile.bio.map((p) => `<p>${esc(p)}</p>`).join('\n        ')}
      </header>

      <section>
        <h2>Projects</h2>${projects.map(project).join('')}
      </section>

      <section>
        <h2>Experience and education</h2>${experience.map(job).join('')}
      </section>

      <section>
        <h2>Skills</h2>${skills
          .map(
            (g) => `
      <h3>${esc(g.group)}</h3>
      <dl>${g.items.map((i) => `<dt>${esc(i.name)}</dt><dd>${esc(i.note)}</dd>`).join('')}</dl>`,
          )
          .join('')}
      </section>

      <section>
        <h2>Side projects</h2>${sideProjects
          .map((s) => `
      <h3>${esc(s.title)}</h3>
      <p class="meta">${esc(s.when)} · ${esc(s.status)}</p>
      <p>${esc(s.blurb)}</p>`)
          .join('')}
      </section>

      <section>
        <h2>Contact</h2>
        <p>Send me the site and the data you need, and I will tell you whether it can be automated: <a href="mailto:${esc(profile.email)}">${esc(profile.email)}</a></p>
      </section>
    </main>
  </body>
</html>
`;
}

const sitemap = (updated: string) => {
  const lastmod = updated && `<lastmod>${updated}</lastmod>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE}/</loc>${lastmod}</url>
  <url><loc>${SITE}/about/</loc>${lastmod}</url>
</urlset>
`;
};

const robots = `User-agent: *
Allow: /

Sitemap: ${SITE}/sitemap.xml
`;

/**
 * Self-hosted Umami (deploy/UMAMI.md). The host name must match the Content-Security-Policy in deploy/nginx/portfolio_maps.conf.
 * async, so a slow or blocked analytics server never holds the site up.
 */
const umamiTags = (id: string) =>
  `<script defer src="/analytics.js"></script>
    <script async src="https://stats.${new URL(SITE).hostname}/insights.js" data-website-id="${esc(id)}" data-domains="${new URL(SITE).hostname}" data-exclude-hash="true" data-do-not-track="true" data-before-send="portfolioBeforeSend"></script>`;

/** `updated`: ISO date of the last content change, or '' when unknown. */
export function seo(umamiId = '', updated = ''): Plugin {
  const withAnalytics = (html: string) => (umamiId ? html.replace('</head>', () => `  ${umamiTags(umamiId)}\n  </head>`) : html);
  const files: Record<string, { type: string; body: () => string }> = {
    'about/index.html': { type: 'text/html', body: () => withAnalytics(aboutPage(updated)) },
    'sitemap.xml': { type: 'application/xml', body: () => sitemap(updated) },
    'robots.txt': { type: 'text/plain', body: () => robots },
  };
  return {
    name: 'portfolio-seo',
    transformIndexHtml: (html) => withAnalytics(html.replace('<!-- seo:json-ld -->', () => jsonLd(website, person))),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.originalUrl ?? '').split('?')[0].slice(1).replace(/^about\/?$/, 'about/index.html');
        const file = files[path];
        if (!file) return next();
        res.setHeader('Content-Type', `${file.type}; charset=utf-8`);
        res.end(file.body());
      });
    },
    generateBundle() {
      for (const [fileName, f] of Object.entries(files)) this.emitFile({ type: 'asset', fileName, source: f.body() });
    },
  };
}
