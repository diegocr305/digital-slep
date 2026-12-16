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

## 5. Bases, roles y archivos de entorno (una vez por ambiente)

Base administrada: `slepv-pg-prod` (PostgreSQL 18.6, us-east-1a). Endpoint: Lightsail → Databases → slepv-pg-prod → Connect.

```bash
cd /opt/slep-digital/app
EP=<endpoint de la base>
sudo bash infra/scripts/setup-database.sh prod $EP
sudo bash infra/scripts/setup-database.sh qa   $EP
```

`setup-database.sh`:
- pide la contraseña de `dbmasteruser` (no se guarda) y ejecuta `infra/sql/01-crear-base-y-roles.sql` con TLS verificado;
- genera contraseñas distintas para cada rol y un `SESSION_SECRET` por ambiente, y las escribe solo en `/opt/slep-digital/env/<amb>.env` y `<amb>.migrate.env` (600). Nadie las ve ni las copia;
- no sobrescribe archivos existentes. Si falla después de crear los roles, hay que borrarlos con el maestro antes de reintentar.

| Rol | Uso | Puede |
|---|---|---|
| `slep_owner` / `slep_qa_owner` | Migraciones, respaldos | Crear y alterar tablas solo en su base |
| `slep_app` / `slep_qa_app` | Aplicación en ejecución | Leer y escribir datos. No crea tablas, no modifica ni borra la auditoría |

Cada base revoca `CONNECT` a `PUBLIC`, así que los roles de QA no pueden conectarse a producción y viceversa. El usuario maestro no se usa en la aplicación. No se tocan otras bases.

## 6. Credenciales de ClaveÚnica y Google

El script deja en `CAMBIAR` solo `CLAVEUNICA_CLIENT_ID/SECRET` y `GOOGLE_CLIENT_ID/SECRET`:

```bash
sudo nano /opt/slep-digital/env/prod.env   # ClaveÚnica PRODUCCIÓN + Google
sudo nano /opt/slep-digital/env/qa.env     # ClaveÚnica QA + Google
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

## Diagnóstico de ingreso y usuarios desde la consola
Si una persona no puede entrar, estos scripts no requieren sesión en la plataforma (cambie `api-qa` por `api-prod` según el ambiente):
```
sudo bash -c 'cd /opt/slep-digital/app && RELEASE=$(cat /opt/slep-digital/release.current) docker compose -f infra/compose/docker-compose.yml run --rm --no-deps api-qa node dist/scripts/login-check.js correo@slepvalparaiso.cl'
sudo bash -c 'cd /opt/slep-digital/app && RELEASE=$(cat /opt/slep-digital/release.current) docker compose -f infra/compose/docker-compose.yml run --rm --no-deps api-qa node dist/scripts/user-status.js 44.444.444-4 desactivar'
```
- `login-check.js` muestra los últimos ingresos rechazados (enmascarados) y, para un RUN o correo, si existe, si está activo y si el correo se repite.
- `user-status.js` activa o desactiva a una persona. No deja la plataforma sin administradores.
- Google identifica por correo: si dos personas activas tienen el mismo correo, el ingreso con Google se rechaza con el aviso «correo repetido».

## Desplegar un solo ambiente (QA primero)
```
sudo git -C /opt/slep-digital/app pull
sudo bash /opt/slep-digital/app/infra/scripts/deploy.sh qa      # solo QA
sudo bash /opt/slep-digital/app/infra/scripts/deploy.sh prod    # solo producción, cuando QA esté aprobado
sudo bash /opt/slep-digital/app/infra/scripts/deploy.sh         # ambos
```
- Cada ambiente tiene su API (`api-prod`, `api-qa`) y su copia de las pantallas en `/opt/slep-digital/www/<ambiente>`. Desplegar QA no toca la API, la base ni las pantallas de producción.
- La primera vez con este esquema, el script copia a `www/prod` las pantallas de la versión que ya corre en producción. Si no encuentra esa imagen, pide desplegar ambos.
- La versión de cada ambiente queda en `/opt/slep-digital/release.prod` y `release.qa`. En los comandos de consola de un ambiente use la suya, por ejemplo `RELEASE=$(cat /opt/slep-digital/release.qa)`.

## Avisos por correo (resumen diario de pendientes)
1. En `/opt/slep-digital/env/qa.env` (y luego `prod.env`) complete, con permisos 600:
   ```
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=465
   SMTP_USER=casilla@slepvalparaiso.cl
   SMTP_PASS=<clave de aplicación de 16 caracteres, sin espacios>
   MAIL_FROM=SLEP Digital <casilla@slepvalparaiso.cl>
   ```
   y vuelva a desplegar ese ambiente para que la API tome la configuración.
2. Pruebe con su propio correo:
   ```
   sudo bash -c 'cd /opt/slep-digital/app && RELEASE=$(cat /opt/slep-digital/release.qa) docker compose -f infra/compose/docker-compose.yml run --rm --no-deps api-qa node dist/scripts/send-digest.js --solo su.correo@slepvalparaiso.cl'
   ```
   `--prueba` cuenta a quiénes se enviaría, sin enviar.
3. Programe el envío de lunes a viernes con `sudo crontab -e`. El servidor suele estar en UTC: 11:30 UTC son las 8:30 en Chile en horario de verano (revise con `timedatectl`):
   ```
   30 11 * * 1-5 cd /opt/slep-digital/app && RELEASE=$(cat /opt/slep-digital/release.qa) docker compose -f infra/compose/docker-compose.yml run --rm --no-deps api-qa node dist/scripts/send-digest.js >> /var/log/slep-digest-qa.log 2>&1
   ```
   Para producción, la misma línea con `release.prod`, `api-prod` y otro archivo de registro.
- Cada persona recibe un solo correo con todo lo que tiene pendiente: permisos y actas por firmar, días por justificar o autorizar, mesa de ayuda y equipos por recuperar. Si no tiene pendientes, no recibe nada.
- En QA el asunto empieza con `[QA]` y el correo advierte que los datos no tienen validez.
- El mismo cálculo alimenta la campana del encabezado y la página «Pendientes».

## Buscadores (Google) e íconos

Qué se indexa:
- Solo producción (`digital.slepvalparaiso.gob.cl`). QA responde `X-Robots-Tag: noindex, nofollow` en todas sus páginas y no aparece en Google.
- Solo la página de ingreso (`/login`) y la de verificación pública (`/verificar`). El resto requiere sesión y queda bloqueado en `robots.txt`. El resultado de verificar un código concreto (`/verificar/<código>`) tampoco se indexa.
- Archivos: `apps/web/public/robots.txt`, `sitemap.xml`, `manifest.webmanifest`; título, descripción y vista previa para compartir (Open Graph) en `apps/web/index.html`; título y URL canónica por página con `usePageMeta` (`apps/web/src/lib/seo.ts`).

Íconos: el isotipo «V» está en vector en `apps/web/public/favicon.svg`. Los PNG, el `favicon.ico` y la imagen para compartir (`og-image.png`) se generan con:
```
cd tools/documentos && npm install
node favicon.cjs ../../apps/web/public/favicon.svg ../../apps/web/public ../../apps/web/public/logos/slep-valparaiso.png
```

Para que Google lo encuentre (una vez, después de desplegar en producción):
1. Entrar a [Google Search Console](https://search.google.com/search-console) con una cuenta institucional y agregar la propiedad **Dominio** `slepvalparaiso.gob.cl` (o **Prefijo de URL** `https://digital.slepvalparaiso.gob.cl/`).
2. Verificarla con el registro TXT que entrega Google, en el DNS del dominio (Cloudflare → DNS → Agregar registro TXT).
3. En **Sitemaps**, enviar `https://digital.slepvalparaiso.gob.cl/sitemap.xml`.
4. En **Inspección de URLs**, revisar `https://digital.slepvalparaiso.gob.cl/login` y pulsar «Solicitar indexación».
Google tarda de días a algunas semanas en mostrarlo. Ayuda mucho un enlace a la plataforma desde el sitio web institucional del SLEP.

## Publicar y desplegar con un solo comando (`infra/scripts/publicar.ps1`)
Desde la raíz del repositorio, en PowerShell (en el equipo de desarrollo):
```powershell
.\infra\scripts\publicar.ps1 -SoloRevisar        # solo busca secretos y archivos prohibidos; no guarda ni sube nada
.\infra\scripts\publicar.ps1 -Mensaje "Marcaje: demo"   # commit (autor Diego Cabrera) + push a GitHub
.\infra\scripts\publicar.ps1 -Desplegar          # lo anterior + pull y deploy en QA
.\infra\scripts\publicar.ps1 -SoloDesplegar      # solo pull y deploy en QA (ya está en GitHub)
.\infra\scripts\publicar.ps1 -Desplegar -Ambiente prod   # PRODUCCIÓN: pide escribir PRODUCCION
```
- **Una vez:** copiar `infra\scripts\publicar.config.ejemplo.json` a `infra\scripts\publicar.config.json` y completar el servidor (`ssh`, por ejemplo `ubuntu@IP`) y la ruta de la llave (`llave`). Ese archivo no va a Git.
- Publica solo desde `main`. Se detiene si GitHub tiene commits que no tienes, o si hay `.env`, llaves, la carpeta `sources` o textos que parecen claves.
- El despliegue en el servidor es `sudo git -C /opt/slep-digital/app pull --ff-only` y `sudo bash /opt/slep-digital/app/infra/scripts/deploy.sh qa` (o `prod`). Primero QA, después producción.
- Si prefieres hacerlo a mano: `git add -A`, `git -c user.name="Diego Cabrera" -c user.email=diego.cabrera@slepvalparaiso.cl commit -m "mensaje"`, `git push origin main`, y en el servidor los dos comandos de arriba.

## Incidente 16-12-2026: pantallas sin actualizar y error 500 en producción
**Síntoma.** Después de desplegar, QA y producción seguían mostrando las pantallas anteriores (por ejemplo, el botón ClaveÚnica V 2.0). En el despliegue a producción el chequeo de salud recibió 500 en `/login`, el script hizo rollback y producción quedó sin pantallas (500) aunque la API respondía.
**Causa.** nginx monta `/opt/slep-digital/www/prod` y `/www/qa` como volumen (bind mount). `deploy.sh` reemplazaba la carpeta con `mv`: el montaje sigue apuntando a la carpeta original (ya renombrada), así que nginx no ve la versión nueva; cuando el rollback borra esa carpeta, nginx queda sin archivos y responde 500.
**Arreglo.** `publish_spa` y el rollback ahora reemplazan el **contenido** de la carpeta en su lugar (`replace_dir_contents`), sin cambiar la carpeta montada. Probado con un bind mount real: nginx ve la versión nueva al desplegar y la anterior tras el rollback.
**Si vuelve a pasar** (pantallas viejas o 500 en `/login` con `/api/v1/health` en «ok»): `sudo docker compose -f /opt/slep-digital/app/infra/compose/docker-compose.yml restart web` hace que nginx vuelva a montar las carpetas actuales.