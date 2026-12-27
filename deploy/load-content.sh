#!/usr/bin/env bash
# Load the site's built-in content (frontend/src/data/portfolio.ts) into the live database, so the
# CV and the admin have it. Run on the server after deploy/update.sh:
#
#   sudo bash deploy/load-content.sh
#
# Only fills sections that are empty: anything already in the admin is kept. Backs up first.
set -euo pipefail
if [[ $EUID -ne 0 ]]; then echo "Run with sudo." >&2; exit 1; fi

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
as_app() { runuser -u portfolio -- env HOME="$APP_DIR" bash -c "umask 007; cd '$APP_DIR' && $1"; }
cleanup() { rm -f "$APP_DIR/frontend/portfolio.cjs" "$APP_DIR/frontend/content.json"; }
trap cleanup EXIT

echo "==> Backing up"
bash "$APP_DIR/deploy/backup.sh"

echo "==> Reading the built-in content"
as_app "cd frontend && node_modules/.bin/esbuild src/data/portfolio.ts --bundle --format=cjs --platform=node --log-level=warning --outfile=portfolio.cjs"
as_app "cd frontend && node export-content.cjs"

echo "==> Filling empty sections"
as_app "cd backend && .venv/bin/python manage.py import_content ../frontend/content.json"

echo "==> Reading GitHub for the CV"
as_app "cd backend && .venv/bin/python manage.py refresh_cv"
echo "Done. Edit this content in the admin from now on."
