#!/usr/bin/env bash
# Preparación inicial de la instancia Lightsail para SLEP Digital. Idempotente.
# Ejecutar como root SOLO con autorización:  sudo bash infra/scripts/server-bootstrap.sh
# No toca bases de datos ni otros servicios existentes; primero muestra el estado y pide confirmación.
set -euo pipefail

BASE=/opt/slep-digital
RDS_BUNDLE_URL=https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem

[[ $EUID -eq 0 ]] || { echo "Ejecutar como root (sudo)."; exit 1; }

echo "== Estado actual de la instancia"
. /etc/os-release && echo "SO: $PRETTY_NAME"
echo "CPU: $(nproc)  RAM: $(free -h | awk '/Mem:/{print $2}')  Swap: $(free -h | awk '/Swap:/{print $2}')"
df -h / | tail -1 | awk '{print "Disco /: "$2" total, "$4" libre"}'
echo "Puertos en escucha:"; ss -ltnp | awk 'NR>1{print "  "$4" "$6}'
command -v docker >/dev/null && docker --version || echo "Docker: no instalado"
case "${ID:-}" in ubuntu|debian) ;; *) echo "Este script soporta Ubuntu/Debian (detectado: ${ID:-?})."; exit 1;; esac

read -r -p "¿Continuar con la instalación? Escriba SI: " ok
[[ "$ok" == "SI" ]] || { echo "Cancelado."; exit 0; }

echo "== Docker Engine y Compose (repositorio oficial de Docker)"
if ! command -v docker >/dev/null; then
  apt-get update -y
  apt-get install -y ca-certificates curl gnupg
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker
# Logs de Docker acotados (además del límite por servicio en docker-compose.yml).
if [[ ! -f /etc/docker/daemon.json ]]; then
  printf '{\n  "log-driver": "json-file",\n  "log-opts": { "max-size": "10m", "max-file": "5" }\n}\n' > /etc/docker/daemon.json
  systemctl restart docker
fi

echo "== Swap de 2 GB (la compilación de imágenes en 2 GB de RAM la necesita)"
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=10 >/dev/null && echo 'vm.swappiness=10' > /etc/sysctl.d/99-slep-swap.conf
fi

echo "== Directorios"
install -d -m 0750 "$BASE" "$BASE/certs" "$BASE/backups"
install -d -m 0700 "$BASE/env"
install -d -m 0700 "$BASE/certs/nginx"
[[ -f "$BASE/certs/rds-global-bundle.pem" ]] || curl -fsSL "$RDS_BUNDLE_URL" -o "$BASE/certs/rds-global-bundle.pem"
chmod 0644 "$BASE/certs/rds-global-bundle.pem"

echo "== Herramientas de cliente (psql para verificar conectividad)"
apt-get install -y postgresql-client >/dev/null || true

cat <<EOF

Listo. Pasos siguientes (docs/deployment.md):
  1. Clonar el repositorio en $BASE/app
  2. Certificado TLS (Let's Encrypt): sudo bash $BASE/app/infra/scripts/certs-letsencrypt.sh correo@slepvalparaiso.cl
  3. Crear las bases y roles de producción y QA: infra/sql/01-crear-base-y-roles.sql (usuario maestro, una vez por ambiente)
  4. Crear $BASE/env/{prod,qa}.env y {prod,qa}.migrate.env desde infra/env/*.example (permisos 600)
  5. Desplegar: sudo bash $BASE/app/infra/scripts/deploy.sh
  6. Programar respaldos: sudo bash $BASE/app/infra/scripts/install-cron.sh
EOF