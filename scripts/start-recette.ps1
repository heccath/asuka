# Demarre Asuka pour la recette, en une commande.
#   - base : conteneur asuka-postgres (port 5433), base asuka (jamais le 5432 d'un autre projet) ;
#   - Yarn 4.13 via npx (le `yarn` global de cette machine est en 1.22) ;
#   - API sur 4004, web sur 3004 ; journaux dans %TEMP%\asuka\.
# Usage : powershell -ExecutionPolicy Bypass -File scripts\start-recette.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $env:TEMP 'asuka'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$yarn = 'npx -y @yarnpkg/cli-dist@4.13.0'

function Test-Port([int]$port) {
  return [bool](Test-NetConnection -ComputerName localhost -Port $port -InformationLevel Quiet -WarningAction SilentlyContinue)
}

function Test-Http([string]$url) {
  try { return (Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 } catch { return $false }
}

# 1. Base de données (conteneur asuka-postgres)
$running = docker ps --filter name=^asuka-postgres$ --format '{{.Names}}'
if (-not $running) {
  Write-Host 'Demarrage du conteneur asuka-postgres...'
  docker start asuka-postgres | Out-Null
}
for ($i = 0; $i -lt 30; $i++) {
  docker exec asuka-postgres pg_isready -U postgres -d asuka *> $null
  if ($LASTEXITCODE -eq 0) { break }
  Start-Sleep -Seconds 1
}
if ($LASTEXITCODE -ne 0) { throw 'Base asuka-postgres injoignable. Lancez Docker Desktop puis relancez ce script.' }

# Mot de passe lu dans le conteneur (jamais affiche).
$pwLine = docker inspect asuka-postgres --format '{{range .Config.Env}}{{println .}}{{end}}' | Select-String '^POSTGRES_PASSWORD='
$pw = $pwLine.Line.Substring('POSTGRES_PASSWORD='.Length)

$apiEnv = "set DATABASE_URL=postgres://postgres:$pw@localhost:5433/asuka&& set APP_DATABASE_URL=postgres://asuka_app:asuka_dev_app@localhost:5433/asuka&& set PORT=4004&& set WEB_URL=http://localhost:3004&& set NODE_ENV=development"

# 2. API (si le port 4004 n ecoute pas deja)
if (Test-Port 4004) {
  Write-Host 'API deja en ecoute sur 4004 : on la garde.'
} else {
  Write-Host 'Demarrage de l API (4004)...'
  Start-Process -FilePath 'cmd.exe' -WorkingDirectory $root -WindowStyle Hidden `
    -ArgumentList '/c', "$apiEnv && $yarn workspace @repo/api dev" `
    -RedirectStandardOutput (Join-Path $logDir 'api.log') -RedirectStandardError (Join-Path $logDir 'api.err.log')
}

# 3. Web (si le port 3004 n ecoute pas deja)
if (Test-Port 3004) {
  Write-Host 'Web deja en ecoute sur 3004 : on le garde.'
} else {
  Write-Host 'Demarrage du web (3004)...'
  Start-Process -FilePath 'cmd.exe' -WorkingDirectory $root -WindowStyle Hidden `
    -ArgumentList '/c', "$yarn workspace @repo/web dev" `
    -RedirectStandardOutput (Join-Path $logDir 'web.log') -RedirectStandardError (Join-Path $logDir 'web.err.log')
}

# 4. Attente de disponibilite
$ok = $false
for ($i = 0; $i -lt 120; $i++) {
  if ((Test-Http 'http://localhost:4004/health') -and (Test-Http 'http://localhost:3004/login')) { $ok = $true; break }
  Start-Sleep -Seconds 2
}

if ($ok) {
  Write-Host ''
  Write-Host 'Asuka est demarre :'
  Write-Host '  Application : http://localhost:3004/login'
  Write-Host '  API         : http://localhost:4004/health'
  Write-Host '  Connexion   : admin@asuka.test (mot de passe de developpement)'
  Write-Host "  Journaux    : $logDir"
} else {
  Write-Host ''
  Write-Host "Les services ne repondent pas encore. Consultez $logDir\api.err.log et web.err.log."
  exit 1
}
