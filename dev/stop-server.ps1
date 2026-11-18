$ErrorActionPreference = "SilentlyContinue"
$procs = Get-CimInstance Win32_Process | Where-Object { $_.Name -eq "cmd.exe" -and $_.CommandLine -like "*start-server*" }
foreach ($p in $procs) {
  Write-Output ("killing cmd pid " + $p.ProcessId)
  Stop-Process -Id $p.ProcessId -Force
}
Start-Sleep -Milliseconds 800
$conn = Get-NetTCPConnection -LocalPort 5174 -State Listen -ErrorAction SilentlyContinue
foreach ($c in $conn) {
  Write-Output ("killing node pid " + $c.OwningProcess)
  Stop-Process -Id $c.OwningProcess -Force
}
Start-Sleep -Seconds 2
$still = Get-NetTCPConnection -LocalPort 5174 -State Listen -ErrorAction SilentlyContinue
if ($still) { Write-Output "STILL LISTENING" } else { Write-Output "PORT 5174 FREE" }
