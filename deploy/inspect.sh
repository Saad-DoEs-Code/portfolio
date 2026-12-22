#!/usr/bin/env bash
# READ-ONLY report of what is already on a server, to plan a safe install next to other sites.
# Changes nothing, and prints no passwords, keys or .env contents.
#
#   sudo bash deploy/inspect.sh
#
# Then paste the whole output back.
set -uo pipefail

section() { printf '\n===== %s =====\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }

section "System"
. /etc/os-release 2>/dev/null && echo "OS: $PRETTY_NAME"
echo "Kernel: $(uname -r)  Arch: $(uname -m)"
echo "CPUs: $(nproc)"
free -h | awk 'NR<=3'
df -h / | awk 'NR<=2'
echo "Public IPv4: $(curl -4 -s -m 5 https://api.ipify.org || echo unknown)"
echo "Public IPv6: $(curl -6 -s -m 5 https://api6.ipify.org || echo none)"
echo "Swap: $(swapon --show --noheadings | awk '{print $1, $3}' | tr '\n' ' ' || true)"

section "Listening ports (process names only)"
ss -tlnpH 2>/dev/null | awk '{split($4,a,":"); port=a[length(a)]; match($0,/users:\(\("[^"]+"/); p=substr($0,RSTART+9,RLENGTH-10); print port, p}' | sort -n -u

section "Web servers"
for s in nginx apache2 httpd caddy traefik lighttpd; do
  if systemctl list-unit-files 2>/dev/null | grep -q "^$s.service"; then
    echo "$s: $(systemctl is-active "$s" 2>/dev/null) (enabled: $(systemctl is-enabled "$s" 2>/dev/null))"
  fi
done
have nginx && nginx -v 2>&1
have docker && { echo "Docker: $(docker --version)"; docker ps --format '  {{.Names}}  {{.Image}}  {{.Ports}}' 2>/dev/null; }

section "nginx sites (names and server_name lines only)"
if [[ -d /etc/nginx ]]; then
  ls -l /etc/nginx/sites-enabled/ 2>/dev/null | awk 'NR>1{print "  enabled:", $9, $10, $11}'
  ls /etc/nginx/conf.d/*.conf 2>/dev/null | sed 's/^/  conf.d: /'
  grep -RhoE '^\s*(server_name|listen)\s[^;]*;' /etc/nginx/sites-enabled/ /etc/nginx/conf.d/ 2>/dev/null | sed 's/^\s*/  /' | sort | uniq -c
  echo "nginx config test:"; nginx -t 2>&1 | sed 's/^/  /'
fi

section "Certificates"
if have certbot; then certbot certificates 2>/dev/null | grep -E "Certificate Name|Domains|Expiry" | sed 's/^\s*/  /'; else echo "certbot not installed"; fi

section "Firewall"
if have ufw; then ufw status verbose 2>/dev/null | sed 's/^/  /'; else echo "ufw not installed"; fi
echo "iptables INPUT policy: $(iptables -S INPUT 2>/dev/null | head -1 || echo unknown)"
echo "SSH port(s): $(ss -tlnpH 2>/dev/null | grep -E 'sshd' | awk '{n=split($4,a,":"); print a[n]}' | sort -u | tr '\n' ' ')"

section "Runtimes"
for b in python3 node npm pm2 git sqlite3 psql mysql; do
  if have "$b"; then printf '%-8s %s  (%s)\n' "$b" "$("$b" --version 2>&1 | head -1)" "$(command -v "$b")"; else printf '%-8s missing\n' "$b"; fi
done
python3 -c 'import ensurepip' 2>/dev/null && echo "python3-venv: ok" || echo "python3-venv: missing"
dpkg -l 2>/dev/null | awk '/^ii  nodejs /{print "nodejs package:", $3}'
ls /etc/apt/sources.list.d/ 2>/dev/null | grep -i node | sed 's/^/node apt source: /'
[[ -d "${SUDO_USER:+/home/$SUDO_USER}/.nvm" ]] && echo "nvm: present for $SUDO_USER"

section "App services (names only)"
systemctl list-units --type=service --state=running --no-legend 2>/dev/null | awk '{print "  " $1}' | grep -vE 'systemd|dbus|cron|ssh|getty|polkit|udisks|networkd|resolved|journald|logind|rsyslog|snapd|unattended|multipathd|irqbalance|ModemManager|qemu|serial|user@|packagekit|fwupd' || true
have pm2 && { echo "pm2 apps:"; pm2 ls 2>/dev/null | sed 's/^/  /'; }

section "Name clashes for the portfolio"
id portfolio >/dev/null 2>&1 && echo "user 'portfolio' EXISTS" || echo "user 'portfolio': free"
[[ -e /etc/systemd/system/portfolio.service ]] && echo "portfolio.service EXISTS" || echo "portfolio.service: free"
[[ -e /etc/nginx/sites-available/portfolio ]] && echo "nginx site 'portfolio' EXISTS" || echo "nginx site 'portfolio': free"
[[ -e /srv/portfolio ]] && echo "/srv/portfolio EXISTS" || echo "/srv/portfolio: free"
echo "Contents of /srv and /var/www:"; ls -1 /srv /var/www 2>/dev/null | sed 's/^/  /'

printf '\n===== End of report: nothing was changed =====\n'
