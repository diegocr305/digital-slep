#!/usr/bin/env bash
# Crea la base y los roles de UN ambiente en slepv-pg-prod y genera sus archivos de entorno, sin mostrar contraseñas.
#   sudo bash infra/scripts/setup-database.sh prod <endpoint-privado>
#   sudo bash infra/scripts/setup-database.sh qa   <endpoint-privado>
# Pide la contraseña de dbmasteruser (no se guarda). Genera las contraseñas de los roles y SESSION_SECRET y las escribe
# solo en /opt/slep-digital/env/<amb>.env y <amb>.migrate.env (600). Deja en CAMBIAR las credenciales de ClaveÚnica y
# Google, que se completan a mano. No sobrescribe archivos existentes ni toca otras bases.
set -euo pipefail
BASE="${SLEP_BASE:-/opt/slep-digital}"
APP="$BASE/app"
AMB="${1:-}"; EP="${2:-}"
case "$AMB" in
  prod) DB=slep_digital;    OWNER=slep_owner;    ROLE=slep_app ;;
  qa)   DB=slep_digital_qa; OWNER=slep_qa_owner; ROLE=slep_qa_app ;;
  *) echo "Uso: $0 <prod|qa> <endpoint-privado-de-la-base>"; exit 1 ;;
esac
[[ -n "$EP" ]] || { echo "Falta el endpoint de la base."; exit 1; }
[[ $EUID -eq 0 ]] || { echo "Ejecutar como root (sudo)."; exit 1; }
ENVF="$BASE/env/$AMB.env"; MIGF="$BASE/env/$AMB.migrate.env"
for f in "$ENVF" "$MIGF"; do [[ ! -e "$f" ]] || { echo "Ya existe $f; no se sobrescribe."; exit 1; }; done
install -d -m 0700 "$BASE/env"

# Contraseñas en hexadecimal: no requieren escape en URLs ni en sed.
OWNER_PW=$(openssl rand -hex 24); APP_PW=$(openssl rand -hex 24); SECRET=$(openssl rand -hex 48)

# 1) Archivos de entorno en temporales (600). Solo pasan a su lugar si la base se crea bien.
umask 077
TMPE=$(mktemp "$BASE/env/.$AMB.env.XXXXXX"); TMPM=$(mktemp "$BASE/env/.$AMB.migrate.env.XXXXXX")
trap 'rm -f "$TMPE" "$TMPM"' EXIT
sed -E -e "s|ENDPOINT_PRIVADO|$EP|g" \
       -e "s|^(DATABASE_URL=postgresql://[^:]+:)CAMBIAR@|\1$APP_PW@|" \
       -e "s|^SESSION_SECRET=CAMBIAR$|SESSION_SECRET=$SECRET|" \
       "$APP/infra/env/$AMB.env.example" > "$TMPE"
sed -E -e "s|ENDPOINT_PRIVADO|$EP|g" \
       -e "s|^(MIGRATION_DATABASE_URL=postgresql://[^:]+:)CAMBIAR@|\1$OWNER_PW@|" \
       -e "s|^PGPASSWORD=CAMBIAR$|PGPASSWORD=$OWNER_PW|" \
       "$APP/infra/env/$AMB.migrate.env.example" > "$TMPM"

# 2) Base y roles con el usuario maestro (una sola vez).
read -rs -p "Contraseña de dbmasteruser: " MASTER_PW; echo
PGENV=(-e PGHOST="$EP" -e PGPORT=5432 -e PGUSER=dbmasteruser -e PGDATABASE=postgres -e PGPASSWORD="$MASTER_PW"
       -e PGSSLMODE="${DB_SSLMODE:-verify-full}" -e PGSSLROOTCERT=/certs/rds-global-bundle.pem)
SQLARGS=(-v ON_ERROR_STOP=1 -q -v db="$DB" -v owner="$OWNER" -v app="$ROLE" -v owner_pw="'$OWNER_PW'" -v app_pw="'$APP_PW'"
         -f /sql/01-crear-base-y-roles.sql)
if [[ "${USE_LOCAL_PSQL:-0}" == 1 ]]; then   # solo para pruebas del script
  env PGHOST="$EP" PGPORT=5432 PGUSER=dbmasteruser PGDATABASE=postgres PGPASSWORD="$MASTER_PW" PGSSLMODE="${DB_SSLMODE:-verify-full}" \
    psql "${SQLARGS[@]/\/sql\//$APP/infra/sql/}"
else
  docker run --rm "${PGENV[@]}" -v "$BASE/certs/rds-global-bundle.pem:/certs/rds-global-bundle.pem:ro" \
    -v "$APP/infra/sql:/sql:ro" postgres:18-alpine psql "${SQLARGS[@]}"
fi
unset MASTER_PW

# 3) Archivos definitivos.
mv "$TMPE" "$ENVF"; mv "$TMPM" "$MIGF"; chmod 600 "$ENVF" "$MIGF"; trap - EXIT
echo "OK  base $DB con roles $OWNER (migraciones) y $ROLE (aplicación)"
echo "OK  $ENVF y $MIGF creados (600)"
echo "Pendiente de completar en $ENVF:"
grep -n 'CAMBIAR' "$ENVF" | sed 's/=.*$/=CAMBIAR/' | sed 's/^/  línea /'
