# HTTPS for GNEZDO on Windows (no "Not secure" bar): GNEZDO itself on port 443, with a certificate from
# the server's own certificate authority (CA). No internet needed. Each PC trusts that CA once.
#                                                                NOT TESTED YET - see README.md
#   https://<server name>  and  https://<server address>  ->  GNEZDO   (http://<server>:8090 keeps working)
#   \\<server>\GNEZDO-CA\gnezdo-ca.cer                     ->  the CA certificate for the PCs
#
# Run in PowerShell AS ADMINISTRATOR:
#   powershell -ExecutionPolicy Bypass -File .\https.ps1                       (name and address of this server)
#   powershell -ExecutionPolicy Bypass -File .\https.ps1 -Names nc-server,192.168.1.10
# Safe to run again (a new server certificate, the same CA).
#Requires -RunAsAdministrator
param([string[]]$Names = @(), [string]$Folder = "C:\gnezdo")
$ErrorActionPreference = "Stop"
if ($Names.Count -eq 0) {
  $ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1).IPv4Address.IPAddress
  $Names = @($env:COMPUTERNAME.ToLower(), $ip)
}
Write-Host "https for: $($Names -join ', ')"
$caDir = Join-Path $Folder "ca"; $dataDir = Join-Path $Folder "data"
New-Item -ItemType Directory -Path $caDir, $dataDir -Force | Out-Null

Write-Host "=== 1/3 Certificates ===" -ForegroundColor Cyan
$caName = "CN=GNEZDO server CA ($env:COMPUTERNAME)"
$ca = Get-ChildItem Cert:\LocalMachine\My | Where-Object { $_.Subject -eq $caName -and $_.HasPrivateKey } | Select-Object -First 1
if (-not $ca) {
  $ca = New-SelfSignedCertificate -Type Custom -Subject $caName -KeyUsage CertSign, CRLSign, DigitalSignature `
    -TextExtension @("2.5.29.19={critical}{text}ca=1&pathlength=0") -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 `
    -NotAfter (Get-Date).AddYears(10) -CertStoreLocation Cert:\LocalMachine\My -KeyExportPolicy Exportable
  Write-Host "new CA: $caName"
} else { Write-Host "CA kept: $caName" }
Export-Certificate -Cert $ca -FilePath (Join-Path $caDir "gnezdo-ca.cer") | Out-Null
# the server trusts its own CA too
if (-not (Get-ChildItem Cert:\LocalMachine\Root | Where-Object { $_.Thumbprint -eq $ca.Thumbprint })) {
  Import-Certificate -FilePath (Join-Path $caDir "gnezdo-ca.cer") -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
}
$san = ($Names | ForEach-Object { if ($_ -match '^\d+\.\d+\.\d+\.\d+$') { "IPAddress=$_" } else { "DNS=$_" } }) -join "&"
$srv = New-SelfSignedCertificate -Type Custom -Subject "CN=$($Names[0])" -Signer $ca `
  -TextExtension @("2.5.29.17={text}$san", "2.5.29.37={text}1.3.6.1.5.5.7.3.1") -KeyUsage DigitalSignature, KeyEncipherment `
  -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -NotAfter (Get-Date).AddYears(5) `
  -CertStoreLocation Cert:\LocalMachine\My -KeyExportPolicy Exportable
$pfxPass = [guid]::NewGuid().ToString("N")
$pfx = Join-Path $dataDir "https.pfx"
Export-PfxCertificate -Cert $srv -FilePath $pfx -Password (ConvertTo-SecureString $pfxPass -AsPlainText -Force) | Out-Null
Write-Host "server certificate: $san (in $pfx)"

Write-Host "=== 2/3 GNEZDO settings ===" -ForegroundColor Cyan
$cfg = Join-Path $Folder "config.json"
$c = Get-Content $cfg -Raw | ConvertFrom-Json
$http = if ($c.Urls -match '(http://[^;]+)') { $Matches[1] } else { "http://0.0.0.0:8090" }
$c.Urls = "$http;https://0.0.0.0:443"
$kestrel = [pscustomobject]@{ Certificates = [pscustomobject]@{ Default = [pscustomobject]@{ Path = $pfx; Password = $pfxPass } } }
$c | Add-Member -NotePropertyName Kestrel -NotePropertyValue $kestrel -Force
$c | ConvertTo-Json -Depth 20 | Set-Content $cfg -Encoding UTF8
# config.json holds the certificate's password: only SYSTEM and administrators read it
icacls $cfg /inheritance:r /grant:r "SYSTEM:F" "Administrators:F" | Out-Null
if (-not (Get-NetFirewallRule -DisplayName "GNEZDO 443" -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName "GNEZDO 443" -Direction Inbound -Protocol TCP -LocalPort 443 -Profile Domain,Private -Action Allow | Out-Null
}
if (-not (Get-SmbShare -Name "GNEZDO-CA" -ErrorAction SilentlyContinue)) {
  New-SmbShare -Name "GNEZDO-CA" -Path $caDir -ReadAccess "Everyone" -Description "GNEZDO: the certificate for the PCs" | Out-Null
}

Write-Host "=== 3/3 Restart GNEZDO ===" -ForegroundColor Cyan
Stop-ScheduledTask -TaskName "GNEZDO" -ErrorAction SilentlyContinue
Get-Process GNEZDO -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$Folder\*" } | Stop-Process -Force
Start-Sleep 2
Start-ScheduledTask -TaskName "GNEZDO"
$ok = $false
for ($i = 0; $i -lt 60; $i++) { try { Invoke-WebRequest -UseBasicParsing "https://$($Names[0])/api/health" -TimeoutSec 5 | Out-Null; $ok = $true; break } catch { Start-Sleep 2 } }
if ($ok) { Write-Host ""; Write-Host "HTTPS WORKS: $(($Names | ForEach-Object { "https://$_" }) -join '  ')" -ForegroundColor Green }
else { Write-Host "HTTPS does not answer yet: see $Folder\logs" -ForegroundColor Red; exit 1 }
Write-Host ""
Write-Host "On each PC, once (PowerShell, then click Yes):"
Write-Host "  Import-Certificate -FilePath \\$($env:COMPUTERNAME)\GNEZDO-CA\gnezdo-ca.cer -CertStoreLocation Cert:\CurrentUser\Root"
Write-Host "Then close Edge completely and open  https://$($Names[0])"
