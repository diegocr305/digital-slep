$root = Resolve-Path (Join-Path $PSScriptRoot '..\..\..\.tools')
& "$root\pgsql\bin\pg_ctl.exe" -D "$root\pgdata" stop