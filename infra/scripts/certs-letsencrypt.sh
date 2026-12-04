#!/usr/bin/env bash
# Certificado TLS de origen con Let's Encrypt (HTTP-01, webroot) para:
#   digital.slepvalparaiso.gob.cl, www.digital.slepvalparaiso.gob.cl, digital-qa.slepvalparaiso.gob.cl
# Funciona detrás del proxy de Cloudflare: la validación llega por HTTP (puerto 80) a /.well-known/acme-challenge/.
# digital.slepvalparaiso.cl no se incluye: Cloudflare lo redirige en su borde a .gob.cl.
#
# Uso (una vez; luego se renueva solo con el temporizador certbot.timer):
#   sudo bash /opt/slep-digital/app/infra/scripts/certs-letsencrypt.sh correo@slepvalparaiso.cl
#   STAGING=1 ...   prueba contra el entorno de pruebas de Let's Encrypt (sin límites de emisión)
#
# Deja la cadena y la clave en /opt/slep-digital/certs/nginx/gobcl.{pem,key} (600) y, si Nginx está arriba, lo recarga.
set -euo pipefail
BASE=/opt/slep-digital
WEBROOT="$BASE/certbot"
CERT_NAME=slep-digital
DOMAINS=(digital.slepvalparaiso.gob.cl www.digital.slepvalparaiso.gob.cl digital-qa.slepvalparaiso.gob.cl)
HOOK=/etc/letsencrypt/renewal-hooks/deploy/slep-digital.sh
EMAIL="${1:-}"
[[ $EUID -eq 0 ]] || { echo "Ejecutar como root (sudo)."; exit 1; }
[[ "$EMAIL" == *@* ]] || { echo "Uso: $0 correo@dominio (aviso de vencimiento de Let's Encrypt)"; exit 1; }

command -v certbot >/dev/null || { apt-get update -y && apt-get install -y certbot; }
install -d -m 0755 "$WEBROOT" "$(dirname "$HOOK")"
install -d -m 0700 "$BASE/certs/nginx"

# Hook de despliegue: corre tras cada emisión o renovación exitosa.
cat > "$HOOK" <<EOF
#!/usr/bin/env bash
set -euo pipefail
[[ "\${RENEWED_LINEAGE:-}" == */$CERT_NAME ]] || exit 0
install -m 0600 "\$RENEWED_LINEAGE/fullchain.pem" $BASE/certs/nginx/gobcl.pem
install -m 0600 "\$RENEWED_LINEAGE/privkey.pem"   $BASE/certs/nginx/gobcl.key
web=\$(docker ps -q --filter label=com.docker.compose.project=slep-digital --filter label=com.docker.compose.service=web)
if [[ -n "\$web" ]]; then docker exec "\$web" nginx -s reload && echo "Nginx recargado con el certificado nuevo"; fi
EOF
chmod 0755 "$HOOK"

# Si nada escucha en el puerto 80 (primera vez, antes del deploy), se levanta un Nginx temporal que sirve el webroot.
TMP=""
if ! ss -ltn '( sport = :80 )' | grep -q LISTEN; then
  echo "== Nginx temporal en el puerto 80 para la validación"
  TMP=$(docker run -d --rm -p 80:80 -v "$WEBROOT:/usr/share/nginx/html:ro" nginx:1.28-alpine)
  trap '[[ -n "$TMP" ]] && docker stop "$TMP" >/dev/null' EXIT
  sleep 2
fi

# Prueba previa: el desafío debe llegar a este servidor a través de Cloudflare.
install -d -m 0755 "$WEBROOT/.well-known/acme-challenge"
probe="prueba-$RANDOM$RANDOM"; echo ok > "$WEBROOT/.well-known/acme-challenge/$probe"
for d in "${DOMAINS[@]}"; do
  if [[ "$(curl -s --max-time 15 "http://$d/.well-known/acme-challenge/$probe")" == ok ]]; then echo "OK    $d llega a este servidor por HTTP"
  else echo "FALLA $d no entrega el desafío (revisar DNS / Cloudflare 'Always Use HTTPS')"; rm -f "$WEBROOT/.well-known/acme-challenge/$probe"; exit 1; fi
done
rm -f "$WEBROOT/.well-known/acme-challenge/$probe"

args=(certonly --webroot -w "$WEBROOT" --cert-name "$CERT_NAME" --email "$EMAIL" --agree-tos --no-eff-email
      --non-interactive --key-type ecdsa --keep-until-expiring)
[[ "${STAGING:-0}" == 1 ]] && args+=(--staging)
for d in "${DOMAINS[@]}"; do args+=(-d "$d"); done
certbot "${args[@]}"

# Copia inicial (el hook solo corre cuando hay emisión nueva).
RENEWED_LINEAGE=/etc/letsencrypt/live/$CERT_NAME bash "$HOOK"
openssl x509 -in "$BASE/certs/nginx/gobcl.pem" -noout -subject -issuer -enddate -ext subjectAltName
systemctl enable --now certbot.timer >/dev/null 2>&1 || true
echo "Renovación automática: $(systemctl is-active certbot.timer 2>/dev/null || echo 'revisar certbot.timer')"
echo "Prueba de renovación: sudo certbot renew --dry-run"
