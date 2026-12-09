#!/bin/bash
# GNEZDO server on Linux (Ubuntu / Debian) with PostgreSQL: everything for GNEZDO itself.
#   - PostgreSQL, GNEZDO's own database and database user (random password, only in config.json)
#   - the newest GNEZDO release in /opt/gnezdo, running as the service "gnezdo"
#   - a nightly backup at 2:00 (kept 30 days in /var/backups/gnezdo)
#   - the boot menu always continues by itself (a server without a screen never waits there)
#
# Run:  sudo bash install.sh
# Options (as variables in front):  sudo GNEZDO_PORT=8090 bash install.sh
# Safe to run again: the database is kept (its password is renewed in PostgreSQL and config.json together).
# See README.md in this folder.
set -euo pipefail

PORT=${GNEZDO_PORT:-8090}
URL=https://github.com/M0ti0n/GNEZDO/releases/latest/download/gnezdo-server-linux.tar.gz
APP=/opt/gnezdo
CFG=$APP/config.json

if [ "$(id -u)" -ne 0 ]; then echo "Run it with sudo:  sudo bash $0"; exit 1; fi
cd /tmp
step() { echo; echo "=== $* ==="; }

step "1/7 Packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y postgresql wget curl openssl python3
TZNAME=$(timedatectl show -p Timezone --value 2>/dev/null || echo UTC)
echo "time zone: $TZNAME (change it with: sudo timedatectl set-timezone Europe/...)"

step "2/7 PostgreSQL"
systemctl enable --now postgresql
for i in $(seq 1 30); do pg_isready -q && break; sleep 1; done
pg_isready
sudo -u postgres psql -tAc "SELECT version()"

step "3/7 GNEZDO's own database and database user"
PW=$(openssl rand -hex 24)
sudo -u postgres psql -v ON_ERROR_STOP=1 -q <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'gnezdo') THEN
    CREATE ROLE gnezdo LOGIN PASSWORD '$PW';
  ELSE
    ALTER ROLE gnezdo LOGIN PASSWORD '$PW';
  END IF;
END \$\$;
SQL
if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = 'gnezdo'" | grep -q 1; then
  sudo -u postgres createdb -O gnezdo -E UTF8 -T template0 gnezdo
  echo "database gnezdo created"
else
  echo "database gnezdo already there: kept"
fi
sudo -u postgres psql -d gnezdo -v ON_ERROR_STOP=1 -qc "CREATE EXTENSION IF NOT EXISTS citext"

step "4/7 Download and unpack GNEZDO"
id gnezdo >/dev/null 2>&1 || useradd --system --home-dir $APP --shell /usr/sbin/nologin gnezdo
TMP=$(mktemp -d)
wget -q --show-progress -O "$TMP/gnezdo.tar.gz" "$URL"
systemctl stop gnezdo 2>/dev/null || true
tar xzf "$TMP/gnezdo.tar.gz" -C /opt
rm -rf "$TMP"

step "5/7 config.json"
[ -f "$CFG" ] || cp $APP/config.example.json "$CFG"
GNEZDO_PW="$PW" GNEZDO_PORT="$PORT" GNEZDO_TZ="$TZNAME" python3 - "$CFG" <<'PY'
import json, os, sys
p = sys.argv[1]
c = json.load(open(p, encoding="utf-8"))
c.setdefault("ConnectionStrings", {})["Gnezdo"] = (
    "Host=localhost;Port=5432;Database=gnezdo;Username=gnezdo;Password=" + os.environ["GNEZDO_PW"])
c["Urls"] = "http://0.0.0.0:" + os.environ["GNEZDO_PORT"]
g = c.setdefault("Gnezdo", {})
g["Database"] = "postgres"
g["TimeZone"] = os.environ["GNEZDO_TZ"]
g.setdefault("SeedSampleData", False)
json.dump(c, open(p, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
PY
chown -R gnezdo:gnezdo $APP
chmod 600 "$CFG"
unset PW
echo "connection written (the database password is only in $CFG)"

step "6/7 Service, firewall, nightly backup, boot menu"
cp $APP/gnezdo.service /etc/systemd/system/gnezdo.service
# files GNEZDO writes (NC programs) may be replaced by the machines' FTP / shared folders (same group)
mkdir -p /etc/systemd/system/gnezdo.service.d
printf '[Service]\nUMask=0002\n' > /etc/systemd/system/gnezdo.service.d/umask.conf
systemctl daemon-reload
systemctl enable gnezdo
systemctl restart gnezdo
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow ${PORT}/tcp >/dev/null; echo "firewall: port $PORT opened"
else
  echo "firewall (ufw) is off: nothing to open (to turn it on, see README.md)"
fi
mkdir -p /var/backups/gnezdo
chown postgres:postgres /var/backups/gnezdo
chmod 700 /var/backups/gnezdo
cat > /usr/local/bin/gnezdo-backup <<'BACKUP'
#!/bin/bash
# GNEZDO nightly backup: database + settings (config.json, sign-in keys).
# Kept on this server 30 days; also copied to a Windows share (90 days) if backup-to-windows.sh set one up.
# Its messages:  journalctl -t gnezdo-backup
set -uo pipefail
DAY=$(date +%F)
LOCAL=/var/backups/gnezdo
SHARE=/mnt/gnezdo-backup
KEEP_LOCAL=30
KEEP_SHARE=90
log() { logger -t gnezdo-backup "$*"; echo "$*"; }
mkdir -p "$LOCAL"; chmod 700 "$LOCAL"
cd /tmp
DB="$LOCAL/gnezdo-$DAY.dump"
if runuser -u postgres -- pg_dump -Fc gnezdo > "$DB.part" && mv "$DB.part" "$DB"; then
  log "database saved: $DB ($(du -h "$DB" | cut -f1))"
else
  rm -f "$DB.part"; log "ERROR: database backup failed"; exit 1
fi
COPY=("$DB")
FILES="$LOCAL/gnezdo-files-$DAY.tar.gz"
if tar czf "$FILES" -C /opt/gnezdo config.json data 2>/dev/null; then COPY+=("$FILES"); log "settings saved: $FILES"; fi
find "$LOCAL" -maxdepth 1 -name 'gnezdo-*' -mtime +$KEEP_LOCAL -delete
if [ -f /root/.gnezdo-backup-smb ]; then
  ls "$SHARE" >/dev/null 2>&1   # wakes up the share connection
  if mountpoint -q "$SHARE" && cp "${COPY[@]}" "$SHARE"/; then
    find "$SHARE" -maxdepth 1 -name 'gnezdo-*' -mtime +$KEEP_SHARE -delete
    log "copied to the Windows share"
  else
    log "ERROR: Windows share not reachable: backup kept on this server only"; exit 2
  fi
fi
BACKUP
chmod 755 /usr/local/bin/gnezdo-backup
cat > /etc/cron.d/gnezdo-backup <<'CRON'
# GNEZDO backup every night at 2:00 (see /usr/local/bin/gnezdo-backup)
0 2 * * * root /usr/local/bin/gnezdo-backup >/dev/null 2>&1
CRON
chmod 644 /etc/cron.d/gnezdo-backup
echo "nightly backup at 2:00 into /var/backups/gnezdo"
if [ -d /etc/default/grub.d ] && command -v update-grub >/dev/null; then
  echo 'GRUB_RECORDFAIL_TIMEOUT=5' > /etc/default/grub.d/99-gnezdo-recordfail.cfg
  update-grub >/dev/null 2>&1 && echo "boot menu: continues by itself after 5 s"
fi

step "7/7 Check"
OK=0
for i in $(seq 1 60); do
  if curl -fs http://localhost:$PORT/api/health >/tmp/gnezdo-health.json; then OK=1; break; fi
  sleep 2
done
IP=$(hostname -I | awk '{print $1}')
echo
if [ $OK -eq 1 ]; then
  echo "GNEZDO IS RUNNING:  http://$IP:$PORT"
  cat /tmp/gnezdo-health.json; echo
  echo "Sign in as Admin (no password) and set its password at once: GNEZDO menu -> Settings -> Administration"
else
  echo "GNEZDO DID NOT ANSWER. Last messages:"
  journalctl -u gnezdo -n 60 --no-pager
  exit 1
fi
