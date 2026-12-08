[CmdletBinding()]
param(
    [switch]$Install
)

$ErrorActionPreference = 'Stop'
$backend = Join-Path $PSScriptRoot 'backend'
$frontend = Join-Path $PSScriptRoot 'frontend'
$venvPython = Join-Path $backend '.venv\Scripts\python.exe'
$vite = Join-Path $frontend 'node_modules\vite\bin\vite.js'
$backendUrl = 'http://localhost:8001/health'
$frontendUrl = 'http://localhost:5173/'
$readyUrl = 'http://localhost:5173/api/ready'

function Invoke-SetupCommand {
    param([string]$Command, [string[]]$Arguments)

    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Setup command failed with exit code $LASTEXITCODE. See the output above."
    }
}

function Wait-ForServer {
    param([string]$Name, [string]$Url, [System.Diagnostics.Process]$Process, [int]$TimeoutSeconds = 2)

    # Match the servers' IPv4 bind address and bypass Windows proxy settings.
    $probeUrl = ([uri]$Url).AbsoluteUri.Replace('://localhost:', '://127.0.0.1:')
    $handler = [System.Net.Http.HttpClientHandler]::new()
    $handler.UseProxy = $false
    $client = [System.Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromSeconds($TimeoutSeconds)
    $deadline = (Get-Date).AddSeconds(30)
    $lastError = 'No HTTP response'

    try {
        do {
            if ($Process.HasExited) {
                throw "$Name stopped during startup. Check the logs in $logDirectory."
            }
            try {
                $response = $client.GetAsync($probeUrl).GetAwaiter().GetResult()
                try {
                    if ([int]$response.StatusCode -eq 200) { return }
                    $lastError = "HTTP $([int]$response.StatusCode)"
                } finally {
                    $response.Dispose()
                }
            } catch {
                $lastError = $_.Exception.GetBaseException().Message
            }
            Start-Sleep -Milliseconds 350
        } while ((Get-Date) -lt $deadline)
        throw "$Name did not respond at $probeUrl ($lastError). Check the logs in $logDirectory."
    } finally {
        $client.Dispose()
    }
}

if (!(Test-Path -LiteralPath (Join-Path $backend '.env') -PathType Leaf)) {
    throw 'Create backend/.env from backend/.env.example and fill in your configuration first. See README.md for setup.'
}

$node = (Get-Command node.exe -ErrorAction Stop).Source
$npm = (Get-Command npm.cmd -ErrorAction Stop).Source

foreach ($port in 5173, 8001) {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
    try { $listener.Start() }
    catch { throw "Port $port is already in use. Stop the existing server before running this script." }
    finally { $listener.Stop() }
}

if (!(Test-Path -LiteralPath $venvPython -PathType Leaf)) {
    $pythonLauncher = Get-Command py.exe -ErrorAction SilentlyContinue
    if ($pythonLauncher) {
        Invoke-SetupCommand $pythonLauncher.Source @('-3', '-m', 'venv', (Join-Path $backend '.venv'))
    } else {
        $python = (Get-Command python.exe -ErrorAction Stop).Source
        Invoke-SetupCommand $python @('-m', 'venv', (Join-Path $backend '.venv'))
    }
}

$requirements = Join-Path $backend 'requirements.txt'
$requirementsHash = (Get-FileHash -LiteralPath $requirements).Hash
$pythonStamp = Join-Path $backend '.venv\basewise-requirements.sha256'
$installedHash = if (Test-Path -LiteralPath $pythonStamp) { Get-Content -LiteralPath $pythonStamp -Raw }
if ($Install -or $installedHash -ne $requirementsHash) {
    Invoke-SetupCommand $venvPython @('-m', 'pip', 'install', '-r', $requirements)
    Set-Content -LiteralPath $pythonStamp -Value $requirementsHash -NoNewline
}

$lockfile = Join-Path $frontend 'package-lock.json'
$lockHash = (Get-FileHash -LiteralPath $lockfile).Hash
$npmStamp = Join-Path $frontend 'node_modules\.basewise-lock.sha256'
$installedHash = if (Test-Path -LiteralPath $npmStamp) { Get-Content -LiteralPath $npmStamp -Raw }
if ($Install -or !(Test-Path -LiteralPath $vite) -or $installedHash -ne $lockHash) {
    Push-Location -LiteralPath $frontend
    try {
        Invoke-SetupCommand $npm @('ci', '--no-audit', '--no-fund')
        Set-Content -LiteralPath $npmStamp -Value $lockHash -NoNewline
    } finally {
        Pop-Location
    }
}

$logDirectory = Join-Path ([System.IO.Path]::GetTempPath()) ("basewise-" + [guid]::NewGuid().ToString('N'))
New-Item -Path $logDirectory -ItemType Directory | Out-Null
$services = @()

try {
    Add-Type -AssemblyName System.Net.Http
    $api = Start-Process -FilePath $venvPython -ArgumentList @('-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8001', '--reload') -WorkingDirectory $backend -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $logDirectory 'backend.out.log') -RedirectStandardError (Join-Path $logDirectory 'backend.err.log')
    $services += $api
    $web = Start-Process -FilePath $node -ArgumentList @('node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5173', '--strictPort') -WorkingDirectory $frontend -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $logDirectory 'frontend.out.log') -RedirectStandardError (Join-Path $logDirectory 'frontend.err.log')
    $services += $web

    Wait-ForServer 'Backend' $backendUrl $api
    Wait-ForServer 'Frontend' $frontendUrl $web
    Wait-ForServer 'Account database through the frontend' $readyUrl $web 8
    Write-Host "Frontend  $frontendUrl"
    Write-Host "Backend   http://localhost:8001/docs"
    Write-Host "Logs      $logDirectory"
    Write-Host 'Press Ctrl+C in this terminal to stop both services.'

    while (!$api.HasExited -and !$web.HasExited) {
        Start-Sleep -Seconds 1
    }
    if ($api.HasExited) { throw "Backend exited with code $($api.ExitCode). Check the logs in $logDirectory." }
    throw "Frontend exited with code $($web.ExitCode). Check the logs in $logDirectory."
} finally {
    foreach ($service in $services) {
        if (!$service.HasExited) {
            & taskkill.exe /PID $service.Id /T /F | Out-Null
        }
    }
}
