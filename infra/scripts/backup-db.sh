#!/usr/bin/env bash
# Respaldo lógico de la base de un ambiente (pg_dump formato custom) en disco local y copia en el bucket privado.
# Complementa (no reemplaza) los snapshots automáticos de la base administrada de Lightsail.
# Uso: sudo bash infra/scripts/backup-db.sh prod|qa      (cron diario: infra/scripts/install-cron.sh)
set -euo pipefail

ENV_NAME="${1:?Uso: backup-db.sh prod|qa}"
[[ "$ENV_NAME" == "prod" || "$ENV_NAME" == "qa" ]] || { echo "Ambiente inválido: $ENV_NAME"; exit 1; }
BASE=/opt/slep-digital
APP_ENV="$BASE/env/$ENV_NAME.env"
MIG_ENV="$BASE/env/$ENV_NAME.migrate.env"
DEST="$BASE/backups/$ENV_NAME"
LOCAL_RETENTION_DAYS="${LOCAL_RETENTION_DAYS:-14}"
PG_IMAGE=postgres:18-alpine          # pg_dump debe ser igual o más nuevo que el servidor (Lightsail 18.x)
AWS_IMAGE=amazon/aws-cli:latest
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DB="$(grep -E '^PGDATABASE=' "$MIG_ENV" | cut -d= -f2-)"
FILE="$DB-$STAMP.dump"

val() { grep -E "^$1=" "$2" | cut -d= -f2- || true; }
S3_BUCKET="$(val S3_BUCKET "$APP_ENV")"
S3_REGION="$(val S3_REGION "$APP_ENV")"; S3_REGION="${S3_REGION:-us-east-1}"
PREFIX="$(val STORAGE_PREFIX "$APP_ENV")"

install -d -m 0700 "$DEST"
echo "[$ENV_NAME] Respaldando $DB en $DEST/$FILE"
docker run --rm --env-file "$MIG_ENV" \
  -v "$BASE/certs/rds-global-bundle.pem:/certs/rds-global-bundle.pem:ro" -v "$DEST:/out" \
  "$PG_IMAGE" sh -c "pg_dump -Fc --no-owner --no-privileges -f /out/$FILE.partial && mv /out/$FILE.partial /out/$FILE"
chmod 600 "$DEST/$FILE"
(cd "$DEST" && sha256sum "$FILE" > "$FILE.sha256")
# El respaldo debe poder leerse (lista de contenido) antes de darlo por bueno.
docker run --rm -v "$DEST:/out:ro" "$PG_IMAGE" pg_restore -l "/out/$FILE" > /dev/null
echo "[$ENV_NAME] Respaldo local OK ($(du -h "$DEST/$FILE" | cut -f1))"

if [[ -n "$S3_BUCKET" && "${SKIP_UPLOAD:-0}" != "1" ]]; then
  KEY="${PREFIX}backups/db/$(date -u +%Y/%m)/$FILE"
  CREDS=()
  if grep -qE '^S3_ACCESS_KEY_ID=.+' "$APP_ENV"; then
    CREDS=(-e "AWS_ACCESS_KEY_ID=$(val S3_ACCESS_KEY_ID "$APP_ENV")" -e "AWS_SECRET_ACCESS_KEY=$(val S3_SECRET_ACCESS_KEY "$APP_ENV")")
  fi
  for f in "$FILE" "$FILE.sha256"; do
    docker run --rm "${CREDS[@]}" -e "AWS_DEFAULT_REGION=$S3_REGION" -v "$DEST:/out:ro" "$AWS_IMAGE" \
      s3 cp "/out/$f" "s3://$S3_BUCKET/${KEY%"$FILE"}$f" --only-show-errors
  done
  echo "[$ENV_NAME] Copia en el bucket: s3://$S3_BUCKET/$KEY"
fi

find "$DEST" -maxdepth 1 -name "$DB-*.dump*" -mtime +"$LOCAL_RETENTION_DAYS" -delete
echo "$(date -Is) $FILE" >> "$DEST/backup.log"
