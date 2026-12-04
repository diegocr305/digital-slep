#!/usr/bin/env bash
# Extrae del bundle global de AWS RDS SOLO la CA raíz que firmó el certificado de la base administrada y la guarda en
# /opt/slep-digital/certs/rds-ca.pem.
# Motivo: los motores de Prisma 6 (sslcert=...) cargan únicamente el PRIMER certificado del archivo, y el bundle global
# trae decenas (una CA por región). psql/libpq y node-pg sí leen el bundle completo.
#   sudo bash infra/scripts/rds-ca.sh <endpoint-de-la-base>
# Lo ejecuta deploy.sh automáticamente si falta el archivo. Volver a ejecutarlo si AWS rota la CA de la base.
set -euo pipefail
BASE="${SLEP_BASE:-/opt/slep-digital}"
BUNDLE="$BASE/certs/rds-global-bundle.pem"
OUT="$BASE/certs/rds-ca.pem"
EP="${1:-}"; PORT="${2:-5432}"
[[ -n "$EP" ]] || { echo "Uso: $0 <endpoint-de-la-base> [puerto]"; exit 1; }
[[ -s "$BUNDLE" ]] || { echo "Falta $BUNDLE (server-bootstrap.sh lo descarga)"; exit 1; }
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT

# Cadena que presenta el servidor (PostgreSQL negocia TLS con STARTTLS).
echo | openssl s_client -starttls postgres -connect "$EP:$PORT" -servername "$EP" -showcerts 2>/dev/null \
  | awk '/-----BEGIN CERTIFICATE-----/{p=1} p{print} /-----END CERTIFICATE-----/{p=0}' > "$W/chain.pem"
[[ -s "$W/chain.pem" ]] || { echo "No se obtuvo el certificado de $EP:$PORT (revisar conectividad)"; exit 1; }
awk '{print} /-----END CERTIFICATE-----/{exit}' "$W/chain.pem" > "$W/leaf.pem"

# Prueba cada CA del bundle por separado hasta encontrar la que valida al servidor.
awk -v d="$W" '/-----BEGIN CERTIFICATE-----/{n++} n{print > (d "/ca-" n ".pem")}' "$BUNDLE"
for ca in "$W"/ca-*.pem; do
  if openssl verify -CAfile "$ca" -untrusted "$W/chain.pem" "$W/leaf.pem" >/dev/null 2>&1; then
    install -m 0644 "$ca" "$OUT"
    echo "OK  CA de la base guardada en $OUT"
    openssl x509 -in "$OUT" -noout -subject -enddate | sed 's/^/    /'
    exit 0
  fi
done
echo "Ninguna CA del bundle valida el certificado de $EP. Emisor del servidor:"
openssl x509 -in "$W/leaf.pem" -noout -issuer
echo "Descargar el bundle actualizado: curl -fsSL https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem -o $BUNDLE"
exit 1
