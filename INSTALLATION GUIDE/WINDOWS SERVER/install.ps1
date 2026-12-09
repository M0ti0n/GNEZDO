# GNEZDO server on Windows Server with SQL Server.            NOT TESTED YET - see README.md
#   - finds the SQL Server on this server (install SQL Server Express first if there is none)
#   - lets GNEZDO (running as SYSTEM) create and own its database "gnezdo"
#   - the newest GNEZDO release in C:\gnezdo, started at every server start by a Task Scheduler task
#     (GNEZDO.exe is not a Windows service), restarted when it stops
#   - firewall rule for its port, nightly backup at 2:00 (kept 30 days in C:\GNEZDO-backup)
#
# Run in PowerShell AS ADMINISTRATOR, in this folder:
#   powershell -ExecutionPolicy Bypass -File .\install.ps1
# Options:  -Folder C:\gnezdo  -Port 8090  -SqlInstance ".\SQLEXPRESS"  -BackupDir C:\GNEZDO-backup
# Safe to run again: the database, config.json and the sign-in keys are kept.
#Requires -RunAsAdministrator
param(
  [string]$Folder = "C:\gnezdo",
  [int]$Port = 8090,
  [string]$SqlInstance = "",
  [string]$BackupDir = "C:\GNEZDO-backup"
)
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Url = "https://github.com/M0ti0n/GNEZDO/releases/latest/download/gnezdo-server-windows.zip"
$Tools = "C:\gnezdo-tools"
function Step($t) { Write-Host ""; Write-Host "=== $t ===" -ForegroundColor Cyan }
function Sql([string]$Query, [string]$Db = "master") {
  $c = New-Object System.Data.SqlClient.SqlConnection "Server=$SqlInstance;Database=$Db;Integrated Security=True"
  $c.Open(); try { $cmd = $c.CreateCommand(); $cmd.CommandText = $Query; $cmd.CommandTimeout = 600; return $cmd.ExecuteScalar() } finally { $c.Close() }
}

Step "1/7 SQL Server"
if (-not $SqlInstance) {
  $key = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\Instance Names\SQL' -ErrorAction SilentlyContinue
  $names = @(); if ($key) { $names = @($key.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' } | ForEach-Object { $_.Name }) }
  if ($names.Count -eq 0) {
    Write-Host "No SQL Server on this server. Install SQL Server Express (free, 'Basic' install):" -ForegroundColor Yellow
    Write-Host "  https://www.microsoft.com/sql-server/sql-server-downloads   then run this again."
    exit 1
  }
  $n = $names[0]
  $SqlInstance = if ($n -eq "MSSQLSERVER") { "localhost" } else { ".\$n" }
}
Write-Host "SQL Server: $SqlInstance"
$ver = Sql "SELECT @@VERSION"; Write-Host ($ver -split "`n")[0]
# GNEZDO runs as SYSTEM: it may create its own database (and owns it then)
Sql @"
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'NT AUTHORITY\SYSTEM') CREATE LOGIN [NT AUTHORITY\SYSTEM] FROM WINDOWS;
ALTER SERVER ROLE dbcreator ADD MEMBER [NT AUTHORITY\SYSTEM];
"@ | Out-Null
if (Sql "SELECT DB_ID('gnezdo')") {
  Sql @"
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'NT AUTHORITY\SYSTEM') CREATE USER [NT AUTHORITY\SYSTEM] FOR LOGIN [NT AUTHORITY\SYSTEM];
ALTER ROLE db_owner ADD MEMBER [NT AUTHORITY\SYSTEM];
"@ "gnezdo" | Out-Null
  Write-Host "database gnezdo already there: kept"
} else { Write-Host "GNEZDO creates the database gnezdo on its first start" }

Step "2/7 Download and unpack GNEZDO into $Folder"
Get-ScheduledTask -TaskName "GNEZDO" -ErrorAction SilentlyContinue | Stop-ScheduledTask -ErrorAction SilentlyContinue
Get-Process GNEZDO -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$Folder\*" } | Stop-Process -Force
$tmp = Join-Path $env:TEMP ("gnezdo-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile "$tmp\gnezdo.zip"
Expand-Archive -Path "$tmp\gnezdo.zip" -DestinationPath $tmp -Force
robocopy "$tmp\gnezdo" $Folder /E /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying GNEZDO failed (robocopy $LASTEXITCODE)" }
Remove-Item $tmp -Recurse -Force
Get-ChildItem $Folder -Recurse -File | Unblock-File
Write-Host "ok"

Step "3/7 config.json"
$cfg = Join-Path $Folder "config.json"
if (-not (Test-Path $cfg)) { Copy-Item (Join-Path $Folder "config.example.json") $cfg }
$c = Get-Content $cfg -Raw | ConvertFrom-Json
$c.ConnectionStrings.Gnezdo = "Server=$SqlInstance;Database=gnezdo;Trusted_Connection=True;TrustServerCertificate=True"
if ($c.Urls -notmatch "https://") { $c.Urls = "http://0.0.0.0:$Port" }
$c | ConvertTo-Json -Depth 20 | Set-Content $cfg -Encoding UTF8
Write-Host "connection: $($c.ConnectionStrings.Gnezdo)"
Write-Host "time zone: $($c.Gnezdo.TimeZone)  (change it in config.json if that is not yours)"

Step "4/7 Firewall"
if (-not (Get-NetFirewallRule -DisplayName "GNEZDO $Port" -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName "GNEZDO $Port" -Direction Inbound -Protocol TCP -LocalPort $Port -Profile Domain,Private -Action Allow | Out-Null
}
Write-Host "port $Port open on domain and private networks"

Step "5/7 Start with the server (Task Scheduler task 'GNEZDO', as SYSTEM)"
$action = New-ScheduledTaskAction -Execute (Join-Path $Folder "program\GNEZDO.exe") -WorkingDirectory $Folder
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName "GNEZDO" -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description "GNEZDO server ($Folder)" -Force | Out-Null
Start-ScheduledTask -TaskName "GNEZDO"
Write-Host "started"

Step "6/7 Nightly backup at 2:00 into $BackupDir (30 days)"
New-Item -ItemType Directory -Path $BackupDir, $Tools -Force | Out-Null
# SQL Server itself writes the backup file: its service account needs the folder
$inst = if ($SqlInstance -in @("localhost", ".", "(local)")) { "MSSQLSERVER" } elseif ($SqlInstance -like ".\*") { $SqlInstance.Substring(2) } else { "" }
if ($inst) {
  $svc = if ($inst -eq "MSSQLSERVER") { "NT SERVICE\MSSQLSERVER" } else { "NT SERVICE\MSSQL`$$inst" }
  icacls $BackupDir /grant "${svc}:(OI)(CI)M" | Out-Null
} else { Write-Host "SQL Server on another server: give its service account write access to $BackupDir yourself" -ForegroundColor Yellow }
@"
# GNEZDO nightly backup (install.ps1): database + settings, kept 30 days; also copied to a share if
# backup-to-share.ps1 set one up. Its messages: $BackupDir\backup.log
`$ErrorActionPreference = "Stop"
`$Sql = "$SqlInstance"; `$Dir = "$BackupDir"; `$App = "$Folder"; `$Keep = 30
`$day = Get-Date -Format "yyyy-MM-dd"
function Log(`$t) { Add-Content "`$Dir\backup.log" ("{0}  {1}" -f (Get-Date -Format s), `$t) }
try {
  `$bak = "`$Dir\gnezdo-`$day.bak"
  `$c = New-Object System.Data.SqlClient.SqlConnection "Server=`$Sql;Database=master;Integrated Security=True"
  `$c.Open(); `$cmd = `$c.CreateCommand(); `$cmd.CommandTimeout = 3600
  `$cmd.CommandText = "BACKUP DATABASE [gnezdo] TO DISK = N'`$bak' WITH INIT, COPY_ONLY"; [void]`$cmd.ExecuteNonQuery(); `$c.Close()
  Log "database saved: `$bak"
  `$files = "`$Dir\gnezdo-files-`$day.zip"
  Compress-Archive -Path "`$App\config.json", "`$App\data" -DestinationPath `$files -Force
  Log "settings saved: `$files"
  Get-ChildItem `$Dir -Filter "gnezdo-*" | Where-Object { `$_.LastWriteTime -lt (Get-Date).AddDays(-`$Keep) } | Remove-Item -Force
  if (Test-Path "$Tools\backup-target.json") {
    `$t = Get-Content "$Tools\backup-target.json" -Raw | ConvertFrom-Json
    Add-Type -AssemblyName System.Security
    `$pw = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes(`$t.PassFile), `$null, "LocalMachine"))
    net use `$t.Path `$pw /user:`$(`$t.User) /persistent:no | Out-Null
    try {
      Copy-Item `$bak, `$files -Destination `$t.Path -Force
      Get-ChildItem `$t.Path -Filter "gnezdo-*" | Where-Object { `$_.LastWriteTime -lt (Get-Date).AddDays(-90) } | Remove-Item -Force
      Log "copied to `$(`$t.Path)"
    } finally { net use `$t.Path /delete /y | Out-Null }
  }
} catch { Log "ERROR: `$_"; exit 1 }
"@ | Set-Content "$Tools\gnezdo-backup.ps1" -Encoding UTF8
$baction = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$Tools\gnezdo-backup.ps1`""
$btrigger = New-ScheduledTaskTrigger -Daily -At 2am
Register-ScheduledTask -TaskName "GNEZDO backup" -Action $baction -Trigger $btrigger -Principal $principal -Description "GNEZDO nightly backup" -Force | Out-Null
Write-Host "task 'GNEZDO backup' at 2:00"

Step "7/7 Check"
$ok = $false
for ($i = 0; $i -lt 60; $i++) {
  try { $h = Invoke-WebRequest -UseBasicParsing "http://localhost:$Port/api/health" -TimeoutSec 5; $ok = $true; break } catch { Start-Sleep 2 }
}
if ($ok) {
  Write-Host ""; Write-Host "GNEZDO IS RUNNING:  http://$($env:COMPUTERNAME):$Port" -ForegroundColor Green
  Write-Host $h.Content
  Write-Host "Sign in as Admin (no password) and set its password at once: GNEZDO menu -> Settings -> Administration"
} else {
  Write-Host "GNEZDO DID NOT ANSWER. Its log: $Folder\logs   Task: Task Scheduler -> GNEZDO -> History" -ForegroundColor Red
  exit 1
}
