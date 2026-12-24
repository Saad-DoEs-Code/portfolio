#!/usr/bin/env bash
# Deploy the latest code. Run on the server from the repository:
#
#   sudo bash deploy/update.sh
#
# Pulls from git, installs dependencies, migrates, rebuilds the frontend and restarts.
# Your .env, database and uploads are not touched.
set -euo pipefail
if [[ $EUID -ne 0 ]]; then echo "Run with sudo." >&2; exit 1; fi

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_USER=portfolio
# runuser (util-linux) instead of sudo: it exists on every Ubuntu and doesn't depend on sudo vs sudo-rs options.
# nginx runs as www-data and must read what the app user builds, so www-data is the app user's main
# group, folders pass their group on (setgid), and only .env stays private to the app user.
fix_perms() {
  chown -R "$APP_USER":www-data "$APP_DIR"
  chmod -R g+rX,o-rwx "$APP_DIR"
  find "$APP_DIR" -type d -exec chmod g+s {} +
  chmod 600 "$APP_DIR/backend/.env" 2>/dev/null || true
}
as_app() { runuser -u "$APP_USER" -- env HOME="$APP_DIR" bash -c "umask 007; cd '$APP_DIR' && $1"; }

echo "==> Backing up before the update"
bash "$APP_DIR/deploy/backup.sh"

echo "==> Pulling"
as_app "git pull --ff-only"

echo "==> Back end"
as_app "backend/.venv/bin/pip install --quiet -r backend/requirements.txt -c backend/constraints.txt"
as_app "cd backend && .venv/bin/python manage.py migrate --noinput"
as_app "cd backend && .venv/bin/python manage.py collectstatic --noinput"

echo "==> Front end"
as_app "cd frontend && npm ci --no-audit --no-fund && npm run build"

echo "==> Permissions"
[[ "$(id -gn "$APP_USER")" == "www-data" ]] || { systemctl stop portfolio; usermod --gid www-data "$APP_USER"; }
fix_perms

echo "==> Security headers"
# Installs the header snippets and, once, adds their include to this site's own server block.
# Only the portfolio site is touched; if nginx rejects the result, everything is put back.
SITE=/etc/nginx/sites-available/portfolio
cp "$APP_DIR/deploy/nginx/portfolio_maps.conf" /etc/nginx/conf.d/portfolio_maps.conf
cp "$APP_DIR/deploy/nginx/portfolio_security_headers" /etc/nginx/portfolio_security_headers
INSERTED=0
if [[ -f "$SITE" ]] && ! grep -q "portfolio_security_headers" "$SITE"; then
  INSERTED=1
  cp "$SITE" /root/portfolio-site.before-headers
  sed -i '0,/^[[:space:]]*root .*frontend\/dist;/s//&\n    include \/etc\/nginx\/portfolio_security_headers;/' "$SITE"
fi
if ! nginx -t 2>/tmp/portfolio-nginx-test.log; then
  echo "    nginx rejected the security headers; putting the old config back:" >&2
  cat /tmp/portfolio-nginx-test.log >&2
  if [[ $INSERTED == 1 ]]; then
    cp /root/portfolio-site.before-headers "$SITE"
    rm -f /etc/nginx/conf.d/portfolio_maps.conf /etc/nginx/portfolio_security_headers
  fi
  nginx -t
fi

echo "==> Restarting"
cp "$APP_DIR/deploy/nginx/portfolio_proxy_params" /etc/nginx/portfolio_proxy_params
nginx -t && systemctl reload nginx
systemctl restart portfolio
systemctl --no-pager --lines=0 status portfolio | head -3
echo "Done."
