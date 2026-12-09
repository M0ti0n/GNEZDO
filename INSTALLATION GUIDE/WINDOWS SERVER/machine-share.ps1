# A Windows shared folder for a machine's NC programs:  \\<server>\<SHARE>  ->  C:\NC\<machine>
# (also GNEZDO's NC folder for that machine). For a machine whose control PC reads programs from a network
# drive, and for PCs that save programs there. A Windows user of its own for it.
#   Old Windows (2000, XP) speaks only the oldest file sharing (SMB1): answer "y" to "old Windows" and it is
#   switched on for this server (Windows Server 2019 and newer: installed as a feature, then a restart).
#   Less secure; only when a machine needs it.
#                                                                NOT TESTED YET - see README.md
# Run in PowerShell AS ADMINISTRATOR:
#   powershell -ExecutionPolicy Bypass -File .\machine-share.ps1      (asks; run again for another machine)
#Requires -RunAsAdministrator
param([string]$Base = "C:\NC")
$ErrorActionPreference = "Stop"

$m = Read-Host "Machine folder name (e.g. laser)"
if ($m -notmatch '^[A-Za-z0-9._-]+$') { Write-Host "Use only letters, digits, . _ -"; exit 1 }
$x = Read-Host "Share name, as Windows will see it [$($m.ToUpper())]";  $share = if ($x) { $x } else { $m.ToUpper() }
if ($share -notmatch '^[A-Za-z0-9._-]{1,12}$') { Write-Host "1 to 12 letters, digits, . _ - (old Windows shows no longer names)"; exit 1 }
$x = Read-Host "Windows user for this share [$($m.ToLower())]";  $user = if ($x) { $x } else { $m.ToLower() }
$old = (Read-Host "Does an OLD Windows (2000 / XP) connect to it? (y/N)") -eq "y"
$path = Join-Path $Base $m

Write-Host "=== 1/3 Folder and user ===" -ForegroundColor Cyan
New-Item -ItemType Directory -Path $path -Force | Out-Null
Write-Host "Choose the password with the machine's keyboard in mind: a machine keypad may type only CAPITALS and digits."
$pw = Read-Host "Password for $user (not shown)" -AsSecureString
if (Get-LocalUser -Name $user -ErrorAction SilentlyContinue) { Set-LocalUser -Name $user -Password $pw }
else { New-LocalUser -Name $user -Password $pw -PasswordNeverExpires -UserMayNotChangePassword -Description "GNEZDO NC share $share" | Out-Null }
icacls $path /grant "${user}:(OI)(CI)M" | Out-Null
Write-Host "ok: $path, user $user"

Write-Host "=== 2/3 Share ===" -ForegroundColor Cyan
if (Get-SmbShare -Name $share -ErrorAction SilentlyContinue) {
  Grant-SmbShareAccess -Name $share -AccountName $user -AccessRight Change -Force | Out-Null
} else {
  New-SmbShare -Name $share -Path $path -ChangeAccess $user -Description "GNEZDO NC programs: $m" | Out-Null
}
Enable-NetFirewallRule -DisplayGroup "File and Printer Sharing" -ErrorAction SilentlyContinue
Write-Host "ok: \\$env:COMPUTERNAME\$share"

Write-Host "=== 3/3 Old Windows ===" -ForegroundColor Cyan
if ($old) {
  $feat = Get-WindowsFeature -Name FS-SMB1 -ErrorAction SilentlyContinue
  if ($feat -and -not $feat.Installed) {
    Install-WindowsFeature FS-SMB1 | Out-Null
    Write-Host "SMB1 installed: RESTART the server (Restart-Computer) before the old Windows can connect." -ForegroundColor Yellow
  }
  try { Set-SmbServerConfiguration -EnableSMB1Protocol $true -Force } catch { Write-Host "SMB1 switches on after the restart: run this again then." -ForegroundColor Yellow }
  $lm = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Lsa' -Name LmCompatibilityLevel -ErrorAction SilentlyContinue).LmCompatibilityLevel
  if ($lm -eq 5) { Write-Host "LmCompatibilityLevel is 5 (refuses old sign-ins): old Windows cannot sign in. Ask whoever manages this server." -ForegroundColor Yellow }
  Write-Host "old Windows file sharing: ON"
} else { Write-Host "not needed" }

Write-Host ""
Write-Host "SHARED FOLDER READY:  \\$env:COMPUTERNAME\$share   user $user" -ForegroundColor Green
Write-Host "$m programs: $path   (in GNEZDO: Settings -> Machines -> $m -> Folders -> NC programs)"
Write-Host "Connect it on the machine's PC (G: = a free drive letter):"
Write-Host "  net use G: \\$env:COMPUTERNAME\$share * /user:$env:COMPUTERNAME\$user /persistent:yes"
Write-Host "  (no Start menu / command line: My Computer -> Tools -> Map Network Drive, user $user)"
