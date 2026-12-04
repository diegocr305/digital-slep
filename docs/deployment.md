# Despliegue en AWS Lightsail

Una instancia `slep-digital-prod` (Ubuntu, 4 GB / 2 vCPU, us-east-1a) atiende **dos ambientes** con Docker Compose:

| Ambiente | URL | Servicio | Base (en `slepv-pg-prod`) | Roles | Bucket |
|---|---|---|---|---|---|
| Producción | `https://digital.slepvalparaiso.gob.cl` | `api-prod` | `slep_digital` | `slep_owner` / `slep_app` | raíz |
| QA | `https://digital-qa.slepvalparaiso.gob.cl` | `api-qa` | `slep_digital_qa` | `slep_qa_owner` / `slep_qa_app` | prefijo `qa/` |

Un único Nginx (`web`) enruta por nombre de host. QA envía `X-Robots-Tag: noindex` y muestra una franja "Ambiente de QA". Los ambientes no comparten base, roles, `SESSION_SECRET` ni credenciales de ClaveÚnica.

**Toda operación en AWS, Cloudflare o la base requiere autorización explícita.** Ninguno de estos pasos se ejecuta automáticamente.

```
Usuario ─HTTPS─> Cloudflare (proxy) ─HTTPS Full (strict)─> Nginx :443 ─┬─> api-prod :3000 ─> slep_digital
                                                                        └─> api-qa   :3000 ─> slep_digital_qa
                                                     (red interna Docker; ambas APIs usan el bucket privado)
```

## 1. Verificaciones previas (sin cambios)

- [ ] La instancia y `slepv-pg-prod` están en la **misma cuenta y región** (`us-east-1`). Lightsail solo permite acceso privado a la base en esa condición.
- [ ] Anotar el **endpoint privado** de la base. El modo público queda deshabilitado.
- [ ] PostgreSQL de la base: 18.x. Los scripts usan `postgres:18-alpine` (`pg_dump` debe ser de la misma versión o más nueva).
- [ ] Firewall de Lightsail: **80 y 443 abiertos**; 22 solo desde la IP de administración; 5432 y 3000 cerrados.
- [ ] Revisar qué corre en la instancia (`sudo ss -ltnp`). Si algo usa 80 o 443, resolverlo antes.

## 2. Bucket de documentos

Bucket `slepv-digital-documentos-prod` (us-east-1, todos los objetos privados).

1. **Permissions → Resource access:** asociar la instancia `slep-digital-prod`. La instancia accede sin claves.
2. **Access keys:** no crear, salvo que el preflight falle por credenciales (ver punto 4).
3. **Objects → Object versioning:** activar, para recuperar sobrescrituras o borrados accidentales.
4. `deploy.sh` ejecuta `preflight.js` en cada API, que escribe, lee y borra un objeto de prueba. Si falla por credenciales, puede ser el límite de saltos de IMDSv2 dentro de los contenedores. En ese caso, crear claves de acceso del bucket y cargarlas en `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` de ambos archivos de entorno.

Claves: `documentos/actas/AAAA/MM/{movimiento}/vN/...` y `backups/db/AAAA/MM/`. QA antepone `qa/` a todo (`STORAGE_PREFIX=qa/`). No hay URLs públicas: la API entrega los PDF después de validar permisos y hash.

## 3. Cloudflare y certificados

Cloudflare lo administra el proveedor (Andestic). Estado verificado:

| Nombre | DNS | Comportamiento |
|---|---|---|
| `digital.slepvalparaiso.gob.cl` | Proxy de Cloudflare | HTTP llega al origen sin forzar HTTPS en el borde |
| `digital-qa.slepvalparaiso.gob.cl` | Proxy de Cloudflare | Igual que producción |
| `www.digital.slepvalparaiso.gob.cl` | Directo a 44.213.220.49 (sin proxy) | Nginx redirige con 301 al canónico |
| `digital.slepvalparaiso.cl` | Proxy de Cloudflare | Cloudflare redirige en el borde a `.gob.cl`; no necesita certificado en el origen |

**Certificado de origen: Let's Encrypt** (validación HTTP-01, funciona detrás del proxy):

```bash
sudo bash /opt/slep-digital/app/infra/scripts/certs-letsencrypt.sh correo@slepvalparaiso.cl
```

- Emite un certificado para `digital`, `www.digital` y `digital-qa` `.slepvalparaiso.gob.cl`, y lo deja en `/opt/slep-digital/certs/nginx/gobcl.{pem,key}` (600).
- Antes de pedirlo, comprueba que el desafío llega al servidor por cada nombre.
- La primera vez, sin Nginx arriba, levanta un Nginx temporal en el puerto 80. Después, el Nginx de la aplicación sirve `/.well-known/acme-challenge/` desde `/opt/slep-digital/certbot`.
- Renovación automática con `certbot.timer`; el hook copia el certificado nuevo y recarga Nginx. Probar con `sudo certbot renew --dry-run`.
- `STAGING=1` prueba contra el entorno de pruebas de Let's Encrypt.

**Modo SSL/TLS de Cloudflare: pedir al proveedor Full (strict).** Con *Flexible*, Cloudflare llama al origen por HTTP y la redirección 80→443 de Nginx produce un bucle. El certificado que muestra el navegador (Google Trust Services, `slepvalparaiso.gob.cl`) es el del borde de Cloudflare; no sirve en el origen porque su clave privada la tiene Cloudflare.

- **HSTS**: activarlo en `infra/nginx/snippets/security-headers.inc` solo cuando todas las variantes respondan por HTTPS válido.

## 4. Preparar la instancia

```bash
sudo git clone https://github.com/diegocr305/digital-slep.git /opt/slep-digital/app
sudo bash /opt/slep-digital/app/infra/scripts/server-bootstrap.sh
```

Si el repositorio es privado, usar una deploy key de solo lectura. El script muestra el estado (SO, RAM, disco, puertos) y pide confirmación. Luego instala Docker desde su repositorio oficial, crea 2 GB de swap como margen para la compilación (pico medido: 1,7 GB) y descarga el bundle de CA de AWS RDS.

## 5. Bases y roles (una vez por ambiente, con el usuario maestro)

```bash
cd /opt/slep-digital/app/infra/sql
CONN="host=ENDPOINT_PRIVADO port=5432 dbname=postgres user=dbmasteruser sslmode=verify-full sslrootcert=/opt/slep-digital/certs/rds-global-bundle.pem"
# Producción (contraseñas: openssl rand -base64 32; se escriben sin eco)
read -rs OWNER_PW; read -rs APP_PW
psql "$CONN" -v db=slep_digital -v owner=slep_owner -v app=slep_app \
     -v owner_pw="'$OWNER_PW'" -v app_pw="'$APP_PW'" -f 01-crear-base-y-roles.sql
# QA (contraseñas DISTINTAS)
read -rs OWNER_PW; read -rs APP_PW
psql "$CONN" -v db=slep_digital_qa -v owner=slep_qa_owner -v app=slep_qa_app \
     -v owner_pw="'$OWNER_PW'" -v app_pw="'$APP_PW'" -f 01-crear-base-y-roles.sql
unset OWNER_PW APP_PW
```

| Rol | Uso | Puede |
|---|---|---|
| `slep_owner` / `slep_qa_owner` | Migraciones, respaldos | Crear y alterar tablas solo en su base |
| `slep_app` / `slep_qa_app` | Aplicación en ejecución | Leer y escribir datos. No crea tablas, no modifica ni borra la auditoría |

Cada base revoca `CONNECT` a `PUBLIC`, así que los roles de QA no pueden conectarse a producción y viceversa. El usuario maestro no se usa en la aplicación. El script no toca otras bases.

## 6. Variables de entorno

```bash
sudo mkdir -p /opt/slep-digital/env
for f in prod.env prod.migrate.env qa.env qa.migrate.env; do
  sudo cp infra/env/$f.example /opt/slep-digital/env/$f
done
sudo chmod 600 /opt/slep-digital/env/*
sudo nano /opt/slep-digital/env/prod.env   # ClaveÚnica PRODUCCIÓN, Google, endpoint, contraseñas, SESSION_SECRET
sudo nano /opt/slep-digital/env/qa.env     # ClaveÚnica QA, Google, SESSION_SECRET distinto
```

Los secretos se escriben directamente en el servidor; nunca se suben a Git ni se envían por chat. `deploy.sh` se niega a desplegar si quedan valores `CAMBIAR` o si los permisos no son 600.

## 7. Desplegar

```bash
sudo bash /opt/slep-digital/app/infra/scripts/deploy.sh
```

Secuencia:
1. Verifica archivos, certificados, disco y conexión TLS con ambas bases.
2. Compila las imágenes (una sola versión para ambos ambientes).
3. Por ambiente: **respaldo**, migraciones (solo hacia adelante), privilegios y preflight.
4. Arranca `api-prod`, `api-qa` y `web`.
5. Verifica `/api/v1/health` y `/login` en ambos hosts.

Si la verificación falla, vuelve a la versión anterior. Las migraciones no se revierten, por eso cada migración debe ser compatible con la versión anterior.

## 8. Primer administrador (en cada ambiente)

```bash
cd /opt/slep-digital/app
sudo docker compose -f infra/compose/docker-compose.yml run --rm --no-deps api-prod node dist/scripts/create-admin.js 12.345.678-5 "Nombre Apellido" correo@slepvalparaiso.cl
sudo docker compose -f infra/compose/docker-compose.yml run --rm --no-deps api-qa   node dist/scripts/create-admin.js 12.345.678-5 "Nombre Apellido" correo@slepvalparaiso.cl
```

Después, el administrador da de alta al resto en **Administración → Usuarios**, uno a uno o con carga CSV.

## 9. Respaldos

```bash
sudo bash infra/scripts/install-cron.sh        # prod 02:30, QA 02:45; prueba de restauración de prod los domingos 04:00
sudo bash infra/scripts/backup-db.sh prod      # respaldo manual (o qa)
sudo bash infra/scripts/restore-test.sh prod   # restaura el último respaldo en un PostgreSQL temporal y compara conteos
```

- Los respaldos se guardan en `/opt/slep-digital/backups/{prod,qa}` (14 días) y se copian al bucket con su hash SHA-256.
- Antes de darlo por bueno, se verifica que se pueda leer (`pg_restore -l`).
- Complementan los snapshots automáticos de la base administrada.
- **Antes de abrir producción a usuarios, ejecutar `restore-test.sh prod` al menos una vez y guardar el resultado.**

## 10. Certificación ClaveÚnica

Con producción publicada y sus credenciales configuradas, seguir `docs/claveunica-certificacion.md` (sección 4). QA usa las credenciales de QA y no se certifica.

## 11. Recursos y operación

| Servicio | Memoria máx. | Notas |
|---|---|---|
| api-prod | 768 MB | Solo lectura, sin capacidades, sin puertos publicados |
| api-qa | 512 MB | Igual que api-prod |
| web (nginx) | 128 MB | Único servicio expuesto (80/443) |
| migrate-prod / migrate-qa | 512 MB | Solo durante el despliegue |

- Logs: `docker compose -f infra/compose/docker-compose.yml logs -f api-prod api-qa web`. Rotados a 10 MB × 5, sin query strings ni cookies.
- Cada API usa como máximo 5 conexiones de Prisma más 3 de sesiones.
- Las IP de Cloudflare están en `infra/nginx/cloudflare-realip.conf`. Revisarlas periódicamente.

## Qué está validado y qué no

| Elemento | Validación |
|---|---|
| Configuración Nginx | `nginx -t` con nginx 1.30.8 |
| Stack completo (dos ambientes) | `infra/scripts/local-stack-test.ps1`, **39 de 39 OK**: PostgreSQL 18.7 con maestro no superusuario, scripts SQL por ambiente, migraciones, preflight, primer administrador solo en prod, bases aisladas (el dueño de QA no puede conectarse a prod), enrutamiento por host, `noindex` solo en QA, CSP, redirect_uri de ClaveÚnica por ambiente, cookie `Secure`, redirecciones 301, desafío Let's Encrypt por HTTP, bloqueo de `/.env`, endurecimiento de contenedores. En reposo: api-prod 64 MB, api-qa 59 MB, Nginx 9 MB |
| Scripts bash | Sintaxis (`bash -n`) |
| Acceso al bucket desde contenedores | Probado contra un simulador S3. En la instancia lo verifica `preflight.js` durante `deploy.sh` |
| No validado | Base administrada real, Resource access del bucket, certificado Let's Encrypt: se verifican en el servidor (`certs-letsencrypt.sh` y primer `deploy.sh`) |
