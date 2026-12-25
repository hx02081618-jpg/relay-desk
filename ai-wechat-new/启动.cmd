@echo off
where node >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22 or later first.
  pause
  exit /b 1
)
cd /d "%~dp0"
powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -Command "Start-Process -FilePath (Get-Command node).Source -ArgumentList 'desktop.mjs' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden"
