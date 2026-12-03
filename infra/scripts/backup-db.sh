#!/usr/bin/env bash
# Respaldo lógico de slep_digital (pg_dump formato custom) en disco local y copia en el bucket privado.
# Complementa (no reemplaza) los snapshots automáticos de la base administrada de Lightsail.
# Uso: sudo bash infra/scripts/backup-db.sh      (cron diario: infra/scripts/install-cron.sh)
set -euo pipefail

BASE=/opt/slep-digital
DEST="$BASE/backups"
LOCAL_RETENTION_DAYS="${LOCAL_RETENTION_DAYS:-14}"
PG_IMAGE=postgres:18-alpine          # pg_dump debe ser igual o más nuevo que el servidor (Lightsail 18.x)
AWS_IMAGE=amazon/aws-cli:latest
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="slep_digital-$STAMP.dump"

# Bucket y credenciales opcionales del mismo .env.production (S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID...).
S3_BUCKET="$(grep -E '^S3_BUCKET=' "$BASE/.env.production" | cut -d= -f2- || true)"
S3_REGION="$(grep -E '^S3_REGION=' "$BASE/.env.production" | cut -d= -f2- || echo us-east-1)"

install -d -m 0700 "$DEST"
echo "Respaldando en $DEST/$FILE"
docker run --rm --env-file "$BASE/.env.migrate" \
  -v "$BASE/certs/rds-global-bundle.pem:/certs/rds-global-bundle.pem:ro" -v "$DEST:/out" \
  "$PG_IMAGE" sh -c "pg_dump -Fc --no-owner --no-privileges -f /out/$FILE.partial && mv /out/$FILE.partial /out/$FILE"
chmod 600 "$DEST/$FILE"
(cd "$DEST" && sha256sum "$FILE" > "$FILE.sha256")
# El respaldo debe poder leerse (lista de contenido) antes de darlo por bueno.
docker run --rm -v "$DEST:/out:ro" "$PG_IMAGE" pg_restore -l "/out/$FILE" > /dev/null
echo "Respaldo local OK ($(du -h "$DEST/$FILE" | cut -f1))"

if [[ -n "$S3_BUCKET" && "${SKIP_UPLOAD:-0}" != "1" ]]; then
  KEY="backups/db/$(date -u +%Y/%m)/$FILE"
  CREDS=()
  if grep -qE '^S3_ACCESS_KEY_ID=.+' "$BASE/.env.production"; then
    CREDS=(-e "AWS_ACCESS_KEY_ID=$(grep -E '^S3_ACCESS_KEY_ID=' "$BASE/.env.production" | cut -d= -f2-)"
           -e "AWS_SECRET_ACCESS_KEY=$(grep -E '^S3_SECRET_ACCESS_KEY=' "$BASE/.env.production" | cut -d= -f2-)")
  fi
  docker run --rm "${CREDS[@]}" -e "AWS_DEFAULT_REGION=$S3_REGION" -v "$DEST:/out:ro" "$AWS_IMAGE" \
    s3 cp "/out/$FILE" "s3://$S3_BUCKET/$KEY" --only-show-errors
  docker run --rm "${CREDS[@]}" -e "AWS_DEFAULT_REGION=$S3_REGION" -v "$DEST:/out:ro" "$AWS_IMAGE" \
    s3 cp "/out/$FILE.sha256" "s3://$S3_BUCKET/$KEY.sha256" --only-show-errors
  echo "Copia en el bucket: s3://$S3_BUCKET/$KEY"
fi

find "$DEST" -maxdepth 1 -name 'slep_digital-*.dump*' -mtime +"$LOCAL_RETENTION_DAYS" -delete
echo "$(date -Is) $FILE" >> "$DEST/backup.log"
