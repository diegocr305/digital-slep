# ADP II: matriz de monitoreo y respuestas de Planificación

Planificación (Claudia Oyarzún) respondió las consultas de la etapa D y entregó la **matriz de monitoreo** en Excel (`ADP_II_Matriz_Monitoreo.xlsx`, hoja «CONVENIO»). Este documento resume lo que respondió, qué se incorporó y qué sigue abierto.

## 1. Lo que respondió Planificación
| Tema | Respuesta | Qué se hizo |
|---|---|---|
| Medios de verificación | Están en la matriz, por indicador y por año de gestión. | Se cargan desde la matriz (sección 3). |
| Versión del convenio | Rige el **convenio firmado y formalizado por resolución exenta** (REX 04510/2026). Las correcciones remitidas el 01-12-2026 se mantienen **identificadas** mientras no se formalicen. | Se evalúa el firmado. La corrección queda como antecedente: aviso en la ficha del indicador con la fórmula corregida y las fechas propuestas. |
| Responsables | El **directivo titular** es el único habilitado para reportar y cargar (contraparte). Planificación hace la **revisión técnica**. La **jefatura evaluadora** hace la evaluación. | Solo el acceso «Reporta» carga antecedentes: **la administración ya no puede cargar en su nombre en producción** (en QA sí, ver sección 6). «Revisa» es Planificación. La evaluación de la jefatura queda para la etapa D. |
| Reglas de cumplimiento | El Excel trae fórmulas, metas anuales, ponderaciones y notas técnicas. Hay que **parametrizar** las reglas de cumplimiento y el resultado final ponderado. | Núcleo de cálculo parametrizable (sección 4). La regla por defecto es **provisoria**. |
| Indicadores cualitativos | No hay. Todos se reportan con numerador y denominador, según su nota técnica. | Se cierra el punto: no se construye respuesta cualitativa. |

## 2. Qué trae la matriz
Un convenio (Subdirección de Gestión y Desarrollo de Personas, REX 04510/2026, 01-07-2026 a 01-07-2029), con **5 indicadores y 21 medios de verificación**. Las ponderaciones suman 100 %.
| Indicador | Ponderación | Metas año 1 / 2 / 3 | Medios por año (1 / 2 / 3) |
|---|---|---|---|
| SGDP-2026-I1 Sistema integrado de indicadores | 30 % | 100 / 100 / 100 | 2 / 1 / 1 |
| SGDP-2026-I2 Plan de ausentismo (riesgos psicosociales) | 20 % | 100 / 100 / 100 | 2 / 2 / 2 |
| SGDP-2026-I3 Plan de desarrollo directivo | 20 % | 80 / 90 / 100 | 2 / 2 / 2 |
| SGDP-2026-I4 Plan de clima laboral | 15 % | 100 / 100 / 100 | 2 / 2 / 2 |
| SGDP-2026-I5 Plan de transformación digital | 15 % | 100 / 50 / 90 | 2 / 2 / 1 |
La corrección del 01-12-2026 propone otras fechas (03-06-2026 a 03-06-2029) y corrige la fórmula de I5 (dice «Plan de compras»; debe decir «Plan de Transformación digital»). Las demás fórmulas no cambian.
La matriz deja una advertencia que la plataforma respeta: la razón numerador/denominador **no acredita por sí sola las condiciones adicionales** de la nota técnica (por ejemplo, «80 % de indicadores operativos»). La jefatura debe revisarlas y no se inventa una distribución de puntaje entre condiciones.

## 3. Cargar la matriz en la plataforma
Se hace **desde la plataforma, con el Excel tal como lo entregó Planificación**; no hay que convertirlo ni correr scripts.
1. Entrar con un perfil de administración de Planificación (o administrador de la plataforma) a **Planificación > ADP II**, abrir el convenio y la pestaña **Documentos y medios**.
2. En «Matriz de monitoreo (Excel de Planificación)», elegir el archivo `ADP_II_Matriz_Monitoreo.xlsx` y pulsar **Revisar**. No guarda nada: muestra qué cambiaría por indicador (metas, ponderación, condiciones, notas técnicas, medios) y avisa de lo que no cuadra.
3. Si está bien, pulsar **Aplicar cambios**. Queda en la auditoría.
La matriz se carga **sobre un convenio que ya existe** (cargado desde el catálogo): si no existe, la revisión lo dice. Actualiza metas por año, ponderaciones, condiciones por año, notas técnicas, supuestos y medios por año. No cambia las fechas del convenio ni lo que se evalúa (rige el firmado). Repetirlo no duplica nada; un medio que ya tiene archivos nunca se borra (queda desactivado).
Alternativa por consola (solo si no se puede usar la pantalla): `node dist/scripts/adp-matriz.js matriz.xlsx --por <RUN>` simula, y con `--aplicar` guarda.
## 4. Reglas de cumplimiento (parametrizables)
El cálculo está en `apps/api/src/planning/adp-calificacion.ts` y se guarda por convenio en `MonitoringPlan.meta.reglaCumplimiento`. Si no hay regla configurada, rige la **provisoria**, que debe confirmar Planificación:
- **Logro** = resultado / meta del año × 100 (el resultado sale de numerador y denominador).
- **Método** (configurable): `PROPORCIONAL` (cumplimiento = logro, con tope de 100 %), `TODO_O_NADA` (100 si alcanza la meta, 0 si no) o `TRAMOS` (tabla «logro desde X % → cumplimiento Y %»).
- **Supuesto aceptado** por la jefatura: el indicador se da por cumplido (el convenio dice «se aceptará como cumplida»).
- **Resultado final** = Σ (ponderación × cumplimiento) / Σ ponderaciones. Un indicador sin informar deja el resultado **parcial** y se nombra cuál falta. Avisa si las ponderaciones no suman 100.
Aún no hay pantalla para configurar la regla. Solo en QA, las pestañas «Propuesta de calificación» y «Vista preliminar» usan este cálculo en una versión de prueba (sección 7); en producción siguen desactivadas hasta la etapa D.

## 5. Qué sigue abierto
1. **Confirmar la regla provisoria** (proporcional con tope de 100 %, ponderada) o indicar la correcta, incluidos los tramos si los hay.
2. **¿Quién es la jefatura evaluadora** de cada convenio? ¿Es el Director Ejecutivo, que además firma la calificación? Define quién ve la propuesta y qué hace cada actor.
3. **Cómo evalúa la jefatura las condiciones adicionales** de la nota técnica (por ejemplo, el 80 % de indicadores operativos de I1). Propuesta: la jefatura confirma o ajusta el cumplimiento de cada indicador con un fundamento, y queda registrado el cumplimiento informado y el de la jefatura (la hoja «Historial» de la matriz ya tiene esas dos columnas).
4. **Fechas oficiales de cada hito** (corte a 6 meses y evaluación anual): siguen sin respuesta. Las notas técnicas mencionan plazos (por ejemplo, plan aprobado a más tardar en diciembre, informe de cumplimiento en junio).
5. **Las matrices de los demás convenios ADP II.** Esta trae solo uno.
6. **Formalización de la corrección**: cuando salga la resolución, se carga el convenio corregido y se actualizan fechas y la fórmula de I5.
Con 1 a 4 se construye la etapa D: propuesta de calificación calculada, evaluación de la jefatura, vista previa, y firma del Director Ejecutivo (firma electrónica simple con constancia).

## 6. Modo simulación en el ambiente de pruebas (QA)
Para que Planificación pueda probar el proceso completo sin depender del directivo, **solo en QA** (`DEPLOYMENT_ENV=qa`):
- La **administración de Planificación puede cargar antecedentes y enviar la entrega** como si fuera el directivo (en producción solo el acceso «Reporta»).
- Aparece el aviso «Ambiente de pruebas: modo simulación» y el botón **«Reabrir entrega para seguir probando»**. Devuelve una entrega enviada, devuelta o revisada a «En preparación»: **conserva todo lo cargado**, deja el acto en el historial («Reabierta para pruebas») y en la auditoría. Se puede repetir cuantas veces haga falta.
- No hay un bloqueo por fecha: cualquier año de gestión e hito admite carga. Lo que cierra una entrega es haberla enviado a revisión o haber finalizado la revisión; por eso el botón de reabrir.
En producción nada de esto existe: el servidor lo rechaza aunque se intente llamar directamente.

## 7. Versión de prueba de la propuesta y la vista preliminar (solo QA)
Para que Planificación vea números concretos antes de cerrar las definiciones, en QA (DEPLOYMENT_ENV=qa) las dos pestañas se activan para quien administra o revisa Planificación. **No guarda nada** y **no existe en producción** (el servidor responde 404).
- **Qué hace:** toma lo que el directivo informó en la entrega (numerador y denominador), lo compara con la meta del año y aplica la regla (la configurada en el convenio o, si no hay, la provisoria). Muestra el cumplimiento por indicador y el resultado final ponderado; si falta algún indicador, el resultado queda **parcial** y se nombra cuál. Servicio: GET /api/v1/planning/adp-ii/plans/:id/calificacion?year=&hito=; cálculo en calificacionDe (pps/api/src/planning/adp-calificacion.ts).
- **Hito de seis meses:** el cálculo se muestra solo como referencia; la calificación se prepara en el hito anual.
- **Supuestos:** un supuesto informado por el directivo **no se da por cumplido** hasta que exista el acto en que la jefatura lo acepta (no está construido).
- **Qué falta de Planificación:** ambas pestañas terminan con el recuadro «Qué falta de Planificación para ajustar esta etapa»; la lista vive en PENDIENTES_PLANIFICACION y repite los puntos 1 a 4 de la sección 5, las matrices de los demás convenios y la formalización de la corrección.
- **Qué sigue sin existir (etapa D):** evaluación de la jefatura, aceptación de supuestos, guardar la propuesta, firma electrónica simple del Director Ejecutivo y pantalla para configurar la regla.