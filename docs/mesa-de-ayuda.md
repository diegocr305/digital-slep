# Mesa de ayuda TI

Módulos `mesa_ayuda` (solicitudes) y `mesa_ayuda_admin` (configuración), en `/mesa-ayuda`. La versión 1 atiende solo a Tecnologías de la Información (TI) y solo a personas internas del Servicio. Las colas de Infraestructura y Servicios Generales ya no se crean con el catálogo sugerido; las que existan se pueden apagar.

## Quien solicita
- Elige el tipo de solicitud (cambio de contraseña, correo, cuenta nueva, Office, visita técnica, etc.). Cada tipo trae su propio formulario con campos obligatorios y opcionales.
- Recibe un código por año (`MA-2026-0001`), ve solo lo suyo, escribe mensajes, adjunta archivos (PDF, Office, PNG, JPG, hasta 10 MB), cancela mientras esté abierta, confirma la solución o la reabre.
- Los tipos con **respuesta automática** (hoy: clave o consulta de la intranet, que remite a `remuneraciones@slepvalparaiso.cl`) se responden y cierran solos. Quien solicita puede reabrirlos.

## Quien atiende
- **Roles por agente:** Agente (atiende), Supervisor (ve todo y el informe) y Lector (solo mira).
- **Alcance de visibilidad:** Todos los tickets de la cola, solo los de sus **grupos** o solo los propios. Los grupos se arman en la administración y se pueden ligar a tipos de solicitud.
- **Respuestas frecuentes:** compartidas (administración) o personales. Se insertan con variables (`{{nombre}}`, `{{codigo}}`, `{{agente}}`…). Al elegir una, puede proponer el estado al enviar (Resuelto, En espera).
- **Firma automática:** cada agente define la suya en «Mi firma y respuestas». Se agrega a las respuestas públicas, no a las notas internas.
- **Claves provisorias:** la marca `{{clave_provisoria}}` se reemplaza con «Generar la clave», una distinta por cuenta (12 caracteres). **No se envían por correo.** Quien solicita las ve dentro de su solicitud autenticada durante 24 horas; después se borran.
- **Copia al equipo:** cada solicitud nueva y cada respuesta de quien solicita avisa a los agentes de la cola (no a los lectores). Mientras no haya buzón, el envío queda auditado como `mail.skipped`.

## Plazos (SLA)
- Se miden en **minutos hábiles**: calendario por cola (inicial lunes a viernes 07:30 a 19:00) y feriados de la tabla `Holiday`.
- Política por prioridad, con primera respuesta y resolución. Valores iniciales (minutos hábiles, provisorios): Urgente 60/240, Alta 120/480, Media 240/1440, Baja 480/2880. Cada tipo puede tener plazos propios.
- Se pausa en «Esperando respuesta» y se recalcula al cambiar la prioridad. La bandeja filtra «Vencidos».
- Informe para supervisión: totales, cumplimiento de plazos, por tipo y por agente.

## Trazabilidad para importar desde Freshdesk
`Ticket` guarda `source`, `externalId` (único con `source`), `externalRequester` y `schoolRbd`. La importación (versión 3) creará usuarios inactivos como solicitantes y conservará fechas, conversaciones y adjuntos. El código de importación irá en `tools/` con su documentación.

## Auditoría
Crear, tomar, asignar, cambiar estado o prioridad, derivar, cancelar, confirmar, reabrir, generar claves, cambios de firma y de configuración quedan en la auditoría. Las claves generadas no se registran.

## Versiones siguientes
- **V2:** ficha del establecimiento y formulario para escuelas, con ClaveÚnica o correo institucional. Exige un rol limitado, porque hoy los módulos sin `roles` los ve todo usuario autenticado.
- **V3:** importación desde Freshdesk.
- Correo entrante como ticket y avisos por correo, cuando exista el buzón.

## Decisiones pendientes
Ver `docs/mesa-ayuda-checklist.md`.
