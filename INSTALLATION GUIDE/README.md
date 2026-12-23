# GNEZDO server: installation guide

How to set up a GNEZDO server on Linux for a shop: GNEZDO and its database, a fixed address, HTTPS, the machines' NC folders (FTP and Windows shared folders, old Windows and DOS controllers included) and backups. Every step is a script in this folder that asks for what it needs.

Written so a person can follow it, or hand it to an AI agent that asks the questions, fills in the specific parts and walks them through it. Agents: see [For AI agents](#for-ai-agents) at the end.

The manual steps behind `install.sh` are in [packaging/linux/INSTALL.txt](../packaging/linux/INSTALL.txt).

**On Windows Server** (with SQL Server): see [WINDOWS SERVER](WINDOWS%20SERVER/README.md), the same steps as PowerShell scripts (**not tested yet**).

## What you end up with

```
                        office network (switch)
   PCs (browser) ──────────────┬───────────────────────── machines
   https://nc-server           │                          plasma: FTP           -> /srv/nc/plasma
                               │                          laser:  network drive -> /srv/nc/laser
                        ┌──────┴───────────────────────┐
                        │ GNEZDO server (Ubuntu)       │
                        │  GNEZDO + PostgreSQL         │  nightly backup -> /var/backups/gnezdo
                        │  HTTPS (own certificate)     │                 -> Windows server / NAS (optional)
                        │  FTP / Windows shared folders│
                        └──────────────────────────────┘
```

| Script | Does | Asks for |
|---|---|---|
| `install.sh` | PostgreSQL, GNEZDO, the service, a nightly backup | nothing |
| `update.sh` | newest GNEZDO (or a given version), with a database backup first | nothing |
| `rollback.sh` | back to an older version: refused when the database has changes that version does not know | the version |
| `network.sh` | fixed address and name; extra addresses for old machines | address, gateway, DNS, name |
| `https.sh` | `https://<server>` without "Not secure" | server name and address |
| `dwg-converter.sh` | DWG drawings: the ODA File Converter, set up for a server without a screen | the downloaded `.deb` |
| `machine-ftp.sh` | FTP for a machine that fetches programs by FTP | machine folder, FTP users |
| `machine-share.sh` | Windows shared folder for a machine or PCs; old Windows (2000/XP) too | machine folder, share name, user, password |
| `machine-folder-on-windows.sh` | machine's folder on another Windows server, connected to this server | server, share, Windows user |
| `backup-to-windows.sh` | the nightly backup also to a Windows server / NAS | server, share, Windows user |
| `test-instance.sh` | a **test GNEZDO** next to production (own database copy, own folders, port 8091) for the features under test | `install`, `update`, `copy-data`, `remove` |

Each machine's programs are in `/srv/nc/<machine>` on the server. That is the **NC programs** folder you set in GNEZDO (Settings → Machines → *machine* → Folders), and the same folder the machine reads by FTP or as a network drive. GNEZDO writes there directly: nothing is copied by hand.

## 1. Before you start: answer these

| # | Question | Example | Needed by |
|---|---|---|---|
| 1 | A server with **Ubuntu 24.04 LTS** or newer (or Debian 12), installed with **OpenSSH**, and your user name on it | `admin` | everything |
| 2 | Is it a **new address**, or does it **take over an old server** (same address and name, so machines and PCs need no change)? The old server's name and address (on it: `hostname`, `ipconfig /all`) | `nc-server`, `192.168.1.10` | `network.sh` |
| 3 | The **DNS servers** a working PC uses (PowerShell: `Get-DnsClientServerAddress -AddressFamily IPv4`) | `192.168.1.1 8.8.8.8` | `network.sh` |
| 4 | For **each machine**: a short folder name, and **how it gets its programs**: by **FTP**, from a **network drive**, or from a folder on **another Windows server** | `plasma`: FTP; `laser`: network drive | machine scripts |
| 5 | For FTP machines: the **user and password** the machine signs in with (as on the old FTP server; it may have **no** password) | `PLASMA`, no password | `machine-ftp.sh` |
| 6 | For network-drive machines: the **Windows version** of its control PC (2000 / XP = old), and whether it has a real keyboard | Windows 2000, keypad only | `machine-share.sh` |
| 7 | Does a machine look for its server at an address **other than** the old server's main one (a second network card, a direct cable)? See [Find the address an old machine looks for](#find-the-address-an-old-machine-looks-for) | `192.168.5.1` | `network.sh` |
| 8 | The machines' **program names**: length, capitals, extension (a DOS controller wants `8.3` names in CAPITALS) | `0001P1.NCP` | GNEZDO's post processor |
| 9 | **Backups** to a Windows server or NAS too? Its address and a user for it | `192.168.1.20` | `backup-to-windows.sh` |

## 2. Get the scripts onto the server

On the server (or over SSH, see [From a Windows PC](#from-a-windows-pc-powershell)):
```bash
sudo apt install -y git
git clone --depth 1 https://github.com/M0ti0n/GNEZDO.git
cd "GNEZDO/INSTALLATION GUIDE"
```
Later, `cd "GNEZDO/INSTALLATION GUIDE" && git pull` gets the newest scripts.

## 3. Step by step

Every script: `sudo bash <script>`. Run it again whenever you like: it keeps what is there (the database, folders, users) and changes what you answer differently.

**1. GNEZDO and its database**
```bash
sudo bash install.sh
```
Ends with **GNEZDO IS RUNNING** and the address. Open it, sign in as **Admin** (no password) and **set Admin's password at once** (GNEZDO menu → Settings → Administration), then add the users.

**2. Fixed address and name** (skip if the router already gives the server a fixed address)
```bash
sudo bash network.sh
```
Taking over an old server: **switch the old one off (or unplug it) first**; the script refuses an address that still answers. The SSH connection stops when the address changes: reconnect on the new one. Something wrong: at the server's screen, `sudo bash network.sh --undo`. Make sure the router never hands that address to another device (a reservation, or outside its DHCP range).

**3. HTTPS** (optional, recommended)
```bash
sudo bash https.sh
```
Other apps behind the same Caddy (an `import /etc/caddy/<app>.caddy` line each) keep their HTTPS when this script is run again. After a new server name or address, run their HTTPS scripts again too.
Then, once on **each PC** that opens GNEZDO (PowerShell, then **Yes**):
```powershell
Invoke-WebRequest http://<server-address>/ca.crt -OutFile $env:TEMP\gnezdo-ca.crt; Import-Certificate -FilePath $env:TEMP\gnezdo-ca.crt -CertStoreLocation Cert:\CurrentUser\Root
```
Close Edge completely (it keeps running in the background: `Get-Process msedge | Stop-Process -Force`) and open `https://<server-name>`. As an app: Edge **⋯ → Apps → Install this site as an app**.

**4. DWG drawings** (GNEZDO reads DXF itself; a DWG needs a converter)

On a PC, download the **ODA File Converter** for Linux (opendesign.com → ODA File Converter → Linux 64-bit `.deb`; free, accept its license), copy it to the server and run:
```bash
sudo bash dwg-converter.sh ~/ODAFileConverter_QT6_lnxX64_....deb
```
It installs it with a virtual screen (the converter is a window program; a server has no screen), tests a conversion and points GNEZDO at it. Ends with **DWG READY**.

**5. The machines' folders**, one run per machine:
- fetches programs by **FTP**: `sudo bash machine-ftp.sh`
- reads them from a **network drive**: `sudo bash machine-share.sh` (also for PCs that save programs there)
- reads them from a folder on **another Windows server**: `sudo bash machine-folder-on-windows.sh`

**6. GNEZDO's folders.** Settings → Machines → *machine* → Folders:
- **NC programs**: `/srv/nc/<machine>`, then **Check**
- **Job files**: e.g. `/srv/jobs/<machine>` (make it once: `sudo mkdir -p /srv/jobs/<machine> && sudo chown -R gnezdo:gnezdo /srv/jobs`)

These are paths **on the server** (Linux), not `\\server\...` or `D:\...`. In the machine's post processor, set the **file extension exactly** as the machine wants it (`NCP` in capitals for a DOS controller).

**7. Backups to a Windows server / NAS** (optional)
```bash
sudo bash backup-to-windows.sh
```
The Windows side (a folder, a share, a user of its own) is at the top of the script.

**8. Updates**
```bash
sudo bash update.sh            # newest release
sudo bash update.sh 1.2.1      # a given version (or set VERSION at the top of the script)
```
Backs up the database first, each copy under its own name with the date and the version it was made from (`/var/backups/gnezdo/before-update-20261215-1030-from-1.2.0.dump`); the newest 5 stay. Then reload GNEZDO in the browsers (**Ctrl+F5**).

**Going back to an older version** (a new version does not work):
```bash
sudo bash rollback.sh 1.2.0    # or set VERSION at the top of the script
```
It downloads that version and first checks with the database which database changes it knows. When a newer version changed the database (a new table or column), it **refuses** and changes nothing: the older version could fail or lose data with it. Going back is then only possible together with the database copy from before that update (what was saved in GNEZDO since is lost):
```bash
sudo bash rollback.sh 1.2.0 --with-database /var/backups/gnezdo/before-update-20261215-1030-from-1.2.0.dump
```
It backs up the database first too (`before-rollback-….dump`).

**9. A test GNEZDO for new features** (optional)

New features are built from the `dev` branch into the `test-build` pre-release; production only ever updates to released versions. To try them on real data without any risk, run a test GNEZDO next to production:
```bash
sudo bash test-instance.sh install     # first time: program, a copy of production's database, port 8091
sudo bash test-instance.sh update      # the newest test build
sudo bash test-instance.sh copy-data   # fresh copy of production's data (the test data is replaced)
```
It has its own database (`gnezdo_test`) and its own machine folders (`/srv/nc-test`, `/srv/jobs-test`); it cannot even see production's `/srv/nc` and `/srv/jobs`, so nothing it makes reaches the machines. Open it at `http://<server>:8091`.

**Check after a restart** that everything came back by itself:
```bash
systemctl is-active postgresql gnezdo vsftpd smbd caddy
```
(only the ones you set up: `active` each)

## From a Windows PC (PowerShell)

Windows 10 / 11 have `ssh` and `scp` built in. In PowerShell on the PC:
```powershell
ssh admin@192.168.1.10                                    # a terminal on the server; leave it with: exit
ssh -t admin@192.168.1.10 "sudo bash ~/GNEZDO/'INSTALLATION GUIDE'/install.sh"   # run one script from the PC
scp $HOME\Downloads\file.txt admin@192.168.1.10:~/       # copy a file to the server
```
- The prompt shows where you are: `PS C:\...>` is the PC, `admin@nc-server:~$` is the server. `scp` runs on the **PC**.
- The first connection asks *Are you sure you want to continue connecting?*: type `yes`.
- Passwords show **nothing** while you type them: that is normal.
- A command in `"..."` in PowerShell: don't use `\"` or `$(...)` inside it (PowerShell changes them); single quotes `'...'` inside are fine.
- An administrator PowerShell maps network drives only for administrator programs: connect drives in a normal one.

## Things we learned the hard way

**DOS plasma / machine controllers**
- They often **don't answer ping**: their network only runs while they fetch a program. To see whether one reaches the server, watch while it tries:
  `sudo timeout 90 tcpdump -l -n -i <network-card> arp or port 21` (the network card: `ip route` → after `dev`)
- File names: **8 characters + 3, in CAPITALS** (`0001P1.NCP`). Linux tells `.ncp` and `.NCP` apart; the DOS controller asks for capitals.
- An old FTP server's user may have **no password**. In an old Windows FTP server's settings file (an `.ini`), `Password=D41D8CD98F00B204E9800998ECF8427E` is the scrambled (MD5) form of **an empty password**. `machine-ftp.sh` takes an empty password (just Enter).

#### Find the address an old machine looks for
A machine may have been cabled **straight into the old server's second network card**, with its own little network (e.g. `192.168.5.x`). Plugged into the office switch, it keeps asking for that old address. Find it while the machine tries to load a program:
```bash
sudo timeout 90 tcpdump -l -n -i <network-card> arp
```
A line `ARP, Request who-has 192.168.5.1 tell 192.168.5.100` means the machine (`.100`) looks for `192.168.5.1`. Give the server that address as an **extra address** with `network.sh` (`192.168.5.1/24`); the FTP and shared-folder firewall rules follow. Nothing changes on the machine. (The old server's own FTP log shows the machine's address too: read it carefully, `192.168.x` and `192.169.x` look alike.)

**Old Windows (2000 / XP) control PCs**
- They speak only the oldest Windows file sharing: answer **y** to *old Windows* in `machine-share.sh`.
- "The specified network name is no longer available" when connecting: the old file sharing is off on the server (run `machine-share.sh` again with **y**).
- A machine keypad may type only **CAPITALS** and digits: choose the share password accordingly. The user name: just the name (`laser`), no `server\` in front (the keypad may lack `\`).
- No Start menu (embedded shell): **My Computer → Tools → Map Network Drive**, tick *Reconnect at logon*, *Connect using a different user name*. Or **Ctrl+Alt+Del → Task Manager → File → New Task** → `cmd`.
- Windows 2000 may not keep the password after a restart: check after the machine's next restart.
- The program extension the machine's program manager lists (e.g. `*.pro`) is the post processor's extension.

**Network**
- After a fixed address, take the **DNS servers from a working PC** (question 3): an old server's DNS settings may be long dead, and then updates fail with `Ign:` lines.
- A server without a screen can stop at the **boot menu** after an unclean restart: `install.sh` makes it continue after 5 seconds.

**Browser**
- "Not secure" on `http://`: `https.sh` and the certificate on each PC. Edge keeps running in the background, so close it completely after installing the certificate.
- GNEZDO before 1.0.6 failed on PCs where the signed-in user's name had `č`, `š`, `ž` ("String contains non ISO-8859-1 code point"): update.

## Restore from a backup

```bash
sudo systemctl stop gnezdo
sudo -u postgres dropdb gnezdo
sudo -u postgres createdb -O gnezdo gnezdo
sudo -u postgres pg_restore -d gnezdo /var/backups/gnezdo/gnezdo-2026-12-08.dump
sudo systemctl start gnezdo
```
`gnezdo-files-<date>.tar.gz` next to it holds `config.json` and the sign-in keys (`data`): unpack it into `/opt/gnezdo` if those were lost too.

## For AI agents

You are helping someone set up a GNEZDO server with these scripts. They are often not Linux users; they work from a Windows PC in PowerShell.

- Start with the questions in [part 1](#1-before-you-start-answer-these). Ask only what the next step needs, a few at a time.
- **Never ask for or type passwords.** The scripts ask for them; the person types them into the script.
- Give **one command at a time**, say what it should end with, and read the output before the next one. Ask them to paste the end of the output.
- Prefer the scripts over hand-made edits; they are safe to run again. For something the scripts don't cover, explain what the command changes before they run it.
- Commands for PowerShell: `ssh -t user@server "sudo ..."`, no `\"` or `$(...)` inside the double quotes.
- Adapt the server to old machines, not the machines to the server: the controllers' settings are often hard to change or unknown.
- Before `network.sh` takes over an address, the old server must be off. Keep the old server's disk for a few weeks.
- Diagnose before changing: `journalctl -u <service>`, `/var/log/vsftpd.log`, `/var/log/samba/log.<client>` (raise detail with `sudo smbcontrol smbd debug 3`, back with `debug 0`), `tcpdump` for machines that don't connect.
- No company, person or machine names from one shop in anything that goes back into this repository.
