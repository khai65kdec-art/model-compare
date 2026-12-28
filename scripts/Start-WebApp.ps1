# Serve the Model Compare web app without Revit, at http://localhost:48592/app
# (Jump to Revit still works when Revit with the bridge add-in is running.)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$port = 48592
$assets = [System.IO.Path]::GetFullPath((Join-Path $root 'web-ifc-assets')) + [System.IO.Path]::DirectorySeparatorChar
$mime = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'application/javascript; charset=utf-8'; '.wasm' = 'application/wasm'; '.css' = 'text/css'; '.json' = 'application/json' }

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
try {
    $listener.Start()
} catch {
    Write-Host "Could not open port $port (it may already be running). Opening http://localhost:$port/app" -ForegroundColor Yellow
    Start-Process "http://localhost:$port/app"
    exit 0
}
Write-Host "Model Compare web app: http://localhost:$port/app  (close this window to stop)" -ForegroundColor Green
Start-Process "http://localhost:$port/app"

while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $res = $ctx.Response
    try {
        $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimEnd('/')
        $file = $null
        if ($path -eq '' -or $path -eq '/app' -or $path -eq '/index.html') {
            $file = Join-Path $root 'index.html'
        } elseif ($path -match '^/(app/)?web-ifc/(.+)$') {
            $candidate = [System.IO.Path]::GetFullPath((Join-Path $assets ($Matches[2] -replace '/', '\')))
            if ($candidate.StartsWith($assets, [StringComparison]::OrdinalIgnoreCase)) { $file = $candidate }
        }
        if ($file -and (Test-Path -LiteralPath $file -PathType Leaf)) {
            $ext = [System.IO.Path]::GetExtension($file).ToLowerInvariant()
            $res.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
            $res.Headers['Cache-Control'] = 'no-cache'
            $bytes = [System.IO.File]::ReadAllBytes($file)
            $res.ContentLength64 = $bytes.Length
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
        } else {
            $res.StatusCode = 404
        }
    } catch {
        # the browser may have closed the connection (a download that was cancelled): then nothing can be answered, go on with the next request
        try { $res.StatusCode = 500 } catch { }
    } finally {
        try { $res.Close() } catch { try { $res.Abort() } catch { } }
    }
}
