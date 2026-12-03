# Humo local: levanta la API compilada contra la BD de desarrollo y consulta endpoints básicos.
$ErrorActionPreference = 'Stop'
$api = Join-Path $PSScriptRoot '..\..\apps\api'
$p = Start-Process node -ArgumentList 'dist/main.js' -WorkingDirectory $api -PassThru -WindowStyle Hidden
try {
  Start-Sleep 6
  $h = @{ 'x-dev-run' = '10000001-6' }
  'health: ' + (Invoke-RestMethod http://localhost:3000/api/v1/health).status
  'me: ' + (Invoke-RestMethod http://localhost:3000/api/v1/me -Headers $h).fullName
  'assets: ' + (Invoke-RestMethod http://localhost:3000/api/v1/assets -Headers $h).total
  try { Invoke-RestMethod http://localhost:3000/api/v1/assets | Out-Null; 'sin identidad: ACCESO PERMITIDO (error)' }
  catch { 'sin identidad: ' + $_.Exception.Response.StatusCode.value__ }
} finally { Stop-Process $p.Id -Force }
