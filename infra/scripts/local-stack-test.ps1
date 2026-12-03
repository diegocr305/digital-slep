# Prueba LOCAL de extremo a extremo del stack de producción con Docker Desktop (Windows).
# Usa las mismas imágenes, scripts SQL, migraciones y Nginx que el servidor; PostgreSQL 18 y un simulador S3 reemplazan
# a la base administrada y al bucket. Todo queda en el proyecto Compose "slep-localtest" y se elimina al final.
#   powershell -File infra\scripts\local-stack-test.ps1 [-Keep]
param([switch]$Keep)
# Continue: los programas externos escriben progreso en stderr; cada paso se verifica explícitamente con Check.
$ErrorActionPreference = 'Continue'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$tools = Resolve-Path (Join-Path $root '..\.tools')
$lt = Join-Path $tools 'localtest'
$dockerBin = "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin"
if (Test-Path $dockerBin) { $env:Path = "$dockerBin;$env:Path" }

function Pw { -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 24 | ForEach-Object { [char]$_ }) }
function Step($m) { Write-Host "`n== $m" -ForegroundColor Cyan }
function Check($name, [bool]$ok, $detail = '') {
  $script:results += [pscustomobject]@{ Prueba = $name; Resultado = $(if ($ok) { 'OK' } else { 'FALLA' }); Detalle = $detail }
  Write-Host ("{0,-6} {1} {2}" -f $(if ($ok) { 'OK' } else { 'FALLA' }), $name, $detail)
}
$results = @()

# ---- Preparación: secretos aleatorios, certificados de prueba y archivos de entorno ----
Remove-Item $lt -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$lt\certs" | Out-Null
$env:LT_DIR = $lt -replace '\\', '/'
$env:LT_SUPER_PW = Pw; $env:LT_MINIO_PW = Pw
$masterPw = Pw; $ownerPw = Pw; $appPw = Pw
& "$tools\mkcert.exe" -cert-file "$lt\certs\gobcl.pem" -key-file "$lt\certs\gobcl.key" digital.slepvalparaiso.gob.cl www.digital.slepvalparaiso.gob.cl 2>$null | Out-Null
& "$tools\mkcert.exe" -cert-file "$lt\certs\cl.pem" -key-file "$lt\certs\cl.key" digital.slepvalparaiso.cl www.digital.slepvalparaiso.cl 2>$null | Out-Null
Set-Content "$lt\rds-dummy.pem" '' -NoNewline
$utf = New-Object Text.UTF8Encoding($false)
[IO.File]::WriteAllText("$lt\.env.production", @"
NODE_ENV=production
APP_BASE_URL=https://digital.slepvalparaiso.gob.cl
DATABASE_URL=postgresql://slep_app:$appPw@db:5432/slep_digital?schema=public&connection_limit=5
SESSION_SECRET=$(Pw)$(Pw)$(Pw)
IDENTITY_PROVIDER=claveunica
CLAVEUNICA_ENV=production
CLAVEUNICA_CLIENT_ID=prueba-local
CLAVEUNICA_CLIENT_SECRET=prueba-local
CLAVEUNICA_REDIRECT_URI=https://digital.slepvalparaiso.gob.cl/auth/claveunica/callback
CLAVEUNICA_LOGOUT_REDIRECT_URI=https://digital.slepvalparaiso.gob.cl/login
SIGNATURE_PROVIDER=disabled
STORAGE_PROVIDER=s3
S3_BUCKET=slep-localtest
S3_REGION=us-east-1
S3_ENDPOINT=http://s3:9090
S3_FORCE_PATH_STYLE=true
S3_ACCESS_KEY_ID=localtest
S3_SECRET_ACCESS_KEY=no-se-valida-en-s3mock
"@, $utf)
[IO.File]::WriteAllText("$lt\.env.migrate", "MIGRATION_DATABASE_URL=postgresql://slep_owner:$ownerPw@db:5432/slep_digital?schema=public`nPGHOST=db`nPGPORT=5432`nPGDATABASE=slep_digital`nPGUSER=slep_owner`nPGPASSWORD=$ownerPw`n", $utf)
$env:SLEP_ENV_FILE = "$lt\.env.production"
$env:SLEP_MIGRATE_ENV_FILE = "$lt\.env.migrate"
$env:RELEASE = 'localtest'
$C = @('compose', '-p', 'slep-localtest', '-f', "$root\infra\compose\docker-compose.yml", '-f', "$root\infra\compose\docker-compose.localtest.yml")
$net = 'slep-localtest_internal'

try {
  Step 'Build de imágenes (api, web, migrate)'
  & docker @C --profile tools build api web migrate 2>&1 | Select-String -Pattern 'ERROR|error TS' | ForEach-Object { Write-Host $_ }
  Check 'build de imágenes' ($LASTEXITCODE -eq 0)

  Step 'Base de datos (PostgreSQL 18) y almacenamiento (simulador S3)'
  $o = & docker @C up -d --wait db s3 2>&1
  Check 'PostgreSQL 18 y simulador S3 arriba' ($LASTEXITCODE -eq 0) (($o | Select-String -Pattern 'rror') -join ' ')
  Start-Sleep 5

  Step 'Roles: maestro NO superusuario (como dbmasteruser de Lightsail) ejecuta 01-crear-base-y-roles.sql'
  & docker @C exec -T db psql -U postgres -v ON_ERROR_STOP=1 -qc "CREATE ROLE dbmasteruser LOGIN PASSWORD '$masterPw' CREATEROLE CREATEDB;" 2>&1 | Out-Null
  $o = & docker run --rm --network $net -e PGPASSWORD=$masterPw -v "$root\infra\sql:/sql:ro" postgres:18-alpine `
    psql -h db -U dbmasteruser -d postgres -v ON_ERROR_STOP=1 -v "owner_pw='$ownerPw'" -v "app_pw='$appPw'" -q -f /sql/01-crear-base-y-roles.sql 2>&1
  Check '01-crear-base-y-roles.sql' ($LASTEXITCODE -eq 0) "$o"

  Step 'Migraciones (imagen migrate, rol slep_owner) y 02-post-migracion.sql'
  $o = & docker @C --profile tools run --rm migrate 2>&1
  Check 'prisma migrate deploy' ($LASTEXITCODE -eq 0 -and "$o" -match 'successfully applied') (($o | Select-String 'migration') -join ' ')
  $o = & docker run --rm --network $net --env-file "$lt\.env.migrate" -v "$root\infra\sql:/sql:ro" postgres:18-alpine psql -v ON_ERROR_STOP=1 -q -f /sql/02-post-migracion.sql 2>&1
  Check '02-post-migracion.sql' ($LASTEXITCODE -eq 0) "$o"

  Step 'Preflight dentro del contenedor de la API'
  $o = & docker @C run --rm --no-deps api node dist/scripts/preflight.js 2>&1
  $o | ForEach-Object { Write-Host "  $_" }
  Check 'preflight (configuración, base, privilegios, almacenamiento)' ($LASTEXITCODE -eq 0)

  Step 'Primer administrador (create-admin.js)'
  $o = & docker @C run --rm --no-deps api node dist/scripts/create-admin.js 12.345.678-5 "Administrador Prueba Local" 2>&1
  Check 'create-admin' ($LASTEXITCODE -eq 0) "$o"

  Step 'Arranque de api + web'
  & docker @C up -d --no-build --wait api web 2>&1 | Out-Null
  Check 'servicios saludables (healthcheck)' ($LASTEXITCODE -eq 0) ((& docker @C ps --format '{{.Service}}={{.Status}}') -join ', ')

  Step 'Pruebas HTTP a través de Nginx (puertos 8080/8443)'
  function HttpCheck($hostName, $path, $port = 8443, $scheme = 'https') {
    $out = & curl.exe -s -k -o NUL -D - --max-time 8 --resolve "${hostName}:${port}:127.0.0.1" "${scheme}://${hostName}:${port}${path}" 2>&1
    [pscustomobject]@{ Status = "$($out | Select-Object -First 1)".Trim(); Location = "$(($out | Where-Object { $_ -match '^location:' }))".Trim(); Raw = $out }
  }
  $r = HttpCheck 'digital.slepvalparaiso.gob.cl' '/api/v1/health'; Check 'GET /api/v1/health' ($r.Status -match ' 200') $r.Status
  $r = HttpCheck 'digital.slepvalparaiso.gob.cl' '/login'; Check 'GET /login (SPA)' ($r.Status -match ' 200') $r.Status
  Check 'cabecera CSP en /login' ([bool]($r.Raw -match '^content-security-policy:'))
  $r = HttpCheck 'digital.slepvalparaiso.gob.cl' '/auth/config'; Check 'GET /auth/config vía proxy' ($r.Status -match ' 200') $r.Status
  $r = HttpCheck 'digital.slepvalparaiso.gob.cl' '/auth/claveunica/login'
  Check 'login redirige a ClaveÚnica' ($r.Location -match 'https://accounts\.claveunica\.gob\.cl/openid/authorize/') ($r.Location -replace 'state=[^&]+', 'state=...').Substring(0, [Math]::Min(80, $r.Location.Length))
  Check 'cookie de sesión Secure detrás de Nginx' ([bool]($r.Raw -match '^set-cookie: slep\.sid=.*Secure'))
  $r = HttpCheck 'digital.slepvalparaiso.gob.cl' '/api/v1/me'; Check '/api/v1/me sin sesión = 401' ($r.Status -match ' 401') $r.Status
  $r = HttpCheck 'www.digital.slepvalparaiso.gob.cl' '/x?y=1'; Check 'www .gob.cl -> 301 canónico' ($r.Location -eq 'Location: https://digital.slepvalparaiso.gob.cl/x?y=1') $r.Location
  $r = HttpCheck 'digital.slepvalparaiso.cl' '/inicio'; Check '.cl -> 301 canónico' ($r.Location -eq 'Location: https://digital.slepvalparaiso.gob.cl/inicio') $r.Location
  $r = HttpCheck 'digital.slepvalparaiso.gob.cl' '/login' 8080 'http'; Check 'HTTP -> 301 HTTPS' ($r.Location -eq 'Location: https://digital.slepvalparaiso.gob.cl/login') $r.Location
  $r = HttpCheck 'digital.slepvalparaiso.gob.cl' '/.env'; Check '/.env bloqueado' ($r.Status -match ' 403') $r.Status
  $r = HttpCheck 'digital.slepvalparaiso.gob.cl' '/verificar/ABCD-EFGH-JKMN-PQRS'; Check 'página pública /verificar (SPA)' ($r.Status -match ' 200') $r.Status
  $r = HttpCheck 'digital.slepvalparaiso.gob.cl' '/api/v1/public/verify/0000-0000-0000-0000'; Check 'verificación pública sin sesión (código inexistente = 404)' ($r.Status -match ' 404') $r.Status

  Step 'Aislamiento y endurecimiento'
  $ro = & docker inspect (& docker @C ps -q api) --format '{{.HostConfig.ReadonlyRootfs}} {{.Config.User}} {{json .NetworkSettings.Ports}}'
  Check 'api: solo lectura, usuario node, sin puertos publicados' ("$ro" -match '^true node ' -and "$ro" -notmatch 'HostPort') "$ro"
  $mem = & docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' 2>$null | Select-String 'slep-localtest-(api|web)'
  Check 'memoria en reposo' $true (($mem | ForEach-Object { $_.Line }) -join ' | ')
} catch {
  Check 'ejecución del script' $false $_.Exception.Message
} finally {
  if (-not $Keep) {
    Step 'Limpieza'
    & docker @C --profile tools down -v --remove-orphans 2>&1 | Out-Null
    Remove-Item $lt -Recurse -Force -ErrorAction SilentlyContinue
  }
  Write-Host "`n== Resumen"
  $results | Format-Table -AutoSize -Wrap | Out-String -Width 200 | Write-Host
  $fail = @($results | Where-Object Resultado -eq 'FALLA').Count
  Write-Host $(if ($fail) { "$fail prueba(s) con FALLA" } else { 'TODAS LAS PRUEBAS OK' })
}
