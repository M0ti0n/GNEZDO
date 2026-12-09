#!/bin/bash
# A Windows shared folder on this server for a machine's NC programs:  \\<server>\<SHARE>  ->  /srv/nc/<machine>
# (also GNEZDO's NC folder for that machine). For a machine whose control PC reads programs from a network
# drive, and for PCs that save programs there (e.g. GNEZDO desktop). Its own user and password.
#   Old Windows (2000, XP) speaks only the oldest Windows file sharing (SMB1, NTLMv1): answer "y" to
#   "old Windows" and it is switched on for the whole server (office network only). Less secure;
#   only when a machine needs it.
#
# Run:  sudo bash machine-share.sh   (asks; run again for another machine, or to change the password)
set -euo pipefail

BASE=/srv/nc
OLD=/etc/samba/gnezdo-old-clients.conf

if [ "$(id -u)" -ne 0 ]; then echo "Run it with sudo:  sudo bash $0"; exit 1; fi
cd /tmp
step() { echo; echo "=== $* ==="; }
lans() { ip -4 -o addr show scope global | awk '{print $4}' | python3 -c 'import sys,ipaddress;print(" ".join(sorted({str(ipaddress.ip_interface(l.strip()).network) for l in sys.stdin if l.strip()})))'; }

read -rp "Machine folder name (e.g. laser): " M
if ! [[ "$M" =~ ^[A-Za-z0-9._-]+$ ]]; then echo "Use only letters, digits, . _ -"; exit 1; fi
DEFSHARE=$(echo "$M" | tr '[:lower:]' '[:upper:]')
read -rp "Share name, as Windows will see it [$DEFSHARE]: " SHARE; SHARE=${SHARE:-$DEFSHARE}
if ! [[ "$SHARE" =~ ^[A-Za-z0-9._-]{1,12}$ ]]; then echo "1 to 12 letters, digits, . _ - (old Windows shows no longer names)"; exit 1; fi
DEFUSER=$(echo "$M" | tr '[:upper:]' '[:lower:]')
read -rp "User name for this share [$DEFUSER]: " SU; SU=${SU:-$DEFUSER}
SU=$(echo "$SU" | tr '[:upper:]' '[:lower:]')
if ! [[ "$SU" =~ ^[a-z][a-z0-9._-]{0,30}$ ]]; then echo "Start with a letter; letters, digits, . _ -"; exit 1; fi
read -rp "Does an OLD Windows (2000 / XP) connect to it? (y/N): " A; OLDWIN=${A,,}
NC=$BASE/$M

step "1/4 Folder $NC and user $SU"
export DEBIAN_FRONTEND=noninteractive
apt-get install -y samba python3
groupadd -f gnezdo-nc
id ncfiles >/dev/null 2>&1 || useradd --system --no-create-home --home-dir "$BASE" --shell /usr/sbin/nologin -g gnezdo-nc ncfiles
id gnezdo >/dev/null 2>&1 && usermod -aG gnezdo-nc gnezdo
id "$SU" >/dev/null 2>&1 || useradd --system --no-create-home --home-dir "$BASE" --shell /usr/sbin/nologin -g gnezdo-nc "$SU"
mkdir -p "$NC"
chown ncfiles:gnezdo-nc "$BASE" "$NC"
chmod 2775 "$BASE" "$NC"
echo "ok"

step "2/4 Shared folder settings"
NB=$(hostname | cut -c1-15 | tr '[:lower:]' '[:upper:]')
HOSTS="$(lans) 127."
cat > "/etc/samba/gnezdo-share-$SHARE.conf" <<CONF
[$SHARE]
   comment = GNEZDO NC programs: $M
   path = $NC
   read only = no
   valid users = $SU
   force user = ncfiles
   force group = gnezdo-nc
   create mask = 0664
   directory mask = 2775
CONF
if [ "$OLDWIN" = y ]; then
  printf '# Old Windows (2000 / XP) on the network (machine-share.sh): the oldest file sharing\n   server min protocol = NT1\n   ntlm auth = ntlmv1-permitted\n' > "$OLD"
  echo "old Windows file sharing: ON"
elif [ ! -f "$OLD" ]; then
  echo "# Old Windows file sharing: off (machine-share.sh switches it on when asked)" > "$OLD"
fi
if [ -f /etc/samba/smb.conf ] && ! grep -q 'GNEZDO shared folders' /etc/samba/smb.conf; then
  cp /etc/samba/smb.conf /etc/samba/smb.conf.orig
fi
{
  echo "# GNEZDO shared folders (machine-share.sh). Original file: /etc/samba/smb.conf.orig"
  echo "# Each share is in /etc/samba/gnezdo-share-<NAME>.conf; this file is written again on every run."
  echo "[global]"
  echo "   netbios name = $NB"
  echo "   workgroup = WORKGROUP"
  echo "   server string = GNEZDO NC programs"
  echo "   server role = standalone server"
  echo "   security = user"
  echo "   map to guest = never"
  echo "   hosts allow = $HOSTS"
  echo "   load printers = no"
  echo "   printing = bsd"
  echo "   printcap name = /dev/null"
  echo "   disable spoolss = yes"
  echo "   log file = /var/log/samba/log.%m"
  echo "   max log size = 1000"
  echo "   # no 'server min protocol' here: it would override the old Windows file below"
  echo "   include = $OLD"
  for f in /etc/samba/gnezdo-share-*.conf; do [ -e "$f" ] && echo "include = $f"; done
} > /etc/samba/smb.conf
testparm -s >/dev/null 2>&1 || { echo "Samba settings are not valid:"; testparm -s; exit 1; }
echo "ok"

step "3/4 Password for user $SU"
echo "Choose it with the machine's keyboard in mind: a machine keypad may type only CAPITALS and digits."
while true; do
  read -rsp "Password for $SU (not shown): " P; echo
  read -rsp "Same password again: " P2; echo
  if [ -z "$P" ]; then echo "It needs a password (Windows refuses shares without one)."; continue; fi
  if [ "$P" != "$P2" ]; then echo "Not the same, try again."; continue; fi
  break
done
printf '%s\n%s\n' "$P" "$P" | smbpasswd -s -a "$SU" >/dev/null
unset P P2
smbpasswd -e "$SU" >/dev/null

step "4/4 Start"
if command -v ufw >/dev/null; then
  for NET in $(lans); do ufw allow from "$NET" to any app Samba >/dev/null; echo "firewall: shared folders from $NET"; done
fi
systemctl enable smbd nmbd >/dev/null 2>&1
systemctl restart smbd nmbd
systemctl restart gnezdo 2>/dev/null || true
IP=$(hostname -I | awk '{print $1}')
echo
echo "SHARED FOLDER READY:  \\\\$NB\\$SHARE   (or \\\\$IP\\$SHARE), user $SU"
echo "$M programs: $NC   (in GNEZDO: Settings -> Machines -> $M -> Folders -> NC programs)"
echo "Connect it on the Windows PC (G: = a free drive letter):"
echo "  net use G: \\\\$NB\\$SHARE * /user:$NB\\$SU /persistent:yes"
echo "  (no Start menu / command line: My Computer -> Tools -> Map Network Drive, user $SU)"
