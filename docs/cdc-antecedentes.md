# CDC: antecedentes mensuales, medios de verificación y revisión de Planificación

Implementa la propuesta «CDC · Propuesta ajustada para Informática» (15 de diciembre de 2026). Los indicadores no están fijos en el código: los fija el decreto y Planificación los carga por Excel (ver `planificacion-control-gestion.md`, «Carga de catálogos desde Excel»).

## Pantallas (Planificación → CDC)

| Pantalla de la propuesta | Qué hace |
|---|---|
| Carátula | Convenio, año de evaluación, equipo responsable, «Ver resolución (REX)» (texto de la hoja `Plan`) y perfil de la persona (Responsable de reporte o Planificación). Tres pestañas: Cargar antecedentes, Revisión de Planificación (solo Planificación) e Historial. |
| 1. Listado de indicadores | Por indicador: meta, ponderación, avance (meses enviados, medios por cargar, devueltos) y dos accesos: Cargar reporte mensual y Cargar medios de verificación. Descargar matriz (Excel). Carga de reportes mensuales desde Excel. |
| 2. Ficha del indicador | Solo lectura, completa (objetivo, meta, fórmula, numerador y denominador, medios con periodicidad y plazos, notas técnicas). Volver conserva lo que se estaba editando. |
| 3A. Reporte mensual | Un registro por mes: numerador y denominador obligatorios, resultado automático, comentario opcional. Se guarda mes a mes y se envía a revisión mes por mes. Los enviados quedan en lectura salvo devolución; los futuros se habilitan según calendario. |
| 3B. Medios de verificación | Todos los medios del indicador, cada uno con periodicidad, plazo y estado propios. Uno o varios archivos por medio y plazo (hasta 10). Reemplazar crea versión nueva y conserva las anteriores. |
| 3C. Monitoreo de Planificación | El reporte del equipo en solo lectura y, al lado, numerador y denominador efectivos de Planificación, con versiones. No modifica el reporte original. |
| 4. Revisión de Planificación | Contadores por estado; revisión por medio y por reporte con observaciones y plazo de subsanación; guardar revisión, devolver con observaciones y finalizar (no se puede finalizar como validada una entrega con observaciones pendientes). Reabrir un validado (solo Planificación, con el motivo). |
| 5. Historial | Versiones por mes (estado, resultado, revisión), monitoreos, medios con sus versiones de archivo, y al abrir una versión sus actuaciones y documentos. |

## Respuesta de Planificación (correo de Claudia Oyarzún, diciembre de 2026) y qué se implementó

| Tema | Lo que se pidió | Cómo quedó |
|---|---|---|
| Calendario | Reportar a mes vencido; plazo mensual parametrizable; al vencer, «pendiente o atrasado» sin impedir el ingreso; correo mensual a los responsables | Un mes se habilita el día 1 del mes siguiente. Planificación fija el día límite (por defecto el 15 del mes siguiente) en **Convenio y parámetros**. Pasado el plazo el mes figura como **atrasado** (listado, reporte, campana), pero se puede seguir ingresando. Recordatorio mensual por correo (ver abajo). |
| Medios de verificación | Exigibles según los plazos de las notas técnicas; carga anticipada (borradores); su falta no bloquea el envío; hasta el 15 de enero del año siguiente para completar | La exigibilidad sigue los plazos del catálogo. Se puede cargar antes del plazo. Nada bloquea el envío del mes. Hay una **fecha de cierre de antecedentes** (por defecto 15 de enero del año siguiente, ampliable por Planificación); pasada esa fecha solo se corrige lo devuelto con plazo de subsanación vigente. |
| Bloqueo | Planificación puede bloquear temporalmente la edición mientras revisa y habilitarla cuando haya observaciones | En **Convenio y parámetros → Bloqueo temporal**: todo el convenio, un equipo o un indicador, con una nota. Mientras dure, el equipo no guarda, envía ni carga archivos (la revisión de Planificación sigue). Al habilitar se avisa por correo a quienes reportan. Queda en el historial. |
| Revisión | Devolución individual por medio; solo Planificación reabre un mes validado, con el motivo y plazos de subsanación | Se mantiene la revisión por medio y por reporte. **Reabrir** exige el motivo (mínimo 5 caracteres) y admite un plazo de subsanación: el mes vuelve al equipo como devuelto (se corrige con una versión nueva) y se les avisa. El equipo nunca modifica un mes validado. |
| Monitoreo | Los equipos ven todos sus reportes, medios, historial y observaciones; cálculo del resultado efectivo, avance acumulado anual, % de la meta, cumplimiento ponderado y global por equipo; se usa el último resultado validado; la evaluación final es de Auditoría | Pestaña **Resultados** para todos (cada equipo ve sus indicadores). Solo cuenta lo **validado**. Ver fórmulas abajo. Siempre se indica que es referencial y que la evaluación final corresponde a Auditoría. |
| Reporte a la DEP | Reporte consolidado de numerador y denominador | **Descargar reporte consolidado para la DEP (Excel)** en Resultados (Planificación): numerador y denominador validados mes a mes, acumulado, resultado, cumplimiento y ponderado, y hoja por equipo. |
| Equipos y perfiles | Asignación de responsables, revisores y permisos administrable por Planificación | Ya existe: Planificación → accesos por instrumento (CDC), por indicador. La visación previa de las jefaturas queda pendiente de confirmación (no se construyó). |
| Nuevo período y migración | Nuevo período con una plantilla nueva, sin perder los años anteriores; adjuntar la resolución de cada año y sus modificaciones; confirmar el estado de validación antes de migrar | Cargar el libro de catálogo con otro código (por ejemplo `CDC-2028`) crea un convenio nuevo y deja intacto el anterior; el selector de año los separa. **Resolución y modificaciones**: Planificación adjunta el PDF de la resolución del año y cada modificación (número, fecha, qué cambia); quedan registradas. La carga de reportes desde Excel pide **elegir el estado**: borrador (lo habitual) o ya validados (migración; solo con la revisión del indicador). Al volver a cargar el catálogo se conservan los parámetros, las resoluciones y los bloqueos. |
| Archivos | Sin videos; PDF de 100 a 300 páginas | El límite de los medios de verificación y de la resolución sube a **80 MB** por archivo (antes 10 MB). No se admite video. Nginx admite hasta 90 MB en `/api/v1/planning/cdc` (ver «Puesta en marcha»). |
| Avisos | Sin resumen semanal; solo recordatorio mensual y reporte consolidado | No hay resumen semanal. Recordatorio mensual (script con cron) y reporte consolidado para la DEP. |

### Cálculo de resultados
- **Resultado oficial**: el último mes **validado** por Planificación (un mes reportado, devuelto o reabierto no cuenta hasta que se valide).
- **Avance acumulado anual**: por defecto, el último mes validado (el numerador de cada reporte ya acumula lo cumplido en el año, como pide la fórmula de los hitos). Si un indicador debe sumar los meses (columna **Acumulado anual** del libro de catálogo: `ULTIMO` o `SUMA`), se suman los numeradores y los denominadores de los meses validados.
- **Resultado** = numerador ÷ denominador × 100 (según el tipo de cálculo del indicador).
- **Cumplimiento de la meta** = resultado ÷ meta (valor numérico), con tope de 100 %.
- **Cumplimiento ponderado** = cumplimiento × ponderación del indicador.
- **Cumplimiento global del equipo** = suma de los ponderados de sus indicadores. Si falta algún resultado validado, el global es parcial y se indica. Se muestra el tramo referencial del incremento (≥ 90 %: 8 %; ≥ 75 %: 4 %, según la resolución) solo cuando todos los indicadores tienen resultado.
- No se usa el monitoreo propio de Planificación para estos cálculos: se usa lo validado.

## Reglas implementadas
- **Estados del mes:** sin datos, borrador, en revisión (enviado), devuelto, validado. Corregir un mes devuelto crea una versión nueva; la anterior queda.
- **Calendario a mes vencido:** un mes se habilita el día 1 del mes siguiente (el mes en curso no se puede guardar ni enviar). Hora de Chile. Los meses sin enviar después del plazo figuran como atrasados.
- **Medio exigible:** desde el día 1 del mes de su plazo («No exigible todavía» antes), pero se puede cargar antes. Pasado el plazo sin carga: «Plazo vencido». Un medio validado no se cambia; Planificación debe reabrirlo (con motivo).
- **Envío con medios pendientes:** no se bloquea; se avisa qué medios exigibles faltan.
- **Quién puede qué:** administración de Planificación (todo), «reporta» y «revisa» por indicador (InstrumentGrant). El servidor decide siempre. Nadie revisa su propio reporte salvo la administración.
- **Parámetros** (por convenio, en `meta.cdc.settings`): día límite mensual (1 a 28, por defecto 15), fecha de cierre de antecedentes (por defecto 15 de enero del año siguiente) y día del recordatorio (por defecto 1).
- **Avisos:** al enviar un mes, a quienes revisan; al devolver o reabrir, a quienes reportan ese indicador; al habilitar la edición, a quienes reportan. En la campana: meses sin enviar (con «atrasado»), medios por cargar, devueltos por corregir y entregas por revisar.
- **Archivos:** PDF, Word, Excel, PowerPoint, PNG o JPG, hasta 80 MB cada uno y 10 por medio. Se valida el contenido, no solo la extensión.
- **Carga desde Excel de los reportes:** plantilla descargable, vista previa con errores y elección explícita del estado (borrador o ya validados). Los borradores nunca se envían solos; los meses ya enviados, futuros o bloqueados se omiten.

## Puesta en marcha de estos cambios
1. **Despliegue**: no hay migración nueva (los parámetros, bloqueos y resoluciones viven en los datos del convenio).
2. **Nginx**: se agregó un bloque para `/api/v1/planning/cdc` con `client_max_body_size 90m`. El deploy recrea el contenedor web con la configuración nueva; no hace falta recargarlo a mano. Cloudflare corta las cargas de más de 100 MB, por eso el tope es 80 MB.
3. **Recordatorio mensual**: programar una vez al día (el script envía una sola vez al mes por convenio, desde el día fijado por Planificación):
   ```
   0 8 * * * cd /opt/slep-digital/app && RELEASE=$(cat /opt/slep-digital/release.prod) docker compose -f infra/compose/docker-compose.yml run --rm --no-deps api-prod node dist/scripts/cdc-recordatorio.js >> /var/log/slep-cdc-recordatorio.log 2>&1
   ```
   Probar sin enviar: agregar `--prueba`. Para repetir un envío: `--forzar`. Planificación también puede enviarlo a mano desde «Convenio y parámetros».
4. **Columna nueva del catálogo**: «Acumulado anual» (`ULTIMO` o `SUMA`, opcional). Sin ella se usa `ULTIMO`.

## Qué falta definir con Planificación
1. **Visación previa de las jefaturas** (queda pendiente de su confirmación): si el equipo debe pasar por la jefatura antes de enviar.
2. **Acumulado anual de cada indicador**: confirmar si el numerador mensual ya es acumulado del año (`ULTIMO`, lo que hoy se asume para los indicadores de hitos) o si es el del mes (`SUMA`), indicador por indicador.
3. ~~Meta numérica y ponderaciones~~ **Cerrada para 2027**: vienen en el Anexo 1 de la REX 05844/2026 y en el libro Indicadores_FH_PAL_CDC_2027.xlsx (hoja CDC). Las ponderaciones suman 100 % por equipo.
4. **Estado de los reportes anteriores** que se migren (borrador o validados): hay que confirmarlo antes de cargar; la plataforma lo pide.
5. **Día límite mensual y día del recordatorio**: se parte con 15 y 1; Planificación los ajusta.
6. **Fecha de cierre de antecedentes** de cada convenio (se parte con el 15 de enero del año siguiente).
7. **Equipos y responsables**: la REX 05844/2026 trae la nómina por equipo (Anexo 2, con datos personales; no se guarda en el repositorio). Falta la resolución de equipos (04433/2026) para cargar los accesos.
8. **Tramo del incremento**: hoy se muestra solo como referencia; confirmar si Planificación quiere verlo.
9. **Qué cuenta como «cumplido» con indicadores sin meta numérica** (por ejemplo literales o de variación) y cómo se pondera cuando un equipo no suma 100 %.

## Carga del libro oficial del convenio
El importador acepta directamente el libro oficial (hojas FH, PAL, CDC y ADP II). Convierte solo la hoja CDC en un plan `CDC-<año>`, con un indicador por fila (`CDC-2027-01`…), su equipo, meta, ponderación, fórmula, notas técnicas y medios de verificación.
- Los medios se separan por su numeración. Plazo supuesto: «avance» al 30 de junio; los demás, a la fecha de cumplimiento. Planificación lo ajusta después.
- El libro no indica el acumulado anual de cada indicador; queda vacío (se asume `ULTIMO`) hasta que Planificación lo confirme.
- El libro trae numerador y denominador con «-»: se reportan mes a mes en la plataforma.
- La hoja ADP II es otro instrumento (convenio de la Jefa de Gestión de Personas) y no se carga aquí. PEL sigue «en construcción» (borrador en febrero, formalizado en agosto).
- La carga también lee libros que Excel abre pero `exceljs` no (prefijo `x:` de Open XML).
## Pendiente de construir
- Visación previa de las jefaturas (si se confirma).
- Marcar indicadores inactivos al cambiar el decreto dentro del mismo año.