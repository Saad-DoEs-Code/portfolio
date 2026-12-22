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
as_app() { runuser -u "$APP_USER" -- env HOME="$APP_DIR" bash -c "umask 007; cd '$APP_DIR' && $1"; }

echo "==> Backing up before the update"
bash "$APP_DIR/deploy/backup.sh"

echo "==> Pulling"
as_app "git pull --ff-only"

echo "==> Back end"
as_app "backend/.venv/bin/pip install --quiet -r backend/requirements.txt"
as_app "cd backend && .venv/bin/python manage.py migrate --noinput"
as_app "cd backend && .venv/bin/python manage.py collectstatic --noinput"

echo "==> Front end"
as_app "cd frontend && npm ci --no-audit --no-fund && npm run build"

echo "==> Restarting"
cp "$APP_DIR/deploy/nginx/portfolio_proxy_params" /etc/nginx/portfolio_proxy_params
nginx -t && systemctl reload nginx
systemctl restart portfolio
systemctl --no-pager --lines=0 status portfolio | head -3
echo "Done."
