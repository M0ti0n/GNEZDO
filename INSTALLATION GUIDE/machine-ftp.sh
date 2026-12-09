#!/bin/bash
# FTP for machines that fetch their NC programs by FTP (e.g. an older plasma controller), from the
# machine's folder on this server:  /srv/nc/<machine>  (also GNEZDO's NC folder for that machine).
#   - FTP users exactly as the machine is set up (name, password; no password is allowed too)
#   - each FTP user lands in its machine's folder
#   - active mode (old DOS clients) and passive mode; a log like old FTP servers show:
#       sudo tail -f /var/log/vsftpd.log
#
# Run:  sudo bash machine-ftp.sh   (asks the machine folder and the users; run again for another machine,
#                                   or to change a password: same user name = new password)
set -euo pipefail

BASE=/srv/nc
PWFILE=/etc/vsftpd/ftpd.passwd
NOPASS=/etc/vsftpd/nopass.users
UDIR=/etc/vsftpd/users

if [ "$(id -u)" -ne 0 ]; then echo "Run it with sudo:  sudo bash $0"; exit 1; fi
cd /tmp
step() { echo; echo "=== $* ==="; }
lans() { ip -4 -o addr show scope global | awk '{print $4}' | python3 -c 'import sys,ipaddress;print(" ".join(sorted({str(ipaddress.ip_interface(l.strip()).network) for l in sys.stdin if l.strip()})))'; }

read -rp "Machine folder name (e.g. plasma): " M
if ! [[ "$M" =~ ^[A-Za-z0-9._-]+$ ]]; then echo "Use only letters, digits, . _ -"; exit 1; fi
NC=$BASE/$M

step "1/5 Install the FTP server"
export DEBIAN_FRONTEND=noninteractive
apt-get install -y vsftpd libpam-pwdfile perl python3

step "2/5 Folder $NC"
groupadd -f gnezdo-nc
id ncfiles >/dev/null 2>&1 || useradd --system --no-create-home --home-dir "$BASE" --shell /usr/sbin/nologin -g gnezdo-nc ncfiles
id gnezdo >/dev/null 2>&1 && usermod -aG gnezdo-nc gnezdo
mkdir -p "$NC"
chown ncfiles:gnezdo-nc "$BASE" "$NC"
chmod 2775 "$BASE" "$NC"
echo "ok (GNEZDO's NC folder for this machine: $NC)"

step "3/5 FTP users for $M (exactly as the machine signs in)"
mkdir -p /etc/vsftpd "$UDIR"
touch "$PWFILE" "$NOPASS"; chmod 600 "$PWFILE"
if [ -s "$PWFILE" ]; then echo "Users already set up: $(cut -d: -f1 "$PWFILE" | tr '\n' ' ')"; fi
while true; do
  read -rp "FTP user name, exactly as on the machine (just Enter = done): " U
  [ -z "$U" ] && break
  if ! [[ "$U" =~ ^[A-Za-z0-9._-]+$ ]]; then echo "Use only letters, digits, . _ -"; continue; fi
  read -rsp "Password for $U (not shown; just Enter if it has none): " P; echo
  read -rsp "Same password again: " P2; echo
  if [ "$P" != "$P2" ]; then echo "Not the same, try again."; continue; fi
  H=$(GP="$P" perl -e '@c=("a".."z","A".."Z",0..9,".","/"); $s=join("",map{$c[rand @c]}1..16); print crypt($ENV{GP}, "\$6\$$s\$")')
  sed -i "/^$U:/d" "$PWFILE"; echo "$U:$H" >> "$PWFILE"
  sed -i "/^$U\$/d" "$NOPASS"
  echo "local_root=$NC" > "$UDIR/$U"
  if [ -z "$P" ]; then echo "$U" >> "$NOPASS"; echo "user $U saved (no password) -> $NC"; else echo "user $U saved -> $NC"; fi
  unset P P2
done
if [ ! -s "$PWFILE" ]; then echo "No FTP user given: run it again and enter at least one."; exit 1; fi
NOPASS_USERS=$(paste -sd: "$NOPASS" || true)
{
  # users without a password (as their machine has it) get in with any password
  if [ -n "$NOPASS_USERS" ]; then echo "auth    sufficient pam_succeed_if.so quiet user in $NOPASS_USERS"; fi
  echo "auth    required pam_pwdfile.so pwdfile $PWFILE"
  echo "account required pam_permit.so"
} > /etc/pam.d/vsftpd.virtual

step "4/5 FTP settings and firewall"
if [ -f /etc/vsftpd.conf ] && ! grep -q 'GNEZDO' /etc/vsftpd.conf; then cp /etc/vsftpd.conf /etc/vsftpd.conf.orig; fi
cat > /etc/vsftpd.conf <<CONF
# FTP for the machines (GNEZDO, machine-ftp.sh). Original file: /etc/vsftpd.conf.orig
listen=YES
listen_ipv6=NO
anonymous_enable=NO
# FTP users are not Linux users: they are in $PWFILE and all work as "ncfiles"
local_enable=YES
guest_enable=YES
guest_username=ncfiles
virtual_use_local_privs=YES
pam_service_name=vsftpd.virtual
# each user's folder: $UDIR/<user>
user_config_dir=$UDIR
local_root=$BASE
chroot_local_user=YES
allow_writeable_chroot=YES
hide_ids=YES
write_enable=YES
local_umask=002
file_open_mode=0666
# old FTP clients (DOS controllers): active mode from port 20; passive also possible
connect_from_port_20=YES
pasv_enable=YES
pasv_min_port=40000
pasv_max_port=40100
# a controller may stay connected for minutes between programs
idle_session_timeout=1800
data_connection_timeout=300
xferlog_enable=YES
dual_log_enable=YES
vsftpd_log_file=/var/log/vsftpd.log
xferlog_file=/var/log/xferlog
secure_chroot_dir=/var/run/vsftpd/empty
ssl_enable=NO
CONF
if command -v ufw >/dev/null; then
  for NET in $(lans); do
    ufw allow from "$NET" to any port 21 proto tcp >/dev/null
    ufw allow from "$NET" to any port 40000:40100 proto tcp >/dev/null
    echo "firewall: FTP from $NET"
  done
fi

step "5/5 Start"
systemctl enable vsftpd >/dev/null 2>&1
systemctl restart vsftpd
systemctl restart gnezdo 2>/dev/null || true
sleep 1
if ss -ltn | grep -q ':21 '; then
  echo
  echo "FTP IS RUNNING. Users: $(cut -d: -f1 "$PWFILE" | tr '\n' ' ')"
  echo "$M programs: $NC   (in GNEZDO: Settings -> Machines -> $M -> Folders -> NC programs)"
  echo "Watch the machine fetch programs:  sudo tail -f /var/log/vsftpd.log"
  echo "Test from a Windows PC:  ftp $(hostname -I | awk '{print $1}')   (then the user, password, ls, bye)"
else
  echo "FTP DID NOT START:"; journalctl -u vsftpd -n 30 --no-pager; exit 1
fi
