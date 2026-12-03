#!/usr/bin/env bash
# Prueba de restauración: restaura el respaldo más reciente en un PostgreSQL EFÍMERO (contenedor local sin puertos)
# y compara conteos con producción. No escribe en la base de producción.
# Uso: sudo bash infra/scripts/restore-test.sh [archivo.dump]
set -euo pipefail

BASE=/opt/slep-digital
DEST="$BASE/backups"
PG_IMAGE=postgres:18-alpine
DUMP="${1:-$(ls -1t "$DEST"/slep_digital-*.dump 2>/dev/null | head -1)}"
[[ -f "$DUMP" ]] || { echo "No hay respaldos en $DEST"; exit 1; }
(cd "$DEST" && sha256sum -c "$(basename "$DUMP").sha256") || { echo "Hash del respaldo no coincide"; exit 1; }

NAME="slep-restore-test-$$"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo "Restaurando $(basename "$DUMP") en contenedor efímero..."
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=restore-test -e POSTGRES_DB=restore --memory 384m \
  -v "$DUMP:/dump/backup.dump:ro" "$PG_IMAGE" >/dev/null
for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres -d restore >/dev/null 2>&1 && break; sleep 1; done
docker exec "$NAME" pg_restore -U postgres -d restore --no-owner --no-privileges --exit-on-error /dump/backup.dump

COUNT_SQL='select format($$%s|%s|%s|%s|%s$$,
  (select count(*) from "User"), (select count(*) from "Asset"), (select count(*) from "Movement"),
  (select count(*) from "Document"), (select count(*) from "AuditEvent"))'
restored="$(docker exec "$NAME" psql -U postgres -d restore -Atc "$COUNT_SQL")"
prod="$(docker run --rm --env-file "$BASE/.env.migrate" -v "$BASE/certs/rds-global-bundle.pem:/certs/rds-global-bundle.pem:ro" "$PG_IMAGE" psql -Atc "$COUNT_SQL")"

echo "Conteos usuarios|activos|movimientos|documentos|auditoría"
echo "  restaurado: $restored"
echo "  producción: $prod  (puede ser mayor si hubo actividad después del respaldo)"
echo "$(date -Is) restore-test OK $(basename "$DUMP") $restored" >> "$DEST/restore-test.log"
echo "Restauración verificada."
