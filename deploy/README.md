# Deploying to a VPS

One small Ubuntu server runs everything behind one domain:

```
browser ──HTTPS──> nginx ──> built site, /static, /media      (files on disk)
                        └──> gunicorn ──> Django               (/api, /play, admin)
```

Budget about 30 minutes the first time.

## 0. Before you start

- **Content.** Replace the sample projects, placeholder experience and social links in your local admin first.
  Whatever is in your local database is what goes live in step 5.
- **Domain.** You need one, e.g. from Namecheap, Porkbun or Cloudflare.
- **Groq key.** Have it ready; it goes on the server, never in git.

## Installing next to another site

The setup is built to share a server safely. Before it changes anything it checks that nginx (not
Apache, Caddy or Docker) serves ports 80/443, that the names `portfolio` and your domain are not in use,
that an installed Node.js is new enough, and that DNS points at the server. If any check fails it stops
and says why. It never edits or removes other nginx sites, never upgrades installed packages, only opens
ports 80/443 if a firewall is already on, and only restarts its own service.

**Run the read-only inspection first** and send the output to Claude:

```bash
sudo bash /srv/portfolio/deploy/inspect.sh
```

It reports the OS, memory, which programs use which ports, nginx sites, certificates, firewall and
runtime versions. It changes nothing and prints no passwords or keys.

## 1. Get a server

Any provider works. Pick **Ubuntu 24.04**, at least **1 vCPU / 2 GB RAM** (1 GB works; the setup adds swap):
Hetzner CX22, DigitalOcean Basic, Vultr, Linode. Add your SSH key when creating it.

Note the server's **IP address**.

## 2. Point the domain at it

At your domain registrar, create an **A record**: host `@`, value = the server IP, and a `www` record
(CNAME to `@`, or another A record).

**Hostinger domains** (nameservers `*.dns-parking.com`): open hPanel → Domains → your domain → DNS / Nameservers.
Hostinger often adds an **AAAA (IPv6) record** that points to its own parking server. Unless your VPS has that
exact IPv6 address, **delete the AAAA records** for `@` and `www`, or Let's Encrypt fails and IPv6 visitors
reach the wrong server. `inspect.sh` shows your server's IPv6, if it has one.

Wait until it resolves (usually minutes):

```bash
nslookup yourdomain.com
```

## 3. Put the code on GitHub

Create a **private** repository on GitHub, then in `My Porfolio` on your PC:

```bash
git add .
git commit -m "Orbital portfolio"
git remote add origin https://github.com/YOUR-USER/portfolio.git
git push -u origin main
```

`.gitignore` keeps your `.env`, database, uploads and `node_modules` out of the repository.

## 4. Install on the server

```bash
ssh root@YOUR-SERVER-IP
git clone https://github.com/YOUR-USER/portfolio.git /srv/portfolio
cd /srv/portfolio
sudo bash deploy/inspect.sh        # read-only; check it before installing
sudo bash deploy/setup.sh yourdomain.com you@example.com www.yourdomain.com
```

For a private repository, `git clone` asks for a username and a GitHub
[personal access token](https://github.com/settings/tokens) (read-only "Contents" is enough) as the password.

The script installs whatever is missing of nginx, Python and Node, creates a `portfolio` user, builds the
site, starts it, and gets a free Let's Encrypt certificate for every name you list. Passing your email
accepts Let's Encrypt's terms; they use it for expiry warnings. Certificates renew automatically.

At the end it prints your **admin address**. It is a random path like `/control-1a2b3c4d/` instead of
`/admin/`, which keeps bots away from the login page. It is stored in `/srv/portfolio/backend/.env`.

## 5. Bring your content across

Your local database (all admin edits, games, demos, admin login) and uploads (avatar, images, builds):

From PowerShell on your PC, in `My Porfolio\backend`:

```bash
scp db.sqlite3 root@YOUR-SERVER-IP:/tmp/db.sqlite3
scp -r media root@YOUR-SERVER-IP:/tmp/media
```

On the server:

```bash
sudo systemctl stop portfolio
sudo mv /tmp/db.sqlite3 /srv/portfolio/backend/db.sqlite3
sudo rm -rf /srv/portfolio/backend/media && sudo mv /tmp/media /srv/portfolio/backend/media
sudo chown -R portfolio:www-data /srv/portfolio/backend/db.sqlite3 /srv/portfolio/backend/media
sudo chmod -R g+rwX,o-rwx /srv/portfolio/backend/media /srv/portfolio/backend/db.sqlite3
sudo -u portfolio /srv/portfolio/backend/.venv/bin/python /srv/portfolio/backend/manage.py migrate
sudo systemctl start portfolio
```

Your local admin username and password now work on the live site.
(Starting fresh instead? `sudo -u portfolio /srv/portfolio/backend/.venv/bin/python /srv/portfolio/backend/manage.py createsuperuser`.)

## 6. Add your Groq key

```bash
sudo nano /srv/portfolio/backend/.env
```

Put the key after `GROQ_API_KEY=` (no quotes or spaces), save with Ctrl+O, exit with Ctrl+X, then:

```bash
sudo systemctl restart portfolio
```

## 7. Check it

- `https://yourdomain.com` loads, flies, and the AI Lab answers.
- `https://yourdomain.com/<admin path>/` shows the admin with its styling.
- Edit something in the admin and reload the site.

## Updating later

On your PC: `git add . && git commit -m "..." && git push`. Then on the server:

```bash
sudo bash /srv/portfolio/deploy/update.sh
```

Use full paths like this: after setup, `/srv/portfolio` belongs to the `portfolio` user and nginx's group, so
your own login can't `cd` into it (that's intended). The script pulls the code itself, as the right user.
To pull by hand: `sudo -u portfolio env HOME=/srv/portfolio git -C /srv/portfolio pull`.

It backs up first, pulls, installs, migrates, rebuilds and restarts. Content you edit in the live admin is
not touched by updates: from now on, **edit content on the live admin**, not locally.

## Backups

Every night at 03:15, and before every update, `deploy/backup.sh` saves the database and uploads to
`/var/backups/portfolio`, keeping 14 days. Copy one to your PC now and then:

```bash
scp root@YOUR-SERVER-IP:/var/backups/portfolio/db-*.sqlite3 .
```

To restore: stop the service, copy a `db-….sqlite3` over `backend/db.sqlite3` (and untar a media
backup into `backend/`), fix ownership as in step 5, start the service.

## When something is wrong

| Symptom | Look at |
| --- | --- |
| 502 Bad Gateway | `sudo journalctl -u portfolio -n 50` (Django or gunicorn failed to start) |
| Other pilots never appear | `sudo journalctl -u portfolio-live -n 50` (the live relay). The rest of the site works without it. |
| Page loads, admin unstyled | `sudo -u portfolio /srv/portfolio/backend/.venv/bin/python /srv/portfolio/backend/manage.py collectstatic` |
| Demos say "not configured" | `GROQ_API_KEY` in `.env`, then `sudo systemctl restart portfolio` |
| Images or uploads 404 | ownership: step 5's `chown`/`chmod` lines |
| Certificate problems | `sudo certbot renew --dry-run` |
| nginx errors | `sudo nginx -t` and `sudo tail -n 50 /var/log/nginx/error.log` |

## Settings reference (`backend/.env` on the server)

| Variable | Meaning |
| --- | --- |
| `DJANGO_DEBUG` | Must stay `false` in production. |
| `DJANGO_SECRET_KEY` | Generated by setup. Never share or commit it. |
| `DJANGO_ALLOWED_HOSTS` / `DJANGO_CSRF_TRUSTED_ORIGINS` | Your domain. Add `www.yourdomain.com` (and run certbot for it) if you use www. |
| `DJANGO_ADMIN_URL` | The admin path. |
| `DJANGO_HSTS_SECONDS` | HTTPS-only memory in browsers. Starts at 1 day; raise to `31536000` after a few weeks without problems. |
| `LLM_PROVIDER`, `GROQ_API_KEY`, `ANTHROPIC_API_KEY` | Live demo providers. |
| `DEMO_RATE_LIMIT_PER_HOUR` | Requests per visitor per demo per hour. |
| `LIVE_LADDER_FILE`, `LIVE_ECHO_FILE` | Optional. Where the relay keeps the duel board and echo flights (default `backend/cache/`). |
| `LIVE_ALLOWED_ORIGINS` | Optional. Sites allowed to connect to the live relay; defaults to `DJANGO_CSRF_TRUSTED_ORIGINS`. |
