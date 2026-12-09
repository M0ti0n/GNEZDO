#!/bin/bash
# DWG drawings on the GNEZDO server: the ODA File Converter (free, from opendesign.com), set up so it
# runs on a server without a screen. GNEZDO reads DXF itself and converts each DWG with it.
#
# 1. On a PC: opendesign.com -> ODA File Converter -> download the Linux 64-bit .deb (accept its license).
# 2. Copy it to the server, e.g. from Windows PowerShell:
#      scp $HOME\Downloads\ODAFileConverter_*.deb admin@192.168.1.10:~/
# 3. On the server:
#      sudo bash dwg-converter.sh ~/ODAFileConverter_QT6_lnxX64_8.3dll_25.12.deb
#
# The converter is a window program: on a server it runs in a virtual screen (Xvfb), through a small
# starter /opt/gnezdo-tools/ODAFileConverter that GNEZDO is pointed at (config.json "DwgConverter").
# Safe to run again, e.g. with a newer .deb.
set -euo pipefail

DEB=${1:-}
WRAP=/opt/gnezdo-tools/ODAFileConverter

if [ "$(id -u)" -ne 0 ]; then echo "Run it with sudo:  sudo bash $0 <the .deb file>"; exit 1; fi
if [ -z "$DEB" ] || [ ! -f "$DEB" ]; then
  echo "Give the downloaded .deb:  sudo bash $0 ~/ODAFileConverter_....deb"
  echo "(opendesign.com -> ODA File Converter -> Linux 64-bit .deb)"
  exit 1
fi
DEB=$(readlink -f "$DEB")
cd /tmp
step() { echo; echo "=== $* ==="; }

step "1/4 Install the ODA File Converter and a virtual screen"
export DEBIAN_FRONTEND=noninteractive
# + the libraries Qt 6 (newer converter versions) needs on a server, which the package doesn't pull in
apt-get install -y "$DEB" xvfb xauth libopengl0 libegl1 libxkbcommon0 libxkbcommon-x11-0 libxcb-cursor0 \
  libxcb-icccm4 libxcb-image0 libxcb-keysyms1 libxcb-render-util0 libxcb-xinerama0 libxcb-xkb1 libxcb-shape0 \
  libfontconfig1 libdbus-1-3
ODA=$(command -v ODAFileConverter || true)
if [ -z "$ODA" ]; then
  ODA=$(find /usr/bin /opt -maxdepth 3 -type f -name ODAFileConverter 2>/dev/null | sort -r | head -n 1 || true)
fi
if [ -z "$ODA" ]; then echo "ODAFileConverter was not found after installing $DEB"; exit 1; fi
echo "found: $ODA"

step "2/4 Starter that runs it in a virtual screen"
mkdir -p "$(dirname "$WRAP")"
cat > "$WRAP" <<SH
#!/bin/sh
# ODA File Converter in a virtual screen (the GNEZDO server has none). dwg-converter.sh
exec xvfb-run -a -s "-screen 0 1024x768x24" "$ODA" "\$@"
SH
chmod 755 "$WRAP"
echo "$WRAP -> $ODA"

step "3/4 Test it on a small drawing"
T=$(mktemp -d); mkdir -p "$T/in" "$T/out" "$T/back"; chmod -R 777 "$T"
# as the gnezdo user, the way GNEZDO runs it (as root when GNEZDO is not installed yet)
AS=""; id gnezdo >/dev/null 2>&1 && AS="runuser -u gnezdo --"
printf '0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0\n20\n0\n30\n0\n11\n100\n21\n0\n31\n0\n0\nENDSEC\n0\nEOF\n' > "$T/in/test.dxf"
# DXF -> DWG -> DXF: both directions through the converter, as GNEZDO will use it
timeout 120 $AS "$WRAP" "$T/in" "$T/out" ACAD2018 DWG 0 1 "*.DXF" >"$T/log.txt" 2>&1 || true
if [ -f "$T/out/test.dwg" ]; then
  timeout 120 $AS "$WRAP" "$T/out" "$T/back" ACAD2018 DXF 0 1 "*.DWG" >>"$T/log.txt" 2>&1 || true
fi
if [ -f "$T/back/test.dxf" ]; then echo "the converter works (DXF -> DWG -> DXF)"; OK=1
else echo "THE TEST CONVERSION DID NOT WORK. The converter said:"; tail -n 20 "$T/log.txt"; OK=0; fi
[ "$OK" = 1 ] && rm -rf "$T"

step "4/4 GNEZDO uses it"
for app in /opt/gnezdo /opt/gnezdo-test; do
  [ -f "$app/config.json" ] || continue
  python3 - "$app/config.json" "$WRAP" <<'PY'
import json, sys
p, w = sys.argv[1], sys.argv[2]
c = json.load(open(p, encoding="utf-8"))
c.setdefault("Gnezdo", {})["DwgConverter"] = w
json.dump(c, open(p, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
PY
  echo "$app/config.json: DwgConverter = $WRAP"
done
systemctl restart gnezdo 2>/dev/null || true
systemctl restart gnezdo-test 2>/dev/null || true
PORT=$(grep -o -E '"Urls"[^,}]*' /opt/gnezdo/config.json 2>/dev/null | grep -o -E ':[0-9]+"' | tr -d ':"' || true); PORT=${PORT:-8090}
for i in $(seq 1 30); do curl -fs "http://localhost:$PORT/api/health" >/dev/null && break; sleep 2; done
echo
if systemctl is-active --quiet gnezdo; then echo "GNEZDO restarted and uses it."; else echo "GNEZDO is not running: journalctl -u gnezdo -n 40"; fi
[ "$OK" = 1 ] && echo "DWG READY: drop a DWG into GNEZDO's Import 2D to try one of yours."
