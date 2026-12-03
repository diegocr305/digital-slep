# Ingreso con Google Workspace (cuentas institucionales)

Permite que los funcionarios ingresen con su cuenta institucional de Google mientras ClaveÚnica se certifica, y en adelante como segundo método. Referencias guardadas en `../../manuales/google/`: OpenID Connect de Google y lineamientos de marca con sus recursos oficiales.

## Cómo funciona

1. **Flujo:** OpenID Connect, Authorization Code con **PKCE S256**, `state` y `nonce` aleatorios de un solo uso guardados en la sesión del servidor, y `prompt=select_account`.
2. **Validación del ID token** según la guía de Google:
   - firma con las llaves `jwks_uri` del documento de descubrimiento;
   - `iss` igual a `accounts.google.com`;
   - `aud` igual a nuestro `client_id`;
   - `exp` vigente;
   - `nonce` igual al enviado;
   - `email_verified` verdadero;
   - `hd` y dominio del correo dentro de `GOOGLE_ALLOWED_DOMAINS`.
3. **Acceso:** solo entra quien tiene una cuenta **registrada y activa** en SLEP Digital con ese correo. El correo se compara sin distinguir mayúsculas y debe corresponder a una sola persona. Los intentos denegados quedan en la auditoría con el correo enmascarado.
4. **Botones:**
   - ClaveÚnica muestra "ClaveÚnica" y `aria-label="Continuar con ClaveÚnica"`, como exigen sus lineamientos cuando hay más de un método.
   - Google usa su botón oficial pre-aprobado, sin modificar y con la misma prominencia.
5. **Firma electrónica simple:** se acepta una sesión Google si `FES_ALLOWED_METHODS` incluye `google`. La evidencia queda como `google:workspace`, y la declaración dice "Mi identidad fue verificada mediante mi cuenta institucional de Google Workspace". **Jurídica debe confirmar** si esta vía es aceptable o si la firma debe limitarse a ClaveÚnica (`FES_ALLOWED_METHODS=claveunica`).

## Configuración en Google Cloud (la hace un administrador de Workspace)

1. Entrar a https://console.cloud.google.com con una cuenta institucional y crear el proyecto **SLEP Digital**.
2. **Google Auth Platform** (antes "Pantalla de consentimiento OAuth"):
   - **Branding:** nombre "SLEP Valparaíso Digital", correo de soporte institucional y dominios autorizados `slepvalparaiso.gob.cl`.
   - **Audience: Internal.** Así solo pueden ingresar cuentas de la organización Workspace. Es un control adicional a `GOOGLE_ALLOWED_DOMAINS`.
   - **Data access:** solo `openid`, `email` y `profile`.
3. **Clients → Create client → Web application**, con nombre "SLEP Digital".
   - **Authorized redirect URIs:**
     - `https://digital.slepvalparaiso.gob.cl/auth/google/callback`
     - `https://digital-qa.slepvalparaiso.gob.cl/auth/google/callback`
   - No hace falta "Authorized JavaScript origins": el intercambio se hace en el servidor.
4. Copiar el **Client ID** y el **Client secret** directamente al `.env` del servidor o del equipo de pruebas. **No enviarlos por chat ni correo.**

## Variables

```dotenv
IDENTITY_PROVIDER=session
LOGIN_METHODS=claveunica,google        # o solo google mientras ClaveÚnica no esté certificada
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REDIRECT_URI=https://digital.slepvalparaiso.gob.cl/auth/google/callback
GOOGLE_ALLOWED_DOMAINS=slepvalparaiso.cl
FES_ALLOWED_METHODS=claveunica,google
```

Los usuarios deben tener cargado su **correo institucional** en Administración → Usuarios (columna `correo` del CSV).

## Validado

- 16 pruebas automatizadas con Google simulado y llaves RSA reales: redirección, PKCE, sesión y rechazo por firma ajena, audiencia distinta, token vencido, `nonce` repetido, correo sin verificar, cuenta personal y otro dominio. También el correo no registrado, el `state` reutilizado, el cierre de sesión y la firma simple con Google, permitida o restringida.
- Falta probar con la cuenta real una vez creadas las credenciales.
