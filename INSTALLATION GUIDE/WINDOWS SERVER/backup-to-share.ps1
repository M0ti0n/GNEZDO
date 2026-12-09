# The nightly GNEZDO backup (install.ps1) also to a shared folder on another server or NAS:
# kept there 90 days (here 30). Needs a user on that server allowed to WRITE to the share.
#                                                                NOT TESTED YET - see README.md
# The password is stored encrypted for this server (Windows DPAPI), readable only by SYSTEM and administrators.
#
# Run in PowerShell AS ADMINISTRATOR:
#   powershell -ExecutionPolicy Bypass -File .\backup-to-share.ps1    (asks; run again to change it)
#Requires -RunAsAdministrator
$ErrorActionPreference = "Stop"
$Tools = "C:\gnezdo-tools"
if (-not (Test-Path "$Tools\gnezdo-backup.ps1")) { Write-Host "The nightly backup is not set up: run install.ps1 first."; exit 1 }

$path = Read-Host "Share (e.g. \\192.168.1.20\GNEZDO-BACKUP)"
$user = Read-Host "User on that server (e.g. NAS\gnezdo-backup, or just the name)"
$pw = Read-Host "Its password (not shown)" -AsSecureString
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($pw))

Write-Host "=== 1/2 Test ===" -ForegroundColor Cyan
net use $path $plain /user:$user /persistent:no | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Host "COULD NOT OPEN $path with that user and password." -ForegroundColor Red; exit 1 }
try {
  Set-Content (Join-Path $path ".gnezdo-write-test") "test"; Remove-Item (Join-Path $path ".gnezdo-write-test")
  Write-Host "writing works"
} catch { Write-Host "CONNECTED, BUT CANNOT WRITE: give $user the Modify right on the share." -ForegroundColor Red; exit 1 }
finally { net use $path /delete /y | Out-Null }

Write-Host "=== 2/2 Save, first backup ===" -ForegroundColor Cyan
Add-Type -AssemblyName System.Security
$passFile = "$Tools\backup-target.bin"
[IO.File]::WriteAllBytes($passFile, [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($plain), $null, "LocalMachine"))
$plain = $null
icacls $passFile /inheritance:r /grant:r "SYSTEM:F" "Administrators:F" | Out-Null
[pscustomobject]@{ Path = $path; User = $user; PassFile = $passFile } | ConvertTo-Json | Set-Content "$Tools\backup-target.json" -Encoding UTF8
Start-ScheduledTask -TaskName "GNEZDO backup"
Start-Sleep 20
$dir = if ((Get-Content "$Tools\gnezdo-backup.ps1" -Raw) -match '\$Dir = "([^"]+)"') { $Matches[1] } else { "C:\GNEZDO-backup" }
Write-Host "The last lines of the backup log ($dir\backup.log):"
Get-Content "$dir\backup.log" -Tail 5 -ErrorAction SilentlyContinue
Write-Host ""
Write-Host "DONE: every night at 2:00 the backup also goes to $path." -ForegroundColor Green
