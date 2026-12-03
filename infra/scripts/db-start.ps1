# Inicia PostgreSQL local de DESARROLLO (binarios portables en ../.tools, puerto 5433).
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..\..\.tools')
& "$root\pgsql\bin\pg_ctl.exe" -D "$root\pgdata" -o "-p 5433" -l "$root\pg.log" start