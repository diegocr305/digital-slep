# ClaveÚnica: pruebas en sandbox y evidencias para certificación

Fuente: Guía Técnica de Integración v8 (`../../manuales/claveunica/guia_tecnica_integracion_v8.pdf`; la v6.6 queda como histórico), secciones 3 y 4, y Lineamientos Botón ClaveÚnica (`lineamientos-boton-oficial.pdf`).

> Los números de línea de la sección 3 pueden estar desfasados. Usar docs/certificacion-claveunica/INFORME_CUMPLIMIENTO.md y regenerar las capturas con 
ode tools/certificacion/generar-evidencias.cjs.

## 1. Cargar las credenciales de prueba

1. Recibir `client_id` y `client_secret` de sandbox por canal seguro. No pegarlos en chats, tickets, commits ni capturas.
2. En el equipo o servidor de pruebas, editar `apps/api/.env` (no versionado; está en `.gitignore`):

   ```dotenv
   IDENTITY_PROVIDER=claveunica
   CLAVEUNICA_ENV=sandbox
   CLAVEUNICA_CLIENT_ID=...
   CLAVEUNICA_CLIENT_SECRET=...
   CLAVEUNICA_REDIRECT_URI=<URI de callback registrada para sandbox>
   CLAVEUNICA_LOGOUT_REDIRECT_URI=<URI de logout registrada>
   APP_BASE_URL=<origen donde corre la aplicación>
   ```

3. Las URIs deben coincidir exactamente con las registradas en CeroFilas. Si no coinciden, ClaveÚnica rechaza el login o no redirige tras el logout. El trámite para cambiarlas es "Actualización de URIs de Credenciales de Integración ClaveÚnica" (solo contacto administrativo, 3 días hábiles).
4. Desde la versión 6.5 del manual se permite `localhost` en las URIs. Las direcciones IP y las URIs con query siguen prohibidas; `loadEnv` rechaza ambas al iniciar.
5. Reiniciar la API. Si falta alguna variable, la API no arranca e indica cuál falta.

### 1.1 Probar sandbox o QA desde este PC (antes de que exista el DNS de pruebas)

URIs registradas en CeroFilas (aplicación "SLEP Valparaíso Digital"):

| Ambiente | Redirect URI | Logout URI |
|---|---|---|
| Sandbox | `https://digital-test.slepvalparaiso.gob.cl/auth/claveunica/callback` | `https://digital-test.slepvalparaiso.gob.cl/login` |
| QA | `https://digital-qa.slepvalparaiso.gob.cl/auth/claveunica/callback` | `https://digital-qa.slepvalparaiso.gob.cl/login` |
| Producción | `https://digital.slepvalparaiso.gob.cl/auth/claveunica/callback` | `https://digital.slepvalparaiso.gob.cl/login` |

Al 3 de diciembre de 2026, `digital-test` y `digital-qa` no existen en DNS. ClaveÚnica redirige mediante el navegador, por lo que basta con que el PC de pruebas resuelva ese nombre hacia sí mismo:

1. Como administrador, una sola vez:
   - Agregar `127.0.0.1 digital-test.slepvalparaiso.gob.cl` (o `digital-qa`) a `C:\Windows\System32\drivers\etc\hosts`.
   - Ejecutar `..\.tools\mkcert.exe -install` para que el navegador confíe en el certificado local. El certificado ya está en `..\.tools\certs\`.
2. Completar `CLAVEUNICA_CLIENT_ID` y `CLAVEUNICA_CLIENT_SECRET` en `apps/api/.env`. El bloque sandbox ya está preparado.
3. Ejecutar `powershell -File infra\scripts\dev-claveunica.ps1` (o `-Ambiente qa`). El script valida hosts y `.env`, levanta la API y sirve la web en `https://digital-test.slepvalparaiso.gob.cl` (puerto 443).
4. Abrir `https://digital-test.slepvalparaiso.gob.cl/login`.

Cuando se cree el DNS real de pruebas, hay que quitar la línea del archivo hosts.

## 2. Pruebas manuales en sandbox

RUN de prueba del manual (contraseña `testing`). El seed de desarrollo registra dos de ellos:

| RUN | En SLEP Digital | Resultado esperado |
|---|---|---|
| 44.444.444-4 | Admin TI (seed) | Ingresa y llega a `/inicio` |
| 55.555.555-5 | Funcionario (seed) | Ingresa y solo ve sus actas |
| 88.888.888-8 | No registrado | Cierre de sesión implícito en ClaveÚnica y aviso "no estás habilitado" |
| 99.999.999-9 | No registrado | Igual que el anterior |

Casos a recorrer y grabar:

1. Login con 44.444.444-4. Verificar que la barra de direcciones muestra `accounts.claveunica.gob.cl` a pantalla completa.
2. Cerrar sesión con el botón "Cerrar sesión" del encabezado. Debe pasar por `accounts.claveunica.gob.cl/api/v1/accounts/app/logout` y volver al login.
3. Volver a pulsar "Iniciar sesión": ClaveÚnica debe pedir la contraseña otra vez (demuestra que la sesión de ClaveÚnica se cerró).
4. Login con 88.888.888-8: aparece el aviso de no habilitado y la sesión de ClaveÚnica queda cerrada.
5. Cancelar en el formulario de ClaveÚnica: vuelve al login con aviso.

La auditoría (`/api/v1/audit/events`, rol AUDITOR o ADMIN_PLATAFORMA) registra `auth.login`, `auth.logout`, `auth.login.denied` (RUN enmascarado) y los errores de state o del proveedor.

## 3. Evidencias por requisito de certificación

| Requisito (manual, sección 4) | Implementación | Evidencia a adjuntar |
|---|---|---|
| Botón oficial | `apps/web/src/features/auth/auth.tsx`, `ClaveUnicaButton`. Usa `cu.css` y `cu-blanco.svg` oficiales sin modificar (`apps/web/public/claveunica/`), Roboto Bold servida localmente, texto "Iniciar sesión" y `aria-label="Iniciar sesión con ClaveÚnica"` (ClaveÚnica es el único mecanismo de ingreso). | Captura de `/login` |
| HTTPS | Nginx con TLS en `digital.slepvalparaiso.gob.cl`. En producción, `loadEnv` exige `https://` en `APP_BASE_URL` y en las URIs. Cookies `Secure` cuando el origen es HTTPS. | Captura del candado y del certificado |
| Formulario a pantalla completa, flujo lineal | El botón es un enlace normal a `/auth/claveunica/login`, que responde 302 a `authorize/`. Sin iframe, popup ni `target`. | Video o captura con la barra de direcciones visible |
| State dinámico | `claveunica.client.ts` línea 39, `createState()`: 32 bytes aleatorios (43 caracteres) por intento, guardados en la sesión del servidor, de un solo uso. Comparación en tiempo constante en `auth.controller.ts` línea 89. | Captura de ambas funciones; dos URLs de authorize con `state` distinto |
| Secuencia OIDC completa, scope `openid run name`, endpoints `accounts.claveunica.gob.cl` | `claveunica.client.ts` líneas 13 a 16 (URLs fijas), 51 (authorize), 63 (token), 85 (userinfo), 103 (logout). | Captura de las líneas 13 a 16 |
| Llamadas a token/ y userinfo/ desde el backend | `claveunica.client.ts` línea 72 (`POST https://accounts.claveunica.gob.cl/openid/token/`) y línea 86 (`POST https://accounts.claveunica.gob.cl/openid/userinfo/` con Bearer). Se invocan solo desde `auth.controller.ts`, en el servidor. | Captura de `exchangeCode` y `userInfo` mostrando las URLs (el manual pide exactamente esto) |
| Client_id y client_secret ocultos | Se leen de variables de entorno: declaración en `config/env.ts` línea 14 y siguientes, validación en línea 30, uso en `auth/auth.ts` líneas 94 y 95. `.env` no se versiona; `.env.example` no tiene valores. El secreto nunca llega al navegador ni a los logs. | Captura de `.env.example`, de `env.ts` y de `auth.ts` líneas 90 a 100. **No capturar el `.env` real.** |
| Cierre de sesión | Botón "Cerrar sesión" en el encabezado. `POST /auth/logout` (`auth.controller.ts` línea 122) destruye la sesión y devuelve la URL oficial; el navegador navega a ella a pantalla completa. | Video del caso 2 y 3 |
| Logout cuando el RUN no está registrado | `auth.controller.ts` líneas 99 a 106: sesión regenerada y redirección a la URL oficial de logout. | Video del caso 4 |
| Identificador = RUN (no `sub`) | `claveunica.client.ts`, `userInfo`: usa `RolUnico.numero` y `DV`, valida el dígito verificador y descarta `sub`. | Captura de la función |

Las pruebas automatizadas que respaldan cada fila están en `apps/api/test/claveunica.e2e.ts` (15 casos, ClaveÚnica simulado) y `apps/web/src/features/auth/auth.test.tsx`.

## 4. Pasos hacia producción

1. **Probar en sandbox** con las credenciales de prueba (sección 2).
2. **Desplegar en producción**: el manual exige que la revisión se haga sobre el ambiente productivo publicado. No acepta ambientes de desarrollo, QA ni sitios incompletos. Si el sitio no es accesible desde internet, se coordina por videollamada y el contacto administrativo debe estar presente.
3. **Configurar las credenciales de producción** (`CLAVEUNICA_ENV=production`). Hasta la certificación, el login mostrará "La institución no está habilitada en ClaveÚnica"; es el comportamiento esperado.
4. **Solicitar la certificación** desde el mismo trámite de CeroFilas con el que se pidieron las credenciales. Indicar el `client_id` de producción, la URL donde está el botón y adjuntar las capturas de la sección 3.
5. **Plazo**: 6 días hábiles (guía v8) desde el ingreso del ticket. Las observaciones se responden por la Mesa de Servicio.

Requisitos previos de infraestructura (pendientes): DNS y TLS de `digital.slepvalparaiso.gob.cl`, Nginx que enrute `/auth` y `/api` a la API bajo el mismo origen, base de datos de producción con la migración `user_sessions` y usuarios habilitados cargados.
