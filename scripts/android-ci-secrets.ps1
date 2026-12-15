# Carga, una sola vez, la firma de Astrea y las claves de mapas en los secretos de GitHub
# para que .github/workflows/android-release.yml publique el APK sin intervención.
# Requiere GitHub CLI (winget install GitHub.cli) con sesión iniciada (gh auth login).
# La firma no se copia a ningún archivo del repositorio: viaja cifrada directamente a GitHub.
param([string]$Repository = 'elchowi31/astrea-suite-electoral', [switch]$SkipPublish)
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw 'Falta GitHub CLI. Instálelo con: winget install GitHub.cli  y luego ejecute: gh auth login' }
& gh auth status *> $null
if ($LASTEXITCODE -ne 0) { throw 'Inicie sesión en GitHub con: gh auth login' }

$propertiesFile = Join-Path $project 'android\keystore.properties'
if (-not (Test-Path -LiteralPath $propertiesFile)) { throw 'No existe android\keystore.properties en este equipo. Ejecútelo en el equipo donde se compiló la versión 1.3.3 (o ejecute antes scripts\android-signing.ps1 con el respaldo de la firma).' }
$properties = @{}
foreach ($line in Get-Content -LiteralPath $propertiesFile) { if ($line -match '^\s*([^#=]+?)\s*=\s*(.*)$') { $properties[$Matches[1]] = $Matches[2] } }
foreach ($key in 'storeFile', 'storePassword', 'keyAlias', 'keyPassword') { if (-not $properties[$key]) { throw "Falta $key en android\keystore.properties." } }
$keystore = $properties['storeFile']
if (-not [System.IO.Path]::IsPathRooted($keystore)) { $keystore = Join-Path (Join-Path $project 'android\app') $keystore }
if (-not (Test-Path -LiteralPath $keystore)) { throw "No se encuentra la clave de firma en $keystore." }

function Set-RepositorySecret([string]$Name, [string]$Value) {
    if (-not $Value) { return }
    $Value | & gh secret set $Name --repo $Repository
    if ($LASTEXITCODE -ne 0) { throw "No se pudo guardar el secreto $Name." }
    Write-Output "Guardado: $Name"
}
Set-RepositorySecret 'ANDROID_KEYSTORE_BASE64' ([Convert]::ToBase64String([System.IO.File]::ReadAllBytes($keystore)))
Set-RepositorySecret 'ANDROID_KEYSTORE_PASSWORD' $properties['storePassword']
Set-RepositorySecret 'ANDROID_KEY_ALIAS' $properties['keyAlias']
Set-RepositorySecret 'ANDROID_KEY_PASSWORD' $properties['keyPassword']

# Claves públicas de mapas que la compilación local toma de .env; sin ellas la app compila pero el mapa de Google no carga.
$mapKeys = 'VITE_GOOGLE_MAPS_PLATFORM_KEY', 'VITE_GOOGLE_MAPS_MAP_ID', 'VITE_SATELLITE_TILE_URL', 'VITE_STREET_TILE_URL'
$found = @{}
foreach ($file in '.env', '.env.local', '.env.production', '.env.production.local') {
    $path = Join-Path $project $file
    if (-not (Test-Path -LiteralPath $path)) { continue }
    foreach ($line in Get-Content -LiteralPath $path) { if ($line -match '^\s*(VITE_[A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$' -and $mapKeys -contains $Matches[1] -and $Matches[2]) { $found[$Matches[1]] = $Matches[2] } }
}
foreach ($key in $mapKeys) { if ($found[$key]) { Set-RepositorySecret $key $found[$key] } }
if (-not $found['VITE_GOOGLE_MAPS_PLATFORM_KEY']) { Write-Warning 'No se encontró VITE_GOOGLE_MAPS_PLATFORM_KEY en .env: la app se publicará sin el mapa de Google.' }

if (-not $SkipPublish) {
    & gh workflow run android-release.yml --repo $Repository --ref main
    if ($LASTEXITCODE -eq 0) { Write-Output 'Listo. GitHub está compilando la nueva versión (unos 10 minutos). Después estará en https://astrea-suite-electoral.vercel.app/instalar' }
}
