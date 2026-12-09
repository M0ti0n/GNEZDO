# Update the GNEZDO server on Windows to the newest release (or a given version), after a backup.
#                                                                NOT TESTED YET - see README.md
# Run in PowerShell AS ADMINISTRATOR:
#   powershell -ExecutionPolicy Bypass -File .\update.ps1                 (newest)
#   powershell -ExecutionPolicy Bypass -File .\update.ps1 -Version 1.0.6  (that version; also to go back)
# config.json, the sign-in keys (data), the logs and the database are kept.
#Requires -RunAsAdministrator
param([string]$Version = "", [string]$Folder = "C:\gnezdo")
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Url = "https://github.com/M0ti0n/GNEZDO/releases/latest/download/gnezdo-server-windows.zip"
if ($Version) { $Url = "https://github.com/M0ti0n/GNEZDO/releases/download/v$($Version.TrimStart('v'))/gnezdo-server-windows.zip" }
$dll = Join-Path $Folder "program\Gnezdo.Api.dll"
if (-not (Test-Path $dll)) { Write-Host "GNEZDO is not installed in $Folder (see install.ps1)."; exit 1 }
Write-Host "now: $((Get-Item $dll).VersionInfo.ProductVersion)"

Write-Host "=== 1/3 Backup before the update ===" -ForegroundColor Cyan
if (Test-Path "C:\gnezdo-tools\gnezdo-backup.ps1") {
  powershell -NoProfile -ExecutionPolicy Bypass -File "C:\gnezdo-tools\gnezdo-backup.ps1"
  if ($LASTEXITCODE -ne 0) { Write-Host "The backup failed (see its backup.log)." -ForegroundColor Red; if ((Read-Host "Go on without it? (y/N)") -ne "y") { exit 1 } }
  else { Write-Host "ok" }
} else {
  Write-Host "No backup set up (install.ps1 sets one up): back up the database yourself first." -ForegroundColor Yellow
  if ((Read-Host "Go on without a backup? (y/N)") -ne "y") { exit 1 }
}

Write-Host "=== 2/3 Download ===" -ForegroundColor Cyan
$tmp = Join-Path $env:TEMP ("gnezdo-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile "$tmp\gnezdo.zip"
Expand-Archive -Path "$tmp\gnezdo.zip" -DestinationPath $tmp -Force

Write-Host "=== 3/3 Install and start ===" -ForegroundColor Cyan
Stop-ScheduledTask -TaskName "GNEZDO" -ErrorAction SilentlyContinue
Get-Process GNEZDO -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$Folder\*" } | Stop-Process -Force
Start-Sleep 2
robocopy "$tmp\gnezdo" $Folder /E /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying GNEZDO failed (robocopy $LASTEXITCODE)" }
Remove-Item $tmp -Recurse -Force
Get-ChildItem $Folder -Recurse -File | Unblock-File
Start-ScheduledTask -TaskName "GNEZDO"
$port = if ((Get-Content (Join-Path $Folder "config.json") -Raw) -match 'http://[^:"]+:(\d+)') { $Matches[1] } else { "8090" }
$ok = $false
for ($i = 0; $i -lt 60; $i++) { try { Invoke-WebRequest -UseBasicParsing "http://localhost:$port/api/health" -TimeoutSec 5 | Out-Null; $ok = $true; break } catch { Start-Sleep 2 } }
if ($ok) {
  Write-Host ""; Write-Host "UPDATED: $((Get-Item $dll).VersionInfo.ProductVersion)" -ForegroundColor Green
  Write-Host "Reload GNEZDO in the browsers (Ctrl+F5)."
} else {
  Write-Host "GNEZDO DID NOT START. Its log: $Folder\logs. Back: .\update.ps1 -Version <the version before>" -ForegroundColor Red
  exit 1
}
