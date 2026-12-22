# Install the Model Compare add-in for Revit. No admin rights and no .NET SDK needed:
# the ready-built DLLs in .\prebuilt are copied to %APPDATA%\Autodesk\Revit\Addins\<year>.
# Usage: double-click Install-ModelCompare.bat. Two parts are installed:
#   SGValidateRevitBridge.dll   the shell. Revit locks it, so Revit must be closed when this file changes (rare).
#   core\ModelCompare.Core.dll  everything else. Can be replaced while Revit is open: click Reload in Revit after this.
# The add-in is closed source and is licensed under the terms in EULA.txt of the release.
param(
    [string[]]$RevitVersions = @('2020', '2021', '2022', '2023', '2024', '2025', '2026', '2027')
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot   # folder that holds index.html and web-ifc-assets
$prebuiltRoot = Join-Path $root 'prebuilt'
$addinFile = Join-Path $root 'addin\ModelCompare.addin'
if (-not (Test-Path $prebuiltRoot)) {
    Write-Host 'No "prebuilt" folder here. Download the release zip (ModelCompare_<version>.zip) from the GitHub Releases page; the source repository does not include the add-in.' -ForegroundColor Red
    exit 1
}
$shellName = 'SGValidateRevitBridge.dll'
$coreName = 'core\ModelCompare.Core.dll'

function Test-Same([string]$a, [string]$b) {
    (Test-Path -LiteralPath $a) -and (Test-Path -LiteralPath $b) -and (Get-FileHash -LiteralPath $a).Hash -eq (Get-FileHash -LiteralPath $b).Hash
}
# Revit years that are open now ('*' when the year cannot be read)
$open = @(Get-Process -Name 'Revit' -ErrorAction SilentlyContinue | ForEach-Object { if ($_.Path -match 'Revit (\d{4})') { $Matches[1] } else { '*' } })

$installed = @()
$blocked = @()
$reload = @()
foreach ($ver in $RevitVersions) {
    $revitDir = "C:\Program Files\Autodesk\Revit $ver"
    if (-not (Test-Path (Join-Path $revitDir 'RevitAPI.dll'))) {
        Write-Host "Revit ${ver}: not installed, skipped." -ForegroundColor DarkGray
        continue
    }

    $src = Join-Path $prebuiltRoot "Revit$ver"
    foreach ($f in $shellName, $coreName) {
        if (-not (Test-Path (Join-Path $src $f))) { Write-Host "Not found: $src\$f" -ForegroundColor Red; exit 1 }
    }

    $addinsDir = Join-Path $env:APPDATA "Autodesk\Revit\Addins\$ver"
    $subDir = Join-Path $addinsDir 'ModelCompare'
    $isOpen = ($open -contains $ver) -or ($open -contains '*')
    if ($isOpen -and -not (Test-Same (Join-Path $src $shellName) (Join-Path $subDir $shellName))) {
        Write-Host "Revit ${ver}: is open and the shell changed. Close Revit $ver and run this again." -ForegroundColor Yellow
        $blocked += $ver
        continue
    }
    # Remove the old "SG Validate" install so Revit does not load the add-in twice.
    $oldDir = Join-Path $addinsDir 'SGValidateRevitBridge'
    $oldAddin = Join-Path $addinsDir 'SGValidateRevitBridge.addin'
    if (Test-Path $oldAddin) { Remove-Item -LiteralPath $oldAddin -Force }
    if (Test-Path $oldDir) { Remove-Item -LiteralPath $oldDir -Recurse -Force }
    New-Item -ItemType Directory -Force -Path (Join-Path $subDir 'core') | Out-Null
    # remove files of the previous version (old .deps.json, .pdb, etc.); core\good and core\previous stay
    Get-ChildItem -Path $subDir -File | Where-Object { $_.Name -ne $shellName } | Remove-Item -Force -ErrorAction SilentlyContinue
    foreach ($f in $shellName, $coreName) {
        if (-not (Test-Same (Join-Path $src $f) (Join-Path $subDir $f))) { Copy-Item -LiteralPath (Join-Path $src $f) -Destination (Join-Path $subDir $f) -Force }
    }
    Copy-Item -Path $addinFile -Destination $addinsDir -Force
    # Tell the bridge where the web app (index.html + web-ifc-assets) lives.
    [System.IO.File]::WriteAllText((Join-Path $subDir 'webroot.txt'), $root)
    Get-ChildItem -Path $subDir -Recurse -File | Unblock-File -ErrorAction SilentlyContinue
    $installed += $ver
    if ($isOpen) { $reload += $ver }
    Write-Host "Installed for Revit $ver -> $addinsDir" -ForegroundColor Green
}

if ($blocked.Count -and $installed.Count -eq 0) { exit 1 }
if ($installed.Count -eq 0) {
    Write-Host 'No Revit 2020 - 2027 found.' -ForegroundColor Red
    exit 1
}

Write-Host ''
if ($reload.Count) { Write-Host "DONE. In the open Revit $($reload -join ', '): Add-Ins > Model Compare > Reload. No need to close it." -ForegroundColor Green }
else { Write-Host 'DONE. Open Revit and choose "Always Load" if asked.' -ForegroundColor Green }
if ($blocked.Count) { Write-Host "Not done for Revit $($blocked -join ', ') (open): close it and run this again." -ForegroundColor Yellow }
Write-Host 'Tab Add-Ins > Model Compare > "Model Compare" opens the web app (http://localhost:48591/app).' -ForegroundColor Green
