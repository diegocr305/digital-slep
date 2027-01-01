# Manual de pruebas de SLEP Digital

Para quienes prueban la plataforma en el ambiente de pruebas (QA). Cada guion dice qué hacer y qué debería pasar. Si lo que ve es distinto, es un hallazgo: anótelo con el formato de la sección 9.

## 1. Antes de empezar

- **Dirección:** https://digital-qa.slepvalparaiso.gob.cl (producción es otra: no use datos reales aquí).
- **Ingreso:** con la cuenta que le indique TI. Si le pide volver a ingresar para firmar, hágalo: es una medida de seguridad.
- **Datos:** todo lo que cargue o firme en QA es de prueba. No use RUN, nombres ni documentos reales de estudiantes.
- **Qué perfil necesita cada persona** (lo asigna TI en «Usuarios» o «Módulos y accesos», salvo lo que se indica):

| Área | Quién prueba | Perfil o acceso |
|---|---|---|
| Planificación | Equipo de PyCG | Perfil Planificación y Control de Gestión; en ADP II, «reporta» y «revisa» desde Planificación > Accesos |
| Jurídica | Abogados y administración de Jurídica | Perfiles Jurídica y Jurídica (administración); equipo y submódulos desde «Administrar Jurídica» |
| Gestión de Personas | GDP y funcionarios | Perfil Gestión de Personas; los funcionarios ya entran con su perfil |
| TI | TI y un director de prueba | Perfil de TI; un usuario de establecimiento cargado en «Establecimientos» |
| Presupuesto | Presupuesto y un requirente | Perfil Presupuesto; firmantes en «Administrar Presupuesto» |
| Solicitudes | Mejora Continua y ATP | Revisor definido en «Administrar solicitudes» |

- **Dos personas por flujo:** en casi todos los trámites quien pide no puede aprobar lo suyo. Necesitará dos cuentas o dos personas conectadas a la vez (use ventanas de incógnito).

## 2. Todas las áreas: lo básico

1. Ingrese y revise el menú: solo debe ver lo que le corresponde.
2. Abra «Subrogancias» y registre una ausencia propia con un reemplazante. Debe ver quién actúa hoy.
3. Pida un permiso (ver sección 5) mientras su jefatura tiene una subrogancia: la solicitud debe llegar al reemplazante y el documento debe decir «(S)».
4. Termine la subrogancia: lo pendiente vuelve a la jefatura titular.
5. Revise «Organigrama» (si tiene el perfil): los cargos vacantes aparecen como «Cargo vacante. Lo ejerce … (S)».

## 3. Planificación y Control de Gestión

**ADP II (nuevo, `Planificación > ADP II`)**
1. Como administración: en la pestaña «Documentos y medios», cargue la resolución (REX) del convenio y revise la lista de medios de verificación de un indicador. Debe verse el enlace «Ver resolución (REX)» en la carátula.
2. Como directivo informante: elija el convenio, un año de gestión y un hito. Las fechas del período deben cambiar al cambiar la selección.
3. Abra «Ficha del indicador»: solo lectura, con el año seleccionado destacado.
4. Pulse «Cargar antecedentes»: escriba numerador y denominador (el resultado se calcula solo). Cargue un archivo por cada medio con su nombre; vuelva a cargar uno para «Reemplazar»: la versión anterior debe seguir visible.
5. Marque «¿Aplica supuesto?» en «Sí», guarde y cargue el informe. En «No», esos controles se ocultan.
6. «Guardar antecedentes» y «Volver a indicadores»; luego «Enviar entrega a revisión». La entrega ya no debe poder modificarse.
7. Como revisor: pestaña «Revisión de Planificación». Observe un indicador, «Devolver para corregir» y verifique que el directivo vea la observación y pueda corregir y reenviar. Después «Finalizar la revisión».
8. **«Propuesta de calificación» y «Vista preliminar de la calificación» (versión de prueba, solo en QA).** Las ve activas quien administra o revisa Planificación. Calculan **sin guardar nada** lo que el directivo informó, con una regla **provisoria** (proporcional a la meta, tope 100 %, ponderada). Revise que: (a) el cumplimiento y el resultado final calzan con lo cargado; (b) un indicador sin antecedentes deja el resultado **parcial** y lo nombra; (c) en el hito de seis meses avisa que el cálculo es solo referencial (la calificación se prepara en el hito anual); (d) cada pestaña termina con el recuadro «Qué falta de Planificación para ajustar esta etapa». No incluyen evaluación de la jefatura, aceptación de supuestos ni firma. En producción siguen desactivadas.

**CDC (Planificación → CDC; ver `docs/cdc-antecedentes.md`)**
0. **Carga del convenio 2027:** en «Cargar convenios y catálogos» suba el libro oficial (Indicadores_FH_PAL_CDC_2027.xlsx) y pulse «Vista previa». Deben aparecer 9 indicadores en 3 equipos (Gestión Estratégica, Gestión Educativa y Gestión Técnico-Operativa), con metas 98/98/98/98/98/60/98/60/98 y ponderaciones que suman 100 en cada equipo, y 3 medios por indicador. Sin errores. Confirme, y adjunte después el PDF de la REX 05844/2026 en «Resolución y modificaciones».
1. Como Planificación, en «Convenio y parámetros» fije el día límite mensual (por ejemplo 15) y la fecha de cierre. Confirme que se guardan y que el listado muestra el mes vencido como «atrasado» pasado el plazo.
2. Como responsable de reporte: el mes en curso **no** se puede guardar ni enviar; el mes anterior sí (se habilita el día 1 del mes siguiente). Guarde un borrador con numerador y denominador y compruebe que el resultado se calcula solo; luego envíelo a revisión.
3. Cargue medios de verificación: uno o varios archivos por medio, reemplace uno y verifique que la versión anterior sigue en el historial. Pruebe un PDF grande (por ejemplo 50 MB): debe aceptarse (tope 80 MB); un video debe rechazarse.
4. Envíe el mes con un medio exigible sin cargar: debe avisar qué falta, pero **no** bloquear el envío.
5. Como Planificación, devuelva un medio con observación y plazo de subsanación. El equipo debe ver la observación, corregir con una versión nueva y reenviar. Valide el mes.
6. **Reabrir un mes validado:** pida el motivo (mínimo 5 caracteres) y un plazo; el mes vuelve al equipo como devuelto y se le avisa por correo. El equipo no puede modificar un mes validado.
7. **Bloqueo temporal:** bloquee un indicador (o un equipo). El equipo no debe poder guardar, enviar ni cargar archivos; Planificación sí revisa. Al habilitar, llega el aviso. Queda en el historial.
8. **Resultados:** solo cuentan los meses validados; compruebe el acumulado anual, el % de la meta (tope 100 %), el cumplimiento ponderado y el global del equipo, y que dice que es referencial (evaluación final: Auditoría). Un indicador sin resultado validado deja el global como parcial.
9. Descargue el **reporte consolidado para la DEP** (Excel) y compruebe que los numeradores y denominadores calzan con lo validado, con una hoja por equipo.
10. **Carga de reportes desde Excel:** descargue la plantilla, cargue con errores para ver la vista previa y luego correcta, eligiendo «borrador». Verifique que elegir «validados» pide confirmación.
11. **Resolución y modificaciones:** adjunte el PDF de la resolución del año y una modificación (número, fecha, qué cambia).
12. **Año nuevo:** cargue el catálogo con otro código (por ejemplo `CDC-2028`) y verifique que el año anterior queda intacto y el selector los separa.
13. **Recordatorio mensual:** en QA, ejecute el script con `--prueba`; debe listar a quién enviaría sin enviar nada.

**Otros instrumentos**
- **FH, PAL y PEL:** abra el instrumento, elija el corte, registre un monitoreo con respaldo y revíselo con otra persona (validar u observar).
- **ADP EE:** cargue un convenio de prueba, corrija una meta con respaldo y descargue la ficha.
- **Calendario de actividades** (Planificación → Calendario de actividades, solo administración): cree una actividad con «Nueva actividad» (nombre, fechas, hora, instrumento, tipo, estado, responsable), edítela, márquela completada y elimínela. Compruebe que los plazos mensuales del CDC, el cierre de antecedentes y los cortes con plazo de otros instrumentos aparecen solos (con enlace «Abrir en la plataforma»), que los feriados salen marcados, y que la vista «Agenda» y los filtros por instrumento, estado y texto funcionan.
- **Accesos:** asigne a una persona «reporta» o «revisa» sobre un indicador y confirme que solo ve lo suyo.
- **Cargar convenios y catálogos:** use «Vista previa» antes de importar y revise los avisos.
- Los instrumentos PMG y CGE muestran «En construcción»: faltan las matrices de Planificación.

## 4. Jurídica

1. Como administración, en «Administrar Jurídica»: «Cargar plantillas iniciales», «Sumar al equipo» a una persona y marque sus submódulos.
2. En «Sumarios»: «Abrir expediente» e indique las partes. Designe fiscal y actuario. Una persona ajena al expediente no debe poder verlo.
3. «Registrar hito» (por ejemplo, resolución que ordena el sumario): la etapa debe avanzar y aparecer los plazos en días hábiles.
4. «Programar» una diligencia, luego «Reprogramar» (pide la razón) y «Registrar resultado».
5. «Crear documento» desde una plantilla: edite con el editor de texto, guarde y «Finalizar y generar PDF» (el PDF debe quedar foliado).
6. «Subir» un archivo al expediente y descárguelo: debe quedar en el historial.
7. «Agregar plazo» manual y «Ampliar» uno existente con su razón.
8. Repita lo esencial en «Descargos y recursos» y en el submódulo de procesos judiciales.
9. Revise los pendientes de plazos por vencer en la campana.
- No pruebe con casos reales. Las decisiones del área están en `docs/juridica-checklist.md`.

## 5. Gestión de Personas

**Permisos y feriados**
1. Un funcionario: «Nueva solicitud» de permiso administrativo para dentro de 3 días. Revise el cálculo en vivo y «Crear solicitud y revisar documento».
2. Pruebe una solicitud con menos de 48 horas de anticipación: debe pedir una explicación.
3. La jefatura la ve en «Por firmar» y firma. El responsable del centro firma si corresponde. GDP registra al final.
4. «Descargar documento firmado»: PDF con código QR. Verifique el código en la página pública de verificación.
5. Pruebe «Rechazar solicitud» con motivo y «Anular solicitud»: el saldo se libera.
6. Como GDP: «Importar» saldos (use la planilla de ejemplo), «Guardar festivos» y compruebe que no cuentan como días hábiles.

**Asistencia**
1. Un funcionario: «Justificar horas de asistencia» de un día con marca faltante.
2. GDP: «Rectificación de asistencia»: revise, rechace una y apruebe otra; «Memorándum por unidad» y «Ver consolidado» (CSV). «Cerrar período».

**Organigrama y subrogancias**
1. «Cargar organigrama»: use «Descargar planilla de ejemplo» y la vista previa antes de aplicar.
2. «Organigrama»: expanda, abra una persona y revise su ruta de aprobación y los avisos.

**Marcaje de asistencia (administración central):** tiene su propio manual, con los guiones para funcionarios, Gestión de Personas y TI: `docs/manual-marcaje.md`. Hoy la tableta usa PIN; cuando ClaveÚnica esté certificada la reemplazará.

## 6. TI

**Mesa de ayuda**
1. Como TI: «Administrar la mesa de ayuda» > «Cargar catálogo sugerido de TI» y, en Horario y plazos, «Usar los plazos sugeridos».
2. Como director de establecimiento: «Pedir ayuda a TI» desde su portal. Complete el formulario según el tipo.
3. Como agente: tome la solicitud, responda con una respuesta frecuente, pase a espera, resuelva y verifique los plazos.
4. Como director: responda o reabra («Reabrir la solicitud»).
5. «Informe de la mesa»: cumplimiento de plazos.
6. En «Establecimientos» (administración): importe personal con la planilla de ejemplo y «Habilitar a los directores».

**Inventario**
- «Cargar inventario» con vista previa, «Activos» (ficha y movimientos), «Movimientos y actas» (acta con firma), «Devoluciones» y «Equipos por recuperar».

**Plataforma**
- «Usuarios» y «Módulos y accesos»: asigne un perfil a una persona y confirme que su menú cambia.
- «Auditoría»: cada prueba anterior debe haber dejado su registro.
- «Catálogo de procedimientos»: cambie la versión y el estado de un procedimiento.
- «Administrar solicitudes»: edite un trámite (campos, quién revisa, períodos y carta).

## 7. Presupuesto (CDP)

Siga la compra de prueba de `docs/demo-presupuesto.md`. En resumen:
1. Presupuesto carga los catálogos (ley 2026, imputaciones y PAC) con «Cargar desde archivo» y «Vista previa».
2. Un requirente crea la solicitud (P02, SEP, en el PAC), adjunta bases técnicas y evidencia del PME, y «Guardar y enviar a mi jefatura».
3. La jefatura y el responsable del centro «Visar como…».
4. Presupuesto «Tomar la solicitud», completa el certificado y adjunta el respaldo del saldo (PDF o Excel; el CSV no se acepta). Los avisos de bloqueo deben desaparecer.
5. Elija los firmantes, «Asignar número y enviar a firma».
6. Los firmantes ven «Vas a firmar como: …» y firman. Si es la misma persona en dos calidades, firma dos veces.
7. Descargue el PDF firmado con constancia y exporte el libro de CDP a Excel.
8. Pruebe devolver para corregir y rechazar en cualquier etapa abierta.

## 8. Solicitudes con aprobación (salidas pedagógicas)

1. TI, en «Administrar solicitudes»: «Cargar trámites sugeridos», defina quién revisa en «Salida pedagógica», un período de solicitud y encienda el trámite.
2. Un director: «Solicitudes» > «Nueva solicitud». Fuera del período, debe avisar cuándo abre. Dentro, complete y envíe.
3. El revisor: «Por revisar», «Pedir correcciones» (con motivo). El director responde.
4. El revisor «Aprobar» (pide volver a ingresar si pasó mucho tiempo), emite la carta (folio) y descarga el PDF.
5. «Registrar envío y cerrar» con un número de DocDigital de prueba.
6. Otro establecimiento no debe ver la solicitud.

## 9. Cómo informar un hallazgo

Una fila por hallazgo, en una planilla compartida:

| N.º | Área | Pantalla o menú | Qué hice | Qué esperaba | Qué pasó | Gravedad | Captura |
|---|---|---|---|---|---|---|---|
| 1 | | | | | | Alta, media o baja | |

- **Alta:** impide completar un trámite, muestra datos a quien no corresponde o pierde información.
- **Media:** se puede seguir, pero con un rodeo o un mensaje confuso.
- **Baja:** texto, orden o detalle visual.
- Incluya siempre la hora aproximada y su usuario, sin contraseñas.

## 10. Qué todavía no está (no lo informe como error)

- ClaveÚnica está en certificación: en QA se ingresa de otra forma.
- Los correos no se envían todavía (falta el buzón institucional): los avisos aparecen en la plataforma.
- ADP II: propuesta de calificación y vista preliminar **definitivas**, con evaluación de la jefatura, aceptación de supuestos y firma del Director Ejecutivo (en QA existe una versión provisoria de cálculo).
- Solicitudes: adjuntos en el formulario, verificación pública de la carta y exportar el expediente completo en PDF.
- Presupuesto: numeración definitiva del CDP y etapas posteriores a la emisión.
- PMG y CGE: esperan sus matrices.
