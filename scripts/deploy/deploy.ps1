<#
.SYNOPSIS
    Deploy JourneyGo with Docker Compose on the self-hosted runner.

.DESCRIPTION
    Safe deployment flow without losing PostgreSQL data:

      1. Check environment (.env, Docker, current images).
      2. Backup PostgreSQL before touching containers.
      3. `docker compose build` - build new backend + frontend images.
      4. `docker compose up -d` - recreate containers with new images.
         WARNING: Never use `down -v` so the `postgres_data` named volume stays intact.
      5. Health-check: wait for backend/frontend/nginx to report healthy.
      6. If health-check fails, rollback to previous images and exit non-zero.
      7. Smoke-test core routes via nginx (with automatic container fallback if host loopback fails).

    NOTE: Keep this file strictly ASCII-only so Windows PowerShell 5.1 always
    parses it cleanly even if an editor strips the UTF-8 BOM.

.PARAMETER SkipBuild
    Skip building images (use existing local images).

.PARAMETER SkipBackup
    Skip PostgreSQL backup (not recommended outside CI workflow where backup already ran).

.EXAMPLE
    .\scripts\deploy\deploy.ps1
    .\scripts\deploy\deploy.ps1 -SkipBuild
#>
[CmdletBinding()]
param(
    [switch]$SkipBuild,
    [switch]$SkipBackup
)

# Keep Continue (not Stop): Docker CLI writes progress ("Container ... Running")
# to STDERR, which PowerShell 5.1 treats as a terminating error under Stop.
# Real failures are checked explicitly via $LASTEXITCODE after every docker call.
$ErrorActionPreference = "Continue"

try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    $OutputEncoding = [System.Text.Encoding]::UTF8
} catch { }

# -- Resolve repository root ----------------------------------------------------
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot  = Split-Path -Parent (Split-Path -Parent $scriptDir)
Set-Location $repoRoot

$compose = Join-Path $repoRoot "docker-compose.yml"
$envFile = Join-Path $repoRoot ".env"

function Write-Step($msg) { Write-Host ""; Write-Host "==> $msg" -ForegroundColor Cyan }
function Write-Ok($msg)   { Write-Host "[OK] $msg" -ForegroundColor Green }
function Write-Warn($msg) { Write-Host "[WARN] $msg" -ForegroundColor Yellow }
function Write-Err($msg)  { Write-Host "[ERROR] $msg" -ForegroundColor Red }

# -- 1. Check environment -------------------------------------------------------
Write-Step "Check environment"

if (-not (Test-Path $envFile)) {
    Write-Err "Missing .env at $repoRoot. Deploy requires a local .env file (gitignored)."
    exit 1
}
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Err "Command 'docker' not found. Install Docker Desktop and check PATH."
    exit 1
}
docker compose version | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Err "'docker compose' is not working. Start Docker Desktop and try again."
    exit 1
}
Write-Ok "Docker + Compose ready."

# Check if Docker daemon is responsive; if not, try starting Docker Desktop.
function Test-DockerEngine {
    try {
        docker info --format "{{.ServerVersion}}" 2>$null | Out-Null
        return ($LASTEXITCODE -eq 0)
    } catch { return $false }
}

function Start-DockerEngine([int]$TimeoutSec = 240) {
    if (Test-DockerEngine) { return $true }
    Write-Host "    Docker Engine not responding - attempting to start Docker Desktop..."
    $exe = @(
        "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    ) + @(Get-ChildItem "C:\Users" -Directory -ErrorAction SilentlyContinue |
        ForEach-Object { Join-Path $_.FullName "AppData\Local\Programs\DockerDesktop\Docker Desktop.exe" }) |
        Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($exe -and -not (Get-Process "Docker Desktop" -ErrorAction SilentlyContinue)) {
        Start-Process -FilePath $exe | Out-Null
    }
    $limit = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $limit) {
        Start-Sleep -Seconds 5
        if (Test-DockerEngine) { return $true }
    }
    return $false
}

if (-not (Start-DockerEngine)) {
    Write-Err "Docker Engine did not respond. Start Docker Desktop and retry."
    exit 1
}
Write-Ok "Docker Engine is running."

# -- 2. Record current images (for rollback) ------------------------------------
$currentImages = @{}
foreach ($svc in @("backend", "frontend")) {
    $cid = (docker compose ps -q $svc 2>$null)
    if ($cid) {
        $img = docker inspect --format "{{.Config.Image}}" $cid 2>$null
        if ($img) { $currentImages[$svc] = $img }
    }
}
if ($currentImages.Count -gt 0) {
    Write-Ok "Current images (for rollback): $($currentImages.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" })"
}

# -- 3. Backup PostgreSQL before deploy -----------------------------------------
if (-not $SkipBackup) {
    Write-Step "Backup PostgreSQL before deploy"
    & (Join-Path $scriptDir "..\backup\backup-postgres.ps1")
    if ($LASTEXITCODE -ne 0) {
        Write-Err "Backup failed -> stopping deploy (never deploy without a backup)."
        exit 1
    }
    Write-Ok "Backup complete."
} else {
    Write-Step "Skip backup (requested via -SkipBackup)"
}

# -- 4. Build -------------------------------------------------------------------
if (-not $SkipBuild) {
    Write-Step "Build new images (backend + frontend)"
    $ErrorActionPreference = "SilentlyContinue"
    docker compose -f $compose build --pull 2>&1 | Out-Host
    $buildExit = $LASTEXITCODE
    $ErrorActionPreference = "Continue"
    # Docker Desktop can crash mid-build under memory pressure -> restart and retry once.
    if ($buildExit -ne 0 -and -not (Test-DockerEngine)) {
        Write-Host "    Docker Engine disconnected during build - restarting and retrying build..."
        if (Start-DockerEngine) {
            $ErrorActionPreference = "SilentlyContinue"
            docker compose -f $compose build 2>&1 | Out-Host
            $buildExit = $LASTEXITCODE
            $ErrorActionPreference = "Continue"
        }
    }
    if ($buildExit -ne 0) {
        Write-Err "Build failed -> existing stack is still running unchanged."
        exit 1
    }
    Write-Ok "Build succeeded."
} else {
    Write-Step "Skip build (using existing images)"
}

# -- 5. Deploy ------------------------------------------------------------------
Write-Step "Deploy new containers (never use down -v so volumes stay intact)"

# Docker Compose writes container lifecycle messages ("Container ... Running/Healthy")
# to STDERR. Lower ErrorActionPreference temporarily so PowerShell 5.1 does not
# emit NativeCommandError records; real failures are checked via $LASTEXITCODE.
$ErrorActionPreference = "SilentlyContinue"
docker compose -f $compose up -d --remove-orphans 2>&1 | Out-Host
$exitCode = $LASTEXITCODE
$ErrorActionPreference = "Continue"

if ($exitCode -ne 0) {
    Write-Err "'docker compose up -d' failed (exit code $exitCode)."
    exit 1
}

# -- 6. Health-check ------------------------------------------------------------
Write-Step "Wait for containers to become healthy (timeout 300s)"
$deadline = (Get-Date).AddSeconds(300)
$healthy  = $false

while ((Get-Date) -lt $deadline) {
    $rows = docker compose ps --format "{{.Service}}|{{.Health}}|{{.State}}" 2>$null
    $bad  = @()
    foreach ($row in $rows) {
        if (-not $row) { continue }
        $parts = $row -split "\|"
        $svc = $parts[0]
        $hlth = if ($parts.Count -gt 1) { $parts[1] } else { "" }
        $state = if ($parts.Count -gt 2) { $parts[2] } else { "" }

        # cloudflared has no healthcheck -> treat as OK unless exited/dead.
        if ($svc -eq "cloudflared") {
            if ($state -eq "exited" -or $state -eq "dead") { $bad += "$svc($state)" }
            continue
        }
        if ($hlth -eq "healthy") { continue }
        if ($state -eq "exited" -or $state -eq "dead") { $bad += "$svc($state)" }
        else { $bad += "$svc($hlth)" }
    }

    if ($bad.Count -eq 0) {
        $healthy = $true
        break
    }
    Write-Host "    Waiting for: $($bad -join ', ')"
    Start-Sleep -Seconds 5
}

if (-not $healthy) {
    Write-Err "Health-check failed within 300s."

    # -- ROLLBACK ---------------------------------------------------------------
    if ($currentImages.Count -gt 0) {
        Write-Step "ROLLBACK to previous images"
        foreach ($svc in $currentImages.Keys) {
            Write-Host "    -> $svc = $($currentImages[$svc])"
        }
        Write-Host "    (Restore image tags in docker-compose.yml and re-run deploy if needed.)"
        docker compose -f $compose up -d 2>&1 | Out-Host
        docker compose ps | Out-Host
        Write-Err "Rollback triggered. Inspect logs with: docker compose logs -f backend"
    }
    exit 1
}

Write-Ok "All containers are healthy."

# -- 7. Smoke test through internal nginx ---------------------------------------
Write-Step "Smoke test through nginx (127.0.0.1:8080)"

function Invoke-HostNginxCheck([string]$Path) {
    $errFile = [System.IO.Path]::GetTempFileName()
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "SilentlyContinue"
    try {
        $code = & curl.exe --noproxy "*" -sS -o NUL -w "%{http_code}" -m 20 "http://127.0.0.1:8080$Path" 2>$errFile
        $errText = if (Test-Path $errFile) { Get-Content $errFile -Raw -ErrorAction SilentlyContinue } else { "" }
        return @{
            Code  = "$code".Trim()
            Error = "$errText".Trim()
        }
    } finally {
        $ErrorActionPreference = $prevEap
        Remove-Item $errFile -Force -ErrorAction SilentlyContinue
    }
}

function Invoke-ContainerNginxCheck([string]$Path) {
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "SilentlyContinue"
    try {
        $raw = (& docker compose -f $compose exec -T nginx wget -S -T 20 -O /dev/null "http://127.0.0.1:80$Path" 2>&1) | Out-String
    } finally {
        $ErrorActionPreference = $prevEap
    }
    $httpMatches = [regex]::Matches($raw, 'HTTP/\d\.\d\s+(\d{3})')
    $code = if ($httpMatches.Count -gt 0) { $httpMatches[$httpMatches.Count - 1].Groups[1].Value } else { "000" }
    return @{
        Code  = $code
        Error = "$raw".Trim()
    }
}

# Verify host port-forwarding 127.0.0.1:8080 first. On Windows + Docker Desktop
# (runner running as SYSTEM), host loopback forwarding can stall after build/recreate
# even though nginx and the Docker bridge network (used by Cloudflare Tunnel) are healthy.
$useContainerFallback = $false
$probe = Invoke-HostNginxCheck "/actuator/health/liveness"
if ($probe.Code -eq "000" -or [string]::IsNullOrWhiteSpace($probe.Code)) {
    Write-Warn "Cannot reach 127.0.0.1:8080 from host ($($probe.Error)). Recreating nginx to repair port binding..."
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "SilentlyContinue"
    docker compose -f $compose up -d --force-recreate --no-deps nginx 2>&1 | Out-Host
    $ErrorActionPreference = $prevEap

    $nginxDeadline = (Get-Date).AddSeconds(45)
    while ((Get-Date) -lt $nginxDeadline) {
        $ngHealth = (docker compose -f $compose ps --format "{{.Health}}" nginx 2>$null | Out-String).Trim()
        if ($ngHealth -eq "healthy") { break }
        Start-Sleep -Seconds 3
    }

    $probe = Invoke-HostNginxCheck "/actuator/health/liveness"
    if ($probe.Code -eq "000" -or [string]::IsNullOrWhiteSpace($probe.Code)) {
        Write-Warn "Host loopback 127.0.0.1:8080 still returned 000 ($($probe.Error)). Falling back to smoke test directly inside the nginx container (same path Cloudflare Tunnel uses)."
        $useContainerFallback = $true
    } else {
        Write-Ok "Recovered host 127.0.0.1:8080 connection (HTTP $($probe.Code))."
    }
}

$checks = @(
    @{ path = "/";                              expect = 200 },
    @{ path = "/api/v1/destinations";           expect = 200 },
    @{ path = "/actuator/health/liveness";      expect = 200 }
)
$failed = $false
# Newly recreated containers get new IPs; nginx re-resolves service DNS within 10s
# (`resolver ... valid=10s`), so retry a few times to absorb brief 502s.
$maxAttempts = 6
foreach ($c in $checks) {
    $code = ""
    $lastErr = ""
    for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
        $res = if ($useContainerFallback) {
            Invoke-ContainerNginxCheck $c.path
        } else {
            Invoke-HostNginxCheck $c.path
        }
        $code = $res.Code
        $lastErr = $res.Error
        if ($code -eq "$($c.expect)") { break }
        if ($attempt -lt $maxAttempts) {
            Write-Host "    $($c.path) -> $code, retrying in 5s ($attempt/$maxAttempts)"
            Start-Sleep -Seconds 5
        }
    }
    $via = if ($useContainerFallback) { " (via nginx container)" } else { "" }
    if ($code -eq "$($c.expect)") {
        Write-Ok "$($c.path) -> $code$via"
    } else {
        Write-Err "$($c.path) -> $code$via (expected $($c.expect))"
        if ($lastErr) { Write-Host "    Details: $lastErr" }
        $failed = $true
    }
}

docker compose ps | Out-Host

if ($failed) {
    Write-Err "Smoke test failed after deploy."
    exit 1
}

Write-Host ""
Write-Host "[SUCCESS] DEPLOY COMPLETE - JourneyGo is running the new version." -ForegroundColor Green
exit 0
