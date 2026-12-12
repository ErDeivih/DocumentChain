# Arranque de DocumentChain en local con Docker.
# Uso:  .\iniciar.ps1
# Si Windows bloquea el script por la política de ejecución, usa iniciar.cmd.

# Docker escribe progreso por stderr; no lo tratamos como error fatal.
$ErrorActionPreference = 'Continue'
Set-Location -LiteralPath $PSScriptRoot

# FRONTEND_PORT puede venir de un .env (lo que lee docker compose), no solo del entorno.
if (-not $env:FRONTEND_PORT -and (Test-Path -LiteralPath '.env')) {
    $portLine = Get-Content -LiteralPath '.env' | Where-Object { $_ -match '^\s*FRONTEND_PORT\s*=' } | Select-Object -First 1
    if ($portLine) {
        $env:FRONTEND_PORT = ($portLine -split '=', 2)[1].Trim()
    }
}

function Fail($message) {
    Write-Host ""
    Write-Host "ERROR: $message" -ForegroundColor Red
    exit 1
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Fail "No se encuentra 'docker'. Instala Docker Desktop y vuelve a intentarlo."
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Fail "Docker no responde. Abre Docker Desktop y espera a que termine de arrancar."
}

docker compose version *> $null
if ($LASTEXITCODE -ne 0) {
    Fail "No se encuentra 'docker compose'. Actualiza Docker Desktop."
}

Write-Host "Construyendo y arrancando DocumentChain (la primera vez tarda unos minutos)..." -ForegroundColor Cyan
docker compose up --build -d
if ($LASTEXITCODE -ne 0) {
    Fail "Docker Compose ha fallado. Revisa los mensajes de arriba."
}

$frontendPort = if ($env:FRONTEND_PORT) { $env:FRONTEND_PORT } else { '5173' }
Write-Host "Esperando a que la aplicacion este lista..."
$ready = $false
for ($i = 0; $i -lt 180; $i++) {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri "http://localhost:$frontendPort/health" -TimeoutSec 3
        if ($response.StatusCode -eq 200) { $ready = $true; break }
    } catch {
        Start-Sleep -Seconds 2
    }
}

if (-not $ready) {
    Write-Host ""
    Write-Host "La aplicacion no ha respondido a tiempo. Revisa los logs con:" -ForegroundColor Yellow
    Write-Host "  docker compose logs -f backend frontend hardhat"
    exit 1
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host " DocumentChain esta listo" -ForegroundColor Green
Write-Host " Abre en el navegador:  http://localhost:$frontendPort"
Write-Host " Usuario demo:          demo"
Write-Host " Contrasena demo:       Demo1234!"
Write-Host " Ficheros de prueba:    demo\acta-reunion-v1.txt y -v2.txt"
Write-Host " Parar:                 docker compose down"
Write-Host " Borrar todo y resetear: docker compose down -v"
Write-Host "============================================================" -ForegroundColor Green
Write-Host ""

