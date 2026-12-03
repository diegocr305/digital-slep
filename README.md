# SLEP Digital Valparaíso

Plataforma institucional modular. Primer módulo: Gestión de Equipamiento Tecnológico (REX 5339/2026). Contexto completo en `../SLEP_Digital_Contexto_Maestro_Kiro.md`; fuentes normativas en `../sources/`.

## Estado

| Elemento | Estado |
|---|---|
| Núcleo común (casos, tareas, plazos, documentos, firma, auditoría) | Esquema creado. Solo se usa lo que necesita Equipamiento. |
| Equipamiento: activos, movimientos, acta PDF, devolución, revisión técnica | Implementado con datos ficticios |
| Identidad | ClaveÚnica (OIDC) implementado y probado con el servicio simulado; falta probar con credenciales sandbox. Modo `dev` (cabecera `x-dev-run`) solo para desarrollo. Ver `docs/claveunica-certificacion.md` |
| Firma | **Firma electrónica simple** con ClaveÚnica y verificación pública por QR (`docs/firma-electronica-simple.md`). Alternativa: firma manuscrita digitalizada. Firma electrónica avanzada (FirmaGob): pendiente de credenciales |
| Almacenamiento | `S3CompatibleStorage` (bucket Lightsail privado) en producción, `LocalDevStorage` en desarrollo. Bucket: por crear |
| Despliegue en AWS | Archivos listos (Docker Compose, Nginx, respaldos, roles SQL): ver `docs/deployment.md`. No realizado |

El sistema no muestra ningún documento como `FIRMADO` por una simulación, y `loadEnv` rechaza al iniciar los modos de simulación en `production`.

## Requisitos locales

Node 22+ y PostgreSQL 17. En esta máquina PostgreSQL corre portable desde `../.tools/pgsql` (puerto 5433, solo desarrollo).

## Ejecución

```powershell
npm install
npm run db:start                      # PostgreSQL local
cd apps/api
copy .env.example .env                # completar DATABASE_URL y SESSION_SECRET (32+ caracteres)
npx prisma migrate deploy
npx prisma generate
npm run seed                          # datos ficticios; RUN admin 10000001-6
cd ../..
npm run build -w @slep/shared
npm run dev:api                       # http://localhost:3000
npm run dev:web                       # http://localhost:5173 (proxy a la API)
```

Para usar ClaveÚnica sandbox, seguir `docs/claveunica-certificacion.md`. Ingreso de desarrollo (`IDENTITY_PROVIDER=dev`): en `/login`, escribir `10000001-6` (administradora TI), `10000002-4` (operador TI), `10000003-2` (funcionaria) o `10000004-0` (auditor). Son usuarios ficticios.

## Pruebas

```powershell
npm test                              # shared (vitest) + API e2e contra la BD slep_digital_test
npm run test -w @slep/web             # componentes
```

Antes de la primera ejecución: `copy apps\api\.env.test.example apps\api\.env.test` y completar `TEST_DATABASE_URL` (no se versiona). La suite e2e usa la base `slep_digital_test` (crear con `CREATE DATABASE slep_digital_test` y `prisma migrate deploy` con su `DATABASE_URL`). Cubre: acceso 401/403, validación, inventario único, acta PDF con hash verificable, firma simulada, idempotencia, concurrencia de custodia, préstamo con alertas, devolución con revisión técnica, faltantes, privacidad de actas, detección de alteración de archivos, auditoría append-only y configuración de producción.

## Estructura

```
apps/api      NestJS + Prisma (módulos: auth, assets, movements, inspections, storage, signatures, audit)
apps/web      React + Vite + Tailwind; tokens en src/styles/tokens.css; componentes en src/components/ui
packages/shared  enums, RUN y esquemas Zod compartidos entre web y API
infra/scripts    scripts locales
docs/ADR      decisiones de arquitectura
```

## Decisiones y supuestos

- Los estados del movimiento y la devolución son propuestas técnicas, no texto de la REX. Validar con TI, GDP, Servicios Generales y Jurídica.
- La custodia solo cambia después de la firma. Un índice único parcial en PostgreSQL impide dos custodias vigentes por activo.
- Las tablas de equipamiento llevan snapshots del funcionario para que el acta histórica no cambie.
- Los colores de `tokens.css` son provisorios hasta recibir el Figma institucional.

## Requisitos pendientes antes de desplegar

1. Probar ClaveÚnica sandbox con las credenciales reales y certificar sobre el ambiente productivo publicado (`docs/claveunica-certificacion.md`).
2. Habilitación FirmaGob y definición con Jurídica de la firma del funcionario receptor.
3. Verificar región y cuenta de Lightsail (instancia, base y bucket), crear base `slep_digital` y usuario limitado.
4. Crear el bucket privado y la implementación `S3CompatibleStorage`.
5. Configurar Nginx, TLS y redirecciones de dominios; revisar Cloudflare.
6. Backups con restauración probada.
7. Autorización explícita antes de cualquier operación en AWS.
