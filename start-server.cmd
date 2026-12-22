@echo off
cd /d "%~dp0"
title LetterTrack office server
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed on this PC.
  echo Install the LTS version from nodejs.org, then run this file again.
  pause
  exit /b 1
)

rem server-watchdog.mjs keeps the office server up and writes server.log.
rem This loop is only the last resort, in case the watchdog itself is closed.
:loop
node "%~dp0server-watchdog.mjs"
echo.
echo The watchdog stopped at %time%. Starting it again in 5 seconds.
echo Close this window to keep the office server down.
timeout /t 5 /nobreak >nul
goto loop
