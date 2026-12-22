/**
 * Single source of truth for all portfolio content.
 *
 * This file is shaped to match the JSON the Django backend will serve later
 * (profile, worlds, projects, skills, experience, games). When the API exists,
 * swap the static export for a fetch and keep the types.
 */

export type SectionId = 'about' | 'projects' | 'skills' | 'experience' | 'arcade' | 'lab' | 'vault';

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
  engine: 'Unity' | 'Unreal' | 'Web' | 'Other';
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
  metaDescription: 'Saad: software engineer and Unity / Unreal game developer. Fly through my solar system.',
  aboutLinksHeading: 'Links',
  aboutExtraHeading: 'Off duty',
  arcadeIntro:
    'Unity builds run here in the browser. Unreal projects are downloads with a short video, since Unreal has no browser export.',
  labIntro: 'Things I build with LLMs and scrapers, running live on my own back end. Each demo is rate limited, so be nice.',
  vaultIntro:
    'You found the vault. This is the stuff that does not make the main list: jam entries, half-built prototypes, and a tool or two I still use.',
  contactHeading: 'Say hello',
  contactNote: 'Opens your mail app for now.',
  contactElsewhereHeading: 'Elsewhere',
  cometName: 'Comet Wren',
  fragmentsToUnlock: 10,
};

export const profile: Profile = {
  name: 'Saad',
  handle: '@thenoumandev',
  title: 'Software Engineer · Unity & Unreal Developer',
  tagline: 'Games, simulations, and the tools behind them.',
  bio: [
    'I am a software engineer working mostly in Unity and Unreal Engine. Most of my time goes into gameplay systems, physics, and the editor tooling that lets a small team move fast.',
    'Outside of client work I keep a few personal projects going, usually something to do with orbits, procedural terrain, or making a build smaller than it has any right to be.',
    'This site is a small solar system. Each world is a section. Fly around if you like, or use the list on the left.',
  ],
  location: 'City, Country',
  email: 'thenoumandev@gmail.com',
  resumeUrl: '#',
  socials: [
    { label: 'GitHub', url: 'https://github.com/', icon: 'github' },
    { label: 'LinkedIn', url: 'https://linkedin.com/', icon: 'linkedin' },
    { label: 'itch.io', url: 'https://itch.io/', icon: 'itch' },
    { label: 'YouTube', url: 'https://youtube.com/', icon: 'youtube' },
    { label: 'Email', url: 'mailto:thenoumandev@gmail.com', icon: 'mail' },
  ],
  funFacts: [
    'Currently playing: (fill in)',
    'Favourite game of all time: (fill in)',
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
    tagline: 'Engines, languages, and what I use them for.',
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
    tagline: 'Playable builds of my games.',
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
    id: 'vault',
    name: 'The Vault',
    label: 'Side projects',
    tagline: 'Jam games, prototypes, and things that never shipped.',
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
    id: 'gravity-golf',
    title: 'Gravity Golf',
    when: '2024 jam',
    blurb: 'Putt a ball between planets. The hole is on the moon. 48 hours, one mechanic, surprisingly replayable.',
    status: 'jam',
  },
  {
    id: 'voxel-caves',
    title: 'Voxel Caves',
    when: '2023',
    blurb: 'Marching-cubes cave generator with a flashlight and a lot of spiders. Stalled at the art pass.',
    status: 'abandoned',
  },
  {
    id: 'rig-tool',
    title: 'Quick Rig',
    when: '2023',
    blurb: 'Unity editor tool that builds a humanoid ragdoll from a skeleton in one click. Used it on three projects.',
    status: 'shipped',
  },
  {
    id: 'orbit-cam',
    title: 'Orbit Cam',
    when: '2025',
    blurb: 'Cinematic orbit camera for Unreal with keyframed easing. The camera in this site is its smaller cousin.',
    status: 'prototype',
  },
];

export const projects: Project[] = [
  {
    id: 'asteroid-rush',
    title: 'Asteroid Rush',
    engine: 'Unity',
    role: 'Solo developer',
    year: '2025',
    summary: 'A fast arcade shooter where every asteroid you break feeds a procedural scoring system that adapts difficulty in real time.',
    highlights: ['Object pooling for 500+ projectiles at 60 fps', 'Procedural asteroid meshes via noise displacement', 'WebGL build under 12 MB'],
    tags: ['Unity', 'C#', 'Shader Graph', 'WebGL'],
    featured: true,
    links: [{ label: 'Play in Arcade', url: '#arcade' }],
  },
  {
    id: 'hollow-reach',
    title: 'Hollow Reach',
    engine: 'Unreal',
    role: 'Gameplay & tech programmer',
    year: '2024',
    summary: 'A first-person exploration prototype set on a derelict mining station, built around a modular interaction system.',
    highlights: ['Blueprint + C++ hybrid interaction framework', 'Lumen-lit interiors with dynamic power states', 'Custom save system'],
    tags: ['Unreal 5', 'C++', 'Blueprints', 'Lumen'],
    featured: true,
    links: [{ label: 'Watch trailer', url: '#' }],
  },
  {
    id: 'orbit-sim',
    title: 'Orbit Sim',
    engine: 'Unity',
    role: 'Solo developer',
    year: '2024',
    summary: 'An n-body gravity sandbox. Drop planets, give them velocity, watch systems form or fall apart.',
    highlights: ['Velocity Verlet integration', 'Predictive trajectory lines', 'Burst-compiled jobs'],
    tags: ['Unity', 'DOTS', 'Physics'],
  },
  {
    id: 'this-site',
    title: 'Orbital Portfolio',
    engine: 'Web',
    role: 'Design & development',
    year: '2026',
    summary: 'The site you are flying through right now. React Three Fiber, custom GLSL planets, procedural audio, no textures downloaded.',
    highlights: ['Procedural planet shaders', 'Chase-cam flight controller', 'Web Audio synth soundtrack'],
    tags: ['Three.js', 'React', 'TypeScript', 'GLSL'],
  },
  {
    id: 'tower-tides',
    title: 'Tower Tides',
    engine: 'Unity',
    role: 'Programmer (team of 3)',
    year: '2023',
    summary: 'Game-jam tower defense where the map floods on a timer and towers need to be rebuilt higher.',
    highlights: ['Built in 48 hours', 'Grid pathfinding with dynamic obstacles', 'Top 10% in jam ranking'],
    tags: ['Unity', 'C#', 'Game Jam'],
  },
];

export const skills: SkillGroup[] = [
  {
    group: 'Engines',
    items: [
      { name: 'Unity', note: 'Daily driver since 2021. Shipped mobile, PC and WebGL builds.' },
      { name: 'Unreal Engine 5', note: 'C++ and Blueprints. Gameplay framework, Lumen scenes, editor utilities.' },
      { name: 'Three.js', note: 'This site. Custom shaders and a small flight model.' },
    ],
  },
  {
    group: 'Languages',
    items: [
      { name: 'C#', note: 'Most of my production code.' },
      { name: 'C++', note: 'Unreal modules and the occasional performance-critical path.' },
      { name: 'TypeScript', note: 'Web front ends and tooling.' },
      { name: 'Python', note: 'Build scripts, Django back ends, data wrangling.' },
      { name: 'HLSL / GLSL', note: 'Comfortable writing surface and post shaders by hand.' },
    ],
  },
  {
    group: 'Things I am good at',
    items: [
      { name: 'Physics and vehicles', note: 'Custom controllers, tuning feel, keeping it stable at low frame rates.' },
      { name: 'Procedural generation', note: 'Noise-based terrain, planets, loot and level layout.' },
      { name: 'Performance', note: 'Profiling, pooling, batching, build size.' },
      { name: 'Editor tooling', note: 'Inspectors, importers and automation that save a team hours.' },
    ],
  },
  {
    group: 'Also',
    items: [
      { name: 'Git', note: 'Including the parts people avoid.' },
      { name: 'Blender', note: 'Enough to block out and fix assets.' },
      { name: 'Django', note: 'APIs and admin panels.' },
      { name: 'Docker', note: 'For deploying the above.' },
    ],
  },
];

export const experience: ExperienceItem[] = [
  {
    id: 'exp-1',
    kind: 'work',
    org: 'Freelance',
    role: 'Game & Software Developer',
    period: '2023 - Present',
    summary: 'Building Unity and Unreal projects for clients, from prototypes to shipped builds.',
    bullets: ['Delivered 10+ projects across mobile, PC, and WebGL', 'Specialised in gameplay systems and performance'],
  },
  {
    id: 'exp-2',
    kind: 'work',
    org: 'Studio Placeholder',
    role: 'Junior Gameplay Programmer',
    period: '2022 - 2023',
    summary: 'Worked on core gameplay loops and tooling for an unannounced title.',
    bullets: ['Wrote editor tools that cut level iteration time in half', 'Owned the vehicle controller'],
  },
  {
    id: 'edu-1',
    kind: 'education',
    org: 'University Placeholder',
    role: 'BSc Computer Science',
    period: '2018 - 2022',
    summary: 'Focused on graphics, simulation, and software engineering.',
  },
  {
    id: 'award-1',
    kind: 'award',
    org: 'Global Game Jam',
    role: 'Top 10% entry',
    period: '2023',
    summary: 'Tower Tides, built in 48 hours with a team of three.',
  },
];

export const games: Game[] = [
  {
    id: 'asteroid-rush',
    title: 'Asteroid Rush',
    engine: 'Unity',
    genre: 'Arcade shooter',
    blurb: 'Break rocks, chase combos, survive the swarm. Short runs, big scores.',
    controls: 'WASD to move · Mouse to aim · Click to fire',
    // Put your Unity WebGL build in public/games/asteroid-rush/ and uncomment:
    // playUrl: '/games/asteroid-rush/index.html',
    aspect: 16 / 9,
  },
  {
    id: 'orbit-sim',
    title: 'Orbit Sim',
    engine: 'Unity',
    genre: 'Sandbox',
    blurb: 'Build a solar system by hand and see if it survives.',
    controls: 'Click to place · Drag for velocity · Scroll to zoom',
    aspect: 16 / 9,
  },
  {
    id: 'hollow-reach',
    title: 'Hollow Reach',
    engine: 'Unreal',
    genre: 'Exploration',
    blurb: 'Walk the dark corridors of a mining station that should have been abandoned.',
    controls: 'WASD · Mouse · E to interact',
    downloadUrl: '#',
    videoUrl: '',
  },
];

/** Shown when the back end is not reachable; the runners need the back end to work. */
export const demos: Demo[] = [
  {
    id: 'ask-saad',
    title: 'Ask about Saad',
    kind: 'chat',
    tagline: 'An LLM-powered guide to my work. Ask it anything a recruiter would.',
    description: 'Streams tokens live through my Django back end.',
    tags: ['LLM API', 'Django', 'SSE streaming'],
    starters: ['What kind of games does Saad build?', 'What does he do with LLMs?'],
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
    ['Mouse drag', 'Look around'],
    ['Shift', 'Boost · hold on a world to warp'],
    ['Space', 'Fire'],
    ['Esc', 'Cancel autopilot / close'],
  ],
  touch: [
    ['Tap a world', 'Autopilot there'],
    ['Left stick', 'Up to fly, sideways to turn, push fully up to boost'],
    ['Second finger', 'Drag anywhere to look around'],
    ['Fire / Warp', 'Hold; warp appears when a world is ahead'],
  ],
};
