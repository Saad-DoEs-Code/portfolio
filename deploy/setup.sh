#!/usr/bin/env bash
# Install the portfolio on an Ubuntu/Debian server, including one that already hosts other sites.
#
#   sudo bash deploy/setup.sh saadurrehman.tech you@example.com www.saadurrehman.tech
#                             ^ main domain      ^ for Let's Encrypt  ^ optional extra names
#
# Run it from the cloned repository (e.g. /srv/portfolio).
#
# Safe next to other sites:
#   * checks everything first and stops before changing anything if it finds a problem
#   * installs only missing packages and never upgrades ones already installed
#   * adds its own nginx site, never edits or removes other sites (or the default one)
#   * if nginx rejects the new config, removes it again so other sites keep working
#   * touches the firewall only if one is already on, and then only opens ports 80 and 443
#   * restarts only its own service; nginx is reloaded, not restarted
#
# Passing your email accepts Let's Encrypt's terms (they use it for expiry warnings).
# Safe to run again: existing .env, database and uploads are kept.
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
shift 2 2>/dev/null || true
EXTRA_DOMAINS=("$@")
if [[ -z "$DOMAIN" || -z "$EMAIL" ]]; then
  echo "Usage: sudo bash deploy/setup.sh yourdomain.com you@example.com [www.yourdomain.com ...]" >&2
  exit 1
fi
[[ $EUID -eq 0 ]] || { echo "Run with sudo." >&2; exit 1; }
ALL_DOMAINS=("$DOMAIN" "${EXTRA_DOMAINS[@]}")

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_USER=portfolio
MARKER="# managed by orbital-portfolio setup.sh"
fail() { echo; echo "STOPPED (nothing changed): $*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

echo "==> Pre-flight checks for ${ALL_DOMAINS[*]} in $APP_DIR"

# 1. OS
. /etc/os-release 2>/dev/null || true
[[ "${ID:-}" == "ubuntu" || "${ID:-}" == "debian" || "${ID_LIKE:-}" == *debian* ]] \
  || fail "This script supports Ubuntu/Debian only (found ${PRETTY_NAME:-unknown})."

# 2. Who owns ports 80/443? Anything other than nginx means another web server is in charge.
for port in 80 443; do
  owner="$(ss -tlnpH "sport = :$port" 2>/dev/null | grep -oE 'users:\(\("[^"]+"' | head -1 | cut -d'"' -f2 || true)"
  if [[ -n "$owner" && "$owner" != "nginx" ]]; then
    fail "Port $port is served by '$owner', not nginx. Tell Claude so the setup can be adapted to it."
  fi
done

# 3. Name clashes with something that isn't ours
if [[ -e /etc/systemd/system/portfolio.service ]] && ! grep -q "orbital-portfolio" /etc/systemd/system/portfolio.service; then
  fail "/etc/systemd/system/portfolio.service already exists and belongs to something else."
fi
if [[ -e /etc/nginx/sites-available/portfolio ]] && ! grep -q "orbital-portfolio\|managed by Certbot" /etc/nginx/sites-available/portfolio; then
  fail "/etc/nginx/sites-available/portfolio already exists and belongs to something else."
fi
if id -u "$APP_USER" >/dev/null 2>&1 && [[ "$(getent passwd "$APP_USER" | cut -d: -f6)" != "$APP_DIR" ]]; then
  fail "A user named '$APP_USER' already exists with a different home folder."
fi
if [[ -d /etc/nginx/sites-enabled ]]; then
  for d in "${ALL_DOMAINS[@]}"; do
    clash="$(grep -RlE "server_name[^;]*\b${d//./\\.}\b" /etc/nginx/sites-enabled/ /etc/nginx/conf.d/ 2>/dev/null | grep -v '/portfolio$' || true)"
    [[ -z "$clash" ]] || fail "$d is already used by another nginx site: $clash"
  done
fi

# 4. Node: reuse what's installed (another site may depend on it); only install if missing.
INSTALL_NODE=0
if have node; then
  major="$(node -p 'process.versions.node.split(".")[0]')"
  (( major >= 18 )) || fail "Node $(node -v) is installed but the site needs 18 or newer. Upgrading it could affect the other site, so do that deliberately first."
  have npm || fail "node is installed without npm."
  echo "    Reusing Node $(node -v)"
else
  INSTALL_NODE=1
fi

# 5. DNS must point at this server, over IPv4 and (if present) IPv6, or the certificate will fail.
MY_V4="$(curl -4 -s -m 6 https://api.ipify.org || true)"
MY_V6="$(curl -6 -s -m 6 https://api6.ipify.org || true)"
for d in "${ALL_DOMAINS[@]}"; do
  read -r -a v4 <<<"$(python3 -c "import socket,sys
try: print(' '.join(sorted({a[4][0] for a in socket.getaddrinfo(sys.argv[1],80,socket.AF_INET)})))
except Exception: print('')" "$d")"
  read -r -a v6 <<<"$(python3 -c "import socket,sys
try: print(' '.join(sorted({a[4][0] for a in socket.getaddrinfo(sys.argv[1],80,socket.AF_INET6)})))
except Exception: print('')" "$d")"
  [[ ${#v4[@]} -gt 0 ]] || fail "$d has no A record. Point it at ${MY_V4:-the IPv4 address of this server}."
  [[ " ${v4[*]} " == *" $MY_V4 "* ]] || fail "$d points to ${v4[*]}, but this server is $MY_V4. Fix the A record."
  if [[ ${#v6[@]} -gt 0 && " ${v6[*]} " != *" $MY_V6 "* ]]; then
    fail "$d has an IPv6 (AAAA) record ${v6[*]} that is not this server (${MY_V6:-no IPv6}). Delete that AAAA record at your DNS provider, wait a few minutes, and run again."
  fi
  v6txt="${v6[*]:-}"
  echo "    DNS ok: $d -> ${v4[*]}${v6txt:+ / $v6txt}"
done

echo "==> Checks passed. Installing."

# Swap only on small servers that have none (the frontend build needs memory).
if [[ -z "$(swapon --show)" ]] && (( $(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo) < 2000 )); then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "    Added a 2 GB swap file"
fi

echo "==> Missing packages only (nothing already installed is upgraded)"
PKGS=(python3-venv python3-pip sqlite3 git)
have nginx || PKGS+=(nginx)
have certbot || PKGS+=(certbot python3-certbot-nginx)
dpkg -s python3-certbot-nginx >/dev/null 2>&1 || PKGS+=(python3-certbot-nginx)
(( INSTALL_NODE )) && PKGS+=(nodejs npm)
apt-get update -y >/dev/null
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-upgrade "${PKGS[@]}"

echo "==> App user and permissions"
# nginx runs as www-data and must read what the app user builds, so www-data is the app user's main
# group, folders pass their group on (setgid), and only .env stays private to the app user.
fix_perms() {
  chown -R "$APP_USER":www-data "$APP_DIR"
  chmod -R g+rX,o-rwx "$APP_DIR"
  find "$APP_DIR" -type d -exec chmod g+s {} +
  chmod 600 "$APP_DIR/backend/.env" 2>/dev/null || true
}
if ! id -u "$APP_USER" >/dev/null 2>&1; then
  useradd --system --gid www-data --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
elif [[ "$(id -gn "$APP_USER")" != "www-data" ]]; then
  systemctl stop portfolio 2>/dev/null || true
  usermod --gid www-data "$APP_USER"
fi
fix_perms
d="$(dirname "$APP_DIR")"
while [[ "$d" != "/" ]]; do chmod o+x "$d" 2>/dev/null || true; d="$(dirname "$d")"; done
# runuser (util-linux) instead of sudo: it exists on every Ubuntu and doesn't depend on sudo vs sudo-rs options.
as_app() { runuser -u "$APP_USER" -- env HOME="$APP_DIR" bash -c "umask 007; cd '$APP_DIR' && $1"; }

echo "==> Back-end environment"
ENV_FILE="$APP_DIR/backend/.env"
HOSTS="$(IFS=,; echo "${ALL_DOMAINS[*]}")"
ORIGINS="$(printf 'https://%s,' "${ALL_DOMAINS[@]}")"; ORIGINS="${ORIGINS%,}"
if [[ ! -f "$ENV_FILE" ]]; then
  SECRET="$(python3 -c 'import secrets; print(secrets.token_urlsafe(50))')"
  ADMIN_PATH="control-$(python3 -c 'import secrets; print(secrets.token_hex(4))')"
  cat > "$ENV_FILE" <<EOF
DJANGO_DEBUG=false
DJANGO_SECRET_KEY=$SECRET
DJANGO_ALLOWED_HOSTS=$HOSTS
DJANGO_CSRF_TRUSTED_ORIGINS=$ORIGINS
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
  echo "    Created backend/.env"
else
  echo "    Keeping existing backend/.env"
fi
chown "$APP_USER":www-data "$ENV_FILE"
chmod 600 "$ENV_FILE"

echo "==> Python packages, database, static files"
as_app "python3 -m venv backend/.venv"
as_app "backend/.venv/bin/pip install --quiet --upgrade pip"
as_app "backend/.venv/bin/pip install --quiet -r backend/requirements.txt -c backend/constraints.txt"
as_app "cd backend && .venv/bin/python manage.py migrate --noinput"
as_app "cd backend && .venv/bin/python manage.py collectstatic --noinput"
as_app "mkdir -p backend/media backend/cache"

echo "==> Front-end build"
as_app "cd frontend && npm ci --no-audit --no-fund && npm run build"
fix_perms

echo "==> Service (only ours is started or restarted)"
{ echo "$MARKER"; sed "s#__APP_DIR__#$APP_DIR#g" "$APP_DIR/deploy/systemd/portfolio.service"; } > /etc/systemd/system/portfolio.service
{ echo "$MARKER"; sed "s#__APP_DIR__#$APP_DIR#g" "$APP_DIR/deploy/systemd/portfolio-live.service"; } > /etc/systemd/system/portfolio-live.service
systemctl daemon-reload
systemctl enable portfolio portfolio-live >/dev/null
systemctl restart portfolio portfolio-live

echo "==> nginx site (other sites untouched)"
cp "$APP_DIR/deploy/nginx/portfolio_proxy_params" /etc/nginx/portfolio_proxy_params
cp "$APP_DIR/deploy/nginx/portfolio_maps.conf" /etc/nginx/conf.d/portfolio_maps.conf
cp "$APP_DIR/deploy/nginx/portfolio_security_headers" /etc/nginx/portfolio_security_headers
cp "$APP_DIR/deploy/nginx/portfolio_live" /etc/nginx/portfolio_live
cp "$APP_DIR/deploy/nginx/portfolio_seo" /etc/nginx/portfolio_seo
SITE=/etc/nginx/sites-available/portfolio
if [[ ! -f "$SITE" ]] || ! grep -q "managed by Certbot" "$SITE"; then
  { echo "$MARKER"; sed -e "s#__APP_DIR__#$APP_DIR#g" -e "s#__DOMAIN__#${ALL_DOMAINS[*]}#g" "$APP_DIR/deploy/nginx/portfolio.conf"; } > "$SITE"
fi
mkdir -p /etc/nginx/sites-enabled
ln -sf "$SITE" /etc/nginx/sites-enabled/portfolio
if ! nginx -t 2>/tmp/portfolio-nginx-test.log; then
  rm -f /etc/nginx/sites-enabled/portfolio
  cat /tmp/portfolio-nginx-test.log >&2
  nginx -t >/dev/null 2>&1 && echo "Removed the portfolio site again; other sites are unaffected." >&2
  fail "nginx rejected the portfolio config (shown above). Send it to Claude."
fi
systemctl reload nginx

echo "==> Firewall"
if have ufw && ufw status | grep -q "Status: active"; then
  ufw allow "Nginx Full" >/dev/null && echo "    Firewall is on: allowed ports 80 and 443"
else
  echo "    No active ufw firewall; left as it is"
fi

echo "==> HTTPS certificate"
CERT_ARGS=()
for d in "${ALL_DOMAINS[@]}"; do CERT_ARGS+=(-d "$d"); done
if ! certbot --nginx "${CERT_ARGS[@]}" --cert-name "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --redirect; then
  echo "Certificate failed. The site is installed and running on http only; other sites are unaffected." >&2
  echo "Check DNS (A and AAAA records) and run: sudo certbot --nginx ${CERT_ARGS[*]} --cert-name $DOMAIN --redirect" >&2
  exit 1
fi

echo "==> Nightly backups (03:15, kept 14 days in /var/backups/portfolio)"
cat > /etc/cron.d/portfolio-backup <<EOF
$MARKER
15 3 * * * root bash $APP_DIR/deploy/backup.sh >> /var/log/portfolio-backup.log 2>&1
EOF

ADMIN_PATH_NOW="$(grep -E '^DJANGO_ADMIN_URL=' "$ENV_FILE" | cut -d= -f2)"
cat <<EOF

Done. Site: https://$DOMAIN
Admin:  https://$DOMAIN/$ADMIN_PATH_NOW

Next:
  1. Add your Groq key:   sudo nano $ENV_FILE    then   sudo systemctl restart portfolio
  2. Bring your local content across, or create an admin:
     sudo -u $APP_USER $APP_DIR/backend/.venv/bin/python $APP_DIR/backend/manage.py createsuperuser
EOF
