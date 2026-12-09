# FTP for machines that fetch their NC programs by FTP (e.g. an older plasma controller), with the FTP
# server that comes with Windows Server (IIS FTP), from the machine's folder  C:\NC\<machine>
# (also GNEZDO's NC folder for that machine). Each FTP user lands in its machine's folder.
#                                                                NOT TESTED YET - see README.md
# Users WITHOUT a password (some old controllers sign in like that): Windows lets a user with an empty
# password sign in over the network only if "LimitBlankPasswordUse" is switched off for the whole server.
# The script asks before it does that. Less secure: on Linux (machine-ftp.sh) it is limited to FTP.
#
# Run in PowerShell AS ADMINISTRATOR:
#   powershell -ExecutionPolicy Bypass -File .\machine-ftp.ps1    (asks; run again for another machine or user)
# Watch the machine fetch programs: C:\inetpub\logs\LogFiles\FTPSVC*\  (newest file)
#Requires -RunAsAdministrator
param([string]$Base = "C:\NC")
$ErrorActionPreference = "Stop"
$site = "GNEZDO FTP"
$root = Join-Path $Base "ftproot"

$m = Read-Host "Machine folder name (e.g. plasma)"
if ($m -notmatch '^[A-Za-z0-9._-]+$') { Write-Host "Use only letters, digits, . _ -"; exit 1 }
$path = Join-Path $Base $m

Write-Host "=== 1/4 Install the FTP server ===" -ForegroundColor Cyan
Install-WindowsFeature Web-Ftp-Server, Web-Mgmt-Console | Out-Null
Import-Module WebAdministration
New-Item -ItemType Directory -Path $path, (Join-Path $root "LocalUser") -Force | Out-Null

Write-Host "=== 2/4 FTP site ===" -ForegroundColor Cyan
if (-not (Get-Item "IIS:\Sites\$site" -ErrorAction SilentlyContinue)) {
  New-WebFtpSite -Name $site -Port 21 -PhysicalPath $root -Force | Out-Null
}
Set-ItemProperty "IIS:\Sites\$site" -Name ftpServer.security.authentication.basicAuthentication.enabled -Value $true
Set-ItemProperty "IIS:\Sites\$site" -Name ftpServer.security.ssl.controlChannelPolicy -Value 0   # old clients: no TLS
Set-ItemProperty "IIS:\Sites\$site" -Name ftpServer.security.ssl.dataChannelPolicy -Value 0
# each user sees only its own folder: ftproot\LocalUser\<user> (a link to the machine's folder)
Set-ItemProperty "IIS:\Sites\$site" -Name ftpServer.userIsolation.mode -Value "IsolateAllDirectories"
Set-WebConfigurationProperty -PSPath "IIS:\" -Filter "system.ftpServer/firewallSupport" -Name lowDataChannelPort -Value 40000
Set-WebConfigurationProperty -PSPath "IIS:\" -Filter "system.ftpServer/firewallSupport" -Name highDataChannelPort -Value 40100
Enable-NetFirewallRule -DisplayGroup "FTP Server" -ErrorAction SilentlyContinue
if (-not (Get-NetFirewallRule -DisplayName "GNEZDO FTP passive" -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName "GNEZDO FTP passive" -Direction Inbound -Protocol TCP -LocalPort 40000-40100 -Profile Domain,Private -Action Allow | Out-Null
}
Write-Host "ok"

Write-Host "=== 3/4 FTP users for $m (exactly as the machine signs in) ===" -ForegroundColor Cyan
while ($true) {
  $u = Read-Host "FTP user name, exactly as on the machine (just Enter = done)"
  if (-not $u) { break }
  $pw = Read-Host "Password for $u (not shown; just Enter if it has none)" -AsSecureString
  $empty = $pw.Length -eq 0
  if ($empty) {
    Write-Host "No password: Windows has to allow empty passwords over the network for the whole server." -ForegroundColor Yellow
    if ((Read-Host "Allow it? (y/N)") -ne "y") { Write-Host "skipped $u"; continue }
    Set-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Lsa' -Name LimitBlankPasswordUse -Value 0
  }
  if (Get-LocalUser -Name $u -ErrorAction SilentlyContinue) {
    if ($empty) { Set-LocalUser -Name $u -Password (New-Object System.Security.SecureString) } else { Set-LocalUser -Name $u -Password $pw }
  } elseif ($empty) {
    New-LocalUser -Name $u -NoPassword -UserMayNotChangePassword -Description "GNEZDO FTP for $m" | Out-Null
    Set-LocalUser -Name $u -PasswordNeverExpires $true
  } else {
    New-LocalUser -Name $u -Password $pw -PasswordNeverExpires -UserMayNotChangePassword -Description "GNEZDO FTP for $m" | Out-Null
  }
  $link = Join-Path $root "LocalUser\$u"
  if (Test-Path $link) { (Get-Item $link).Delete() }
  New-Item -ItemType Junction -Path $link -Target $path | Out-Null
  icacls $path /grant "${u}:(OI)(CI)M" | Out-Null
  Clear-WebConfiguration -PSPath "IIS:\" -Location $site -Filter "/system.ftpServer/security/authorization/add[@users='$u']" -ErrorAction SilentlyContinue
  Add-WebConfiguration -PSPath "IIS:\" -Location $site -Filter "/system.ftpServer/security/authorization" -Value @{ accessType = "Allow"; users = $u; permissions = "Read,Write" }
  Write-Host "user $u -> $path"
}

Write-Host "=== 4/4 Start ===" -ForegroundColor Cyan
Restart-Service ftpsvc
Start-WebItem "IIS:\Sites\$site" -ErrorAction SilentlyContinue
$ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1).IPv4Address.IPAddress
Write-Host ""
Write-Host "FTP IS RUNNING on $ip" -ForegroundColor Green
Write-Host "$m programs: $path   (in GNEZDO: Settings -> Machines -> $m -> Folders -> NC programs)"
Write-Host "Test from another PC:  ftp $ip   (the user, password, ls, bye)"
