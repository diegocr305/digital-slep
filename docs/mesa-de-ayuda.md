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
- Se miden en **minutos hábiles**: calendario por cola (inicial lunes a jueves 07:30 a 19:00 y viernes 07:30 a 18:00) y feriados de la tabla `Holiday`.
- Política por prioridad, con primera respuesta y resolución. Valores sugeridos (minutos hábiles; horario de la cola lunes a jueves 07:30 a 19:00 y viernes 07:30 a 18:00, un día hábil son 690 minutos): Urgente 30/240 (responde en 30 min, resuelve en 4 h), Alta 60/480 (1 h y 1 día), Media 240/1380 (4 h y 2 días), Baja 690/3450 (1 día y 5 días). Tienen plazo propio, por depender de visitas o compras: Creación de cuentas 11 h, Visita técnica y Pedir visita técnica 58 h (5 días), Solicitud de equipo o accesorio 115 h (10 días). «Cargar catálogo sugerido de TI» no pisa lo que ya existe y deja a quien lo ejecuta como supervisor si la cola no tiene; «Usar los plazos sugeridos» (Horario y plazos) sí reemplaza los plazos por prioridad y los de esos tipos.
- Se pausa en «Esperando respuesta» y se recalcula al cambiar la prioridad. La bandeja filtra «Vencidos».
- Informe para supervisión: totales, cumplimiento de plazos, por tipo y por agente.

## Evidencia
Al crear una solicitud o escribir un mensaje se pueden adjuntar hasta **5 archivos**: arrastrándolos a la zona de evidencia, pegando una captura con **Ctrl+V** o eligiéndolos. Se aceptan PDF, Word, Excel, PowerPoint, PNG, JPG y WebP de hasta 10 MB, y videos cortos (MP4, MOV, WebM) de hasta 25 MB. El tipo se valida por el contenido del archivo, no por su extensión. Cada archivo queda como un mensaje «Archivo adjunto» de la solicitud. Si un archivo no sirve, no se guarda ninguno del envío. El proxy permite hasta 60 MB por envío en `/api/v1/tickets`.
## Supervisión
- **Panel de vencimientos** (Informe, primera pestaña): abiertas, vencidas, las que vencen en 2 horas, sin asignar y esperando respuesta, con la carga de cada agente y las listas de lo vencido. Se actualiza cada minuto. Lo ven la administración y quienes supervisan.
- **Reporte mensual** (Informe, tercera pestaña): libro de Excel con resumen de cumplimiento, por tipo, por agente, por establecimiento y el detalle de cada solicitud creada en el mes. No incluye lo importado de Freshdesk ni las duplicadas fusionadas. Cada descarga queda en la auditoría (`ticket.report.export`).
## Fusionar duplicados
Quien atiende una cola puede fusionar una solicitud duplicada en otra de la **misma cola** que siga abierta, escribiendo su código. La duplicada se cierra con un aviso a quien la pidió y queda marcada como fusionada. La otra recibe una nota interna con el asunto y la descripción de la duplicada, que quien solicita no ve. Si quien pidió la duplicada responde que no era lo mismo, la reabre. Las fusionadas no cuentan en los informes ni en el panel.## Trazabilidad para importar desde Freshdesk
Ticket guarda `source`, `externalId` (único con `source`), `externalRequester` y `schoolRbd`. La importación está construida: ver `docs/freshdesk-importacion.md` (códigos `FD-<ID>`, historial, cuentas inactivas para solicitantes nuevos, fuera del informe de plazos).
## Auditoría
Crear, tomar, asignar, cambiar estado o prioridad, derivar, cancelar, confirmar, reabrir, generar claves, cambios de firma y de configuración quedan en la auditoría. Las claves generadas no se registran.

## Establecimientos (V2)
El personal de escuelas y jardines usa el mismo enlace de SLEP Digital, con ClaveÚnica (por su RUN) o con su correo institucional. Solo ve **Inicio**, **Mesa de ayuda** y **Mi establecimiento**.
- **Alta:** en Administrar la mesa de ayuda, pestaña «Establecimientos». Se pega una planilla (
un;nombre;correo;rbd;cargo;telefono), se **revisa** y luego se carga. También se puede habilitar de una vez a los directores vigentes del directorio de Planificación (con revisión previa). Quien ya es funcionario/a no se convierte. Cambiar a alguien de establecimiento reinicia su confirmación. «Quitar acceso» desactiva la cuenta.
- **Identificación:** antes de su primera solicitud la persona confirma su cargo y un teléfono en «Mi establecimiento». Sin eso el servidor rechaza la solicitud (FICHA_INCOMPLETA).
- **Solicitudes:** cada tipo tiene una audiencia (funcionarios, establecimientos o ambos). El catálogo sugerido trae seis tipos para establecimientos (falla de equipo, internet, cuentas y claves, Office, visita técnica, otra consulta). La solicitud queda con el RBD del establecimiento y con el contacto escritos en la descripción. Cada persona ve solo sus solicitudes.
- **Ficha informática:** cualquier persona del establecimiento puede completarla (conectividad, proveedor, velocidad, computadores, notebooks, impresoras, laboratorio, encargado/a, observaciones). Quien atiende la ve dentro de la solicitud.
- **Seguridad:** el perfil ESTABLECIMIENTO es exclusivo. El servidor niega todo lo que no sea la mesa de ayuda y su ficha (lista SCHOOL_ALLOWED_PATHS en uth.ts), y el menú sale del mismo catálogo.
- **Ingreso con correo institucional:** el dominio del correo debe estar en GOOGLE_ALLOWED_DOMAINS. Si las escuelas usan otro dominio, hay que agregarlo en el entorno del servidor. Con ClaveÚnica no hace falta.

## Versiones siguientes
- **V3:** importación desde Freshdesk (construida; falta ejecutarla con los datos reales).
- Solicitudes visibles para todo el establecimiento (hoy cada persona ve solo las suyas).
- Correo entrante como ticket y avisos por correo: ver `docs/mesa-ayuda-correo.md` (la salida se activa con variables de entorno; la entrada es una versión futura).
## Decisiones pendientes
Ver `docs/mesa-ayuda-checklist.md`.

## Importar tickets de Jira

Para probar la mesa con tickets reales (exportación CSV de un proyecto de soporte de Jira, con todos los campos):

```
node dist/scripts/importar-jira.js --archivo "Jira.csv" --por <RUN del administrador>            # simulación
node dist/scripts/importar-jira.js --archivo "Jira.csv" --por <RUN del administrador> --aplicar  # guarda
```

- Cada ticket recibe un código correlativo `MA-AAAA-NNNN` (contador de la mesa), en orden de fecha de creación. La clave de Jira (`SOP-123`) queda como identificador externo y en la nota de origen.
- Los tickets quedan con origen `JIRA`, cerrados si estaban «Finalizada», con las fechas, los comentarios y el autor originales. La resolución de Jira (Listo, Won't Do, Declined, Duplicado, Known Error) queda anotada en la nota de origen.
- El tipo de solicitud se asigna por palabras del asunto (Jira no lo trae): cuentas, claves, intranet, Office, internet, visitas, equipos; lo demás va a «Otra consulta de TI».
- Se omiten los correos automáticos (boletines, notificaciones). `--con-spam` los incluye.
- Las claves provisorias (`Clave Provisoria: …`, `la nueva clave es …` y las claves genéricas conocidas) se reemplazan por «[oculta]» y los RUN se enmascaran. `--rut completo` conserva los RUN.
- Quienes solicitaron se crean como cuentas inactivas (`JI-…`). Los agentes de Jira se asignan solo si su nombre o correo coincide con una cuenta; para el resto use `--agentes agentes.json` con `{ "Nombre en Jira": "RUN o correo" }`.
- Repetir el comando no duplica (se omiten las claves ya importadas). Si se interrumpe, se puede volver a ejecutar; los códigos de lo que falte continúan desde el último.
- No envía correos. Los tickets importados cuentan en listados y reportes (a diferencia de Freshdesk).

## Mesa solo de TI

El catálogo y el formulario ofrecen solo las colas activas. Para dejar solo TI, desactive las demás en Administrar la mesa de ayuda (botón «Apagar la cola» en la ficha de cada cola). Los tickets que ya tenían se conservan.

### Ejecutarlo en QA o producción

El contenedor no ve los archivos del servidor: se suben el CSV y `agentes.json` a `/opt/slep-digital/tmp/`, se montan en el contenedor y se borran al terminar (tienen datos personales).

```
# desde su PC
scp "Jira (2).csv" ubuntu@<servidor>:/tmp/jira.csv
scp agentes.json ubuntu@<servidor>:/tmp/agentes.json
# en el servidor
sudo mkdir -p /opt/slep-digital/tmp && sudo mv /tmp/jira.csv /tmp/agentes.json /opt/slep-digital/tmp/
sudo bash -c 'cd /opt/slep-digital/app && RELEASE=$(cat /opt/slep-digital/release.qa) docker compose -f infra/compose/docker-compose.yml run --rm -T --no-deps -v /opt/slep-digital/tmp:/datos:ro api-qa node dist/scripts/importar-jira.js --archivo /datos/jira.csv --agentes /datos/agentes.json --por <RUN>'
# agregue --aplicar al final para guardar
sudo rm /opt/slep-digital/tmp/jira.csv /opt/slep-digital/tmp/agentes.json
```

`agentes.json` relaciona el nombre que trae Jira con la cuenta de la plataforma (RUN o correo). Varios nombres pueden apuntar a la misma persona; la nota de origen de cada ticket conserva el nombre original de Jira.

### Importar desde la pantalla (sin servidor ni llave)

La administración de la plataforma también puede importar el CSV desde **Administrar la mesa de ayuda → Importar de Jira**:

1. Escriba la asignación de agentes (una línea por persona: `Nombre en Jira = correo institucional`; varios nombres pueden ir a la misma persona) y elija si oculta los RUN y si incluye los correos automáticos.
2. Elija el CSV exportado de Jira (hasta 8 MB) y pulse **Vista previa**. No guarda nada: muestra el total de filas, los tickets nuevos, los ya importados, los correos automáticos omitidos, los avisos (agentes sin cuenta, tipos que no existen en la cola) y los errores.
3. Sin errores, pulse **Importar**. Si cambia alguna opción, hay que volver a hacer la vista previa.

Hace lo mismo que el script `importar-jira`, con las mismas reglas (código correlativo, claves ocultas, repetir no duplica). Solo lo ejecuta quien tiene el rol de administración de la plataforma. Los tickets importados están cerrados: en la Bandeja se ven con el estado «Cerradas y canceladas» o «Todas», y se buscan por el código o por la clave de Jira (por ejemplo `SOP-219`).

### Plazos de lo importado

Lo importado recibe los plazos de la mesa (horario de la cola, feriados, prioridad y tipo de solicitud) calculados desde su fecha de creación, y la primera respuesta es el primer mensaje del equipo. Si se importó con una versión anterior y todo figuraba «vencido» o «fuera de plazo» (el plazo había quedado igual a la fecha de creación), use **Administrar la mesa → Importar de Jira → Recalcular plazos de lo importado**.

## Consulta de casos para informes

**Administrar la mesa → Informe → Consulta de casos** (supervisores y administración). Sirve para respaldar un informe de actividad con los números de ticket de un tema:

1. Elija palabras sugeridas (internet y red, cámaras, office y cuentas, acceso remoto) o escriba las suyas separadas por coma. Busca en el asunto, la descripción y los mensajes; no distingue mayúsculas, pero sí tildes (escriba «cámara» y «camara»). Se puede excluir por palabras, acotar por fechas, estado y cola.
2. Marque los casos que respalda con sus medios de verificación (de entrada quedan todos marcados).
3. Se muestra el cumplimiento de plazos de lo marcado frente al total de la mesa en el mismo período: porcentaje dentro del plazo de resolución y de primera respuesta, y tiempos medianos en horas hábiles. Los tickets abiertos o cancelados no se miden.
4. **Copiar números** deja la lista de códigos (con la clave de Jira entre paréntesis) y **Descargar Excel** entrega una hoja de casos y una de resumen de plazos, sin nombres de solicitantes.
