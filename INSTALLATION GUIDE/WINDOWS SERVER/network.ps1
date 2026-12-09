# Fixed address and name for the GNEZDO server on Windows, and extra addresses for old machines.
#                                                                NOT TESTED YET - see README.md
# Use it when the server takes over from an old PC (same address and name: machines and PCs need no
# change), or to add the address an old machine looks for (the old PC's second network card).
#
# Run in PowerShell AS ADMINISTRATOR, AT THE SERVER ITSELF (a Remote Desktop connection drops when
# the address changes):
#   powershell -ExecutionPolicy Bypass -File .\network.ps1          (asks; Enter keeps what is shown)
#   powershell -ExecutionPolicy Bypass -File .\network.ps1 -Undo    (back to the address from the router)
# The old server must be OFF (or unplugged) before its address is taken over.
#Requires -RunAsAdministrator
param([switch]$Undo)
$ErrorActionPreference = "Stop"
$cfgIf = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1
if (-not $cfgIf) { Write-Host "No network card with a gateway found."; exit 1 }
$idx = $cfgIf.InterfaceIndex

if ($Undo) {
  Get-NetIPAddress -InterfaceIndex $idx -AddressFamily IPv4 -ErrorAction SilentlyContinue | Remove-NetIPAddress -Confirm:$false
  Get-NetRoute -InterfaceIndex $idx -DestinationPrefix "0.0.0.0/0" -ErrorAction SilentlyContinue | Remove-NetRoute -Confirm:$false
  Set-NetIPInterface -InterfaceIndex $idx -Dhcp Enabled
  Set-DnsClientServerAddress -InterfaceIndex $idx -ResetServerAddresses
  Write-Host "Done: the address comes from the router again."
  exit 0
}

$a = Get-NetIPAddress -InterfaceIndex $idx -AddressFamily IPv4 | Where-Object { -not $_.SkipAsSource } | Select-Object -First 1
$cur = "$($a.IPAddress)/$($a.PrefixLength)"
$gw = $cfgIf.IPv4DefaultGateway.NextHop
$dns = ((Get-DnsClientServerAddress -InterfaceIndex $idx -AddressFamily IPv4).ServerAddresses) -join " "
Write-Host "Network card: $($cfgIf.InterfaceAlias)   now: $cur, gateway $gw, DNS $dns, name $env:COMPUTERNAME"
Write-Host "Press Enter to keep a value."
$x = Read-Host "Fixed address with /prefix [$cur]";            $ipp = if ($x) { $x } else { $cur }
$x = Read-Host "Gateway (router) [$gw]";                        if ($x) { $gw = $x }
$x = Read-Host "DNS servers, space between [$dns]";             if ($x) { $dns = $x }
$x = Read-Host "Server name [$env:COMPUTERNAME]";               $name = if ($x) { $x } else { $env:COMPUTERNAME }
$extra = Read-Host "Extra addresses with /prefix, space between (Enter = none)"
if ($ipp -notmatch "/") { $ipp = "$ipp/24" }
$ip, $prefix = $ipp -split "/"

if ($ipp -ne $cur -and (Test-Connection -ComputerName $ip -Count 2 -Quiet)) {
  Write-Host "$ip ANSWERS: another device (the old server?) still has it. Switch it off or unplug it, then run this again." -ForegroundColor Red
  exit 1
}

Set-NetIPInterface -InterfaceIndex $idx -Dhcp Disabled
Get-NetIPAddress -InterfaceIndex $idx -AddressFamily IPv4 -ErrorAction SilentlyContinue | Remove-NetIPAddress -Confirm:$false
Get-NetRoute -InterfaceIndex $idx -DestinationPrefix "0.0.0.0/0" -ErrorAction SilentlyContinue | Remove-NetRoute -Confirm:$false
New-NetIPAddress -InterfaceIndex $idx -IPAddress $ip -PrefixLength ([int]$prefix) -DefaultGateway $gw | Out-Null
foreach ($e in ($extra -split "\s+" | Where-Object { $_ })) {
  if ($e -notmatch "/") { $e = "$e/24" }
  $eip, $epre = $e -split "/"
  # an extra address answers the old machines but is never used to go out
  New-NetIPAddress -InterfaceIndex $idx -IPAddress $eip -PrefixLength ([int]$epre) -SkipAsSource $true | Out-Null
  Write-Host "extra address: $e"
}
Set-DnsClientServerAddress -InterfaceIndex $idx -ServerAddresses ($dns -split "\s+" | Where-Object { $_ })
Write-Host "address: $ipp, gateway $gw, DNS $dns"
Write-Host "The machines' FTP / shared folders: Windows Firewall rules for 'Domain,Private' cover the extra networks if Windows calls them Private:"
Write-Host "  Get-NetConnectionProfile   (Set-NetConnectionProfile -InterfaceIndex $idx -NetworkCategory Private)"

if ($name -ne $env:COMPUTERNAME) {
  Rename-Computer -NewName $name -Force
  Write-Host "Name $name from the next restart: Restart-Computer" -ForegroundColor Yellow
}
