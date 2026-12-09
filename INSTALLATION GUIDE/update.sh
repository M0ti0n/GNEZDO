#!/bin/bash
# Update the GNEZDO server to the newest release (or a given version), after a database backup.
# Run:  sudo bash update.sh          (newest)
#       sudo bash update.sh 1.0.6    (that version: also to go back to an older one)
# Settings, config.json, users, the sign-in keys and the database are kept.
set -euo pipefail

APP=/opt/gnezdo
VER=${1:-}
if [ -n "$VER" ]; then
  URL="https://github.com/M0ti0n/GNEZDO/releases/download/v${VER#v}/gnezdo-server-linux.tar.gz"
else
  URL=https://github.com/M0ti0n/GNEZDO/releases/latest/download/gnezdo-server-linux.tar.gz
fi

if [ "$(id -u)" -ne 0 ]; then echo "Run it with sudo:  sudo bash $0"; exit 1; fi
if [ ! -x "$APP/program/GNEZDO" ]; then echo "GNEZDO is not installed in $APP (see install.sh)."; exit 1; fi
cd /tmp
version() { grep -a -o -m1 -E '[0-9]+\.[0-9]+\.[0-9]+\+[0-9a-f]{7}' "$APP/program/Gnezdo.Api.dll" 2>/dev/null || echo "unknown"; }
echo "now: $(version)"

echo "=== 1/3 Database backup before the update ==="
if grep -q '"postgres"' "$APP/config.json" 2>/dev/null && command -v pg_dump >/dev/null; then
  mkdir -p /var/backups/gnezdo; chown postgres:postgres /var/backups/gnezdo
  runuser -u postgres -- pg_dump -Fc -f /var/backups/gnezdo/before-update.dump gnezdo
  echo "saved: /var/backups/gnezdo/before-update.dump"
else
  echo "not PostgreSQL on this server: back up its database yourself before updating"
  read -rp "Go on without a backup? (y/N) " A; [ "${A,,}" = y ] || exit 1
fi

echo "=== 2/3 Download ==="
TMP=$(mktemp -d)
wget -q --show-progress -O "$TMP/gnezdo.tar.gz" "$URL"

echo "=== 3/3 Install and start ==="
systemctl stop gnezdo
tar xzf "$TMP/gnezdo.tar.gz" -C /opt
rm -rf "$TMP"
chown -R gnezdo:gnezdo "$APP"
systemctl start gnezdo
PORT=$(grep -o -E '"Urls"[^,}]*' "$APP/config.json" | grep -o -E ':[0-9]+"' | tr -d ':"' || true)
PORT=${PORT:-8090}
for i in $(seq 1 60); do curl -fs "http://localhost:$PORT/api/health" >/dev/null && break; sleep 2; done
if systemctl is-active --quiet gnezdo && curl -fs "http://localhost:$PORT/api/health" >/dev/null; then
  echo
  echo "UPDATED: $(version)"
  echo "Reload GNEZDO in the browsers (Ctrl+F5)."
else
  echo "GNEZDO DID NOT START:"; journalctl -u gnezdo -n 40 --no-pager
  echo "Back to the version before:  sudo bash $0 <version>   (the database copy: /var/backups/gnezdo/before-update.dump)"
  exit 1
fi
