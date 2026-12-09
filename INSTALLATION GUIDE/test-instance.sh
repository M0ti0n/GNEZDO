#!/bin/bash
# A TEST GNEZDO next to production on the same Linux server, for trying the features under test
# (the "dev" branch's test build) without any risk to production or the machines.
#
#                      production                     test
#   program            /opt/gnezdo                    /opt/gnezdo-test
#   service            gnezdo                         gnezdo-test
#   address            http://<server>:8090 / https   http://<server>:8091
#   database           gnezdo                         gnezdo_test  (a copy of production's)
#   NC / job folders   /srv/nc/..., /srv/jobs/...     /srv/nc-test/..., /srv/jobs-test/...
#   GNEZDO version     the newest release ("latest")  the newest test build ("test-build")
#
# The test service can't even see /srv/nc and /srv/jobs (systemd blocks them), so a test build never
# writes a program the machines would cut.
#
# Run:
#   sudo bash test-instance.sh install     first time: program, a copy of the data, service
#   sudo bash test-instance.sh update      the newest test build (data stays)
#   sudo bash test-instance.sh copy-data   the test data replaced by a fresh copy of production's
#   sudo bash test-instance.sh remove      the test GNEZDO, its database and folders removed
set -euo pipefail

PROD=/opt/gnezdo
APP=/opt/gnezdo-test
PORT=${GNEZDO_TEST_PORT:-8091}
URL=https://github.com/M0ti0n/GNEZDO/releases/download/test-build/gnezdo-server-linux.tar.gz
CMD=${1:-}

if [ "$(id -u)" -ne 0 ]; then echo "Run it with sudo:  sudo bash $0 $CMD"; exit 1; fi
if [ ! -f "$PROD/config.json" ] || ! id gnezdo >/dev/null 2>&1; then echo "Production GNEZDO is not installed here (install.sh first)."; exit 1; fi
cd /tmp
step() { echo; echo "=== $* ==="; }
version() { grep -a -o -m1 -E '[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9]+)?\+[0-9a-f]{7}' "$1/program/Gnezdo.Api.dll" 2>/dev/null || echo "unknown"; }

download() {
  local tmp; tmp=$(mktemp -d)
  echo "downloading the newest test build..."
  if ! wget -q -O "$tmp/gnezdo.tar.gz" "$URL"; then
    echo "No test build to download (a build of the dev branch makes one: GitHub -> Actions -> Run workflow on dev)."
    rm -rf "$tmp"; exit 1
  fi
  tar xzf "$tmp/gnezdo.tar.gz" -C "$tmp"
  mkdir -p "$APP"
  cp -a "$tmp/gnezdo/." "$APP/"
  rm -rf "$tmp"
  chown -R gnezdo:gnezdo "$APP"
}

copy_data() {
  step "Copy production's database into gnezdo_test"
  systemctl stop gnezdo-test 2>/dev/null || true
  sudo -u postgres dropdb --if-exists gnezdo_test
  sudo -u postgres createdb -O gnezdo -E UTF8 -T template0 gnezdo_test
  sudo -u postgres pg_dump -Fc gnezdo | sudo -u postgres pg_restore --no-owner --role=gnezdo -d gnezdo_test
  # the machines' folders in the copy: /srv/nc -> /srv/nc-test, /srv/jobs -> /srv/jobs-test
  sudo -u postgres psql -d gnezdo_test -v ON_ERROR_STOP=1 -q -c \
    "UPDATE \"Settings\" SET \"Value\" = replace(replace(\"Value\", '/srv/nc/', '/srv/nc-test/'), '/srv/jobs/', '/srv/jobs-test/') WHERE \"Key\" = 'machines';"
  mkdir -p /srv/nc-test /srv/jobs-test
  for d in /srv/nc/* /srv/jobs/*; do
    [ -d "$d" ] || continue
    t=${d/#\/srv\/nc\//\/srv\/nc-test\/}; t=${t/#\/srv\/jobs\//\/srv\/jobs-test\/}
    mkdir -p "$t"
  done
  chown -R gnezdo:gnezdo /srv/nc-test /srv/jobs-test
  echo "copied; the test machines write to /srv/nc-test and /srv/jobs-test"
}

case "$CMD" in
install)
  step "1/4 Program"
  download
  step "2/4 Settings (a copy of production's, its own database and port)"
  [ -f "$APP/config.json" ] || cp "$PROD/config.json" "$APP/config.json"
  python3 - "$APP/config.json" "$PORT" <<'PY'
import json, re, sys
p, port = sys.argv[1], sys.argv[2]
c = json.load(open(p, encoding="utf-8"))
cs = c["ConnectionStrings"]["Gnezdo"]
c["ConnectionStrings"]["Gnezdo"] = re.sub(r"Database=[^;]*", "Database=gnezdo_test", cs)
c["Urls"] = "http://0.0.0.0:" + port
json.dump(c, open(p, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
PY
  # the same sign-in keys as production: one sign-in works on both (same server name)
  [ -d "$PROD/data" ] && [ ! -d "$APP/data" ] && cp -a "$PROD/data" "$APP/data"
  chown -R gnezdo:gnezdo "$APP"; chmod 600 "$APP/config.json"
  copy_data
  step "3/4 Service gnezdo-test"
  sed -e "s#/opt/gnezdo#$APP#g" -e 's/^Description=.*/Description=GNEZDO TEST (features under test)/' \
    "$APP/gnezdo.service" > /etc/systemd/system/gnezdo-test.service
  mkdir -p /etc/systemd/system/gnezdo-test.service.d
  cat > /etc/systemd/system/gnezdo-test.service.d/test.conf <<'CONF'
[Service]
UMask=0002
# a test build never reaches production's machine folders
InaccessiblePaths=-/srv/nc -/srv/jobs -/opt/gnezdo
CONF
  systemctl daemon-reload
  systemctl enable gnezdo-test
  systemctl restart gnezdo-test
  if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then ufw allow ${PORT}/tcp >/dev/null; fi
  ;;
update)
  [ -d "$APP" ] || { echo "No test GNEZDO yet: sudo bash $0 install"; exit 1; }
  echo "now: $(version "$APP")"
  systemctl stop gnezdo-test
  download
  systemctl start gnezdo-test
  ;;
copy-data)
  [ -d "$APP" ] || { echo "No test GNEZDO yet: sudo bash $0 install"; exit 1; }
  copy_data
  systemctl start gnezdo-test
  ;;
remove)
  read -rp "Remove the test GNEZDO, its database gnezdo_test and /srv/nc-test, /srv/jobs-test? (y/N) " A
  [ "${A,,}" = y ] || exit 1
  systemctl disable --now gnezdo-test 2>/dev/null || true
  rm -rf /etc/systemd/system/gnezdo-test.service /etc/systemd/system/gnezdo-test.service.d "$APP" /srv/nc-test /srv/jobs-test
  systemctl daemon-reload
  sudo -u postgres dropdb --if-exists gnezdo_test
  echo "removed (production untouched)"; exit 0
  ;;
*)
  echo "Use: sudo bash $0 install | update | copy-data | remove"; exit 1
  ;;
esac

step "Check"
for i in $(seq 1 60); do curl -fs "http://localhost:$PORT/api/health" >/dev/null && break; sleep 2; done
if curl -fs "http://localhost:$PORT/api/health" >/dev/null; then
  echo
  echo "TEST GNEZDO IS RUNNING:  http://$(hostname):$PORT   version $(version "$APP")"
  echo "Production is untouched:  version $(version "$PROD")"
else
  echo "TEST GNEZDO DID NOT ANSWER:"; journalctl -u gnezdo-test -n 40 --no-pager; exit 1
fi
