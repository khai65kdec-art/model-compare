# Install the Model Compare add-in for Revit from the ready-built DLLs in .\prebuilt (release zip only).
# No admin rights and no .NET SDK needed. Close Revit first.
# The add-in is closed source and is licensed under the terms in EULA.txt of the release.
param(
    [string[]]$RevitVersions = @('2020', '2021', '2022', '2023', '2024', '2025', '2026', '2027')
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot   # folder that holds index.html and web-ifc-assets
$addinFile = Join-Path $root 'addin\ModelCompare.addin'

if (-not (Test-Path (Join-Path $root 'prebuilt'))) {
    Write-Host 'No "prebuilt" folder here. Download the release zip (ModelCompare_<version>.zip) from the GitHub Releases page; the source repository does not include the add-in.' -ForegroundColor Red
    exit 1
}
if (Get-Process -Name 'Revit' -ErrorAction SilentlyContinue) {
    Write-Host 'Revit is running. Close Revit (it locks the DLL) and run this again.' -ForegroundColor Yellow
    exit 1
}

$installed = @()
foreach ($ver in $RevitVersions) {
    $revitDir = "C:\Program Files\Autodesk\Revit $ver"
    if (-not (Test-Path (Join-Path $revitDir 'RevitAPI.dll'))) {
        Write-Host "Revit ${ver}: not installed, skipped." -ForegroundColor DarkGray
        continue
    }
    $src = Join-Path $root "prebuilt\Revit$ver"
    if (-not (Test-Path (Join-Path $src 'SGValidateRevitBridge.dll'))) {
        Write-Host "Not found: $src\SGValidateRevitBridge.dll" -ForegroundColor Red
        exit 1
    }
    $addinsDir = Join-Path $env:APPDATA "Autodesk\Revit\Addins\$ver"
    $subDir = Join-Path $addinsDir 'ModelCompare'
    New-Item -ItemType Directory -Force -Path $subDir | Out-Null
    Get-ChildItem -Path $subDir -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
    Copy-Item -Path (Join-Path $src '*') -Destination $subDir -Recurse -Force
    Copy-Item -Path $addinFile -Destination $addinsDir -Force
    # Tell the add-in where the web app (index.html + web-ifc-assets) lives.
    [System.IO.File]::WriteAllText((Join-Path $subDir 'webroot.txt'), $root)
    Get-ChildItem -Path $subDir -Recurse -File | Unblock-File
    $installed += $ver
    Write-Host "Installed for Revit $ver -> $addinsDir" -ForegroundColor Green
}
if ($installed.Count -eq 0) { Write-Host 'No Revit 2020 - 2027 found.' -ForegroundColor Red; exit 1 }
Write-Host ''
Write-Host 'DONE. Open Revit and choose "Always Load" if asked.' -ForegroundColor Green
Write-Host 'Tab Add-Ins > Model Compare > "Model Compare" opens the web app (http://localhost:48591/app).' -ForegroundColor Green
