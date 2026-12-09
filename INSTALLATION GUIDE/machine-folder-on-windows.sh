#!/bin/bash
# For a machine that reads its programs from a folder on ANOTHER (Windows) server: connect that shared
# folder to this server, permanently, as  /srv/nc/<machine>, so GNEZDO writes the programs straight into it.
# (If the folder may as well live on this server, machine-share.sh is simpler: no Windows login needed.)
# Needs a Windows user allowed to WRITE to that share: best a user of its own, not an administrator.
#
# Run:  sudo bash machine-folder-on-windows.sh   (asks; safe to run again, e.g. after a password change)
set -euo pipefail

BASE=/srv/nc

if [ "$(id -u)" -ne 0 ]; then echo "Run it with sudo:  sudo bash $0"; exit 1; fi
if ! id gnezdo >/dev/null 2>&1; then echo "GNEZDO is not installed here (no user gnezdo): run install.sh first."; exit 1; fi
cd /tmp
step() { echo; echo "=== $* ==="; }

read -rp "Machine folder name on this server (e.g. laser): " M
if ! [[ "$M" =~ ^[A-Za-z0-9._-]+$ ]]; then echo "Use only letters, digits, . _ -"; exit 1; fi
MP=$BASE/$M
CRED=/root/.gnezdo-nc-$M-smb

step "1/4 Tools for Windows shares"
export DEBIAN_FRONTEND=noninteractive
apt-get install -y cifs-utils

step "2/4 Windows server details"
read -rp "Windows server address (IP, e.g. 192.168.1.20; on a PC: ping -4 <server name>): " WIN
read -rp "Share name (as in \\\\server\\SHARE): " SHARE
read -rp "Windows user (allowed to write to that share): " WUSER
read -rp "Windows domain (press Enter if none / WORKGROUP): " WDOM
read -rsp "Password of that Windows user (not shown): " WPW; echo
umask 077
{ echo "username=$WUSER"; echo "password=$WPW"; if [ -n "$WDOM" ]; then echo "domain=$WDOM"; fi; } > "$CRED"
chmod 600 "$CRED"
unset WPW

step "3/4 Test the share"
groupadd -f gnezdo-nc
usermod -aG gnezdo-nc gnezdo
mkdir -p "$MP"
AUTO=$(systemd-escape -p --suffix=automount "$MP")
systemctl stop "$AUTO" 2>/dev/null || true
umount "$MP" 2>/dev/null || true
GID=$(getent group gnezdo-nc | cut -d: -f3)
OPTS="credentials=$CRED,uid=gnezdo,gid=$GID,file_mode=0664,dir_mode=0775"
VER=""
for V in 3.1.1 3.0 2.1; do
  if mount -t cifs "//$WIN/$SHARE" "$MP" -o "$OPTS,vers=$V" 2>/tmp/gnezdo-smb-err; then VER=$V; break; fi
done
if [ -z "$VER" ]; then
  echo "COULD NOT OPEN //$WIN/$SHARE:"; cat /tmp/gnezdo-smb-err
  echo "Check the address, the share name, the user and password, and that the Windows server"
  echo "lets file sharing (port 445) through its firewall."
  exit 1
fi
echo "connected (SMB $VER)"
if runuser -u gnezdo -- sh -c "echo test > '$MP/.gnezdo-write-test' && rm -f '$MP/.gnezdo-write-test'"; then
  echo "GNEZDO can write there"
else
  echo "CONNECTED, BUT CANNOT WRITE: give $WUSER the Modify right on the share and its folder."
  umount "$MP"; exit 1
fi
echo "In the share:"; ls "$MP" | head -20
umount "$MP"

step "4/4 Connect it at every start"
cp /etc/fstab /etc/fstab.bak-gnezdo
sed -i "\\# $MP #d" /etc/fstab
echo "//$WIN/$SHARE $MP cifs $OPTS,vers=$VER,_netdev,nofail,x-systemd.automount,x-systemd.idle-timeout=0 0 0" >> /etc/fstab
systemctl daemon-reload
systemctl restart remote-fs.target
ls "$MP" >/dev/null
systemctl restart gnezdo 2>/dev/null || true
if mountpoint -q "$MP"; then
  echo
  echo "CONNECTED: //$WIN/$SHARE is $MP on this server."
  echo "In GNEZDO: Settings -> Machines -> $M -> Folders -> NC programs: $MP (or a folder inside it)"
else
  echo "Not connected at $MP:"; journalctl -n 20 --no-pager | grep -i -E "cifs|mount" || true; exit 1
fi
