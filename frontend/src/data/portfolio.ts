/**
 * Single source of truth for all portfolio content.
 *
 * This file is shaped to match the JSON the Django backend will serve later
 * (profile, worlds, projects, skills, experience, games). When the API exists,
 * swap the static export for a fetch and keep the types.
 */

export type SectionId = 'about' | 'projects' | 'skills' | 'experience' | 'arcade' | 'lab' | 'bastion' | 'vault';

export type WorldKind = 'terra' | 'gas' | 'lava' | 'ice' | 'station';

export interface World {
  id: SectionId;
  /** In-fiction planet name. */
  name: string;
  /** What the section is actually about. */
  label: string;
  tagline: string;
  kind: WorldKind;
  orbitRadius: number;
  /** Radians per second. Keep small so docking stays stable. */
  orbitSpeed: number;
  startAngle: number;
  radius: number;
  tilt: number;
  spin: number;
  colors: { a: string; b: string; c: string; atmosphere: string };
  rings?: { inner: number; outer: number; color: string };
  moons?: number;
  seed: number;
  /** Root note in Hz for this world's chimes (orbit entry, docking, flyby). */
  note: number;
  /** Hidden worlds only appear once the visitor has collected enough ore fragments. */
  hidden?: boolean;
}

export interface SideProject {
  id: string;
  title: string;
  when: string;
  blurb: string;
  status: 'shipped' | 'prototype' | 'abandoned' | 'jam';
  url?: string;
}

/** How many ore fragments unlock the hidden world. */
export const FRAGMENTS_TO_UNLOCK = 10;

/** A long-period comet on a tilted ellipse with the sun at one focus. Distances in scene units. */
export const comet = {
  name: 'Comet Wren',
  /** Semi-major axis and eccentricity: perihelion a(1-e), aphelion a(1+e). */
  a: 105,
  e: 0.8,
  /** Orbit tilt from the planets' plane, radians. */
  inclination: 0.38,
  /** Rotation of the ellipse within its plane, radians. */
  argPeriapsis: 1.2,
  /** One full orbit, seconds. */
  periodSeconds: 320,
  /** Starting mean anomaly so it is already inbound when the site loads. */
  phase: 4.9,
  note: 987.77,
  /** Catch radius: fly this close to the nucleus. */
  catchRadius: 5,
};

export interface Profile {
  name: string;
  /** Heads the generated CV and the /about/ page. */
  fullName?: string;
  handle: string;
  title: string;
  tagline: string;
  bio: string[];
  location: string;
  email: string;
  avatar?: string;
  resumeUrl?: string;
  socials: { label: string; url: string; icon: 'github' | 'linkedin' | 'itch' | 'youtube' | 'x' | 'mail' }[];
  funFacts: string[];
}

export interface Project {
  id: string;
  title: string;
  engine: 'Python' | 'Web' | 'C++' | 'Unity' | 'Unreal' | 'Other';
  role: string;
  year: string;
  summary: string;
  highlights: string[];
  tags: string[];
  image?: string;
  links?: { label: string; url: string }[];
  featured?: boolean;
}

export interface SkillGroup {
  group: string;
  /** name + a short, honest note: years, what you shipped with it, or how you use it. */
  items: { name: string; note: string }[];
}

export interface ExperienceItem {
  id: string;
  kind: 'work' | 'education' | 'award';
  org: string;
  role: string;
  period: string;
  summary: string;
  bullets?: string[];
}

export interface Game {
  id: string;
  title: string;
  engine: string;
  genre: string;
  blurb: string;
  controls: string;
  /** Path to a Unity WebGL build's index.html served from /public/games. */
  playUrl?: string;
  /** For Unreal (no official HTML5 export): a download + a video. */
  downloadUrl?: string;
  videoUrl?: string;
  cover?: string;
  aspect?: number;
}

/** A live demo in the AI Lab. Mirrors the Django `Demo` model as served by /api/showcase/. */
export interface Demo {
  id: string;
  title: string;
  kind: 'chat' | 'scraper' | 'embed';
  tagline: string;
  description: string;
  tags: string[];
  sourceUrl?: string;
  cover?: string;
  starters: string[];
  provider?: string;
  model?: string;
  embedUrl?: string;
  rateLimitPerHour?: number;
}

/** Page copy that isn't a list. Mirrors the admin's "Site profile and copy" page. */
export interface SiteText {
  menuLabel: string;
  menuIntro: string;
  metaDescription: string;
  aboutLinksHeading: string;
  aboutExtraHeading: string;
  arcadeIntro: string;
  labIntro: string;
  vaultIntro: string;
  contactHeading: string;
  contactNote: string;
  contactElsewhereHeading: string;
  cometName: string;
  fragmentsToUnlock: number;
}

export const siteText: SiteText = {
  menuLabel: 'Orbital portfolio',
  menuIntro: 'A small solar system of my work. Each world is a section.',
  metaDescription:
    'Saad ur Rehman is a Python automation engineer in Multan, Pakistan. He builds web scrapers, data pipelines and Django platforms. Explore his playable 3D portfolio.',
  aboutLinksHeading: 'Links',
  aboutExtraHeading: 'Off duty',
  arcadeIntro:
    'Small games I have built in Unity. Builds run here in the browser once they are uploaded; until then each one has a short description.',
  labIntro: 'Things I build with LLMs and scrapers, running live on my own back end. Each demo is rate limited, so be nice.',
  vaultIntro:
    'You found the vault. These are prototypes and experiments that are not ready for the main list yet.',
  contactHeading: 'Say hello',
  contactNote: 'Send me the site and the data you need, and I will tell you whether it can be automated.',
  contactElsewhereHeading: 'Elsewhere',
  cometName: 'Comet Wren',
  fragmentsToUnlock: 10,
};

export const profile: Profile = {
  name: 'Saad ur Rehman',
  fullName: 'Muhammad Saad ur Rehman',
  handle: '@saad.does.code',
  title: 'Python automation engineer and software developer',
  tagline: 'I build systems that run on their own.',
  bio: [
    'I build software that keeps working when nobody is watching: scrapers and data pipelines that run on a schedule, recover from failures and deliver clean data, and web platforms that businesses run on every day.',
    'Since 2024 I have freelanced for US clients, mostly in real estate, turning manual copy-paste work across government portals into unattended pipelines on Linux servers. I also built and run the website of a medical-supplies distributor in Multan.',
    'Games are where I started. I interned in game development at KICS, UET Lahore, and I still prototype in Unity, which is why this site is a small solar system. I studied Computer Science at UET Lahore and I am now doing an MS in Computer Science.',
  ],
  location: 'Multan, Pakistan, working remotely',
  email: 'saad.does.code@gmail.com',
  socials: [
    { label: 'GitHub', url: 'https://github.com/Saad-DoEs-Code', icon: 'github' },
    { label: 'LinkedIn', url: 'https://www.linkedin.com/in/saad-does-code/', icon: 'linkedin' },
    { label: 'Email', url: 'mailto:saad.does.code@gmail.com', icon: 'mail' },
  ],
  funFacts: [
    'Currently playing: COD Modern Warfare 4',
    'Favourite game of all time: NFS Payback',
    'Open to freelance and full-time roles, remote or on site.',
  ],
};

export const worlds: World[] = [
  {
    id: 'about',
    name: 'Terra Nova',
    label: 'About',
    tagline: 'Who I am and what I do.',
    kind: 'terra',
    orbitRadius: 24,
    orbitSpeed: 0.035,
    startAngle: 0.4,
    radius: 2.4,
    tilt: 0.35,
    spin: 0.12,
    colors: { a: '#1b4fa8', b: '#2ea86b', c: '#e9f5ff', atmosphere: '#5ec8ff' },
    moons: 1,
    seed: 11.3,
    note: 523.25,
  },
  {
    id: 'skills',
    name: 'Forge',
    label: 'Skills',
    tagline: 'Languages, tools, and what I use them for.',
    kind: 'lava',
    orbitRadius: 36,
    orbitSpeed: 0.028,
    startAngle: 2.6,
    radius: 1.9,
    tilt: 0.15,
    spin: 0.18,
    colors: { a: '#2a0f0a', b: '#ff6a1f', c: '#ffd36b', atmosphere: '#ff8c42' },
    seed: 4.7,
    note: 392.0,
  },
  {
    id: 'arcade',
    name: 'Station Arcadia',
    label: 'Arcade',
    tagline: 'Small games I have built. Play them here.',
    kind: 'station',
    orbitRadius: 46,
    orbitSpeed: 0.024,
    startAngle: 4.4,
    radius: 2.2,
    tilt: 0,
    spin: 0.25,
    colors: { a: '#8a94b8', b: '#2b2f4a', c: '#ffd166', atmosphere: '#7cf5ff' },
    seed: 1,
    note: 659.25,
  },
  {
    id: 'lab',
    name: 'Relay',
    label: 'AI Lab',
    tagline: 'Live LLM and web-scraping demos. Try them.',
    kind: 'gas',
    // Shares Forge's orbit on the far side of the sun, like a Trojan partner.
    orbitRadius: 36,
    orbitSpeed: 0.028,
    startAngle: 2.6 + Math.PI,
    radius: 2.0,
    tilt: 0.3,
    spin: 0.14,
    colors: { a: '#0b3a3a', b: '#3fd6b0', c: '#e6fff6', atmosphere: '#5ff2c8' },
    moons: 1,
    seed: 6.1,
    note: 349.23,
  },
  {
    id: 'projects',
    name: 'Kronos',
    label: 'Projects',
    tagline: 'Selected work, newest first.',
    kind: 'gas',
    orbitRadius: 62,
    orbitSpeed: 0.018,
    startAngle: 1.5,
    radius: 4.6,
    tilt: 0.45,
    spin: 0.08,
    colors: { a: '#4a2a8a', b: '#b58cff', c: '#ffd166', atmosphere: '#c89bff' },
    rings: { inner: 6.2, outer: 9.4, color: '#e4cfa0' },
    moons: 2,
    seed: 7.9,
    note: 293.66,
  },
  {
    id: 'experience',
    name: 'Gemini Prime',
    label: 'Experience & Contact',
    tagline: 'Where I have worked, and how to reach me.',
    kind: 'ice',
    orbitRadius: 80,
    orbitSpeed: 0.014,
    startAngle: 5.6,
    radius: 2.1,
    tilt: 0.25,
    spin: 0.1,
    colors: { a: '#0f3a6b', b: '#8fe3ff', c: '#ffffff', atmosphere: '#9ad9ff' },
    moons: 2,
    seed: 3.2,
    note: 440.0,
  },
  {
    id: 'bastion',
    name: 'Bastion',
    label: 'Missions',
    tagline: 'A fortified moon. Pick a mission and fight.',
    kind: 'lava',
    orbitRadius: 108,
    orbitSpeed: 0.009,
    startAngle: 0.9,
    radius: 2.3,
    tilt: 0.2,
    spin: 0.06,
    colors: { a: '#1a1216', b: '#8f2d2d', c: '#ffb347', atmosphere: '#ff5d5d' },
    rings: { inner: 3.4, outer: 4.6, color: '#6b5a5a' },
    seed: 13.7,
    note: 261.63,
  },
  {
    id: 'vault',
    name: 'The Vault',
    label: 'Side projects',
    tagline: 'Prototypes and experiments.',
    kind: 'terra',
    orbitRadius: 96,
    orbitSpeed: 0.011,
    startAngle: 2.2,
    radius: 1.5,
    tilt: 0.6,
    spin: 0.2,
    colors: { a: '#1d1b26', b: '#3b3744', c: '#6a6475', atmosphere: '#f0b453' },
    seed: 9.4,
    note: 587.33,
    hidden: true,
  },
];

export const sideProjects: SideProject[] = [
  {
    id: 'sandtable-warfront',
    title: 'SANDTABLE: Warfront',
    when: 'Dec 2026',
    blurb:
      'A multiplayer AR tabletop war game for Android: players share one battlefield on a real table. Unity 6, AR Foundation and Netcode for GameObjects. First phone test done.',
    status: 'prototype',
  },
  {
    id: 'afterglow',
    title: 'Afterglow',
    when: 'Nov 2026',
    blurb: 'A story game for Android in Unity 6 (URP). The story bible is written and chapter one is greyboxed.',
    status: 'prototype',
  },
  {
    id: 'distribution-erp',
    title: 'Distribution ERP',
    when: 'May 2026',
    blurb:
      'Back office for a medical distributor. One sale checks credit, issues stock by expiry date (FEFO) and posts double-entry ledger lines in a single transaction. Django REST API, PyQt6 desktop client, clean architecture.',
    status: 'prototype',
  },
];

export const projects: Project[] = [
  {
    id: 'property-violation-pipeline',
    title: 'Automated Property Violation Pipeline',
    engine: 'Python',
    role: 'Sole developer: scraping, back end and deployment',
    year: '2024 – now',
    summary:
      'Every week, new code-violation cases from a US city’s permit portal are matched to the property owners in county records and emailed as a clean Excel report. It replaced a manual process across two government websites with no APIs, and runs unattended on a Linux server for a real-estate client.',
    highlights: [
      'Two phases: Selenium works through a JavaScript-heavy permit portal, then a fast HTTP scraper adds owner names and mailing addresses',
      'Built to run unattended: retries, a circuit breaker when a site is down, a nightly catch-up run and rate-limited failure alerts',
      'Grew from a desktop tool into a Django dashboard with run history, live logs and settings you can change at runtime',
      'Deployed with Celery, Redis, Nginx and systemd on a Linux VPS',
    ],
    tags: ['Python', 'Selenium', 'Django', 'Celery', 'Redis', 'Linux'],
    featured: true,
  },
  {
    id: 'lien-ocr-pipeline',
    title: 'County Lien Records OCR Pipeline',
    engine: 'Python',
    role: 'Sole developer: data pipeline, OCR and dashboard',
    year: '2026',
    summary:
      'Collects every new code-violation lien recorded in a US county, with the property address, lien amount and case number. The county website blocks automation, so instead of fighting it I used the county’s official public data feed, which publishes the same records daily.',
    highlights: [
      'Filters the daily index first, then pulls only the needed scanned pages from a ~450 MB daily archive',
      'OCR extracts amounts, addresses, case and parcel numbers into a filtered CSV',
      'Processes only new documents each run, and a coverage tracker makes sure no recording day is missed',
      'Django dashboard to preview, run and download jobs',
    ],
    tags: ['Python', 'OCR', 'Data pipelines', 'Django', 'Celery'],
    featured: true,
  },
  {
    id: 'assam-healthcare',
    title: 'Assam Healthcare website',
    engine: 'Web',
    role: 'Sole developer, from build to deployment',
    year: '2026',
    summary:
      'The website of a medical-supplies distributor in Multan. Hospitals and clinics browse the catalogue and request one quotation for many products. Prices never appear online, and staff run the whole site from the admin.',
    highlights: [
      'Multi-product quotation requests, with screening that flags enquiries likely to come from competitors',
      'Catalogue with brands, categories and variants, loaded through a validating batch importer',
      'Technical SEO: structured data, sitemap, canonical rules and share images for every page',
      'Content security policy, rate limiting, accessibility fixes and about 350 automated tests',
      'Self-deployed on a VPS with Nginx, Gunicorn and HTTPS',
    ],
    tags: ['Django', 'Python', 'Tailwind CSS', 'JavaScript', 'SEO'],
    links: [{ label: 'Visit site', url: 'https://assamhealthcare.pk' }],
    featured: true,
  },
  {
    id: 'inventory-analytics',
    title: 'Inventory Analytics & Demand Letters',
    engine: 'Python',
    role: 'Sole developer',
    year: '2026',
    summary:
      'A desktop tool for a medical-supplies distributor. It cleans messy accounting-ledger exports and turns them into reorder reports, sales and stock analysis, and ready-to-send PDF demand letters for each supplier.',
    highlights: [
      'Reorder points from average daily sales, supplier lead time and safety stock',
      'Sales trends, slow movers and ABC stock classification with interactive charts',
      'A PDF demand letter per supplier, with the columns you choose',
      'Packaged as a Windows app, with optional monthly scheduled reports',
    ],
    tags: ['Python', 'pandas', 'Streamlit', 'Plotly', 'ReportLab'],
  },
  {
    id: 'delivery-diagnostics-console',
    title: 'Delivery Diagnostics Console',
    engine: 'Web',
    role: 'Lead developer with DevInfantry, for a US client',
    year: '2026',
    summary:
      'A read-only console that answers one question for a subscription product: what happened to this subscriber’s daily email, and why? It reads raw delivery events, works out each outcome and explains it in plain language, without trusting the data blindly.',
    highlights: [
      'Validates the event data first and keeps malformed or incomplete events separate instead of guessing',
      'Classifies every delivery as success, failed, skipped, incomplete or unknown, with an evidence-backed explanation',
      'Subscriber search and outcome filters, with full chronological event histories',
      'A controlled error page when the data is missing or broken, and 76 automated tests including acceptance tests',
    ],
    tags: ['Django', 'Python', 'Data validation', 'Testing'],
  },
  {
    id: 'introsort',
    title: 'Introsort, reproduced',
    engine: 'C++',
    role: 'University project for Analysis of Algorithms',
    year: '2026',
    summary:
      'A C++17 implementation of Musser’s 1997 paper on introspective sorting, with the adversarial inputs from the paper and experiments that check its claims.',
    highlights: [
      'Header-only library with introsort and the median-of-3 quicksort and heapsort baselines',
      'Generators for the paper’s “median-of-3 killer” and “two-faced” sequences',
      'Counts comparisons and assignments as the paper does; 2,790 checks confirm its theorems',
      'On the killer input with 100,000 elements: quicksort about 483 ms, introsort about 6 ms',
    ],
    tags: ['C++17', 'CMake', 'Algorithms'],
  },
  {
    id: 'graph-news-classifier',
    title: 'Graph-based news classification',
    engine: 'Python',
    role: 'University project for Graph Theory',
    year: '2024',
    summary:
      'Scrapes news articles in three categories, turns each article into a word graph and compares articles by how similar their graphs are.',
    highlights: [
      'Scraper built with Requests and BeautifulSoup',
      'NLTK cleaning and keyword extraction',
      'Word-adjacency graphs with networkx, compared by graph edit distance',
      'The distance matrix is the basis for nearest-neighbour (KNN) classification',
    ],
    tags: ['Python', 'NLTK', 'networkx', 'Web scraping'],
    links: [{ label: 'GitHub', url: 'https://github.com/Saad-DoEs-Code/Graph-Theory-Sem-6' }],
  },
  {
    id: 'this-site',
    title: 'Orbital Portfolio',
    engine: 'Web',
    role: 'Design & development',
    year: '2026',
    summary:
      'The site you are flying through: a small solar system built with React Three Fiber, and a Django back end that serves the content, runs live LLM and scraping demos, and hosts playable game builds.',
    highlights: [
      'Procedural GLSL planets and a chase-camera flight model, with touch controls',
      'Every piece of text on the site is editable from the Django admin',
      'Streaming LLM demos with per-visitor rate limits',
      'Self-deployed on a VPS with Nginx, Gunicorn and HTTPS',
    ],
    tags: ['TypeScript', 'React Three Fiber', 'GLSL', 'Django'],
    links: [{ label: 'GitHub', url: 'https://github.com/Saad-DoEs-Code/portfolio' }],
  },
];

export const skills: SkillGroup[] = [
  {
    group: 'Automation & data',
    items: [
      { name: 'Python', note: 'My main language. Every client pipeline is written in it.' },
      { name: 'Selenium', note: 'JavaScript-heavy government portals, run unattended on a server.' },
      { name: 'Requests & BeautifulSoup', note: 'Fast HTTP scrapers that run alongside the browser ones.' },
      { name: 'pandas & Excel', note: 'Cleaning, deduplicating and formatting what clients receive.' },
      { name: 'OCR', note: 'RapidOCR and Tesseract on scanned public records.' },
    ],
  },
  {
    group: 'Back end & web',
    items: [
      { name: 'Django', note: 'Client platforms, dashboards, and this site’s API and admin.' },
      { name: 'Django REST Framework', note: 'APIs for desktop and web clients.' },
      { name: 'Celery & Redis', note: 'Scheduled jobs, retries and circuit breakers.' },
      { name: 'React & TypeScript', note: 'Front ends, including this one.' },
      { name: 'SQL', note: 'SQLite and PostgreSQL.' },
    ],
  },
  {
    group: 'Servers',
    items: [
      { name: 'Linux VPS', note: 'Nginx, Gunicorn, systemd, cron and HTTPS. I deploy what I build.' },
      { name: 'PyInstaller', note: 'Windows apps for clients who want a desktop tool.' },
    ],
  },
  {
    group: 'AI',
    items: [
      { name: 'LLM APIs', note: 'Groq, Claude, OpenAI and Gemini. Streaming demos in the AI Lab.' },
      { name: 'NLP', note: 'NLTK, networkx and scikit-learn in university projects.' },
    ],
  },
  {
    group: 'Games',
    items: [
      { name: 'Unity', note: 'C#, physics, multiplayer and AR prototypes. Game development internship at KICS.' },
      { name: 'Three.js', note: 'This site: custom shaders and a small flight model.' },
      { name: 'Unreal Engine', note: 'Learning.' },
    ],
  },
  {
    group: 'Foundations',
    items: [
      { name: 'C++ and C#', note: 'Algorithms coursework, Unity and desktop tools.' },
      { name: 'Algorithms & data structures', note: 'Including reproducing a published sorting paper.' },
      { name: 'Design patterns & clean architecture', note: 'Repository pattern, layered services, typed entities.' },
    ],
  },
];

export const experience: ExperienceItem[] = [
  {
    id: 'freelance',
    kind: 'work',
    org: 'Self-employed',
    role: 'Freelance Python Automation Engineer',
    period: 'May 2024 - Present',
    summary:
      'Web scraping and automation for US clients, mainly in real estate. I build pipelines that run unattended on a server and deliver clean reports on a schedule.',
    bullets: [
      'Automated property violation pipeline: weekly, owner-matched leads from a city portal and county records',
      'County lien records OCR pipeline built on the county’s official public data feed',
      'Took the main pipeline from desktop tools to a Django + Celery platform on a Linux VPS',
      'Delivery diagnostics console for a US client, built with the DevInfantry team',
      'Built and run the website of a medical-supplies distributor in Multan',
    ],
  },
  {
    id: 'kics',
    kind: 'work',
    org: 'Al-Khawarizmi Institute of Computer Science (KICS), UET Lahore',
    role: 'Game Development Intern',
    period: 'Sep 2023 - Mar 2024',
    summary: 'On-site internship in game development with Unity, C# and object-oriented design.',
  },
  {
    id: 'ms',
    kind: 'education',
    org: 'Postgraduate study',
    role: 'MS Computer Science',
    period: 'In progress',
    summary: '',
  },
  {
    id: 'uet',
    kind: 'education',
    org: 'University of Engineering and Technology, Lahore',
    role: 'BS Computer Science',
    period: '2021 - 2025',
    summary: 'Algorithms, AI, networks, software engineering and graph theory.',
  },
];

export const games: Game[] = [
  {
    id: 'rocket-boost',
    title: 'Rocket Boost',
    engine: 'Unity',
    genre: 'Physics flyer',
    blurb: 'Thrust and steer a rocket through three obstacle levels without touching the walls. Built while following a Unity course.',
    controls: 'Space to thrust, Left and Right arrows to rotate',
    // Put the Unity WebGL build in public/games/rocket-boost/ (or upload it in the admin) and set:
    // playUrl: '/games/rocket-boost/index.html',
    aspect: 16 / 9,
  },
  {
    id: 'obstacle-dodge',
    title: 'Obstacle Dodge',
    engine: 'Unity',
    genre: 'Obstacle course',
    blurb: 'Dodge spinners, falling blocks and projectiles on the way to the finish. My first Unity game, from a course.',
    controls: 'WASD or arrow keys to move',
    aspect: 16 / 9,
  },
];

/** Shown when the back end is not reachable; the runners need the back end to work. */
export const demos: Demo[] = [
  {
    id: 'ask-saad',
    title: 'Ask about Saad',
    kind: 'chat',
    tagline: 'An LLM-powered guide to my work. Ask it anything a client or recruiter would.',
    description: 'Streams tokens live through my Django back end.',
    tags: ['LLM API', 'Django', 'SSE streaming'],
    starters: ['What does Saad automate?', 'How does he keep scrapers running?', 'Has he built anything in Unity?'],
  },
  {
    id: 'site-summarizer',
    title: 'Website summarizer',
    kind: 'scraper',
    tagline: 'Paste any public URL. I scrape it, then an LLM summarises it.',
    description: 'Requests + BeautifulSoup pull the page, then an LLM writes a short summary.',
    tags: ['Web scraping', 'BeautifulSoup', 'LLM API'],
    starters: [],
  },
];

export const SUN = {
  radius: 6,
  color: '#ffb347',
  core: '#fff2c4',
};

export const controlsHelp = {
  desktop: [
    ['Click a world', 'Autopilot there'],
    ['W / S', 'Thrust / brake'],
    ['A / D', 'Yaw'],
    ['↑ / ↓', 'Climb / dive'],
    ['Mouse drag', 'Look around'],
    ['V', 'Mouse flight: the cursor steers, click fires, right-click boosts. Shots lean toward the cursor'],
    ['Shift', 'Boost. Hold it while aimed at a world, or a far body on the compass, to warp'],
    ['Space', 'Fire'],
    ['L', "Ship's log: badges, paints"],
    ['P', 'Photo mode (pause in a mission)'],
    ['O', 'Other pilots online; start a race there'],
    ['J', 'Join a race when one opens'],
    ['C', 'Challenge the pilot ahead to a duel'],
    ['1 – 4', 'Quick messages to other pilots'],
    ['Esc', 'Cancel autopilot / close'],
    ['Gamepad', 'Left stick to fly, right stick to look, RT to fire, Start to pause'],
  ],
  touch: [
    ['Tap a world', 'Autopilot there'],
    ['Left stick', 'Up to fly, sideways to turn, push fully up to boost'],
    ['Second finger', 'Drag anywhere to look around'],
    ['Fire / Warp', 'Hold; warp appears when a world or a far body is ahead'],
    ['LOG / camera', "Ship's log and photo mode"],
    ['Pilots button', 'See who else is flying, duel them or start a race'],
  ],
};
