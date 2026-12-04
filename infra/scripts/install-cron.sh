#!/usr/bin/env bash
# Programa respaldos diarios y pruebas de restauración semanales de ambos ambientes (hora de Chile).
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Ejecutar como root (sudo)."; exit 1; }
APP=/opt/slep-digital/app
cat > /etc/cron.d/slep-digital <<EOF
CRON_TZ=America/Santiago
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 2 * * * root bash $APP/infra/scripts/backup-db.sh prod >> /var/log/slep-backup.log 2>&1
45 2 * * * root bash $APP/infra/scripts/backup-db.sh qa >> /var/log/slep-backup.log 2>&1
0 4 * * 0 root bash $APP/infra/scripts/restore-test.sh prod >> /var/log/slep-restore-test.log 2>&1
EOF
chmod 644 /etc/cron.d/slep-digital
echo "Cron instalado en /etc/cron.d/slep-digital"
