# Creates (or refreshes) the Windows sign-in shortcut that starts the LetterTrack
# office server automatically on this PC. Safe to run again; it overwrites the same
# shortcut. Remove the feature by deleting that shortcut - see the path it prints.
$ErrorActionPreference = 'Stop'
$proj = Split-Path -Parent $PSScriptRoot
$cmd  = Join-Path $proj 'start-server.cmd'
if (-not (Test-Path $cmd)) { throw "start-server.cmd was not found next to this script ($cmd)." }

$startup = [Environment]::GetFolderPath('Startup')
$lnkPath = Join-Path $startup 'LetterTrack Office Server.lnk'

$sh = New-Object -ComObject WScript.Shell
$lnk = $sh.CreateShortcut($lnkPath)
$lnk.TargetPath = $cmd
$lnk.WorkingDirectory = $proj
$lnk.WindowStyle = 1
$lnk.Description = 'Starts the LetterTrack office server on port 5174 when this PC signs in.'
$lnk.Save()

Write-Output "Shortcut created: $lnkPath"
Write-Output "  runs:          $cmd"
Write-Output "  working dir:   $proj"
Write-Output "To stop it auto-starting, delete that shortcut (this does not stop the running server)."
