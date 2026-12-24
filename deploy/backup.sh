#!/usr/bin/env bash
# Snapshot the database and uploads to /var/backups/portfolio, keeping 14 days.
# Run by cron nightly (see setup.sh) and before every update.sh.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST=/var/backups/portfolio
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DEST"
chmod 700 "$DEST"

if [[ -f "$APP_DIR/backend/db.sqlite3" ]]; then
  # .backup is safe while the site is running.
  sqlite3 "$APP_DIR/backend/db.sqlite3" ".backup '$DEST/db-$STAMP.sqlite3'"
  # A backup that cannot be opened is worse than none: check it before trusting it.
  check="$(sqlite3 "$DEST/db-$STAMP.sqlite3" "PRAGMA integrity_check;")"
  if [[ "$check" != "ok" ]]; then
    echo "$(date -Is) backup FAILED integrity check: $DEST/db-$STAMP.sqlite3" >&2
    exit 1
  fi
fi
if [[ -d "$APP_DIR/backend/media" ]]; then
  tar -czf "$DEST/media-$STAMP.tar.gz" -C "$APP_DIR/backend" media
fi

find "$DEST" -type f -mtime +14 -delete
echo "$(date -Is) backup ok: $STAMP"
