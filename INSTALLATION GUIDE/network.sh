#!/bin/bash
# Fixed address and name for the GNEZDO server (Ubuntu, netplan), and extra addresses for old machines.
# Use it when the server takes over from an old PC: same address and name, so the machines and PCs
# need no change. An old machine may also look for its server at another address (the old PC's second
# network card): give that as an extra address (README.md: "Find the address an old machine looks for").
#
# Run:  sudo bash network.sh            (asks; Enter keeps what is shown)
# Undo: sudo bash network.sh --undo     (at the server's own screen: back to the address from the router)
# The old server must be OFF (or unplugged) before its address is taken over.
set -euo pipefail

BAK=/etc/netplan/backup-before-gnezdo
OUR=/etc/netplan/01-gnezdo.yaml

if [ "$(id -u)" -ne 0 ]; then echo "Run it with sudo:  sudo bash $0"; exit 1; fi
if ! command -v netplan >/dev/null; then
  echo "This server does not use netplan (not Ubuntu?): set the fixed address in its own network settings."; exit 1
fi
cd /tmp

if [ "${1:-}" = "--undo" ]; then
  rm -f "$OUR"
  [ -d "$BAK" ] && cp -a "$BAK"/*.yaml /etc/netplan/ 2>/dev/null || true
  rm -f /etc/cloud/cloud.cfg.d/99-disable-network-config.cfg
  netplan apply
  ip -4 addr
  echo "Done: the network settings from before network.sh are back."
  exit 0
fi

NIC=$(ip -4 route show default | awk '{print $5; exit}')
CUR=$(ip -4 -o addr show dev "$NIC" scope global | awk '{print $4; exit}')
GW=$(ip -4 route show default | awk '{print $3; exit}')
DNS=$(resolvectl dns "$NIC" 2>/dev/null | sed 's/^[^:]*: *//' | tr ' ' '\n' | grep -E '^[0-9.]+$' | paste -sd' ' || true)
[ -n "$DNS" ] || DNS="$GW"
NAME=$(hostname)

echo "Network card: $NIC   now: $CUR, gateway $GW, DNS $DNS, name $NAME"
echo "Press Enter to keep a value."
read -rp "Fixed address with /prefix [$CUR]: " A;            IPP=${A:-$CUR}
read -rp "Gateway (router) [$GW]: " A;                        GW=${A:-$GW}
read -rp "DNS servers, space between [$DNS]: " A;             DNS=${A:-$DNS}
read -rp "Server name [$NAME]: " A;                           NEWNAME=${A:-$NAME}
read -rp "Extra addresses with /prefix, space between (Enter = none): " EXTRA
[[ "$IPP" == */* ]] || IPP="$IPP/24"
IP=${IPP%/*}

if [ "$IPP" != "$CUR" ] && ping -c 2 -W 1 "$IP" >/dev/null 2>&1; then
  echo "$IP ANSWERS: another device (the old server?) still has it. Switch it off or unplug it, then run this again."
  exit 1
fi

ADDRS="$IPP"
for e in $EXTRA; do [[ "$e" == */* ]] || e="$e/24"; ADDRS="$ADDRS, $e"; done
DNSL=$(echo "$DNS" | xargs | sed 's/ /, /g')

mkdir -p "$BAK"
for f in /etc/netplan/*.yaml; do
  [ "$f" = "$OUR" ] && continue
  [ -e "$f" ] || continue
  cp -a "$f" "$BAK"/ && rm -f "$f"
done
mkdir -p /etc/cloud/cloud.cfg.d
echo "network: {config: disabled}" > /etc/cloud/cloud.cfg.d/99-disable-network-config.cfg
cat > "$OUR" <<YAML
# GNEZDO server network (network.sh). The settings before it: $BAK
network:
  version: 2
  ethernets:
    $NIC:
      dhcp4: false
      addresses: [$ADDRS]
      routes:
        - to: default
          via: $GW
      nameservers:
        addresses: [$DNSL]
YAML
chmod 600 "$OUR"
netplan generate

if [ "$NEWNAME" != "$NAME" ]; then
  hostnamectl set-hostname "$NEWNAME"
  if grep -q '^127\.0\.1\.1' /etc/hosts; then sed -i "s/^127\.0\.1\.1.*/127.0.1.1 $NEWNAME/" /etc/hosts
  else echo "127.0.1.1 $NEWNAME" >> /etc/hosts; fi
  # the Windows name of the shared folders follows the server name
  if [ -f /etc/samba/smb.conf ] && grep -q 'GNEZDO shared folders' /etc/samba/smb.conf; then
    sed -i "s/^\(\s*netbios name = \).*/\1${NEWNAME^^}/" /etc/samba/smb.conf
    systemctl restart smbd nmbd 2>/dev/null || true
  fi
  echo "name: $NEWNAME"
fi

# the firewall rules of the machines' FTP / shared folders cover every network the server is on
for e in $EXTRA; do
  [[ "$e" == */* ]] || e="$e/24"
  NET=$(python3 -c "import ipaddress,sys;print(ipaddress.ip_interface(sys.argv[1]).network)" "$e")
  if command -v ufw >/dev/null; then
    if [ -f /etc/vsftpd.conf ] && grep -q 'GNEZDO' /etc/vsftpd.conf; then
      ufw allow from "$NET" to any port 21 proto tcp >/dev/null
      ufw allow from "$NET" to any port 40000:40100 proto tcp >/dev/null
    fi
    [ -f /etc/samba/smb.conf ] && grep -q 'GNEZDO shared folders' /etc/samba/smb.conf && ufw allow from "$NET" to any app Samba >/dev/null || true
  fi
done

echo
echo "Addresses: $ADDRS (from a few seconds after this ends)."
if [ "$IPP" != "$CUR" ]; then
  echo "This SSH connection will stop. Reconnect with:  ssh $(logname 2>/dev/null || echo you)@$IP"
fi
echo "If the server can't be reached: at its own screen run  sudo bash $0 --undo"
systemd-run --quiet --on-active=5 /usr/sbin/netplan apply
