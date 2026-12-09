# GNEZDO server on Windows Server: installation guide

> **⚠ NOT TESTED YET.** These scripts are written from the Linux scripts one folder up (which ran on a real shop server) and from Windows Server's own tools, but none of them has run on a Windows server yet. Try them on a test server or a virtual machine first, read what each one prints, and report what fails. The first person to use them is testing them.

The same setup as the [Linux guide](../README.md), on **Windows Server 2016 or newer** with **SQL Server** (Express is enough): GNEZDO and its database, a fixed address, HTTPS, the machines' NC folders (FTP and Windows shared folders, old Windows and DOS controllers included) and backups. Read the Linux guide's question sheet and [Things we learned the hard way](../README.md#things-we-learned-the-hard-way): they apply here too.

| Script | Does | Asks for |
|---|---|---|
| `install.ps1` | GNEZDO in `C:\gnezdo`, its SQL Server database, a startup task, firewall, nightly backup | nothing (needs SQL Server installed) |
| `update.ps1` | newest GNEZDO (or a given version), with a backup first | nothing |
| `network.ps1` | fixed address and name; extra addresses for old machines | address, gateway, DNS, name |
| `https.ps1` | `https://<server>` without "Not secure" (GNEZDO on port 443) | server name and address |
| `machine-ftp.ps1` | FTP (Windows' own IIS FTP) for a machine that fetches programs by FTP | machine folder, FTP users |
| `machine-share.ps1` | Windows shared folder for a machine or PCs; old Windows (2000/XP) too | machine folder, share name, user, password |
| `backup-to-share.ps1` | the nightly backup also to another server / NAS | share, user, password |

Each machine's programs are in `C:\NC\<machine>`: that is the **NC programs** folder in GNEZDO (Settings → Machines → *machine* → Folders), and the folder the machine reads by FTP or as a network drive.

## How GNEZDO runs on Windows

- `GNEZDO.exe` is not a Windows service. `install.ps1` starts it with a **Task Scheduler task "GNEZDO"** at every server start, as **SYSTEM**, with nobody signed in, and restarts it if it stops. Start / stop it there, or `Start-ScheduledTask GNEZDO` / `Stop-ScheduledTask GNEZDO`.
- The database: GNEZDO (as SYSTEM) signs in to SQL Server with Windows sign-in; `install.ps1` lets SYSTEM create databases, and GNEZDO creates and owns `gnezdo` on its first start.
- Its log: `C:\gnezdo\logs`. Settings: `C:\gnezdo\config.json` (as in [packaging/INSTALL.txt](../../packaging/INSTALL.txt)).

## Before you start

1. **SQL Server**: install **SQL Server Express** first if the server has none (Microsoft's download page → Express → *Basic*). The Windows user you run `install.ps1` as must be an administrator of SQL Server (the Express installer makes the installing user one).
2. **The scripts**: download them on the server (PowerShell):
   ```powershell
   Invoke-WebRequest -UseBasicParsing https://github.com/M0ti0n/GNEZDO/archive/refs/heads/main.zip -OutFile $env:TEMP\gnezdo-repo.zip
   Expand-Archive $env:TEMP\gnezdo-repo.zip -DestinationPath C:\gnezdo-setup -Force
   cd "C:\gnezdo-setup\GNEZDO-main\INSTALLATION GUIDE\WINDOWS SERVER"
   ```
3. **PowerShell as administrator** (right-click Start → *Windows PowerShell (Admin)* / *Terminal (Admin)*). Every script runs as:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\<script>.ps1
   ```

## Step by step

1. **GNEZDO and its database**: `install.ps1`. Ends with **GNEZDO IS RUNNING**. Sign in as **Admin** (no password) and set its password at once.
2. **Fixed address and name** (optional): `network.ps1`, **at the server itself** (Remote Desktop drops when the address changes). Taking over an old server: switch it off first. A new name needs a restart.
3. **HTTPS** (optional): `https.ps1`. Then once on each PC (PowerShell, then **Yes**):
   ```powershell
   Import-Certificate -FilePath \\<server>\GNEZDO-CA\gnezdo-ca.cer -CertStoreLocation Cert:\CurrentUser\Root
   ```
   Close Edge completely and open `https://<server>`.
4. **DWG drawings**: install the **ODA File Converter** (free, opendesign.com) on the server in its usual folder (`C:\Program Files\ODA\...`); GNEZDO finds it by itself. In GNEZDO's Import 2D a DWG should then open.
4. **The machines' folders**, one run per machine: `machine-ftp.ps1` (fetches by FTP) or `machine-share.ps1` (network drive; also for PCs that save programs there). A machine reading from a folder on *another* server: give GNEZDO that folder as a network path the SYSTEM account can write to (domain), or use `machine-share.ps1` here instead.
5. **GNEZDO's folders**: Settings → Machines → *machine* → Folders → NC programs `C:\NC\<machine>`, Job files e.g. `C:\NC\jobs\<machine>`; **Check**.
6. **Backups to another server / NAS** (optional): `backup-to-share.ps1`. Every night at 2:00 into `C:\GNEZDO-backup` (30 days), and there (90 days). The log: `C:\GNEZDO-backup\backup.log`.
7. **Updates**: `update.ps1` (newest) or `update.ps1 -Version 1.0.6`. Backs up first. Then **Ctrl+F5** in the browsers.

## Windows-specific things to know

- **Password rules**: Windows Server refuses simple passwords by default (complexity). A machine keypad that types only CAPITALS and digits may not reach a password Windows accepts: then the local security policy (*secpol.msc → Account Policies → Password Policy*) has to allow it, or the share user is made by hand.
- **FTP users without a password** (old DOS controllers): Windows allows an empty password over the network only with `LimitBlankPasswordUse` off for the **whole server**; `machine-ftp.ps1` asks first. On the Linux server this stays limited to FTP.
- **Old Windows (2000 / XP)**: needs SMB1 on the server. Windows Server 2019 and newer install it as a feature and need a **restart**; SMB1 is old and less secure, so only when a machine needs it.
- **IIS FTP listing** may look different from the old FTP server's (MS-DOS style). If a DOS controller can't read the list, switch it to UNIX style: IIS Manager → *GNEZDO FTP* → *FTP Directory Browsing* → *UNIX*.
- **Machines on another network** (an extra address from `network.ps1`): Windows Firewall rules here are for *Domain* and *Private* networks; check `Get-NetConnectionProfile`.
- **Restore**: stop the task `GNEZDO`, restore `gnezdo-<date>.bak` in SQL Server Management Studio (or `RESTORE DATABASE gnezdo FROM DISK = '...' WITH REPLACE`), start the task. `gnezdo-files-<date>.zip` holds `config.json` and the sign-in keys (`data`).

## For AI agents

The rules in the [Linux guide](../README.md#for-ai-agents) apply. And: these scripts are **untested**. Read each script's output with the person, stop at the first error, and fix the cause rather than going on. Note what failed, so the scripts can be corrected in the repository.
