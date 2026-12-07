# Prueba LOCAL de extremo a extremo del stack del servidor (producción + QA) con Docker Desktop (Windows).
# Usa las mismas imágenes, scripts SQL, migraciones, preflight y Nginx que el servidor; PostgreSQL 18 y un simulador S3
# reemplazan a la base administrada y al bucket. Todo queda en el proyecto Compose "slep-localtest" y se elimina al final.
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
  $script:results += [pscustomobject]@{ Prueba = $name; Resultado = $(if ($ok) { 'OK' } else { 'FALLA' }); Detalle = "$detail" }
  Write-Host ("{0,-6} {1} {2}" -f $(if ($ok) { 'OK' } else { 'FALLA' }), $name, $detail)
}
$results = @()
$utf = New-Object Text.UTF8Encoding($false)
function W($path, $text) { [IO.File]::WriteAllText($path, $text.Replace("`r`n", "`n"), $utf) }

# ---- Estructura igual a /opt/slep-digital: env/, certs/nginx/, certs/rds-global-bundle.pem, certs/rds-ca.pem ----
Remove-Item $lt -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$lt\env", "$lt\certs\nginx", "$lt\certbot\.well-known\acme-challenge" | Out-Null
W "$lt\certbot\.well-known\acme-challenge\desafio-local" "token-local"
$env:SLEP_BASE = $lt -replace '\\', '/'
$env:LT_SUPER_PW = Pw
& "$tools\mkcert.exe" -cert-file "$lt\certs\nginx\gobcl.pem" -key-file "$lt\certs\nginx\gobcl.key" digital.slepvalparaiso.gob.cl www.digital.slepvalparaiso.gob.cl digital-qa.slepvalparaiso.gob.cl 2>$null | Out-Null
W "$lt\certs\rds-global-bundle.pem" ''
W "$lt\certs\rds-ca.pem" ''

$masterPw = Pw
$pw = @{ prod_owner = (Pw); prod_app = (Pw); qa_owner = (Pw); qa_app = (Pw) }
$cfg = @{
  prod = @{ host = 'digital.slepvalparaiso.gob.cl'; db = 'slep_digital'; owner = 'slep_owner'; app = 'slep_app'; deploy = 'production'; cu = 'production'; prefix = '' }
  qa   = @{ host = 'digital-qa.slepvalparaiso.gob.cl'; db = 'slep_digital_qa'; owner = 'slep_qa_owner'; app = 'slep_qa_app'; deploy = 'qa'; cu = 'qa'; prefix = 'qa/' }
}
foreach ($e in 'prod', 'qa') {
  $c = $cfg[$e]
  W "$lt\env\$e.env" @"
NODE_ENV=production
DEPLOYMENT_ENV=$($c.deploy)
APP_BASE_URL=https://$($c.host)
DATABASE_URL=postgresql://$($c.app):$($pw["${e}_app"])@db:5432/$($c.db)?schema=public&connection_limit=5
SESSION_SECRET=$(Pw)$(Pw)$(Pw)
IDENTITY_PROVIDER=session
LOGIN_METHODS=claveunica,google
CLAVEUNICA_ENV=$($c.cu)
CLAVEUNICA_CLIENT_ID=prueba-local-$e
CLAVEUNICA_CLIENT_SECRET=prueba-local
CLAVEUNICA_REDIRECT_URI=https://$($c.host)/auth/claveunica/callback
CLAVEUNICA_LOGOUT_REDIRECT_URI=https://$($c.host)/login
GOOGLE_CLIENT_ID=prueba-local.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=prueba-local
GOOGLE_REDIRECT_URI=https://$($c.host)/auth/google/callback
GOOGLE_ALLOWED_DOMAINS=slepvalparaiso.cl
SIGNATURE_PROVIDER=disabled
STORAGE_PROVIDER=s3
S3_BUCKET=slep-localtest
S3_REGION=us-east-1
STORAGE_PREFIX=$($c.prefix)
S3_ENDPOINT=http://s3:9090
S3_FORCE_PATH_STYLE=true
S3_ACCESS_KEY_ID=localtest
S3_SECRET_ACCESS_KEY=no-se-valida-en-s3mock

"@
  W "$lt\env\$e.migrate.env" @"
MIGRATION_DATABASE_URL=postgresql://$($c.owner):$($pw["${e}_owner"])@db:5432/$($c.db)?schema=public
PGHOST=db
PGPORT=5432
PGDATABASE=$($c.db)
PGUSER=$($c.owner)
PGPASSWORD=$($pw["${e}_owner"])
SLEP_APP_ROLE=$($c.app)

"@
}
$env:RELEASE = 'localtest'
$Compose = @('compose', '-p', 'slep-localtest', '-f', "$root\infra\compose\docker-compose.yml", '-f', "$root\infra\compose\docker-compose.localtest.yml")
$net = 'slep-localtest_internal'
function PsqlAs($envFile, [string[]]$a) { & docker run --rm --network $net --env-file $envFile -v "$root\infra\sql:/sql:ro" postgres:18-alpine psql @a 2>&1 }

try {
  Step 'Limpieza previa (restos de ejecuciones anteriores)'
  & docker @Compose --profile tools down -v --remove-orphans 2>&1 | Out-Null
  Step 'Build de imágenes (api, web, migrate)'
  & docker @Compose --profile tools build api-prod web migrate-prod 2>&1 | Select-String -Pattern 'ERROR|error TS' | ForEach-Object { Write-Host $_ }
  Check 'build de imágenes' ($LASTEXITCODE -eq 0)

  Step 'Base de datos (PostgreSQL 18) y almacenamiento (simulador S3)'
  $o = & docker @Compose up -d --wait db s3 2>&1
  Check 'PostgreSQL 18 y simulador S3 arriba' ($LASTEXITCODE -eq 0) (($o | Select-String -Pattern 'rror') -join ' ')
  Start-Sleep 5
  & docker @Compose exec -T db psql -U postgres -v ON_ERROR_STOP=1 -qc "CREATE ROLE dbmasteruser LOGIN PASSWORD '$masterPw' CREATEROLE CREATEDB;" 2>&1 | Out-Null

  foreach ($e in 'prod', 'qa') {
    $c = $cfg[$e]
    Step "[$e] Base $($c.db): roles (maestro NO superusuario), migraciones, privilegios, preflight"
    $o = & docker run --rm --network $net -e PGPASSWORD=$masterPw -v "$root\infra\sql:/sql:ro" postgres:18-alpine `
      psql -h db -U dbmasteruser -d postgres -v ON_ERROR_STOP=1 -v db=$($c.db) -v owner=$($c.owner) -v app=$($c.app) -v "owner_pw='$($pw["${e}_owner"])'" -v "app_pw='$($pw["${e}_app"])'" -q -f /sql/01-crear-base-y-roles.sql 2>&1
    Check "[$e] 01-crear-base-y-roles.sql" ($LASTEXITCODE -eq 0) "$o"
    $o = & docker @Compose --profile tools run --rm "migrate-$e" 2>&1
    Check "[$e] prisma migrate deploy" ($LASTEXITCODE -eq 0 -and "$o" -match 'successfully applied') $(if ($LASTEXITCODE -eq 0) { ($o | Select-String 'migrations found') -join ' ' } else { ($o | Select-Object -Last 8) -join ' ' })
    $o = PsqlAs "$lt\env\$e.migrate.env" @('-v', 'ON_ERROR_STOP=1', '-v', "app=$($c.app)", '-q', '-f', '/sql/02-post-migracion.sql')
    Check "[$e] 02-post-migracion.sql" ($LASTEXITCODE -eq 0) "$o"
    $o = & docker @Compose run --rm --no-deps "api-$e" node dist/scripts/preflight.js 2>&1
    $o | ForEach-Object { Write-Host "  $_" }
    Check "[$e] preflight (configuración, base, privilegios, almacenamiento)" ($LASTEXITCODE -eq 0) (($o | Select-String 'ambiente=') -join '')
  }

  Step 'Primer administrador solo en producción (create-admin.js)'
  $o = & docker @Compose run --rm --no-deps api-prod node dist/scripts/create-admin.js 12.345.678-5 "Administrador Prueba Local" 2>&1
  Check 'create-admin (prod)' ($LASTEXITCODE -eq 0) ($o | Select-String 'habilitado')
  $users = @{}
  # La consulta va por stdin: Windows PowerShell 5.1 elimina las comillas dobles de los argumentos a programas nativos
  # ("User" llegaría como User = current_user, que siempre cuenta 1).
  foreach ($e in 'prod', 'qa') { $users[$e] = "$('select count(*) from "User";' | & docker run --rm -i --network $net --env-file "$lt\env\$e.migrate.env" postgres:18-alpine psql -At 2>&1)".Trim() }
  Check 'bases aisladas: el admin existe en prod y no en QA' ($users.prod -eq '1' -and $users.qa -eq '0') "prod=$($users.prod) qa=$($users.qa)"
  $cross = PsqlAs "$lt\env\qa.migrate.env" @('-h', 'db', '-d', 'slep_digital', '-Atc', 'select 1')
  Check 'el dueño de QA no puede conectarse a la base de producción' ("$cross" -match 'permission denied|not permitted|FATAL') ("$cross".Substring(0, [Math]::Min(90, "$cross".Length)))

  Step 'Pantallas de cada ambiente (copia de la SPA, como deploy.sh)'
  $spaOk = $true
  foreach ($e in 'prod', 'qa') {
    Remove-Item -Recurse -Force "$lt\www\$e" -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force "$lt\www" | Out-Null
    $cid = (& docker create "slep-digital-web:$($env:RELEASE)").Trim()
    & docker cp "${cid}:/usr/share/nginx/html" "$lt\www\$e" 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path "$lt\www\$e\index.html")) { $spaOk = $false }
    & docker rm $cid 2>&1 | Out-Null
  }
  Check 'pantallas copiadas a www/prod y www/qa' $spaOk

  Step 'Arranque de api-prod, api-qa y web'
  & docker @Compose up -d --no-build --wait api-prod api-qa web 2>&1 | Out-Null
  Check 'servicios saludables (healthcheck)' ($LASTEXITCODE -eq 0) ((& docker @Compose ps --format '{{.Service}}={{.Status}}') -join ', ')

  Step 'Pruebas HTTP a través de Nginx (puertos 8080/8443)'
  function HttpCheck($hostName, $path, $port = 8443, $scheme = 'https') {
    $out = & curl.exe -s -k -D - --max-time 8 --resolve "${hostName}:${port}:127.0.0.1" "${scheme}://${hostName}:${port}${path}" 2>&1
    [pscustomobject]@{ Status = "$($out | Select-Object -First 1)".Trim(); Location = "$(($out | Where-Object { $_ -match '^location:' }))".Trim(); Raw = $out; Body = ($out | Select-Object -Last 1) }
  }
  $P = 'digital.slepvalparaiso.gob.cl'; $Q = 'digital-qa.slepvalparaiso.gob.cl'
  foreach ($h in $P, $Q) {
    $r = HttpCheck $h '/api/v1/health'; Check "$h /api/v1/health" ($r.Status -match ' 200') $r.Status
    $r = HttpCheck $h '/login'; Check "$h /login (SPA)" ($r.Status -match ' 200') $r.Status
  }
  $rp = HttpCheck $P '/auth/config'; $rq = HttpCheck $Q '/auth/config'
  Check 'prod enruta a api-prod (ambiente production, ClaveÚnica producción)' ($rp.Body -match '"deploymentEnv":"production"' -and $rp.Body -match '"claveunicaEnv":"production"') $rp.Body
  Check 'QA enruta a api-qa (ambiente qa, ClaveÚnica QA, Google)' ($rq.Body -match '"deploymentEnv":"qa"' -and $rq.Body -match '"claveunicaEnv":"qa"' -and $rq.Body -match 'google') $rq.Body
  $r = HttpCheck $Q '/login'; Check 'QA envía X-Robots-Tag noindex' ([bool]($r.Raw -match '^x-robots-tag: noindex'))
  $r = HttpCheck $P '/login'; Check 'producción NO envía X-Robots-Tag' (-not ($r.Raw -match '^x-robots-tag:'))
  Check 'cabecera CSP en producción' ([bool]($r.Raw -match '^content-security-policy:'))
  Check 'la página trae descripción e ícono para buscadores' ([bool](($r.Raw -join "`n") -match 'name="description"' -and ($r.Raw -join "`n") -match 'rel="icon"'))
  $r = HttpCheck $P '/favicon.ico'; Check 'favicon.ico (imagen, con caché)' ($r.Status -match ' 200' -and [bool]($r.Raw -match '^content-type: image/') -and [bool]($r.Raw -match '^cache-control: public')) $r.Status
  $r = HttpCheck $P '/favicon.svg'; Check 'favicon.svg' ($r.Status -match ' 200' -and [bool]($r.Raw -match '^content-type: image/svg\+xml')) $r.Status
  $r = HttpCheck $P '/robots.txt'; Check 'robots.txt real (no la SPA) con el sitemap' ($r.Status -match ' 200' -and [bool]($r.Raw -match '^content-type: text/plain') -and [bool]($r.Raw -match '^Sitemap: https://digital\.slepvalparaiso\.gob\.cl/sitemap\.xml')) $r.Status
  $r = HttpCheck $P '/sitemap.xml'; Check 'sitemap.xml' ($r.Status -match ' 200' -and [bool]($r.Raw -match '^content-type: (text|application)/xml')) $r.Status
  $r = HttpCheck $P '/manifest.webmanifest'; Check 'manifiesto con su tipo' ($r.Status -match ' 200' -and [bool]($r.Raw -match '^content-type: application/manifest\+json')) $r.Status
  foreach ($h in $P, $Q) {
    $r = HttpCheck $h '/auth/claveunica/login'
    Check "$h ClaveÚnica con su propio redirect_uri" ($r.Location -match 'accounts\.claveunica\.gob\.cl/openid/authorize/' -and $r.Location -match [regex]::Escape([uri]::EscapeDataString("https://$h/auth/claveunica/callback"))) ''
  }
  $r = HttpCheck $P '/auth/claveunica/login'; Check 'cookie de sesión Secure detrás de Nginx' ([bool]($r.Raw -match '^set-cookie: slep\.sid=.*Secure'))
  $r = HttpCheck $P '/api/v1/me'; Check '/api/v1/me sin sesión = 401' ($r.Status -match ' 401') $r.Status
  $r = HttpCheck 'www.digital.slepvalparaiso.gob.cl' '/x?y=1'; Check 'www .gob.cl -> 301 canónico' ($r.Location -eq 'Location: https://digital.slepvalparaiso.gob.cl/x?y=1') $r.Location
  $r = HttpCheck 'digital.slepvalparaiso.cl' '/inicio' 8080 'http'; Check '.cl por HTTP -> 301 canónico' ($r.Location -eq 'Location: https://digital.slepvalparaiso.gob.cl/inicio') $r.Location
  $r = HttpCheck $P '/login' 8080 'http'; Check 'HTTP prod -> 301 HTTPS' ($r.Location -eq 'Location: https://digital.slepvalparaiso.gob.cl/login') $r.Location
  $r = HttpCheck $Q '/login' 8080 'http'; Check 'HTTP QA -> 301 HTTPS QA' ($r.Location -eq 'Location: https://digital-qa.slepvalparaiso.gob.cl/login') $r.Location
  foreach ($h in $P, $Q) { $r = HttpCheck $h '/.well-known/acme-challenge/desafio-local' 8080 'http'; Check "$h desafío Let's Encrypt por HTTP (sin redirección)" ($r.Status -match ' 200' -and "$($r.Raw)" -match 'token-local') $r.Status }
  $r = HttpCheck $P '/.env'; Check '/.env bloqueado' ($r.Status -match ' 403') $r.Status
  $r = HttpCheck $P '/verificar/ABCD-EFGH-JKMN-PQRS'; Check 'página pública /verificar (SPA)' ($r.Status -match ' 200') $r.Status
  $r = HttpCheck $P '/api/v1/public/verify/0000-0000-0000-0000'; Check 'verificación pública sin sesión (404 si no existe)' ($r.Status -match ' 404') $r.Status

  Step 'Aislamiento y endurecimiento'
  foreach ($s in 'api-prod', 'api-qa') {
    $ro = & docker inspect (& docker @Compose ps -q $s) --format '{{.HostConfig.ReadonlyRootfs}} {{.Config.User}} {{json .NetworkSettings.Ports}}'
    Check "${s}: solo lectura, usuario node, sin puertos publicados" ("$ro" -match '^true node ' -and "$ro" -notmatch 'HostPort') "$ro"
  }
  $mem = & docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' 2>$null | Select-String 'slep-localtest-(api|web)'
  Check 'memoria en reposo' $true (($mem | ForEach-Object { $_.Line }) -join ' | ')
} catch {
  Check 'ejecución del script' $false $_.Exception.Message
} finally {
  if (-not $Keep) {
    Step 'Limpieza'
    & docker @Compose --profile tools down -v --remove-orphans 2>&1 | Out-Null
    Remove-Item $lt -Recurse -Force -ErrorAction SilentlyContinue
  }
  Write-Host "`n== Resumen"
  $fail = @($results | Where-Object Resultado -eq 'FALLA')
  Write-Host "$(@($results).Count) pruebas, $($fail.Count) con FALLA"
  $fail | ForEach-Object { Write-Host "FALLA: $($_.Prueba) $($_.Detalle)" }
  Write-Host $(if ($fail.Count) { "$($fail.Count) prueba(s) con FALLA" } else { 'TODAS LAS PRUEBAS OK' })
}
