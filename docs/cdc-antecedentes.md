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
| 4. Revisión de Planificación | Contadores por estado; revisión por medio y por reporte con observaciones y plazo de subsanación; guardar revisión, devolver con observaciones y finalizar (no se puede finalizar como validada una entrega con observaciones pendientes). Reabrir un validado. |
| 5. Historial | Versiones por mes (estado, resultado, revisión), monitoreos, medios con sus versiones de archivo, y al abrir una versión sus actuaciones y documentos. |

## Reglas implementadas

- **Estados del mes:** sin datos, borrador, en revisión (enviado), devuelto, validado. Corregir un mes devuelto crea una versión nueva; la anterior queda.
- **Calendario:** un mes se habilita desde el día 1 de ese mes (incluye el mes en curso). Los meses futuros no se pueden guardar ni enviar. Hora de Chile.
- **Medio exigible:** desde el día 1 del mes de su plazo. Antes: «No exigible todavía». Pasado el plazo sin carga: «Plazo vencido». Un medio validado no se cambia; Planificación debe reabrirlo.
- **Envío con medios pendientes:** no se bloquea; se avisa qué medios exigibles faltan.
- **Quién puede qué:** administración de Planificación (todo), «reporta» por indicador (carga y envía), «revisa» por indicador (revisa y monitorea). Se asigna en Planificación → accesos por instrumento (CDC). Nadie revisa su propio reporte salvo la administración.
- **Avisos:** al enviar un mes, a quienes revisan; al devolver, a quienes reportan ese indicador. En la campana y el resumen diario: meses sin enviar (meses anteriores, y el mes en curso desde el día 20), medios por cargar, devueltos por corregir, y entregas por revisar.
- **Archivos:** PDF, Word, Excel, PowerPoint, PNG o JPG, hasta 10 MB cada uno y 10 por medio. Se valida el contenido, no solo la extensión.
- **Carga desde Excel de los reportes:** plantilla descargable, vista previa con errores, y los meses quedan como borrador (nunca se envían solos).

## Qué hay que definir en el demo con Planificación

1. **Cuándo se reporta un mes:** ¿se puede reportar el mes en curso o solo el mes vencido? ¿Hay un día límite de envío cada mes y qué pasa si se pasa (hoy solo avisa desde el día 20)?
2. **Cuándo es exigible un medio:** hoy desde el día 1 del mes del plazo. ¿Otra regla (por ejemplo, 30 días antes)? ¿Se puede adelantar la carga?
3. **Medios exigibles sin archivo:** ¿deben bloquear el envío del mes? Hoy solo avisan.
4. **Unidad de revisión:** hoy se revisa por medio y por reporte, cada uno con su decisión. ¿Prefieren una sola decisión por entrega mensual completa?
5. **Plazo de subsanación:** ¿obligatorio siempre, con máximo de días y qué ocurre al vencer (reclamo, pérdida del medio, aviso)?
6. **Corregir un mes validado:** hoy solo Planificación lo reabre. ¿Quién lo autoriza y se registra el motivo?
7. **Monitoreo:** ¿lo ve el equipo responsable? Hoy no. ¿Cuál es el resultado oficial del indicador: el reportado, el monitoreado o el más reciente? ¿Se calcula el acumulado anual y el cumplimiento de la meta?
8. **Cumplimiento final y bono:** ¿el sistema debe calcular el % de cumplimiento ponderado por indicador y por equipo? No está construido.
9. **Perfiles y equipos:** nombres exactos de los equipos, quién reporta cada indicador, si hay jefatura de equipo que visa antes de enviar, y quiénes revisan en Planificación (¿puede un revisor revisar lo que él mismo cargó por Excel?).
10. **Cambios por decreto:** ¿se carga un libro nuevo con otro código (por ejemplo `CDC-2027-v2`) o se corrige el mismo? Si un indicador deja de existir, ¿se marca como inactivo y conserva su historial?
11. **Resolución (REX):** ¿basta el texto o necesitan adjuntar el PDF de la resolución?
12. **Histórico:** al migrar meses ya reportados en Excel, ¿entran como borrador (hoy) o directamente como validados?
13. **Archivos:** ¿se necesitan videos, enlaces o archivos de más de 10 MB? ¿Nomenclatura obligatoria del nombre del archivo?
14. **Avisos:** ¿recordatorio días antes del plazo, a quién, y resumen semanal para jefaturas?
15. **Historial:** ¿el equipo responsable puede ver todo el historial (hoy sí, sin el monitoreo) o solo lo suyo?

## Qué falta que envíe SLEP para probar con datos reales

- La **resolución o decreto vigente del CDC** con los indicadores completos: código, equipo, objetivo, fórmula, meta, ponderación, notas técnicas, y los **medios de verificación con su periodicidad y sus plazos**.
- El **Excel que usa hoy Planificación** para el monitoreo, con dos o tres meses reales (para armar la plantilla y la migración).
- La **lista de equipos y de responsables** por indicador (nombre y correo institucional) y de quienes revisan en Planificación.
- **Archivos de ejemplo** de cada tipo de medio (anonimizados), para probar formatos y tamaños.
- El **calendario de entregas** del año y las reglas de cumplimiento (cómo se calcula el cumplimiento y el bono).
- Para FH, PAL y PEL: sus Excel o decretos, para armar un libro de catálogo por instrumento con la misma plantilla.

## Pendiente de construir

- Cálculo de cumplimiento anual y ponderado por equipo (depende de la definición 7 y 8).
- Recordatorios con días de anticipación (hoy hay aviso al enviar o devolver, y campana y resumen diario).
- Marcar indicadores inactivos al cambiar el decreto.
- Adjuntar la resolución (REX) como archivo.
