# Levanta la aplicación en https://digital-test.slepvalparaiso.gob.cl (o QA) en este PC
# para probar ClaveÚnica con las Redirect URI registradas. Solo desarrollo/pruebas.
# Requisitos (una vez, ver docs/claveunica-certificacion.md): entrada en el archivo hosts y CA de mkcert instalada.
param([ValidateSet('sandbox', 'qa')][string]$Ambiente = 'sandbox')

$root  = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$tools = Resolve-Path (Join-Path $root '..\.tools')
$host_ = if ($Ambiente -eq 'qa') { 'digital-qa.slepvalparaiso.gob.cl' } else { 'digital-test.slepvalparaiso.gob.cl' }

$resolved = try { [Net.Dns]::GetHostAddresses($host_) | Select-Object -First 1 } catch { $null }
if ("$resolved" -ne '127.0.0.1') {
  Write-Error "$host_ no apunta a 127.0.0.1. Agrega '127.0.0.1 $host_' al archivo hosts (como administrador)."; exit 1
}
$envFile = Join-Path $root 'apps\api\.env'
$cfg = Get-Content $envFile -Raw
if ($cfg -notmatch '(?m)^IDENTITY_PROVIDER=claveunica' -or $cfg -match '(?m)^CLAVEUNICA_CLIENT_ID=\s*$' -or $cfg -match '(?m)^CLAVEUNICA_CLIENT_SECRET=\s*$') {
  Write-Error "Completa CLAVEUNICA_CLIENT_ID y CLAVEUNICA_CLIENT_SECRET en $envFile e IDENTITY_PROVIDER=claveunica."; exit 1
}
if ($cfg -notmatch [regex]::Escape("https://$host_/auth/claveunica/callback")) {
  Write-Error "CLAVEUNICA_REDIRECT_URI en .env no corresponde a https://$host_/auth/claveunica/callback"; exit 1
}

& (Join-Path $PSScriptRoot 'db-start.ps1') 2>$null | Out-Null

Write-Host "API:  se abre en otra ventana titulada 'SLEP Digital - API'. No la cierres mientras pruebas."
Start-Process powershell -ArgumentList '-NoExit', '-Command', "`$Host.UI.RawUI.WindowTitle='SLEP Digital - API ($Ambiente) - no cerrar'; cd '$root'; npm run build -w @slep/shared; npm run start:dev -w @slep/api" | Out-Null

$env:DEV_HTTPS_HOST = $host_
$env:DEV_HTTPS_CERT = Join-Path $tools 'certs\digital-test.pem'
$env:DEV_HTTPS_KEY  = Join-Path $tools 'certs\digital-test-key.pem'
Write-Host "Web:  https://$host_/login"
Set-Location $root
npm run dev -w @slep/web
