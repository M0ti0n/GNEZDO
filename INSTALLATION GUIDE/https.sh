#!/bin/bash
# HTTPS for GNEZDO (no "Not secure" bar in the browser): Caddy in front of GNEZDO, with the server's
# own certificate authority (CA). No internet needed. Each PC trusts that CA once (README.md).
#   https://<server name>  and  https://<server address>   ->  GNEZDO
#   http://<server>/ca.crt                                  ->  the CA certificate for the PCs
# The old http://<server>:8090 keeps working.
#
# Run:  sudo bash https.sh                       (asks; Enter takes the server's name and address)
#       sudo HTTPS_NAMES="nc-server 192.168.1.10" bash https.sh
# Safe to run again (e.g. after the server's name or address changed). Other apps behind the same Caddy
# (an "import /etc/caddy/<app>.caddy" line each) keep their HTTPS; the new settings replace the old ones
# only when Caddy finds them valid.
set -euo pipefail

CA_SRC=/var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt
CA_WEB=/var/www/gnezdo-ca

if [ "$(id -u)" -ne 0 ]; then echo "Run it with sudo:  sudo bash $0"; exit 1; fi
cd /tmp
PORT=$(grep -o -E '"Urls"[^,}]*' /opt/gnezdo/config.json 2>/dev/null | grep -o -E ':[0-9]+"' | tr -d ':"' || true)
PORT=${PORT:-8090}
DEF="$(hostname) $(hostname -I | awk '{print $1}')"
NAMES=${HTTPS_NAMES:-}
if [ -z "$NAMES" ]; then
  read -rp "Names and addresses for https, space between [$DEF]: " NAMES
  NAMES=${NAMES:-$DEF}
fi
HTTPS_SITES=$(for n in $NAMES; do printf 'https://%s, ' "$n"; done | sed 's/, $//')
HTTP_SITES=$(for n in $NAMES; do printf 'http://%s, ' "$n"; done | sed 's/, $//')
FIRST=${NAMES%% *}

echo "=== 1/3 Install Caddy ==="
export DEBIAN_FRONTEND=noninteractive
apt-get install -y caddy curl

echo "=== 2/3 Settings ==="
mkdir -p "$CA_WEB"
CADDYFILE=/etc/caddy/Caddyfile
[ -f $CADDYFILE.orig ] || cp $CADDYFILE $CADDYFILE.orig 2>/dev/null || true
# other apps on this server add one "import /etc/caddy/<app>.caddy" line each: keep those whose file exists
OTHERS=$(grep -oE '^import /etc/caddy/[A-Za-z0-9_-]+\.caddy' $CADDYFILE 2>/dev/null | sort -u | while read -r w f; do [ ! -f "$f" ] || echo "$w $f"; done || true)
NEW=$(mktemp /etc/caddy/Caddyfile.new.XXXXXX); trap 'rm -f "$NEW" "$NEW.log"' EXIT
cat > "$NEW" <<CADDY
# GNEZDO over HTTPS (https.sh). Original: /etc/caddy/Caddyfile.orig
{
	# certificates from the server's own CA (office network, no internet needed)
	local_certs
}

$HTTPS_SITES {
	tls internal
	reverse_proxy 127.0.0.1:$PORT
}

# plain http: the CA certificate for the PCs, everything else goes to https
$HTTP_SITES {
	handle /ca.crt {
		root * $CA_WEB
		file_server
	}
	handle {
		redir https://{host}{uri} permanent
	}
}
CADDY
if [ -n "$OTHERS" ]; then printf '\n# other apps on this server\n%s\n' "$OTHERS" >> "$NEW"; echo "kept: $(echo "$OTHERS" | tr '\n' ' ')"; fi
# checked before it replaces the old one: a faulty file must not take the other apps down
if ! caddy validate --config "$NEW" --adapter caddyfile >"$NEW.log" 2>&1; then
  tail -5 "$NEW.log"; echo "The new Caddy settings are not valid. Nothing was changed."; exit 1
fi
chmod 644 "$NEW"; mv "$NEW" $CADDYFILE
echo "ok"

echo "=== 3/3 Start ==="
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; fi
systemctl enable caddy
systemctl restart caddy
for i in $(seq 1 30); do [ -f "$CA_SRC" ] && break; sleep 1; done
if [ ! -f "$CA_SRC" ]; then echo "Caddy did not make its CA:"; journalctl -u caddy -n 30 --no-pager; exit 1; fi
cp "$CA_SRC" "$CA_WEB/ca.crt"; chmod 644 "$CA_WEB/ca.crt"
if curl -fs --cacert "$CA_SRC" --resolve "$FIRST:443:127.0.0.1" "https://$FIRST/api/health" >/dev/null; then
  echo
  echo "HTTPS WORKS: $(echo "$HTTPS_SITES" | sed 's/, /  /g')"
else
  echo "HTTPS does not answer yet:"; journalctl -u caddy -n 30 --no-pager; exit 1
fi
IP=$(hostname -I | awk '{print $1}')
echo
echo "On each PC, once (PowerShell, then click Yes):"
echo "  Invoke-WebRequest http://$IP/ca.crt -OutFile \$env:TEMP\\gnezdo-ca.crt; Import-Certificate -FilePath \$env:TEMP\\gnezdo-ca.crt -CertStoreLocation Cert:\\CurrentUser\\Root"
echo "Then close Edge completely and open  https://$FIRST"
