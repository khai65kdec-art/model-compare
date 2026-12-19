@echo off
rem Remove the "downloaded from the internet" mark so PowerShell does not show a security prompt.
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-ChildItem -LiteralPath '%~dp0' -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\Install-ModelCompare.ps1"
pause
