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

if [[ "${1:-}" != "--after-pull" ]]; then
  echo "==> Backing up before the update"
  bash "$APP_DIR/deploy/backup.sh"

  echo "==> Pulling"
  as_app "git pull --ff-only"
  # Bash had already read this script before the pull. Start again so the steps that run are
  # the ones that were just pulled, not the old ones.
  exec bash "$APP_DIR/deploy/update.sh" --after-pull
fi

echo "==> Back end"
as_app "backend/.venv/bin/pip install --quiet -r backend/requirements.txt -c backend/constraints.txt"
as_app "cd backend && .venv/bin/python manage.py migrate --noinput"
as_app "cd backend && .venv/bin/python manage.py collectstatic --noinput"

echo "==> Front end"
as_app "cd frontend && npm ci --no-audit --no-fund && npm run build"

echo "==> Permissions"
[[ "$(id -gn "$APP_USER")" == "www-data" ]] || { systemctl stop portfolio; usermod --gid www-data "$APP_USER"; }
fix_perms

echo "==> Live pilots relay"
# Its own small service (memory and CPU capped), so it can never take the main site down with it.
{ echo "# managed by orbital-portfolio setup.sh"; sed "s#__APP_DIR__#$APP_DIR#g" "$APP_DIR/deploy/systemd/portfolio-live.service"; } > /etc/systemd/system/portfolio-live.service
systemctl daemon-reload
systemctl enable portfolio-live >/dev/null

echo "==> nginx snippets"
# Installs the portfolio's snippets and, once each, adds their include to this site's own server
# block. Only the portfolio site is touched; if nginx rejects the result, everything is put back.
SITE=/etc/nginx/sites-available/portfolio
SNIPPETS=(portfolio_security_headers portfolio_live portfolio_seo)
for f in "${SNIPPETS[@]}"; do cp "$APP_DIR/deploy/nginx/$f" "/etc/nginx/$f"; done
cp /etc/nginx/conf.d/portfolio_maps.conf /root/portfolio-maps.before-update 2>/dev/null || true
cp "$APP_DIR/deploy/nginx/portfolio_maps.conf" /etc/nginx/conf.d/portfolio_maps.conf
INSERTED=0
for f in "${SNIPPETS[@]}"; do
  if [[ -f "$SITE" ]] && ! grep -q "include /etc/nginx/$f;" "$SITE"; then
    [[ $INSERTED == 1 ]] || cp "$SITE" /root/portfolio-site.before-update
    INSERTED=1
    sed -i "0,/^[[:space:]]*root .*frontend\/dist;/s//&\n    include \/etc\/nginx\/$f;/" "$SITE"
  fi
done
if ! nginx -t 2>/tmp/portfolio-nginx-test.log; then
  echo "    nginx rejected the new snippets; putting the old config back:" >&2
  cat /tmp/portfolio-nginx-test.log >&2
  [[ $INSERTED == 1 ]] && cp /root/portfolio-site.before-update "$SITE"
  if [[ -f /root/portfolio-maps.before-update ]]; then cp /root/portfolio-maps.before-update /etc/nginx/conf.d/portfolio_maps.conf
  else rm -f /etc/nginx/conf.d/portfolio_maps.conf; fi
  nginx -t
fi

echo "==> Restarting"
cp "$APP_DIR/deploy/nginx/portfolio_proxy_params" /etc/nginx/portfolio_proxy_params
nginx -t && systemctl reload nginx
systemctl restart portfolio portfolio-live
systemctl --no-pager --lines=0 status portfolio | head -3
systemctl --no-pager --lines=0 status portfolio-live | head -3
echo "Done."
