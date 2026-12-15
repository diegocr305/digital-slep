# Presupuesto: solicitudes y emisión de CDP

Análisis para el módulo de Presupuesto de SLEP Digital. Fuentes revisadas (fuera del repositorio, en `sources/presupuesto`): el formulario de solicitud de compra 2026, la planilla «P02 CDP Año 2026», cuatro CDP emitidos en PDF, dos formularios firmados, un TDR, siete hilos de correo y los dos levantamientos internos. Este documento no copia datos personales; nombra cargos, no personas.

## 1. Qué es un CDP y para qué sirve

El **Certificado de Disponibilidad Presupuestaria** acredita que el Servicio tiene recursos para financiar una compra o un acto (licitación, compra ágil, honorarios, contrato). Sin CDP, Compras no puede iniciar el proceso. Lo emite el **Área de Presupuesto de la Subdirección de Planificación y Control de Gestión** y lo firman el profesional o la encargada de Presupuesto y la subdirección de PyCG (titular o subrogante).

Contenido del certificado (plantilla de la hoja «CDP»):
- Número de certificado, fecha de emisión, servicio e identificador del Estado (PE-SER-00605).
- Texto legal con la ley de presupuestos del año.
- Nombre de la actividad (con prefijo de programa, por ejemplo «P02 …»), programa (01 o 02), financiamiento (subvención).
- Folio presupuestario, código BIP o INI, imputación (subtítulo, ítem, asignación y su glosa), año de ejercicio.
- Montos: total contemplado en el presupuesto, comprometido a la fecha, comprometido por este acto y saldo final.
- Distribución por RBD y subvención, con total.
- Observaciones y firmas.

## 2. Cómo funciona hoy

1. El requirente (unidad o establecimiento) llena el **formulario Excel** «Solicitud de requerimiento de compras y/o adquisiciones» y lo envía por correo con el TDR o las bases.
2. Presupuesto revisa por correo: programa correcto (P01 o P02), evidencia PME si es SEP, aprobación UATP, si está en el PAC, montos neto e IVA, anexos completos.
3. Si falta algo, devuelve por correo. El requirente corrige y reenvía otra versión.
4. Presupuesto numera el formulario, lo devuelve **para firma y timbre** de la subdirección requirente (pestañas FORMULARIO y EVIDENCIA PME) y el requirente lo devuelve firmado, a veces en papel («lo dejé en tu escritorio»).
5. Presupuesto emite el CDP (Excel → PDF), lo firman Presupuesto y la subdirección de PyCG, y lo anota en la planilla «Resumen».
6. Presupuesto envía a Compras el paquete: formulario, CDP y TDR. Compras publica la compra ágil o licitación y responde por correo.
7. Comisión Evaluadora registra la etapa CDP de cada licitación en su propio sistema y avisa por correo.

Problemas observados en los correos:
- Formularios sin firma o sin anexo, y dudas sobre **quién tiene el trámite** («sigue tú con la tramitación»).
- Programa equivocado (P01 en vez de P02) y confusión entre **número de formulario y número de CDP** en el asunto de los correos.
- Versiones distintas del mismo documento (TDR con páginas cortadas reenviado).
- Riesgo de **fraccionamiento** revisado a mano consultando a Compras por compras similares.
- Seguimiento solo por correo: el requirente pregunta «¿en qué estado está?».

## 3. Lo que muestra la planilla «P02 CDP Año 2026»

Hoja «Resumen» (libro de CDP), 25 columnas: N.º CDP, fecha, actividad, financiamiento, RBD, nombre, folio presupuestario, subvención, imputación (subtítulo, ítem, asignación), monto a comprometer, observaciones, total presupuestado, comprometido a la fecha, comprometido por el acto, saldo final, código BIP/INI, N.º formulario, N.º requerimiento, N.º compromiso, OC/REX, PAC y otras observaciones.

Perfil del corte revisado:
- 152 CDP con 322 filas: un CDP puede tener varias filas, una por RBD o fuente (11 CDP están distribuidos).
- 342 filas más con número reservado y sin datos.
- 29 folios presupuestarios y 23 imputaciones distintas; el subtítulo 22 (bienes y servicios) concentra casi todo.
- Financiamiento escrito a mano, con combinaciones como «REGULAR / SEP / PIE». RBD «VS» o «AC» para compras del nivel central.
- **Solo 24 filas tienen OC/REX** y 8 tienen N.º de compromiso: el cierre del ciclo con Compras no se registra.
- **39 filas con saldo final negativo**, probablemente en filas de distribución donde el saldo no aplica, o errores. Hay que revisarlo con Presupuesto.
- Los PDF revisados llegan al CDP 292 y la planilla al 153: la planilla entregada es un corte anterior o hay otra planilla vigente.
- Dos CDP sobre el mismo folio e imputación muestran que el «comprometido a la fecha» de uno ya incluye el monto del anterior. El saldo se calcula encadenando los CDP del mismo folio.

Catálogos que trae el formulario (hoja oculta «DATOS»): 66 establecimientos y los jardines VTF (códigos 5101xxx), programas (01, 50 y el P02), subvenciones (REGULAR, PIE, SEP, MANTENCIÓN, JUNJI, FAEP, PRO-RETENCIÓN), causales de trato directo (Art. 10) y compra ágil, y los ID del Plan Anual de Compras (PAC).

## 4. Decisiones del 08-12-2026

Respuestas del equipo sobre el alcance:
1. **Presupuesto** está en la Subdirección de Planificación y Control de Gestión (PyCG), como Área de Presupuesto.
2. **Los establecimientos quedan fuera por ahora.** Canalizan sus compras por su Plan Anual de Compras, que se relaciona con el PME. Las toma UATP y, según el área (por ejemplo computadores), TI u otra unidad como responsable y las demás como apoyo. Aún no está definido si ese esquema se mantiene.
3. **Flujo del nivel central (P01 y P02):** el analista del área hace la solicitud, adjunta las bases técnicas y el formulario (ahora digital); la revisa el encargado del área; la visa el subdirector o jefe del centro de responsabilidad como **última firma**; llega a Presupuesto, donde la revisa el analista de Presupuesto y la encargada. La encargada hoy cumple **dos roles** (encargada de Presupuesto y subdirectora subrogante), así que el sistema muestra siempre **con qué calidad se firma**.
4. **La numeración queda pendiente** de consulta con el área: ver `presupuesto-checklist-area.md`.
5. **El historial se pedirá** al área; no se carga todavía.
6. **Acceso:** el módulo lo ven y usan todos los funcionarios (pedir, visar, firmar). La administración y la emisión son solo del perfil **Presupuesto**.
7. **Alcance:** hasta la **emisión del CDP**. El proceso de compras no se arma en la plataforma: el paquete sigue yendo **por correo** a Compras. El CDP lleva **firma electrónica y trazabilidad** completa.

## 5. Cómo quedó en la plataforma

| Perfil o actor | Cómo se obtiene | Qué hace |
|---|---|---|
| Cualquier funcionario | Ya lo tiene | Crea solicitudes, las sigue, corrige lo devuelto, visa si es jefatura, firma si es firmante |
| Jefatura directa | Del organigrama (`managerId`) | Primera visación |
| Responsable del centro de responsabilidad | Del organigrama (primer subdirector o director hacia arriba) | Segunda visación, la última antes de Presupuesto. Si la jefatura directa ya es el responsable, hay una sola |
| **Presupuesto** (perfil de plataforma nuevo) | Lo asigna la administración o TI en Usuarios | Bandeja, revisión, emisión, libro, catálogos y firmantes |
| Firmantes del CDP | Se registran en *Administrar Presupuesto* con su calidad y vigencia | Firman el certificado como Presupuesto y como Subdirección de PyCG |

Módulos nuevos en el menú: **Solicitudes de CDP** (todos), **Bandeja de Presupuesto** y **Administrar Presupuesto** (solo el perfil Presupuesto).

Reglas de separación: quien hizo la solicitud no la visa, no la revisa ni puede ser su firmante; el analista de Presupuesto que hizo una solicitud no la revisa.

### Flujo

```
Borrador → Jefatura directa → Responsable del centro → Presupuesto → CDP en firma → CDP emitido
```

- **Devolver** (con observación y campos a corregir), **rechazar** y **desistir** en cualquier etapa abierta.
- Cada vez que se envía queda una **versión**. Si el cambio **no es sustantivo** (por ejemplo, agregar la evidencia PME), se **conservan** las visaciones. Si cambia el programa, la subvención, el nombre, los productos o montos, el PAC o las bases técnicas, se **piden de nuevo**.
- Cada acción queda en la **bitácora** con quién, en qué calidad, el motivo y quién sigue. También queda en la auditoría.

### Validaciones del requirente (bloquean el envío)

Bases técnicas o TDR; al menos un producto con precio; evidencia del PME si la subvención es SEP; justificación si la compra está fuera del PAC; código PAC si está en el PAC (y que exista en el catálogo, cuando el catálogo está cargado). El nombre que empieza con «P01» o «P02» distinto del programa elegido solo avisa.

### Emisión

1. Presupuesto toma la solicitud (o se la asignan) y revisa el listado de requisitos.
2. Completa el **borrador del CDP**: folio presupuestario, imputación, año de ejercicio, total presupuestado, comprometido a la fecha y monto del acto, **fuente, fecha y respaldo del saldo acreditado**, y la **distribución por RBD y fuente**. El saldo final se calcula: total − comprometido − monto del acto.
3. **Bloquean la emisión**, y queda registrado: saldo final negativo, distribución que no cuadra con el monto del acto, imputación fuera del catálogo vigente, falta de la ley de presupuestos del año, falta del respaldo del saldo, número repetido, firmante vencido o que es el requirente.
4. **Asigna el número** (propone el siguiente por año y programa; editable), genera el PDF con el formato vigente y lo deja **en firma**.
5. Firman Presupuesto y la Subdirección con **firma electrónica simple** (ClaveÚnica), en ese orden. Cada firma muestra y guarda la **calidad** con que se firma. Un firmante puede devolver el certificado sin firmarlo: vuelve a Presupuesto y conserva el número.
6. Con todas las firmas se agrega la **constancia** (QR, huella SHA-256, firmantes y su calidad) y el CDP queda **emitido**, con verificación pública en `/verificar`.
7. **Rectificar** crea un CDP nuevo que reemplaza al emitido cuando éste se emite; **anular** lo deja sin efecto con su motivo. Los dos quedan en el libro y en la verificación pública.

El **libro de CDP** lista los certificados numerados con filtros y exporta a Excel (CSV, sin fórmulas ejecutables).

### Lo que se reutilizó

Organigrama y cadena de jefaturas, archivos de respaldo (validados por su firma), auditoría, campanita y correos institucionales, el PDF con constancia de firma de permisos y actas, y la verificación pública de documentos.

### Vista previa en PDF (en cualquier momento)
Los documentos se pueden ver en pantalla, sin descargar y sin guardar, en cualquier etapa. Siempre llevan la marca «VISTA PREVIA - SIN VALIDEZ» y no tienen código de verificación: el certificado oficial es solo el que se emite y se firma.
| Dónde | Botón | Qué muestra | Quién |
|---|---|---|---|
| Formulario de la solicitud | Vista previa | La solicitud con lo que lleva el formulario en ese momento, aunque esté incompleta o sin guardar | Quien la está haciendo |
| Solicitud guardada | Ver solicitud | La solicitud en su estado actual, con visaciones y antecedentes adjuntos | Quien puede ver la solicitud |
| Preparación del CDP (Presupuesto) | Vista previa del CDP | El certificado con lo escrito en el formulario (aunque falten datos), con el número sugerido y los firmantes elegidos («Por designar» si aún no) | Presupuesto |
| CDP en firma o emitido | Ver CDP firmado / Ver versión sin constancia | El PDF real, en el visor | Quien ya podía descargarlo |
El visor ofrece «Abrir en otra pestaña» y «Descargar». Para Compras, el documento que se sube a Mercado Público es el CDP firmado (botón «Ver CDP firmado» o «Descargar CDP firmado (PDF)»).
Detalles técnicos: `POST /api/v1/presupuesto/requests/preview`, `GET /requests/:id/preview`, `POST|GET /requests/:id/cdp/preview` (código en `cdp.preview.ts`). La vista previa del CDP no guarda nada ni cambia el estado.
## 6. Qué no está (a propósito)

- **Compras:** el paquete se envía por correo; no hay perfil ni pantallas de Compras, ni registro de OC, REX o compromiso.
- **Control presupuestario automático:** el saldo lo acredita Presupuesto con su respaldo. No hay reserva ni descuento automático. Se evalúa después de definir la fuente oficial.
- **Carga del historial** de CDP: se pidió al área.
- **Establecimientos** como requirentes.
- **Firma electrónica avanzada (FirmaGob):** pendiente de credenciales.
- **Subrogancias de jefaturas** configurables, **visación DAF** de compras fuera del PAC y **alerta de compras similares**: quedan en el checklist.

## 7. Decisiones pendientes

Están en `presupuesto-checklist-area.md`, agrupadas para revisarlas con el área: numeración (CDP, formulario y folio), firma y calidades, visaciones, requisitos, saldo, contenido del certificado, rectificación, entrega a Compras y datos para cargar.

Manual de uso: `docs/manuales/manual-presupuesto.md`.