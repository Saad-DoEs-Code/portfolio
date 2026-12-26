# Saad ur Rehman · Orbital Portfolio

The portfolio of [Saad ur Rehman](https://saadurrehman.tech/about/), Python automation engineer. Live at [saadurrehman.tech](https://saadurrehman.tech).

A space-themed portfolio: you pilot a small ship through a custom solar system. Each world is a section
(About, Skills, Arcade, Projects, Experience & Contact). Dock at a world to open it. Shoot asteroids for fun.

```
frontend/   Vite + React + TypeScript + React Three Fiber
backend/    Django: admin uploads for games and demos, the showcase API, live demo endpoints
```

## Run the back end

```bash
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env
.venv\Scripts\python manage.py migrate
.venv\Scripts\python manage.py seed_showcase
.venv\Scripts\python manage.py createsuperuser
.venv\Scripts\python manage.py runserver
```

Admin: http://127.0.0.1:8000/admin/. Tests: `python manage.py test showcase`.

`.env` starts with `LLM_PROVIDER=mock`, which streams a canned reply so you can work on the UI for free.
Two real providers are built in, and each demo can pick its own in the admin (*Provider*), or follow the site default:

- **Groq**: `LLM_PROVIDER=groq` and `GROQ_API_KEY` from https://console.groq.com/keys.
  Default model `openai/gpt-oss-20b` (override with `GROQ_DEFAULT_MODEL` or per demo).
- **Claude**: `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` (or run `ant auth login`). Default model `claude-opus-5-5`.

Restart `runserver` after editing `.env`.
Every live demo is rate limited per visitor (`DEMO_RATE_LIMIT_PER_HOUR`) and capped per reply (`max_tokens` on the demo).

## Run the frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. `npm run build` produces `frontend/dist/`.

To see other visitors' ships, also start the live relay (the dev server proxies `/ws/` to it):

```bash
cd backend
.venv\Scripts\python -m live
```

Without it the site works exactly the same, just single-player.

## Editing content (Django admin)

Everything the site displays is edited at http://127.0.0.1:8000/admin/ and served from `/api/content/`:

| Admin page | What it controls |
| --- | --- |
| Site profile and copy | Name, title, tagline, bio, location, email, avatar, résumé, social links, "off duty" list, main menu text, link-preview text, Arcade / Lab / Vault intros, contact headings, comet name, ore needed for the Vault |
| Worlds | Each world's name, section label, tagline and four colours (colour pickers) |
| Projects | Title, engine, role, year, summary, highlights, tags, image, links, featured, order, published |
| Skill groups | Groups and the skills inside them, with a note per skill |
| Experience | Work, education and awards, with bullets, order and published |
| Vault side projects | The hidden world's list |
| Games / Demos | Arcade builds and AI Lab demos |

Lists use one item per line; the bio uses a blank line between paragraphs. Changes show on the next page load.
Orbit sizes, speeds and other physics stay in `frontend/src/data/portfolio.ts`.

That file also holds the built-in copy of all content, shown if the back end is unreachable. To load it into a
fresh database (for example on a new server):

```bash
cd frontend
npx esbuild src/data/portfolio.ts --bundle --format=cjs --platform=node --outfile=portfolio.cjs
node -e "const d=require('./portfolio.cjs');require('fs').writeFileSync('content.json',JSON.stringify({profile:d.profile,siteText:d.siteText,worlds:d.worlds,projects:d.projects,skills:d.skills,experience:d.experience,sideProjects:d.sideProjects,comet:d.comet,fragmentsToUnlock:d.FRAGMENTS_TO_UNLOCK}))"
cd ../backend
.venv\Scripts\python manage.py import_content ../frontend/content.json
```

`import_content` only fills empty sections, so it never overwrites admin edits unless you pass `--replace`.

## Adding playable games (from the admin)

- **Unity**: build for WebGL (Brotli or Gzip compression both work), zip the output folder, and upload it on the
  game's page in the admin under *Playable build*. Saving extracts it and the Arcade shows a Play button.
  Large builds can go through the terminal instead: `python manage.py import_build <slug> path/to/build.zip`.
  Uploads are checked for path traversal, symlinks and size before anything is written.
- **Unreal**: there is no official browser export. Upload a zip under *Download file* (or paste an itch.io link)
  and add a YouTube embed URL as the video. The Arcade shows Download and Watch.
- Multithreaded Unity builds need the whole page cross-origin isolated, which would block YouTube and Hugging Face
  embeds. Keep Unity's default single-threaded WebGL build.

## Live demos (AI Lab)

The AI Lab world (Relay, sharing Forge's orbit) lists every published demo from the admin:

- **LLM chat**: a Claude chat with your system prompt, optional reference material and starter questions.
- **Web scraper**: fetches a public URL with Requests + BeautifulSoup, shows title, headings and links, then
  streams a Claude summary. Private, loopback and cloud-metadata addresses are refused.
- **Embedded app**: any Gradio, Streamlit or Hugging Face Space URL, opened full screen.
  This is the quickest way to show projects from the LLM Engineering course as they are.

## CV engine

Quick read's CV tab (`/?read#cv`, or `/?read&role=Backend+Engineer#cv` to share a tailored one) and
`/api/cv/pdf/?role=...` build the CV at request time, so it never needs rewriting by hand.

- **Sources**: the admin (profile, experience, projects, skills, Arcade games) is the main record.
  A **LinkedIn data export** fills gaps and adds positions, education, skills and certifications that are
  missing. **GitHub** public repos and the public **itch.io** page are re-read every 6 hours
  (`CV_REFRESH_HOURS`); a failed read keeps the last good copy. Repos and games already written up on the
  site are not listed twice.
- **Accounts**: taken from the GitHub and itch.io links in the site profile (admin → Site profile and
  copy → social links, icon "itch.io"), or `GITHUB_USERNAME` / `ITCH_USERNAME` in `.env`. Set **Full
  name** in the site profile for the CV heading.
- **LinkedIn**: LinkedIn has no API for reading your own profile and blocks scraping, so upload the
  export instead: on LinkedIn, Me → Settings & Privacy → Data privacy → Get a copy of your data. Upload the
  zip in admin → CV engine → LinkedIn exports. Only CV fields are kept; the zip (which also holds
  messages and contacts) is never saved. Upload a new one whenever your LinkedIn changes.
- **Roles**: a typed role is matched to a profile (backend, game, AI, automation, full-stack, data);
  unknown roles rank by their own words. Ranking only picks and orders real entries: projects, repos,
  games, skill groups and bullet points. If nothing matches, the CV keeps your real title.
- **Summary**: written by a template from the facts. With `LLM_PROVIDER` set to `groq` or `anthropic`,
  the AI may reword it, but its answer is thrown away unless every number, tool and name is already in
  the facts, it pairs tools only with the project they belong to, and it has no praise words or degree
  claims. AI calls are cached for a week per set of facts and count toward the demo budget.
  `CV_AI_SUMMARY=false` turns it off.
- `python manage.py refresh_cv` re-reads GitHub and itch.io now; the admin's Live sources page has a
  "Refresh now" action too.

## Deploying

One small Ubuntu VPS with nginx, gunicorn and a free HTTPS certificate. Step by step in
[deploy/README.md](deploy/README.md): server, domain, `setup.sh`, copying your content across, updates and backups.

## Controls

| Input | Action |
| --- | --- |
| Click a world, or the list on the left | Autopilot there and dock |
| W / S | Thrust / brake |
| A / D, mouse drag | Yaw and look around |
| Arrow keys | Pitch |
| Shift | Boost; hold while aimed at a world or far body to warp |
| O, J | Pilots panel (start a race there), join a race |
| Space | Fire |
| Esc | Cancel autopilot, undock, close |
| H, M | Help, mute |

Touch devices: tap a world, drag to look, on-screen THRUST and FIRE buttons.

Flight rules: the sun, every world, the station and all asteroids are solid (sphere colliders, the ship
bounces with a thud and a camera shake). Reaching a world, by autopilot or by flying at it, captures the
ship into orbit; after about four seconds in orbit the datapad opens. Any input leaves orbit, with a few
seconds of immunity so the same world does not pull you straight back.

## Play features

- **Warp jump**: point the nose at a world (the compass shows a hint) and hold Shift for two seconds,
  or hold the Warp button on touch. Works during autopilot too.
- **Ore**: amber-veined asteroids drop a fragment when shot. Fly near it and it is pulled in. Ten fragments
  reveal a hidden sixth world, The Vault, which holds `sideProjects` from the data file.
- **Sound design**: every world has a `note`; flybys, orbit entry and docking play chords built on it.
- **Comet**: Comet Wren rides a tilted ellipse (sun at the focus, about five minutes per orbit) with an ion
  and dust tail that grows near the sun. It shows on the map and compass. Fly within a few units of the
  nucleus to catch it. Orbit numbers live in `comet` in the data file.
- **Live pilots**: every visitor flies their own ship, and sees everyone else's in their paint, with
  callsigns (the radar button, or O, lists them). When the system is quiet, faint "echo" ships replay
  recent anonymous flight paths.
- **Duels**: aim at a pilot and press C (or use the list) to challenge them. Once accepted, both ships
  are placed facing each other above the planets: first to 3 kills in 3 minutes, 40 credits for a win.
  The relay in `backend/live/` judges every hit from the positions it has seen, rewound by each
  shooter's lag, so a modified browser cannot deal damage. Duels are opt-in; nobody can be shot uninvited.
  Wins against a ship from another network go on a small "Top duelists" board (by callsign).
- **Mouse flight** (V, or the mouse button in the HUD, desktop only): the cursor is a virtual stick
  with a dead zone in the middle, left click fires, right click boosts (and warps when aimed at a
  world). Guns swing up to about 9° toward the cursor, and a shot nearly lined up on a duel foe or a
  rock is pulled onto it, leading a moving foe. Off by default, since it turns clicks on worlds into
  shots. Turns now ease in and out, and sideways drift bleeds off faster so the ship carves turns.
- **Quick messages**: keys 1 to 4 (or the Say buttons in the pilots panel) send Hello, Follow me, Nice
  flying or Good game. "Follow me" points everyone else to you for ten seconds. A fixed list, so there is
  no free text to moderate.
- **Deep space**: four bodies far beyond the planets, 700 to 1,000 units out, on the compass and the
  map's rim, with name labels in the sky. Aim at one and hold Shift (or Warp) to jump out to a safe
  distance. Each has its own physics and sound (all in `frontend/src/scene/deepPhysics.ts`, positions in
  `frontend/src/data/deepSpace.ts`):
  - *Abyss*, a black hole: inverse-square gravity with a slow swirl, the view stretching and darkening as
    tides grow, and a point of no return (about 37 units) where full boost cannot climb out. Crossing the
    horizon plays a slow fall with a sinking drone, then you start again at home.
  - *Lighthouse*, a pulsar: two radiation beams sweep round; each pass that catches you adds to a dose
    meter (with Geiger clicks and a tick per sweep). Too much and the hull is fried.
  - *Twin Suns*, binary stars: two pulls at once, and hull heat that builds near either star.
  - *Wormhole*: fly into the bright middle and it throws you back home.
  The sun and planets keep their gentle rules. Space now runs out at 1,350 units from the sun.
- **Races**: anyone can start one from the pilots panel (O). Everyone in the system gets an invite card
  (J joins); after 20 seconds the racers line up on a grid and fly 2 laps through 10 gates round the
  inner system, with lap, gate, time, position and an arrow to the next gate. The relay counts a gate
  only if it saw the ship near it, in order, and no faster than a ship can fly, so results cannot be
  forged. 30 credits for a win against at least one other racer.
- **Arrival notices**: when someone joins the system, everyone already flying gets a card ("Bravo joined
  the system") with a quick Hello and Race button; a new arrival is told how many pilots are already here.
- **First flight guide**: four short steps on the first visit (arrive, read, undock, fly), skippable,
  shown once per browser. The world list tracks how many of the seven worlds you have visited and offers
  the next one.
- **Quick read**: a plain-page version of the whole portfolio from the launch screen. A link ending in
  `?read` opens it directly, which is handy for a CV. Its **CV** tab builds a CV on the spot (see below).
- Progress (fragments, unlock, golden core, comet, score) is saved in the browser's local storage.

## How it is built

- Planets, the sun and the nebula are procedural GLSL (simplex fbm). No textures are downloaded.
- The sky follows real statistics: about 9,000 stars with the true brightness distribution and
  black-body colours, crowding toward a Milky Way band with dark dust lanes. Stars sit at infinity and
  do not twinkle (no air). The black hole bends that starry sky into arcs and a ring.
- Lit by the sun alone: hard day and night sides, city lights at night, ocean glints, cloud shadows,
  rings and planets shadowing each other, air that glows only where sunlight reaches it. The sun boils
  (granulation, sunspot belts, limb darkening) with a corona and prominences, and a lens glare that
  dims as worlds pass in front of it.
- Ships are small among the worlds (half their old size, full size in the arena) and the chase
  camera keeps the same distance in ship lengths, so planets loom over you.
- High quality swaps the low-poly look for detail: a lathed, plated ship hull, cratered and pitted
  asteroids, moons and comet built from noise, terrain relief on planets, a plated station with real
  solar cells. Low quality keeps the faceted low-poly look and runs faster than before.
- Free flight has gentle gravity (it fades out at each world's capture zone, so it never pulls you into
  orbit by itself) and space dust that streaks past at speed.
- The nebula is baked once into a cube map at startup and used as the scene background.
- Audio is synthesised with the Web Audio API: ambient pad, engine hum, lasers, chimes. No audio files.
- Integrated and mobile GPUs get the low preset automatically (pixel ratio 1, no bloom, fewer octaves).
  The HQ/LQ button in the top right overrides it.
- Dev-only URL flags for profiling: `?no=nebula,bloom,asteroids`, `?dpr=1`, `?auto=1` (skip the launch click).

## Next steps

1. Fill `portfolio.ts` with real projects, links, resume and images.
2. Drop Unity WebGL builds into `frontend/public/games/`.
3. Django backend: `profile`, `projects`, `skills`, `experience`, `games` endpoints plus a `contact`
   endpoint for the form, then swap the static data import for a fetch.
4. Deploy: static frontend (any CDN) in front of the Django API.
