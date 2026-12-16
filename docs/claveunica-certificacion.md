# Certificación de ClaveÚnica: observaciones y cómo se subsanaron

Trámite en Cerofilas ID N.º 39580405 (solicitud no aprobada). La revisión práctica la hace Gobierno Digital sobre el **sitio de producción** (https://digital.slepvalparaiso.gob.cl): lo corregido debe estar desplegado en producción antes de reenviar.

## 1. Las tres observaciones
| # | Observación | Causa | Corrección |
|---|---|---|---|
| 1 | El botón no cumple los lineamientos (distancia entre el logo y el texto) | El botón usaba el estilo oficial **V 2.0 (octubre de 2024)**. La guía se actualizó el 23-11-2026 a la **V 2.1**: ícono de 21×24 px incrustado, texto en `.texto` y separación distinta. El estilo viejo cargaba el ícono desde un archivo externo de 24×24 | `public/claveunica/css/cu.css` reemplazado por el CSS oficial V 2.1 (sin modificar) y marcado de la sección 06 de la guía. Se retiró el ícono externo. El `<link>` lleva `?v=2.1` para que los navegadores no usen el archivo antiguo guardado |
| 2 | Falta la evidencia donde residen `Client_id` y `Client_secret` (valores de producción visibles) | Se mostró dónde se **usan** las variables (aprobado), pero no dónde se **guardan** con su valor | Captura del archivo de variables de entorno del servidor de producción (sección 3) |
| 3 | Agregar el RUN 15.737.866-K para comprobar el cierre de sesión | Con un RUN no habilitado la plataforma ya cierra la sesión de ClaveÚnica y muestra «Sesión finalizada»; ahora quieren ver el cierre desde adentro | Crear ese usuario en producción (sección 4). El botón «Cerrar sesión» ahora muestra el texto además del ícono |

### Medidas del botón (comprobadas en Chrome con el CSS construido)
Alto 48 px · relleno horizontal 14 px · ícono 21×24 px · separación ícono‑texto 6 px (4 px del ícono + 2 px del texto) · fondo #0F69C4 · esquinas 4 px (`rounded-middle`) · texto Roboto 16 px negrita. Texto: «ClaveÚnica» con `aria-label="Continuar con ClaveÚnica"` (hay otro método de ingreso, Google); «Iniciar sesión» solo si ClaveÚnica fuera el único método.

## 2. Qué no se tocó (ya estaba bien)
`state` aleatorio de 43 caracteres de un solo uso · scope `openid run name` · todos los endpoints en `accounts.claveunica.gob.cl` · llamadas a `token/` y `userinfo/` desde el backend · ingreso a pantalla completa (sin iframe ni ventana emergente) · cierre implícito de sesión cuando el RUN no está habilitado · HTTPS.

## 3. Evidencia de credenciales (observación 2)
Se piden dos imágenes: **dónde se guardan** (esta) y **dónde se usan** (la que ya aprobaron).
1. **Dónde se guardan.** En el servidor de producción, conectado por SSH, ejecutar y capturar la pantalla de la terminal (se ven solo las variables de ClaveÚnica):
   ```bash
   sudo grep '^CLAVEUNICA_' /opt/slep-digital/env/prod.env
   ```
   Debe verse `CLAVEUNICA_CLIENT_ID=<valor de producción>`, `CLAVEUNICA_CLIENT_SECRET=<valor>`, la URI de retorno y la de cierre de sesión.
   - Si prefieres no exponer el secreto completo: `sudo awk -F= '/^CLAVEUNICA_/{ if ($1=="CLAVEUNICA_CLIENT_SECRET") { v=$2; print $1"="substr(v,1,6)"********"substr(v,length(v)-3) } else print }' /opt/slep-digital/env/prod.env` muestra el inicio y el final. Gobierno Digital pide el valor de producción **visible**: si lo rechazan, mostrarlo completo solo dentro del trámite oficial de Cerofilas.
   - **Nunca** copiar el secreto en un chat, correo, ni en Git. La captura se sube solo al trámite de Cerofilas.
2. **Dónde el código lee esas variables** (refuerzo, sin valores): `apps/api/src/config/env.ts` líneas 34 a 38 (declaración) y `apps/api/src/auth/auth.ts` líneas 110 a 115 (las pasa al cliente). Las credenciales no están en el código fuente: el archivo `.env.example` solo trae los nombres vacíos.
3. **Dónde se usan** (ya aprobada): `apps/api/src/auth/claveunica.client.ts`, `exchangeCode` (línea 63 en adelante, `client_id` y `client_secret` en las líneas 65 y 66) y la URL `https://accounts.claveunica.gob.cl/openid/token/` (línea 14); `userInfo` y su URL (línea 15).

## 4. Usuario de prueba para la revisión (observación 3)
En producción, **Administración > Usuarios > Nuevo usuario**:
- RUN: **15.737.866-K** (el dígito verificador es válido).
- Nombre: «Revisión ClaveÚnica (Gobierno Digital)». Correo: el institucional del contacto técnico si el formulario lo pide.
- Perfil: **FUNCIONARIO** (el de menos privilegios que entra a la plataforma; no da acceso a datos sensibles ni a administración).
- Activo. **Desactivarlo cuando termine la certificación.**
Cierre de sesión que van a comprobar: botón **«Cerrar sesión»** del encabezado (ícono y texto): la plataforma cierra su sesión, llama a `https://accounts.claveunica.gob.cl/api/v1/accounts/app/logout?redirect=…` y vuelve a la pantalla de ingreso. No existe un botón oficial de cierre de sesión; la guía solo exige un enlace o botón claramente identificado.

## 5. Antes de reenviar el trámite (orden)
1. Publicar y desplegar en **QA** y revisar el botón en la pantalla de ingreso (Ctrl+F5).
2. Desplegar en **producción** (ver `docs/deployment.md`). Comprobar en producción: la pantalla de ingreso muestra el botón nuevo y el archivo `/claveunica/css/cu.css?v=2.1`.
3. Crear el usuario (sección 4) y probar tú mismo ingresando con ClaveÚnica real y cerrando sesión.
4. Capturar las evidencias (sección 3).
5. En Cerofilas, reenviar el trámite 39580405 con: URL pública del sitio, las capturas y la nota «Se subsanaron las 3 observaciones; RUN 15.737.866-K habilitado con perfil funcionario».
6. El plazo de revisión es de unos 9 días hábiles. Revisar el correo y las carpetas de no deseados (`no-reply@digital.gob.cl`).

## 6. Autoevaluación contra los requisitos de la guía
| Requisito | Estado |
|---|---|
| Botón oficial (V 2.1) | Corregido |
| HTTPS en la aplicación | Cumple |
| Llamada al formulario a pantalla completa | Cumple (enlace de navegación) |
| `state` dinámico | Cumple |
| Secuencia completa, scope `openid run name` y endpoints en `accounts.claveunica.gob.cl` | Cumple |
| Llamadas a `token/` y `userinfo/` desde el backend | Cumple (evidencia aprobada) |
| `Client_id` y `Client_secret` ocultos (variables de entorno) | Evidencia por completar (sección 3) |
| Cierre de sesión (botón visible y llamada al endpoint; también cuando el RUN no está habilitado) | Cumple; usuario de prueba por crear |
