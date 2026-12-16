#!/usr/bin/env bash
# Despliegue de SLEP Digital (producción y QA en la misma instancia):
#   verificación previa -> build -> por ambiente: RESPALDO, migraciones, privilegios, preflight, pantallas -> arranque -> salud -> (rollback si falla)
# Uso:  sudo bash /opt/slep-digital/app/infra/scripts/deploy.sh qa      (solo QA: producción no se toca)
#       sudo bash /opt/slep-digital/app/infra/scripts/deploy.sh prod    (solo producción)
#       sudo bash /opt/slep-digital/app/infra/scripts/deploy.sh         (ambos ambientes)
#       SKIP_BACKUP=1 ...  solo con confirmación explícita
# Cada ambiente tiene su propia API (api-prod, api-qa) y su propia copia de las pantallas (/opt/slep-digital/www/<ambiente>).
# El contenedor web (nginx) es uno solo: se recrea con la configuración nueva, pero sirve a cada ambiente sus propias pantallas.
set -euo pipefail

BASE=/opt/slep-digital
APP="$BASE/app"
COMPOSE=(docker compose -f "$APP/infra/compose/docker-compose.yml")
PG_IMAGE=postgres:18-alpine
declare -A HOST=([prod]=digital.slepvalparaiso.gob.cl [qa]=digital-qa.slepvalparaiso.gob.cl)
case "${1:-ambos}" in
  qa) ENVS=(qa) ;;
  prod) ENVS=(prod) ;;
  ambos) ENVS=(prod qa) ;;
  *) echo "Uso: deploy.sh [qa|prod|ambos]" >&2; exit 2 ;;
esac
ALL=(prod qa)
cd "$APP"

fail() { echo "ERROR: $*" >&2; exit 1; }
need_secret_file() {
  [[ -f "$1" ]] || fail "falta $1 (ver infra/env/*.example)"
  [[ "$(stat -c %a "$1")" == "600" ]] || fail "$1 debe tener permisos 600"
  grep -q 'CAMBIAR' "$1" && fail "$1 contiene valores CAMBIAR sin completar"
  return 0
}
pg() { # pg <ambiente> <args psql...>
  local e=$1; shift
  docker run --rm --env-file "$BASE/env/$e.migrate.env" -v "$BASE/certs/rds-global-bundle.pem:/certs/rds-global-bundle.pem:ro" \
    -v "$APP/infra/sql:/sql:ro" "$PG_IMAGE" psql "$@"
}
release_of() { cat "$BASE/release.$1" 2>/dev/null || cat "$BASE/release.current" 2>/dev/null || true; }
# Copia las pantallas (SPA) de la imagen web <versión> a $BASE/www/<ambiente>, conservando la anterior en <ambiente>.prev.
publish_spa() {
  local e=$1 tag=$2 tmp
  docker image inspect "slep-digital-web:$tag" >/dev/null 2>&1 || return 1
  tmp="$(docker create "slep-digital-web:$tag")"
  rm -rf "$BASE/www/$e.new"
  docker cp "$tmp:/usr/share/nginx/html" "$BASE/www/$e.new"
  docker rm "$tmp" >/dev/null
  chmod -R a+rX "$BASE/www/$e.new"
  # nginx monta $BASE/www/<ambiente> como volumen: la carpeta no se reemplaza (un «mv» deja a nginx apuntando a la carpeta vieja,
  # o a nada si se borra) sino su CONTENIDO, en el mismo lugar. La versión anterior queda en <ambiente>.prev para el rollback.
  rm -rf "$BASE/www/$e.prev"
  install -d -m 0755 "$BASE/www/$e" "$BASE/www/$e.prev"
  cp -a "$BASE/www/$e/." "$BASE/www/$e.prev/"
  replace_dir_contents "$BASE/www/$e.new" "$BASE/www/$e"
  rm -rf "$BASE/www/$e.new"
}
# Deja <destino> con exactamente el contenido de <origen>, sin cambiar la carpeta <destino> (montada por nginx).
replace_dir_contents() {
  local src=$1 dst=$2
  find "$dst" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
  cp -a "$src/." "$dst/"
}
spa_ready() { [[ -s "$BASE/www/$1/index.html" ]]; }

echo "== Ambientes a desplegar: ${ENVS[*]}"
echo "== Verificación previa"
for e in "${ALL[@]}"; do need_secret_file "$BASE/env/$e.env"; need_secret_file "$BASE/env/$e.migrate.env"; done
for f in gobcl.pem gobcl.key; do [[ -s "$BASE/certs/nginx/$f" ]] || fail "falta el certificado $BASE/certs/nginx/$f (ejecutar infra/scripts/certs-letsencrypt.sh)"; done
install -d -m 0755 "$BASE/certbot" "$BASE/www"
[[ -s "$BASE/certs/rds-global-bundle.pem" ]] || fail "falta $BASE/certs/rds-global-bundle.pem"
# Prisma solo lee el primer certificado de sslcert: se usa un archivo con la CA exacta de la base (ver rds-ca.sh).
if [[ ! -s "$BASE/certs/rds-ca.pem" ]]; then
  db_host="$(grep -E '^PGHOST=' "$BASE/env/prod.migrate.env" | cut -d= -f2-)"
  bash "$APP/infra/scripts/rds-ca.sh" "$db_host" || fail "no se pudo obtener la CA de la base"
fi
for e in "${ALL[@]}"; do
  for f in "$BASE/env/$e.env" "$BASE/env/$e.migrate.env"; do
    if grep -q '/app/certs/rds-global-bundle.pem' "$f"; then
      sed -i 's|/app/certs/rds-global-bundle.pem|/app/certs/rds-ca.pem|g' "$f"
      echo "Actualizado $f: la aplicación usa /app/certs/rds-ca.pem"
    fi
  done
done
avail_kb=$(df --output=avail / | tail -1); (( avail_kb > 3000000 )) || fail "menos de 3 GB libres en disco"
git diff --quiet || fail "hay cambios locales sin confirmar en $APP"

RELEASE="$(git rev-parse --short HEAD)"
export RELEASE
declare -A PREV
for e in "${ALL[@]}"; do PREV[$e]="$(release_of "$e")"; done
echo "Versión a desplegar: $RELEASE (producción: ${PREV[prod]:-ninguna}, QA: ${PREV[qa]:-ninguna})"

# Primera vez con pantallas por ambiente: el ambiente que NO se despliega conserva las pantallas de su versión actual.
for e in "${ALL[@]}"; do
  if [[ ! " ${ENVS[*]} " =~ " $e " ]] && ! spa_ready "$e"; then
    [[ -n "${PREV[$e]}" ]] && publish_spa "$e" "${PREV[$e]}" \
      || fail "no se encontraron las pantallas de la versión actual de $e (${PREV[$e]:-ninguna}). Despliegue ambos ambientes: deploy.sh ambos"
    echo "Pantallas de $e conservadas en la versión ${PREV[$e]}"
  fi
done

echo "== Conectividad con la base administrada (TLS verificado)"
for e in "${ENVS[@]}"; do
  pg "$e" -Atqc "select '$e: ' || current_user || ' @ ' || current_database() || ' / PostgreSQL ' || current_setting('server_version')" \
    || fail "$e: no hay conexión con la base (revisar endpoint privado, región y credenciales)"
done

echo "== Build de imágenes"
"${COMPOSE[@]}" --profile tools build api-prod web migrate-prod

for e in "${ENVS[@]}"; do
  echo "== [$e] Respaldo previo a migraciones"
  if [[ "${SKIP_BACKUP:-0}" == "1" ]]; then
    read -r -p "SKIP_BACKUP=1: ¿desplegar $e SIN respaldo previo? Escriba SI: " ok; [[ "$ok" == "SI" ]] || exit 1
  else
    bash "$APP/infra/scripts/backup-db.sh" "$e"
  fi
  echo "== [$e] Migraciones (forward-only) y privilegios"
  "${COMPOSE[@]}" --profile tools run --rm "migrate-$e"
  app_role="$(grep -E '^SLEP_APP_ROLE=' "$BASE/env/$e.migrate.env" | cut -d= -f2-)"
  [[ -n "$app_role" ]] || fail "$e: falta SLEP_APP_ROLE en $e.migrate.env"
  pg "$e" -v ON_ERROR_STOP=1 -v app="$app_role" -q -f /sql/02-post-migracion.sql
  echo "== [$e] Preflight dentro del contenedor (base con el usuario de la aplicación y bucket)"
  "${COMPOSE[@]}" run --rm --no-deps "api-$e" node dist/scripts/preflight.js \
    || fail "$e: preflight con fallas (si falla el bucket por credenciales, ver docs/deployment.md paso 2)"
  echo "== [$e] Pantallas"
  publish_spa "$e" "$RELEASE" || fail "$e: no se pudieron copiar las pantallas de la imagen web $RELEASE"
done

echo "== Arranque"
# --no-deps: solo se recrean las APIs de los ambientes desplegados; la del otro ambiente sigue con su versión.
for e in "${ENVS[@]}"; do "${COMPOSE[@]}" up -d --no-build --no-deps "api-$e"; done
"${COMPOSE[@]}" up -d --no-build --no-deps web

echo "== Verificación de salud"
healthy() {
  local h=$1
  curl -fsSk --resolve "$h:443:127.0.0.1" "https://$h/api/v1/health" >/dev/null && curl -fsSk --resolve "$h:443:127.0.0.1" -o /dev/null "https://$h/login"
}
ok=0
for _ in $(seq 1 30); do
  all=1
  for e in "${ALL[@]}"; do healthy "${HOST[$e]}" || all=0; done
  if [[ $all -eq 1 ]]; then ok=1; break; fi
  sleep 3
done

if [[ $ok -ne 1 ]]; then
  echo "La nueva versión no respondió. Logs recientes:"; "${COMPOSE[@]}" logs --tail 50 api-prod api-qa web || true
  for e in "${ENVS[@]}"; do
    if [[ -n "${PREV[$e]}" ]]; then
      echo "== [$e] Rollback a ${PREV[$e]} (las migraciones NO se revierten; son compatibles hacia adelante)"
      RELEASE="${PREV[$e]}" "${COMPOSE[@]}" up -d --no-build --no-deps "api-$e"
      if [[ -s "$BASE/www/$e.prev/index.html" ]]; then replace_dir_contents "$BASE/www/$e.prev" "$BASE/www/$e"; fi
    fi
  done
  fail "despliegue fallido"
fi

for e in "${ENVS[@]}"; do echo "$RELEASE" > "$BASE/release.$e"; done
echo "$RELEASE" > "$BASE/release.current"
echo "$(date -Is) $RELEASE ${ENVS[*]}" >> "$BASE/release.log"
docker image prune -f --filter "until=168h" >/dev/null || true
echo "Despliegue OK: $RELEASE en ${ENVS[*]}"
"${COMPOSE[@]}" ps
