<#
.SYNOPSIS
  Publica los cambios de SLEP Digital: commit con la identidad de Diego Cabrera, push a GitHub y, si se pide, pull y despliegue en el servidor.

.EXAMPLE
  .\infra\scripts\publicar.ps1                              # commit + push (mensaje automatico)
  .\infra\scripts\publicar.ps1 -Mensaje "Marcaje: demo"     # con mensaje propio
  .\infra\scripts\publicar.ps1 -Desplegar                   # commit + push + pull y deploy en QA
  .\infra\scripts\publicar.ps1 -Desplegar -Ambiente prod    # lo mismo en PRODUCCION (pide escribir PRODUCCION)
  .\infra\scripts\publicar.ps1 -SoloDesplegar               # sin commit ni push: solo pull y deploy en el servidor
  .\infra\scripts\publicar.ps1 -Verificar                   # antes de publicar, revisa los tipos de la API y de la web
  .\infra\scripts\publicar.ps1 -SoloRevisar                 # solo busca secretos y archivos prohibidos; no guarda ni sube nada

.NOTES
  - El servidor se configura una vez en infra\scripts\publicar.config.json (copia publicar.config.ejemplo.json). Ese archivo NO va a Git.
  - Nunca sube archivos con secretos: se detiene si hay .env, llaves (.pem, .key), carpeta sources o textos que parecen claves.
  - Primero QA, despues produccion. Produccion exige confirmacion escrita.
#>
[CmdletBinding()]
param(
  [string]$Mensaje,
  [switch]$Desplegar,
  [switch]$SoloDesplegar,
  [ValidateSet('qa', 'prod')][string]$Ambiente = 'qa',
  [switch]$Verificar,
  [switch]$SoloRevisar
)
$ErrorActionPreference = 'Stop'
$AutorNombre = 'Diego Cabrera'
$AutorCorreo = 'diego.cabrera@slepvalparaiso.cl'
$Rama = 'main'
$Raiz = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $Raiz
function Paso($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Falla($t) { Write-Host "ERROR: $t" -ForegroundColor Red; exit 1 }
function EjecutaGit { & git @args; if ($LASTEXITCODE -ne 0) { Falla "git $($args -join ' ') fallo" } }

if (-not $SoloDesplegar) {
  if (-not (Test-Path (Join-Path $Raiz '.git'))) { Falla "No es la raiz del repositorio: $Raiz" }
  $actual = (& git branch --show-current).Trim()
  if ($actual -ne $Rama) { Falla "Estas en la rama '$actual'. Este script publica solo desde '$Rama'." }

  if ($Verificar) {
    Paso 'Verificando tipos (API y web)'
    Push-Location (Join-Path $Raiz 'apps\api'); & npx tsc --noEmit -p .; $a = $LASTEXITCODE; Pop-Location
    Push-Location (Join-Path $Raiz 'apps\web'); & npx tsc --noEmit; $w = $LASTEXITCODE; Pop-Location
    if ($a -ne 0 -or $w -ne 0) { Falla 'La verificacion de tipos fallo: no se publica.' }
  }

  Paso 'Revisando que no haya secretos ni datos que no deben subir'
  $cambios = & git status --porcelain -uall
  $prohibidos = @(
    '(^|/)\.env($|\.)(?!example|test\.example)', '\.(pem|key|pfx|p12|ppk)$', '(^|/)id_(rsa|ed25519)', '(^|/)sources/', '(^|/)publicar\.config\.json$', '\.(sql|dump|bak)$'
  )
  foreach ($linea in $cambios) {
    $ruta = $linea.Substring(3).Trim('"')
    foreach ($p in $prohibidos) { if ($ruta -match $p -and $ruta -notmatch 'migrations/') { Falla "El archivo '$ruta' no debe subir a Git. Sacalo o agregalo a .gitignore." } }
  }
  $patrones = 'AKIA[0-9A-Z]{16}', '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----', '(?i)(secret|password|passwd|token)\s*[:=]\s*[''"][A-Za-z0-9/+_\-]{20,}[''"]'
  & git -c core.safecrlf=false add -A
  # Se revisa el contenido de lo que cambia, salvo los archivos de prueba (llevan valores de relleno).
  $archivo = ''
  foreach ($l in (& git diff --cached -U0)) {
    if ($l -match '^\+\+\+ b/(.*)$') { $archivo = $Matches[1]; continue }
    if ($l -notmatch '^\+' -or $archivo -match '(^|/)test/|\.(test|spec|e2e)\.') { continue }
    foreach ($p in $patrones) { if ($l -match $p) { & git reset -q; Falla "'$archivo' parece contener una clave o contrasena (patron: $p). Revisalo y vuelve a intentar." } }
  }  & git reset -q
  Write-Host ('Revision sin hallazgos: ' + @($cambios).Count + ' archivo(s) con cambios.') -ForegroundColor Green
  if ($SoloRevisar) { exit 0 }

  Paso 'Commit'
  EjecutaGit -c core.safecrlf=false add -A
  $staged = @(& git diff --cached --name-only)
  if ($staged.Count -gt 0) {
    if (-not $Mensaje) { $Mensaje = "Actualizacion $(Get-Date -Format 'yyyy-MM-dd HH:mm')" }
    Write-Host "Archivos: $($staged.Count). Mensaje: $Mensaje"
    EjecutaGit -c "user.name=$AutorNombre" -c "user.email=$AutorCorreo" commit -q -m $Mensaje
  } else { Write-Host 'No hay cambios nuevos para guardar.' }

  Paso 'Push a GitHub'
  & git fetch -q origin $Rama
  $atras = [int](& git rev-list --count "HEAD..origin/$Rama")
  if ($atras -gt 0) { Falla "GitHub tiene $atras commit(s) que no tienes aqui. Haz 'git pull --rebase origin $Rama', revisa y vuelve a ejecutar." }
  $adelante = [int](& git rev-list --count "origin/$Rama..HEAD")
  if ($adelante -eq 0) { Write-Host 'GitHub ya esta al dia.' } else { EjecutaGit push origin $Rama; Write-Host "Subidos $adelante commit(s)." -ForegroundColor Green }
}

if ($Desplegar -or $SoloDesplegar) {
  $cfgRuta = Join-Path $PSScriptRoot 'publicar.config.json'
  if (-not (Test-Path $cfgRuta)) { Falla "Falta $cfgRuta. Copia publicar.config.ejemplo.json, completa el servidor y la llave." }
  $cfg = Get-Content $cfgRuta -Raw | ConvertFrom-Json
  if (-not $cfg.ssh) { Falla "En publicar.config.json falta 'ssh' (por ejemplo ubuntu@IP-DEL-SERVIDOR)." }
  if ($Ambiente -eq 'prod') {
    Write-Host "`nVas a desplegar en PRODUCCION (digital.slepvalparaiso.gob.cl)." -ForegroundColor Yellow
    if ((Read-Host 'Escribe PRODUCCION para continuar') -cne 'PRODUCCION') { Falla 'Cancelado.' }
  }
  Paso "Servidor: pull y despliegue en $Ambiente"
  $sshArgs = @('-o', 'ServerAliveInterval=30')
  if ($cfg.llave) { $sshArgs += @('-i', $cfg.llave) }
  $remoto = "sudo git -C /opt/slep-digital/app pull --ff-only && sudo bash /opt/slep-digital/app/infra/scripts/deploy.sh $Ambiente"
  & ssh @sshArgs $cfg.ssh $remoto
  if ($LASTEXITCODE -ne 0) { Falla "El despliegue en $Ambiente termino con error (codigo $LASTEXITCODE). Revisa la salida." }
  Write-Host "`nDesplegado en $Ambiente." -ForegroundColor Green
}
