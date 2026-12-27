# Visitor statistics with Umami

The portfolio uses the self-hosted Umami that already runs on this server (Docker, `127.0.0.1:3000`,
installed with the Assam Healthcare site; its own guide covers updates and backups). The portfolio is a
second website in it, reached at its own address, `stats.saadurrehman.tech`. No cookies, no consent banner.

1. **DNS** (Hostinger): add an A record, name `stats`, value `31.97.57.177`.
2. **Server**: `sudo bash /srv/portfolio/deploy/setup-stats.sh saadurrehman.tech`
3. **Umami**: sign in, then Settings → Websites → Add website. Name `Portfolio`, domain `saadurrehman.tech`.
   Copy its website ID.
4. **Code**: put the ID in `umamiId` in `frontend/vite.config.ts`, push, and run `deploy/update.sh`.

An empty ID turns statistics off. To leave your own visits out, run this once in the browser console on the
site: `localStorage.setItem('umami.disabled', 1)`.

| Event | When |
| --- | --- |
| `play-3d`, `quick-read` | The 3D site is started, or the plain page is chosen |
| `view-section` | A section is opened (`mode` is `3d` or `plain`) |
| `view-cv`, `cv-open-pdf`, `cv-download` | The CV is shown, or its PDF opened or downloaded |
| `contact-email`, `open-linkedin`, `open-github`, `open-link` | Those links are clicked |
| `run-demo`, `play-game`, `mission-cleared` | An AI demo is run, a game opened, a mission cleared |

What visitors type (CV roles, demo questions) is never sent.
