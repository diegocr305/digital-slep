#!/usr/bin/env bash
# Despliegue de SLEP Digital en la instancia Lightsail:
#   verificación previa -> build -> RESPALDO -> migraciones -> ajustes de privilegios -> arranque -> healthcheck -> (rollback si falla)
# Uso:  sudo bash /opt/slep-digital/app/infra/scripts/deploy.sh
set -euo pipefail

BASE=/opt/slep-digital
APP="$BASE/app"
COMPOSE=(docker compose -f "$APP/infra/compose/docker-compose.yml")
PG_IMAGE=postgres:18-alpine
cd "$APP"

fail() { echo "ERROR: $*" >&2; exit 1; }
need_secret_file() {
  [[ -f "$1" ]] || fail "falta $1 (ver infra/env/*.example)"
  [[ "$(stat -c %a "$1")" == "600" ]] || fail "$1 debe tener permisos 600"
  grep -q 'CAMBIAR' "$1" && fail "$1 contiene valores CAMBIAR sin completar"
  return 0
}

echo "== Verificación previa"
need_secret_file "$BASE/.env.production"
need_secret_file "$BASE/.env.migrate"
for f in gobcl.pem gobcl.key cl.pem cl.key; do [[ -s "$BASE/certs/nginx/$f" ]] || fail "falta el certificado $BASE/certs/nginx/$f"; done
[[ -s "$BASE/certs/rds-global-bundle.pem" ]] || fail "falta $BASE/certs/rds-global-bundle.pem"
avail_kb=$(df --output=avail / | tail -1); (( avail_kb > 3000000 )) || fail "menos de 3 GB libres en disco"
git diff --quiet || fail "hay cambios locales sin confirmar en $APP"

RELEASE="$(git rev-parse --short HEAD)"
PREV="$(cat "$BASE/release.current" 2>/dev/null || true)"
export RELEASE
echo "Versión a desplegar: $RELEASE (actual: ${PREV:-ninguna})"

echo "== Conectividad con la base administrada (TLS verificado)"
docker run --rm --env-file "$BASE/.env.migrate" -v "$BASE/certs/rds-global-bundle.pem:/certs/rds-global-bundle.pem:ro" \
  "$PG_IMAGE" psql -Atqc "select 'ok: ' || current_user || ' @ ' || current_database() || ' / ' || version()" \
  || fail "no hay conexión con la base (revisar endpoint privado, región y credenciales)"

echo "== Build de imágenes"
"${COMPOSE[@]}" --profile tools build api web migrate

echo "== Respaldo previo a migraciones"
if [[ "${SKIP_BACKUP:-0}" == "1" ]]; then
  read -r -p "SKIP_BACKUP=1: ¿desplegar SIN respaldo previo? Escriba SI: " ok; [[ "$ok" == "SI" ]] || exit 1
else
  bash "$APP/infra/scripts/backup-db.sh"
fi

echo "== Migraciones (forward-only)"
"${COMPOSE[@]}" --profile tools run --rm migrate
docker run --rm --env-file "$BASE/.env.migrate" -v "$BASE/certs/rds-global-bundle.pem:/certs/rds-global-bundle.pem:ro" \
  -v "$APP/infra/sql:/sql:ro" "$PG_IMAGE" psql -v ON_ERROR_STOP=1 -q -f /sql/02-post-migracion.sql

echo "== Preflight dentro del contenedor (base con el usuario de la aplicación y escritura/lectura en el bucket)"
"${COMPOSE[@]}" run --rm --no-deps api node dist/scripts/preflight.js \
  || fail "preflight con fallas (si falla el bucket por credenciales, ver docs/deployment.md paso 2.4)"

echo "== Arranque"
"${COMPOSE[@]}" up -d --no-build api web

echo "== Verificación de salud"
ok=0
for _ in $(seq 1 30); do
  if curl -fsSk --resolve digital.slepvalparaiso.gob.cl:443:127.0.0.1 https://digital.slepvalparaiso.gob.cl/api/v1/health >/dev/null \
     && curl -fsSk --resolve digital.slepvalparaiso.gob.cl:443:127.0.0.1 -o /dev/null https://digital.slepvalparaiso.gob.cl/login; then ok=1; break; fi
  sleep 3
done

if [[ $ok -ne 1 ]]; then
  echo "La nueva versión no respondió. Logs recientes:"; "${COMPOSE[@]}" logs --tail 50 api web || true
  if [[ -n "$PREV" ]]; then
    echo "== Rollback a $PREV (las migraciones NO se revierten; son compatibles hacia adelante)"
    RELEASE="$PREV" "${COMPOSE[@]}" up -d --no-build api web
  fi
  fail "despliegue fallido"
fi

echo "$RELEASE" > "$BASE/release.current"
echo "$(date -Is) $RELEASE" >> "$BASE/release.log"
docker image prune -f --filter "until=168h" >/dev/null || true
echo "Despliegue OK: $RELEASE"
"${COMPOSE[@]}" ps
