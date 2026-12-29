# Mesa de ayuda: correo de tecnología

Estado: **la salida de correo está construida y se activa con variables de entorno; la entrada (correo a ticket) es de una versión futura.**

## 1. Activar los avisos por correo (salida)

Sin configuración, cada aviso queda en la auditoría como `mail.skipped` y no se envía nada. Para activarlos, en el archivo de entorno de cada ambiente (QA primero, luego producción):

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=digital@slepvalparaiso.cl
SMTP_PASS=<contraseña de aplicación de 16 caracteres>
MAIL_FROM=SLEP Digital <digital@slepvalparaiso.cl>
```

La contraseña **no** se escribe en el repositorio, en el chat ni en un correo.
En el archivo de entorno los valores van **sin comillas** (`MAIL_FROM=SLEP Digital <digital@slepvalparaiso.cl>`): el contenedor las tomaría como parte del texto.

**Espera entre correos (opcional, recomendada en producción):**

```
MAIL_SPACING_MIN_S=3
MAIL_SPACING_MAX_S=7
```

Entre un aviso y el siguiente de una ráfaga pasan entre 3 y 7 segundos, al azar, y los envíos salen de a uno. Un correo que llega con el servidor en reposo sale de inmediato, sin esperar. Con los dos en `0` (valor por defecto) no hay espera. Alcanza a los avisos de la mesa de ayuda, las asignaciones y el resumen de pendientes; **no** a los códigos de verificación de OIRS, que alguien espera en pantalla.

**Límites de Google Workspace por casilla** (se aplican en un período móvil de 24 horas): 2.000 mensajes por día, 3.000 destinatarios únicos por día y 100 destinatarios por mensaje enviado por SMTP. Con una espera media de 5 segundos salen unos 700 correos por hora como máximo: sirve para avisos, no para un correo por cada marca de 5.000 personas. Un comprobante por correo para todo el personal requiere un servicio de envío masivo (por ejemplo SMTP relay de Google, con sus propios límites, o un proveedor transaccional).

**Recomendación:** usar una casilla solo para enviar (`digital@`) y dejar `tecnologia@` para recibir solicitudes cuando exista el correo entrante. Así un problema de envío no afecta la bandeja de TI. Como administrador del Workspace, verifique también que el dominio tenga SPF, DKIM y DMARC activos para que los avisos no caigan en spam.

**Cómo obtener la contraseña de aplicación** (lo hace quien administra el Google Workspace):
1. Entrar a la cuenta `digital@slepvalparaiso.cl` (la casilla solo para enviar avisos).
2. Activar la verificación en dos pasos (Seguridad). Sin ella, Google no ofrece contraseñas de aplicación.
3. Seguridad → Contraseñas de aplicaciones → crear una con el nombre «SLEP Digital».
4. Si la opción no aparece, el administrador del Workspace la tiene bloqueada: debe permitirla en la consola de administración.

**Qué se envía:** copia al equipo cuando entra una solicitud nueva o responde quien solicita, aviso al solicitante cuando le responden o le resuelven, y aviso a quien recibe una asignación. Las claves provisorias nunca van por correo.

**Quién recibe:** solo direcciones de `MAIL_ALLOWED_DOMAINS` (por defecto `slepvalparaiso.cl`). Si las escuelas usan otro dominio y deben recibir avisos, se agrega ahí.

**Cómo probar en QA:** reiniciar la API de QA, crear una solicitud con un usuario de prueba que tenga correo `@slepvalparaiso.cl` y comprobar que llega el aviso al equipo. En la auditoría debe aparecer el envío y no `mail.skipped`.

**Antes de producción:** probar en QA, y avisar a TI que la casilla `tecnologia@` empezará a enviar desde la plataforma (puede aparecer en la carpeta de enviados).

## 2. Correo entrante como ticket (versión futura)

Objetivo: que un correo a `tecnologia@slepvalparaiso.cl` cree una solicitud, y que las respuestas por correo se sumen a la solicitud correcta.

Decisiones ya tomadas:
- **Solo remitentes de `slepvalparaiso.cl`.** Correos de otros dominios no crean tickets y reciben un aviso de rechazo.
- **Contraseña de aplicación** de la misma casilla, leída por IMAP (`imap.gmail.com:993`).

Diseño propuesto:
1. Un proceso programado (cada 2 a 5 minutos) lee los correos no leídos de la bandeja de entrada.
2. **Respuesta a un ticket existente:** si el asunto trae el código (`MA-2026-0001`) y el remitente es quien solicitó o quien atiende, el texto se agrega como mensaje de la solicitud, sin la cita del correo anterior ni la firma.
3. **Ticket nuevo:** si no hay código, se crea en una cola y categoría fijas («Otra consulta de TI»), con el asunto como título y el cuerpo como descripción. El remitente debe ser un usuario activo (se busca por correo); si no existe, se rechaza con aviso.
4. **Adjuntos:** los mismos tipos y tamaños que en el portal (PDF, Office, PNG, JPG, WebP, video corto), hasta 5 por correo. Lo demás se descarta y se avisa en el ticket.
5. **Evitar bucles y ruido:** se ignoran rebotes, respuestas automáticas (`Auto-Submitted`, `Precedence: bulk`), correos de la propia casilla y duplicados (por `Message-ID`, guardado en el ticket). Un límite de correos por remitente y hora evita el abuso.
6. Todo queda en la auditoría y el ticket muestra `source = CORREO` (el campo ya existe).

Lo que falta para construirlo: una librería IMAP (`imapflow`) y de lectura de mensajes (`mailparser`), la tabla de `Message-ID` procesados, y decidir cola y categoría por defecto.

## Ver qué correos salieron

La auditoría todavía no tiene pantalla. Para ver los últimos envíos (hora, si salió, se omitió con su motivo o falló, tipo de aviso y correo con la mitad oculta):

```
sudo bash -c 'cd /opt/slep-digital/app && RELEASE=$(cat /opt/slep-digital/release.qa) docker compose -f infra/compose/docker-compose.yml run --rm --no-deps api-qa node dist/scripts/mail-log.js --ultimos 20'
```

Para producción, `release.prod` y `api-prod`. Motivos de omisión frecuentes: `smtp_not_configured` (falta `SMTP_*` en el entorno de la API: hay que desplegar), `no_email` (la persona no tiene correo cargado), `domain` (correo fuera de `MAIL_ALLOWED_DOMAINS`), `inactive` (usuario inactivo).

## Quién recibe un aviso

| Momento | Recibe |
|---|---|
| Se crea una solicitud | La persona que la creó (confirmación con su código; si la respuesta es automática, recibe esa respuesta en su lugar) y el equipo que atiende la cola, salvo quien la creó |
| Alguien de la mesa responde o resuelve | La persona que creó la solicitud |
| La persona responde | Quien atiende la solicitud |
| Se asigna una solicitud | Quien la recibe |

## Comprobante de marcaje por correo

Cada marca automática (celular con QR o tableta) envía a la persona, en su correo institucional, un aviso con la fecha, la hora, el lugar, la vía y un número de comprobante (`C-` más 10 caracteres de la huella de la marca). Las marcas de contingencia no lo envían. Gestión de Personas lo activa o apaga en Administrar marcaje → Sede y geocerca («Enviar por correo el comprobante de cada marca»); viene activado.

- **Sale de inmediato**: no pasa por la espera aleatoria de `MAIL_SPACING_*`.
- **Tope diario**: `MARCAJE_RECEIPT_MAX_24H` (por defecto 1.000 comprobantes en 24 horas) protege la cuota de la casilla (Google permite 2.000 correos por día). Pasado el tope, la marca se registra igual y queda `mail.skipped` con el motivo `tope_diario`.
- **No sale** si la persona no tiene correo cargado (`no_email`), si no es de un dominio de `MAIL_ALLOWED_DOMAINS` (`domain`) o si falta `SMTP_*` (`smtp_not_configured`).
- Con el personal de producción de la administración central (cientos de personas) alcanza con una casilla. Para el personal de los establecimientos (unas 5.000 personas con dos marcas al día) no alcanza: ahí hay que usar un servicio de envío masivo o dejar el comprobante solo en pantalla y en «Mis marcas».