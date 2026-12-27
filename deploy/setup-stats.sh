#!/usr/bin/env bash
# Give the portfolio its own address for the Umami already running on this server.
#
#   sudo bash deploy/setup-stats.sh saadurrehman.tech
#
# Adds one nginx site (stats.<domain>) and its HTTPS certificate. Does not touch Umami itself, its
# data or any other site. If nginx rejects the config it is removed again. Safe to run twice.
set -euo pipefail
DOMAIN="${1:-}"
[[ -n "$DOMAIN" ]] || { echo "Usage: sudo bash deploy/setup-stats.sh yourdomain.com" >&2; exit 1; }
[[ $EUID -eq 0 ]] || { echo "Run with sudo." >&2; exit 1; }
HOST="stats.$DOMAIN"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SITE=/etc/nginx/sites-available/portfolio-stats
LINK=/etc/nginx/sites-enabled/portfolio-stats
fail() { echo "STOPPED (nothing changed): $*" >&2; exit 1; }

echo "==> Checking"
curl -fsS -m 10 http://127.0.0.1:3000/api/heartbeat >/dev/null || fail "Umami is not answering on 127.0.0.1:3000."
nginx -t 2>/dev/null || fail "nginx already has a config problem. Run: sudo nginx -t"
if ! getent ahostsv4 "$HOST" | awk '{print $1}' | grep -qxFf <(hostname -I | tr ' ' '\n' | grep .); then
  fail "$HOST does not point at this server yet. Add the DNS A record, wait a few minutes and run this again."
fi

if [[ -f "$SITE" ]]; then
  echo "==> nginx site already there, keeping it"
else
  echo "==> Adding the nginx site"
  sed "s#__DOMAIN__#$DOMAIN#g" "$APP_DIR/deploy/nginx/umami-stats.conf" > "$SITE"
fi
ln -sf "$SITE" "$LINK"
if ! nginx -t 2>/tmp/portfolio-stats-nginx.log; then
  cat /tmp/portfolio-stats-nginx.log >&2
  rm -f "$LINK" "$SITE"
  fail "nginx rejected the new site, so it was removed again. Other sites are unaffected."
fi
systemctl reload nginx

echo "==> HTTPS certificate"
certbot --nginx -d "$HOST" --cert-name "$HOST" --non-interactive --agree-tos --redirect

curl -fsS -m 10 -o /dev/null "https://$HOST/insights.js" || { echo "HTTPS is set up, but https://$HOST/insights.js did not load. Send this output to Claude." >&2; exit 1; }
echo "Done: https://$HOST is ready."
