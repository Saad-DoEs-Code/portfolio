#!/usr/bin/env bash
# First-time setup of the portfolio on a fresh Ubuntu 24.04 VPS.
#
#   sudo bash deploy/setup.sh yourdomain.com you@example.com
#
# Run it from the cloned repository (e.g. /srv/portfolio). It installs nginx, Python and Node,
# creates a `portfolio` system user, builds the site, starts it as a service, and gets an HTTPS
# certificate from Let's Encrypt (which means agreeing to their terms for the email you give).
# Safe to run again: existing .env, database and uploads are kept.
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
if [[ -z "$DOMAIN" || -z "$EMAIL" ]]; then
  echo "Usage: sudo bash deploy/setup.sh yourdomain.com you@example.com" >&2
  exit 1
fi
if [[ $EUID -ne 0 ]]; then
  echo "Run with sudo." >&2
  exit 1
fi

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_USER=portfolio
echo "==> Installing into $APP_DIR for $DOMAIN"

echo "==> Swap (the frontend build can run out of memory on 1 GB servers)"
if [[ -z "$(swapon --show)" ]]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "    Added a 2 GB swap file"
fi

echo "==> System packages"
apt-get update -y
DEBIAN_FRONTEND=noninteractive apt-get install -y \
  nginx python3-venv python3-pip nodejs npm sqlite3 git certbot python3-certbot-nginx ufw

echo "==> App user and permissions"
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
chown -R "$APP_USER":www-data "$APP_DIR"
chmod -R g+rX,o-rwx "$APP_DIR"
# nginx (www-data) must be able to traverse down to the app folder.
d="$(dirname "$APP_DIR")"
while [[ "$d" != "/" ]]; do chmod o+x "$d" 2>/dev/null || true; d="$(dirname "$d")"; done

as_app() { sudo -u "$APP_USER" -H bash -c "umask 007; cd '$APP_DIR' && $1"; }

echo "==> Back-end environment"
ENV_FILE="$APP_DIR/backend/.env"
if [[ ! -f "$ENV_FILE" ]]; then
  SECRET="$(python3 -c 'import secrets; print(secrets.token_urlsafe(50))')"
  ADMIN_PATH="control-$(python3 -c 'import secrets; print(secrets.token_hex(4))')"
  cat > "$ENV_FILE" <<EOF
DJANGO_DEBUG=false
DJANGO_SECRET_KEY=$SECRET
DJANGO_ALLOWED_HOSTS=$DOMAIN
DJANGO_CSRF_TRUSTED_ORIGINS=https://$DOMAIN
DJANGO_BEHIND_PROXY=true
DJANGO_ADMIN_URL=$ADMIN_PATH/
TRUST_X_FORWARDED_FOR=true

# Live demos. Paste your key after the = and run: sudo systemctl restart portfolio
LLM_PROVIDER=groq
GROQ_API_KEY=
GROQ_DEFAULT_MODEL=openai/gpt-oss-20b
ANTHROPIC_API_KEY=
DEMO_RATE_LIMIT_PER_HOUR=20
EOF
  echo "    Created backend/.env (admin will be at https://$DOMAIN/$ADMIN_PATH/)"
else
  echo "    Keeping existing backend/.env"
fi
chown "$APP_USER":www-data "$ENV_FILE"
chmod 600 "$ENV_FILE"

echo "==> Python packages, database, static files"
as_app "python3 -m venv backend/.venv"
as_app "backend/.venv/bin/pip install --quiet --upgrade pip"
as_app "backend/.venv/bin/pip install --quiet -r backend/requirements.txt"
as_app "cd backend && .venv/bin/python manage.py migrate --noinput"
as_app "cd backend && .venv/bin/python manage.py collectstatic --noinput"
as_app "mkdir -p backend/media backend/cache"

echo "==> Front-end build"
as_app "cd frontend && npm ci --no-audit --no-fund && npm run build"

echo "==> Service"
sed "s#__APP_DIR__#$APP_DIR#g" "$APP_DIR/deploy/systemd/portfolio.service" > /etc/systemd/system/portfolio.service
systemctl daemon-reload
systemctl enable --now portfolio
systemctl restart portfolio

echo "==> nginx"
cp "$APP_DIR/deploy/nginx/portfolio_proxy_params" /etc/nginx/portfolio_proxy_params
if [[ ! -f /etc/nginx/sites-available/portfolio ]] || ! grep -q "managed by Certbot" /etc/nginx/sites-available/portfolio; then
  sed -e "s#__APP_DIR__#$APP_DIR#g" -e "s#__DOMAIN__#$DOMAIN#g" \
    "$APP_DIR/deploy/nginx/portfolio.conf" > /etc/nginx/sites-available/portfolio
fi
ln -sf /etc/nginx/sites-available/portfolio /etc/nginx/sites-enabled/portfolio
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

echo "==> Firewall (SSH stays open)"
ufw allow OpenSSH >/dev/null
ufw allow "Nginx Full" >/dev/null
ufw --force enable >/dev/null

echo "==> HTTPS certificate"
certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --redirect

echo "==> Nightly backups (03:15, kept 14 days in /var/backups/portfolio)"
cat > /etc/cron.d/portfolio-backup <<EOF
15 3 * * * root bash $APP_DIR/deploy/backup.sh >> /var/log/portfolio-backup.log 2>&1
EOF

ADMIN_PATH_NOW="$(grep -E '^DJANGO_ADMIN_URL=' "$ENV_FILE" | cut -d= -f2)"
cat <<EOF

Done. Site: https://$DOMAIN
Admin:  https://$DOMAIN/$ADMIN_PATH_NOW

Next:
  1. Add your Groq key:   sudo nano $ENV_FILE    then   sudo systemctl restart portfolio
  2. Create an admin:     sudo -u $APP_USER -H $APP_DIR/backend/.venv/bin/python $APP_DIR/backend/manage.py createsuperuser
     (or upload your local database and media, see deploy/README.md)
EOF
