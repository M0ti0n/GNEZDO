#!/bin/bash
# Go back to an older GNEZDO version on the server, after a database backup.
# Run:  sudo bash rollback.sh 1.2.0
#       (or set VERSION below and run  sudo bash rollback.sh)
#
# A newer version can change the database (a new table or column). An older version does not know those
# changes and may then not start or lose data, so this script first checks, with the database itself, which
# changes the older version knows. When the database has changes it does not know, it REFUSES and stops.
# Going back is then only possible together with a copy of the database from before those changes:
#       sudo bash rollback.sh 1.2.0 --with-database /var/backups/gnezdo/before-update-...-from-1.2.0.dump
# (what was saved in GNEZDO after that copy is lost). Settings, config.json, users and sign-in keys are kept.
set -euo pipefail

# The version to go back to: set it here, or give it after the script's name.
VERSION=""

APP=/opt/gnezdo
BK=/var/backups/gnezdo
VER=""; DBFILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --with-database) DBFILE=${2:-}; shift 2 ;;
    *) VER=$1; shift ;;
  esac
done
VER=${VER:-$VERSION}; VER=${VER#v}

if [ "$(id -u)" -ne 0 ]; then echo "Run it with sudo:  sudo bash $0 <version>"; exit 1; fi
if [ -z "$VER" ]; then echo "Which version?  sudo bash $0 1.2.0   (or set VERSION in the script)"; exit 1; fi
if [ ! -x "$APP/program/GNEZDO" ]; then echo "GNEZDO is not installed in $APP (see install.sh)."; exit 1; fi
if [ -n "$DBFILE" ] && [ ! -f "$DBFILE" ]; then echo "No such database copy: $DBFILE"; ls -1t "$BK"/*.dump 2>/dev/null | head; exit 1; fi
version() { grep -a -o -m1 -E '[0-9]+\.[0-9]+\.[0-9]+\+[0-9a-f]{7}' "$1" 2>/dev/null || echo "unknown"; }
NOW=$(version "$APP/program/Gnezdo.Api.dll")
echo "now: $NOW   going back to: $VER"
PG=0; grep -q '"postgres"' "$APP/config.json" 2>/dev/null && command -v psql >/dev/null && PG=1

echo "=== 1/4 Download $VER ==="
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
URL="https://github.com/M0ti0n/GNEZDO/releases/download/v$VER/gnezdo-server-linux.tar.gz"
if ! wget -q --show-progress -O "$TMP/gnezdo.tar.gz" "$URL"; then echo "Version $VER not found: $URL"; exit 1; fi
tar xzf "$TMP/gnezdo.tar.gz" -C "$TMP" gnezdo/program/Gnezdo.Api.dll

echo "=== 2/4 Does $VER know this database? ==="
# the database changes each version knows are named in its program (yyyymmddhhmmss_Name)
grep -a -o -E '20[0-9]{12}_[A-Za-z0-9_]+' "$TMP/gnezdo/program/Gnezdo.Api.dll" | sort -u > "$TMP/known"
if [ "$PG" = 1 ]; then
  runuser -u postgres -- psql -At -d gnezdo -c 'SELECT "MigrationId" FROM "__EFMigrationsHistory"' | sort -u > "$TMP/applied"
  comm -23 "$TMP/applied" "$TMP/known" > "$TMP/unknown"
  if [ -s "$TMP/unknown" ] && [ -z "$DBFILE" ]; then
    echo
    echo "REFUSED: the database has changes that $VER does not know (made by a newer version):"
    sed 's/^/  /' "$TMP/unknown"
    echo "With them, $VER could fail or lose data. Nothing was changed."
    echo "Going back is only possible with a database copy from before those changes (what was saved since is lost):"
    ls -1t "$BK"/*.dump 2>/dev/null | head -8 | sed 's/^/  /'
    echo "  sudo bash $0 $VER --with-database <one of them>"
    exit 1
  fi
  [ -s "$TMP/unknown" ] || echo "yes: $VER knows every change of this database"
else
  echo "not PostgreSQL on this server: the database cannot be checked here."
  read -rp "Go back to $VER anyway (only if you know it did not change the database)? (y/N) " A; [ "${A,,}" = y ] || exit 1
fi

echo "=== 3/4 Database backup ==="
if [ "$PG" = 1 ]; then
  mkdir -p "$BK"; chown postgres:postgres "$BK"
  DUMP="$BK/before-rollback-$(date +%Y%m%d-%H%M)-from-$(echo "$NOW" | cut -d+ -f1).dump"
  runuser -u postgres -- pg_dump -Fc -f "$DUMP" gnezdo
  echo "saved: $DUMP"
fi

echo "=== 4/4 Install $VER and start ==="
systemctl stop gnezdo
if [ -n "$DBFILE" ]; then
  echo "database back to: $DBFILE"
  runuser -u postgres -- pg_restore --clean --if-exists -d gnezdo "$DBFILE"
fi
tar xzf "$TMP/gnezdo.tar.gz" -C /opt
chown -R gnezdo:gnezdo "$APP"
systemctl start gnezdo
PORT=$(grep -o -E '"Urls"[^,}]*' "$APP/config.json" | grep -o -E ':[0-9]+"' | tr -d ':"' || true)
PORT=${PORT:-8090}
for i in $(seq 1 60); do curl -fs "http://localhost:$PORT/api/health" >/dev/null && break; sleep 2; done
if systemctl is-active --quiet gnezdo && curl -fs "http://localhost:$PORT/api/health" >/dev/null; then
  echo
  echo "BACK TO: $(version "$APP/program/Gnezdo.Api.dll")"
  echo "Reload GNEZDO in the browsers (Ctrl+F5)."
else
  echo "GNEZDO DID NOT START:"; journalctl -u gnezdo -n 40 --no-pager
  echo "To the version before again:  sudo bash update.sh $(echo "$NOW" | cut -d+ -f1)"
  exit 1
fi
