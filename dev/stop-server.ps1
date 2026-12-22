$ErrorActionPreference = "Stop"
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))

function Test-LetterTrackProcess([int]$processId) {
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$processId" -ErrorAction SilentlyContinue
  if (-not $p -or $p.Name -notin @("node.exe", "cmd.exe")) { return $false }
  $cmd = [string]$p.CommandLine
  # A port number alone is not ownership. Require both this project's absolute path and
  # one of its server entry points before terminating anything.
  return $cmd.IndexOf($root, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
    $cmd -match "(server-watchdog\.mjs|office-server\.mjs|start-server\.cmd)"
}

function Stop-VerifiedProcess([int]$processId) {
  if (-not (Test-LetterTrackProcess $processId)) {
    Write-Output ("LEFT RUNNING (not verified as this LetterTrack project): pid " + $processId)
    return
  }
  Write-Output ("Stopping verified LetterTrack pid " + $processId)
  Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
  Wait-Process -Id $processId -Timeout 5 -ErrorAction SilentlyContinue
}

$procs = Get-CimInstance Win32_Process | Where-Object {
  $_.Name -eq "cmd.exe" -and $_.CommandLine -like "*start-server*"
}
foreach ($p in $procs) { Stop-VerifiedProcess $p.ProcessId }

$conn = Get-NetTCPConnection -LocalPort 5174 -State Listen -ErrorAction SilentlyContinue
foreach ($c in $conn) { Stop-VerifiedProcess $c.OwningProcess }

$still = Get-NetTCPConnection -LocalPort 5174 -State Listen -ErrorAction SilentlyContinue
if ($still) { Write-Output "PORT 5174 IS STILL IN USE; unverified processes were not killed" }
else { Write-Output "PORT 5174 FREE" }
