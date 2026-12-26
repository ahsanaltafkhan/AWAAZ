@echo off
rem Starts the Kiryana app, opens the app and shows each new login code in this window.
setlocal
cd /d "%~dp0"
title Kiryana - login codes

docker compose up -d
if errorlevel 1 (
  echo.
  echo Open Docker Desktop, wait until it is running, then try again.
  pause
  exit /b 1
)

start "" http://localhost:3000

echo.
echo Kiryana is running at http://localhost:3000
echo Login codes will appear below. Keep this window open.
echo.

docker compose logs -f --tail 0 api | powershell -NoProfile -Command "$input | ForEach-Object { if ($_ -match '\[DEV OTP\]\s+(\S+)\s+->\s+(\d+)') { $n = $matches[1]; $t = $n.Substring([Math]::Max(0, $n.Length - 3)); Write-Host ('Number ending ' + $t + '   CODE: ' + $matches[2]) -ForegroundColor Green } }"

echo.
echo The log stopped. Press a key to close this window.
pause
