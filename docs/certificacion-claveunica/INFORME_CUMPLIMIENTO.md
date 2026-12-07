# Informe de cumplimiento ClaveÚnica (SLEP Digital)

Referencia: Guía Técnica de Integración a ClaveÚnica v8 (`manuales/claveunica/guia_tecnica_integracion_v8.pdf`), sección 4.1.
Los números de línea de las capturas los calcula `tools/certificacion/generar-evidencias.cjs` desde el código real. Para regenerar: `node tools/certificacion/generar-evidencias.cjs`.

## Requisitos de la guía (4.1)

| Requisito | Estado | Respaldo |
|---|---|---|
| Botón oficial | Listo | `ClaveUnicaButton` (`features/auth/auth.tsx`), `cu.css` y `cu-blanco.svg` oficiales. Captura `evidencias/04_login_boton_oficial_QA.png` |
| HTTPS | Listo | QA y producción responden por HTTPS (Cloudflare + Nginx). `loadEnv` exige https en producción |
| Pantalla completa, flujo lineal | Listo | El botón es un enlace a `/auth/claveunica/login` (302 a `authorize/`). Sin iframe, popup ni `target`. Prueba e2e y de componente |
| `state` dinámico | Listo | `createState()`: 32 bytes aleatorios por intento, guardado en sesión de servidor, un solo uso, comparación en tiempo constante, vence a los 10 min (nuevo) |
| Secuencia OIDC, scope `openid run name`, dominios `accounts.claveunica.gob.cl` | Listo | `claveunica.client.ts` líneas 13 a 17 |
| Llamadas a token/ y userinfo/ desde backend | Listo | `evidencias/01_endpoint_token.png`, `02_endpoint_userinfo.png` |
| client_id y client_secret ocultos | Listo | `evidencias/03_credenciales_seguras.png` (sin valores; el script aborta si algún valor real de `.env` apareciera en la imagen) |
| Cierre de sesión (botón y RUN no registrado) | Listo en código y pruebas | Método 1 de la guía (`/api/v1/accounts/app/logout?redirect=`). Falta la captura real (ver pendientes) |

## Requisitos funcionales del encargo

| # | Requisito | Estado |
|---|---|---|
| 1 | `/login` con botón oficial accesible | Listo (`aria-label`, texto oficial según cantidad de métodos) |
| 2 | Pantalla completa | Listo |
| 3 | `state` por intento | Listo |
| 4 | Callback `/auth/claveunica/callback` valida `code` y `state` | Listo |
| 5-6 | Token y UserInfo desde NestJS | Listo. Identificador = RUN (`RolUnico`), con verificación de dígito verificador |
| 7 | Sesión interna segura y `/api/v1/me` | Listo: cookie HttpOnly, SameSite=Lax, Secure en HTTPS, sesión regenerada, almacén PostgreSQL, CSRF por cabecera |
| 8 | `/inicio` con identidad | Hecho en esta revisión: tarjeta "Tu identidad" (nombre, RUN, método de ingreso, perfil) |
| 9 | Logout propio y ClaveÚnica, también no autorizados | Listo |
| 10 | Expiraciones, errores, accesos sin sesión | Completado: vencimiento del intento de ingreso (10 min), redirección a `/login?motivo=sesion_expirada` ante 401 en uso, aviso en login. Sin sesión: `RequireAuth` redirige a `/login` |

## Cambios hechos en esta revisión

- `apps/api/src/auth/auth.controller.ts`, `app.setup.ts`: vencimiento del `state` a 10 min.
- `apps/web/src/lib/api.ts`, `features/auth/auth.tsx`: manejo de sesión expirada.
- `apps/web/src/features/home/HomePage.tsx`: tarjeta de identidad.
- Pruebas nuevas: `claveunica.e2e.ts` (intento vencido), `auth.test.tsx` (aviso de expiración).
- `tools/certificacion/generar-evidencias.cjs`: generador de evidencias desde el código real.
- No se tocaron credenciales ni `.env`.

## Resultado de pruebas

- `claveunica.e2e.ts`: 18/18. Web: 82/82. `tsc` sin errores en api y web.
- Suite API completa: fallan `attendance`, `inventario` y `google` de forma variable entre ejecuciones (deadlocks 40P01 y unicidad de `run`). Ocurre también ejecutándolos solos y otro proceso usaba la base de pruebas al mismo tiempo. No tocan el flujo ClaveÚnica; hay que revisarlo aparte.

## Pendientes antes de solicitar

1. **Desplegar** estos cambios a producción (no lo hice). Las capturas de código reflejan el repositorio local: deben coincidir con lo desplegado.
2. **Capturas de sesión** (requieren login interactivo, no se simulan): `05_inicio_autenticado.png`, `06_logout.png`, `07_usuario_no_autorizado.png`. Usar RUN de prueba 44.444.444-4 / 55.555.555-5 / 88.888.888-8 (clave `testing`) en QA. Evitar datos de personas reales.
3. **Decidir si Google queda activo** en producción. Es válido, pero el botón pasa a decir "ClaveÚnica" (no "Iniciar sesión") y el revisor verá dos métodos.
4. **Solicitud en CeroFilas**: `client_id` de producción, URL del botón (`https://digital.slepvalparaiso.gob.cl/login`) y las imágenes 01 a 03. Plazo estimado de la guía v8: 6 días hábiles.
5. Hasta la activación, el login en producción mostrará "La institución no está habilitada en ClaveÚnica" (esperado).
