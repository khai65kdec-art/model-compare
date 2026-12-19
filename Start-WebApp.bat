@echo off
rem Tidy up files left by older versions (helper scripts now live in .\scripts).
for %%F in ("Install-SGValidateBridge.bat" "Install-SGValidateBridge.ps1" "Install-ModelCompare.ps1" "Start-WebApp.ps1" "fix_missing_sidebar_summary_functions.html" "SGValidateRevitBridge\SGValidateRevitBridge.addin") do if exist "%~dp0%%~F" del /f /q "%~dp0%%~F"
rem Open the IFC compare web app without Revit: http://localhost:48592/app
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\Start-WebApp.ps1"
