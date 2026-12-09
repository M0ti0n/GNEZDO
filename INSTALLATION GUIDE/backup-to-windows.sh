#!/bin/bash
# The nightly GNEZDO backup (install.sh) also to a shared folder on a Windows server or NAS:
# kept there 90 days (on this server 30). Needs a Windows user allowed to WRITE to that share.
# On the Windows server (PowerShell as administrator), e.g.:
#   New-Item -ItemType Directory -Path D:\Backup\GNEZDO
#   $pw = Read-Host -AsSecureString "Password for gnezdo-backup"
#   New-LocalUser -Name gnezdo-backup -Password $pw -PasswordNeverExpires -UserMayNotChangePassword
#   New-SmbShare -Name GNEZDO-BACKUP -Path D:\Backup\GNEZDO -ChangeAccess gnezdo-backup
#   icacls D:\Backup\GNEZDO /grant "gnezdo-backup:(OI)(CI)M"
#
# Run:  sudo bash backup-to-windows.sh   (asks; safe to run again, e.g. after a password change)
set -euo pipefail

MP=/mnt/gnezdo-backup
CRED=/root/.gnezdo-backup-smb

if [ "$(id -u)" -ne 0 ]; then echo "Run it with sudo:  sudo bash $0"; exit 1; fi
if [ ! -x /usr/local/bin/gnezdo-backup ]; then echo "The nightly backup is not set up: run install.sh first."; exit 1; fi
cd /tmp
step() { echo; echo "=== $* ==="; }

step "1/4 Tools for Windows shares"
export DEBIAN_FRONTEND=noninteractive
apt-get install -y cifs-utils

step "2/4 Windows server details"
read -rp "Windows server address (IP, e.g. 192.168.1.20): " WIN
read -rp "Share name [GNEZDO-BACKUP]: " SHARE;     SHARE=${SHARE:-GNEZDO-BACKUP}
read -rp "Windows user [gnezdo-backup]: " WUSER;   WUSER=${WUSER:-gnezdo-backup}
read -rp "Windows domain (press Enter if none / WORKGROUP): " WDOM
read -rsp "Password of that Windows user (not shown): " WPW; echo
umask 077
{ echo "username=$WUSER"; echo "password=$WPW"; if [ -n "$WDOM" ]; then echo "domain=$WDOM"; fi; } > "$CRED"
chmod 600 "$CRED"
unset WPW

step "3/4 Test the share"
mkdir -p "$MP"
AUTO=$(systemd-escape -p --suffix=automount "$MP")
systemctl stop "$AUTO" 2>/dev/null || true
umount "$MP" 2>/dev/null || true
OPTS="credentials=$CRED,uid=0,gid=0,file_mode=0600,dir_mode=0700"
VER=""
for V in 3.1.1 3.0 2.1; do
  if mount -t cifs "//$WIN/$SHARE" "$MP" -o "$OPTS,vers=$V" 2>/tmp/gnezdo-smb-err; then VER=$V; break; fi
done
if [ -z "$VER" ]; then
  echo "COULD NOT OPEN //$WIN/$SHARE:"; cat /tmp/gnezdo-smb-err
  echo "Check the address, the share name, the user and password, and that the Windows server"
  echo "lets file sharing (port 445) through its firewall."
  rm -f "$CRED"; exit 1
fi
echo "connected (SMB $VER)"
if ! { echo test > "$MP/.gnezdo-write-test" && rm -f "$MP/.gnezdo-write-test"; }; then
  echo "CONNECTED, BUT CANNOT WRITE: give $WUSER the Modify right on the shared folder."
  umount "$MP"; rm -f "$CRED"; exit 1
fi
umount "$MP"

step "4/4 Connect it at every start, first backup"
cp /etc/fstab /etc/fstab.bak-gnezdo-backup
sed -i '\# /mnt/gnezdo-backup #d' /etc/fstab
echo "//$WIN/$SHARE $MP cifs $OPTS,vers=$VER,_netdev,nofail,x-systemd.automount,x-systemd.idle-timeout=300 0 0" >> /etc/fstab
systemctl daemon-reload
systemctl restart remote-fs.target
/usr/local/bin/gnezdo-backup
echo
echo "On the Windows share now:"; ls -lh "$MP"
echo
echo "DONE: every night at 2:00 the backup goes to this server and to //$WIN/$SHARE."
echo "How the nightly backups went:  journalctl -t gnezdo-backup -n 20"
