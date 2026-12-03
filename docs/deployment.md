# Despliegue en AWS Lightsail

Producción: `https://digital.slepvalparaiso.gob.cl`. Instancia web de 2 GB / 2 vCPU con Docker Compose (Nginx + API). Datos en la base administrada `slepv-pg-prod` (base propia `slep_digital`). Actas en un bucket privado de Lightsail.

**Toda operación en AWS, Cloudflare o la base requiere autorización explícita.** Ninguno de estos pasos se ejecuta automáticamente.

```
Usuario ─HTTPS─> Cloudflare (proxy, TLS de borde) ─HTTPS Full (strict)─> Nginx :443 ─> API :3000 (red interna Docker)
                                                                                         ├─ TLS verificado ─> slepv-pg-prod / slep_digital
                                                                                         └─ HTTPS ─> bucket privado (actas, respaldos)
```

## 1. Verificaciones previas (sin cambios)

- [ ] La instancia web y `slepv-pg-prod` están en la **misma cuenta y región** (`us-east-1`). Lightsail solo permite acceso privado a la base en esa condición.
- [ ] Anotar el **endpoint privado** de la base. El modo público queda deshabilitado; no hay que activarlo.
- [ ] Verificar la versión de PostgreSQL de la base. Los scripts usan `postgres:18-alpine`, porque `pg_dump` debe ser de la misma versión o más nueva.
- [ ] Firewall de Lightsail: 80 y 443 abiertos; 22 solo desde la IP de administración; **5432 y 3000 cerrados**.
- [ ] Revisar qué corre hoy en la instancia (`ss -ltnp`). Si algo usa 80 o 443, resolverlo antes.

## 2. Bucket de actas (lo crea el administrador en la consola de Lightsail)

1. **Storage → Create bucket**, región **Virginia (us-east-1)**, la misma de la instancia y de `slepv-pg-prod`.
2. **Plan:** se puede cambiar una vez por ciclo de facturación.
   - Cada acta ocupa alrededor de 0,3 MB (original y firmado), así que 10.000 actas son unos 3 GB. Los respaldos de la base son de pocos MB al comienzo.
   - 5 GB (USD 1) alcanza para Equipamiento.
   - 100 GB (USD 3) da margen para Jurídica con expedientes escaneados.
   - 250 GB (USD 5) solo se justifica si se digitalizará mucho a corto plazo.
3. **Nombre:** único en todo AWS, en minúsculas, sin datos personales. Por ejemplo `slepv-digital-documentos-prod`. No usar el nombre aleatorio que propone la consola.
4. Después de crearlo, en la pestaña **Permissions**:
   - Bucket access: **All objects are private**. Nunca públicos.
   - **Resource access:** asociar la instancia web. La instancia accede sin claves.
   - **Access keys:** no crear ninguna, salvo que el preflight falle por credenciales (paso 5).
   - **Cross-account access:** ninguno.
5. En la pestaña **Objects → Object versioning: activar**. Así una sobrescritura o un borrado accidental se pueden recuperar.
6. Anotar el nombre en `S3_BUCKET` de `.env.production`.
7. **Verificación:** `deploy.sh` ejecuta `preflight.js` dentro del contenedor, que escribe, lee y borra un objeto de prueba. Si falla por credenciales, puede que el servicio de metadatos de la instancia no responda dentro de los contenedores (límite de saltos de IMDSv2). En ese caso, crear claves de acceso del bucket y cargarlas en `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`.

Estructura de claves: `documentos/actas/AAAA/MM/{movimiento}/vN/acta-original.pdf`, `acta-firmada-fes.pdf`, `acta-firmada-manuscrita.pdf` y `backups/db/AAAA/MM/`. No hay URLs públicas: la API entrega los PDF después de validar permisos y el hash.
## 3. Cloudflare y certificados

- DNS `digital`, en las zonas `slepvalparaiso.gob.cl` y `slepvalparaiso.cl`, con proxy activo hacia la IP de la instancia.
- SSL/TLS en modo **Full (strict)**, con "Always Use HTTPS" activo.
- Crear un **Origin Certificate** por zona y copiarlo a la instancia (permisos 600):
  - `/opt/slep-digital/certs/nginx/gobcl.pem` y `gobcl.key`: `digital.slepvalparaiso.gob.cl`, `www.digital.slepvalparaiso.gob.cl`
  - `/opt/slep-digital/certs/nginx/cl.pem` y `cl.key`: `digital.slepvalparaiso.cl`, `www.digital.slepvalparaiso.cl`
- **Variantes `www.digital.*`**: son subdominios de segundo nivel y el certificado universal de Cloudflare no los cubre en el borde. Para que funcionen se necesita un Advanced Certificate (o Total TLS) en Cloudflare. Mientras no exista, esas variantes fallan en el navegador antes de llegar a Nginx. La redirección 301 ya está configurada.
- **HSTS**: activarlo en `infra/nginx/snippets/security-headers.inc` solo cuando todas las variantes respondan por HTTPS válido.

## 4. Preparar la instancia

```bash
sudo git clone <repositorio> /opt/slep-digital/app
sudo bash /opt/slep-digital/app/infra/scripts/server-bootstrap.sh
```

El script muestra el estado (SO, RAM, disco, puertos) y pide confirmación. Luego instala Docker desde su repositorio oficial, crea 2 GB de swap (la compilación de imágenes en 2 GB de RAM la necesita) y descarga el bundle de CA de AWS RDS para verificar TLS con la base.

## 5. Base `slep_digital` y roles (una vez, con el usuario maestro)

```bash
cd /opt/slep-digital/app/infra/sql
read -rs OWNER_PW; read -rs APP_PW     # contraseñas generadas con: openssl rand -base64 32
psql "host=ENDPOINT_PRIVADO port=5432 dbname=postgres user=dbmasteruser sslmode=verify-full sslrootcert=/opt/slep-digital/certs/rds-global-bundle.pem" \
     -v owner_pw="'$OWNER_PW'" -v app_pw="'$APP_PW'" -f 01-crear-base-y-roles.sql
```

| Rol | Uso | Puede |
|---|---|---|
| `slep_owner` | Migraciones, respaldos | Crear y alterar tablas de `slep_digital` |
| `slep_app` | Aplicación en ejecución | Leer y escribir datos. No crea tablas, no modifica ni borra la auditoría, no lee la tabla de migraciones |

El usuario maestro no se usa en la aplicación. El script no toca otras bases (RGM, reservas). Se probó en un PostgreSQL con un maestro no superusuario equivalente al de Lightsail.

## 6. Variables de entorno

```bash
sudo cp infra/env/env.production.example /opt/slep-digital/.env.production
sudo cp infra/env/env.migrate.example    /opt/slep-digital/.env.migrate
sudo chmod 600 /opt/slep-digital/.env.*
sudo nano /opt/slep-digital/.env.production   # completar: endpoint, contraseñas, SESSION_SECRET, ClaveÚnica PRODUCCIÓN, bucket
```

`deploy.sh` se niega a desplegar si quedan valores `CAMBIAR` o si los permisos no son 600.

## 7. Desplegar

```bash
sudo bash /opt/slep-digital/app/infra/scripts/deploy.sh
```

Secuencia:
1. Verifica archivos, certificados, disco y conexión TLS con la base.
2. Compila las imágenes.
3. **Hace un respaldo.**
4. Ejecuta las migraciones (solo hacia adelante) y ajusta los privilegios.
5. Arranca los servicios.
6. Verifica `/api/v1/health` y `/login`.

Si la verificación falla, vuelve a la versión anterior. Las migraciones no se revierten, por eso cada migración debe ser compatible con la versión anterior.

## 8. Primer administrador

Solo entran usuarios registrados, por lo que el primer Administrador de Plataforma se crea desde el servidor:

```bash
cd /opt/slep-digital/app
sudo docker compose -f infra/compose/docker-compose.yml run --rm api node dist/scripts/create-admin.js 12.345.678-5 "Nombre Apellido" correo@slepvalparaiso.cl
```

Después, ese administrador da de alta al resto en **Administración → Usuarios**, uno a uno o con carga CSV.

## 9. Respaldos

```bash
sudo bash infra/scripts/install-cron.sh   # respaldo diario 02:30 y prueba de restauración semanal (domingo 04:00)
sudo bash infra/scripts/backup-db.sh      # respaldo manual
sudo bash infra/scripts/restore-test.sh   # restaura el último respaldo en un PostgreSQL temporal y compara conteos
```

- El respaldo se guarda en `/opt/slep-digital/backups` (14 días) y se copia al bucket en `backups/db/` con su hash SHA-256.
- Antes de darlo por bueno, se verifica que se pueda leer (`pg_restore -l`).
- Esto complementa los snapshots automáticos de la base administrada de Lightsail.
- **Antes de abrir producción a usuarios, ejecutar `restore-test.sh` al menos una vez y guardar el resultado.**

## 10. Certificación ClaveÚnica

Con el sitio publicado y las credenciales de producción configuradas, seguir `docs/claveunica-certificacion.md` (sección 4).

## 11. Recursos y operación

| Servicio | Memoria máx. | Notas |
|---|---|---|
| api | 768 MB (heap Node 512 MB) | Sistema de archivos de solo lectura, sin capacidades, sin puertos publicados |
| web (nginx) | 128 MB | Único servicio expuesto (80/443) |
| migrate | 512 MB | Solo durante el despliegue |

- Logs: `docker compose -f infra/compose/docker-compose.yml logs -f api web`. Están rotados a 10 MB × 5 y no registran query strings ni cookies.
- Monitorear RAM, disco y conexiones a la base. La API usa como máximo 5 conexiones de Prisma más 3 de sesiones.
- Las IP de Cloudflare están en `infra/nginx/cloudflare-realip.conf` (descargadas el 3 de diciembre de 2026). Revisarlas periódicamente.

## Qué está validado y qué no

| Elemento | Validación |
|---|---|
| Configuración Nginx | `nginx -t` con nginx 1.30.8, y prueba funcional de redirecciones 301, rechazo de hosts desconocidos, bloqueo de `/.env`, cabeceras de seguridad y proxy a la API |
| Scripts SQL de roles | Ejecutados en PostgreSQL 17 con un maestro no superusuario; privilegios verificados |
| Scripts bash | Sintaxis (`bash -n`) |
| API en modo producción | Arranque con ClaveÚnica, firma deshabilitada y bucket; cookie `Secure` detrás del proxy |
| Imágenes Docker y Compose | Construidas y probadas de extremo a extremo con `infra/scripts/local-stack-test.ps1`: PostgreSQL 18.7 con maestro no superusuario, scripts SQL, migraciones, preflight, primer administrador, healthchecks, Nginx (redirecciones, cabeceras, cookie `Secure`) y endurecimiento del contenedor (22 de 22 OK). En reposo: API 57 MB, Nginx 9 MB |
| Acceso al bucket desde contenedores | Probado contra un simulador S3. En la instancia lo verifica `preflight.js` durante `deploy.sh`, antes de arrancar |
