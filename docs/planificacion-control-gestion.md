# Planificación y Control de Gestión: módulo de monitoreo institucional

Estado: análisis y propuesta (sin código). Fuente: prototipo en Google Apps Script de la unidad, capturas de pantalla, matrices Excel y carpetas de convenios.
Los archivos de origen están fuera de Git (`sources/plani`, `sources/directores-ee`).

## 1. Qué es el prototipo

Una aplicación web de Google Apps Script (versión 16 al 04-12-2026) que guarda todo en Drive y en Excel. Tiene una portada con ocho instrumentos y una pantalla por instrumento.

| Grupo | Instrumento | Periodicidad | Qué se registra |
|---|---|---|---|
| Convenios directivos | CGE (Convenio de Gestión Educacional) | sin matriz aún | nada todavía |
| | ADP II (segundo nivel jerárquico) | convenio de 3 años | medios de verificación, revisión a los 6 meses, evaluación anual |
| | ADP EE (directores de establecimientos) | convenio de 5 años | carga de medios de verificación, bitácora de acompañamiento UATP, evaluación de comisión |
| Planificación | FH (formulación presupuestaria, indicadores DIPRES) | anual, mensual | numerador y denominador por mes, respaldo, alerta |
| | PAL (Plan Anual Local) | anual, 3 monitoreos (marzo, julio, diciembre) | acumulado al corte, respaldo, riesgos, medidas correctivas, validación |
| | PEL (Plan Estratégico Local) | 6 años, reporte anual | resultado anual o motivo de no medición, antecedentes y fuente |
| Incentivos | CDC (Convenio de Desempeño Colectivo) | anual, mensual | numerador y denominador mensual, revisión |
| | PMG (Programa de Mejoramiento de la Gestión) | anual | sin matriz en la carpeta |

Reglas del prototipo que se conservan:
- Cada registro es inmutable: se guarda una versión nueva con autor, fecha y versión anterior. Nunca se edita.
- Un indicador no se copia de un año a otro: cada año se carga como un conjunto propio (PAL, CDC) o cada convenio trae sus años (ADP).
- Un medio de verificación sin marcar no significa «no cargado».
- Un hito cumplido exige un registro Completada o Aprobada; tener evidencia o un borrador no lo cumple.
- El acceso es por instrumento, rol y recurso (convenio, establecimiento o indicador). Un administrador de instrumento no ve otros instrumentos.
- Las discrepancias entre fuentes se muestran, no se corrigen en silencio (por ejemplo PEL 1.1: PAL dice 29 %, UATP dice 0/66).

## 2. Datos que se pueden sistematizar

| Dato | Origen | Volumen | Cómo entra |
|---|---|---|---|
| Convenios ADP EE: establecimiento, director, vigencia, estado | `Base_Convenios_ADP_EE.xlsx` | 32 convenios por año de inicio: 2022 (1), 2023 (7), 2024 (11), 2025 (9), 2026 (4). 30 en seguimiento y 2 cerrados por renuncia | carga con vista previa |
| Indicadores ADP EE: área, objetivo, fórmula, metas año 1 a 5, ponderación | misma planilla | 329 indicadores, 6 a 14 por convenio | misma carga |
| Medios de verificación ADP EE | misma planilla | 795 filas (1 a 12 por indicador), 152 textos distintos | misma carga |
| Convenio ADP II | `ADP_II_Matriz_Monitoreo.xlsx` | 1 convenio, 5 indicadores, 21 filas | misma carga |
| FH 2027 | `Monitoreo_FH_2027.xlsx` + 2 PDF DIPRES | 7 indicadores | carga anual |
| PAL 2027 | `PAL_2027_Matriz_Monitoreo.xlsx` | 8 acciones, 3 monitoreos | carga anual |
| PEL 2021-2027 | `PEL_2021_2027_Matriz_Monitoreo.xlsx` | 83 indicadores, antecedentes por año | carga por período |
| CDC 2027 | solo en el código del prototipo (9 indicadores, meta 98 %) | 9 | falta la matriz Excel |
| Directorio de establecimientos y directores | `Directorio 2026 - Directorio.csv` | 68 filas, 66 RBD | mantenedor (sección 4) |
| Convenios, nombramientos y ceses en PDF | carpetas por año | 32 convenios, 32 nombramientos, 2 ceses y renuncias | adjuntos al convenio, no se extraen |
| Historial de registros ADP EE | `Historial_ADP_EE.xlsx` | 0 registros (solo encabezados) | nada que migrar |

Hallazgos:
- Los 32 RBD de los convenios están todos en el directorio. En 6 casos el director del directorio es otra persona que la del convenio (cambio de director, renuncia o error). El directorio es el estado actual y el convenio es el histórico, así que son datos distintos y ambos se guardan.
- El directorio trae 68 filas para 66 RBD: hay 2 repetidos para revisar.
- Las planillas de FH, PAL, ADP II y PEL están escritas con un generador que `exceljs` no abre. Para leerlas se escribió un lector propio (`tools/etl/xlsx-estructura.cjs`). El lector del servidor tendría que ser igual de tolerante, o la carga se haría con un script de administración.
- El historial del prototipo está vacío: se empieza desde cero, sin migración.
- Hay indicadores con ponderación mal escrita (`0.1`, `10%`, `-`, `No aplica`) que hay que normalizar en la carga.
- Datos personales (RUT, correo, celular de directores) van a la base de la plataforma, nunca a Git.

## 3. Cómo se ordena dentro de la plataforma

Un módulo nuevo, «Planificación y Control de Gestión», con submódulos por instrumento. Reutiliza el núcleo común (casos, plazos, documentos, auditoría) y los usuarios del organigrama. No se crea un sistema aparte.

Modelo común a todos los instrumentos:
- **Instrumento** (ADP EE, ADP II, FH, PAL, PEL, CDC, PMG, CGE) con su periodicidad.
- **Marco** (un convenio, un año o un período): tiene vigencia y estado.
- **Indicador** del marco: código, objetivo, fórmula, meta o metas por año, ponderación, unidad responsable.
- **Medio de verificación** del indicador (en los convenios ADP).
- **Reporte** inmutable: indicador o medio, período, numerador, denominador, resultado, enlace o documento de respaldo, autor, fecha, versión anterior, estado (Pendiente, Reportado, En revisión, Observado, Validado).
- **Asignación de acceso**: persona, instrumento, rol, recursos. Reemplaza al «Administración de perfiles» del prototipo y es la base de la matriz de módulos y perfiles.

Roles del prototipo:
- ADP EE: administrador, coordinación (UATP), comisión (con REX de designación y año de evaluación).
- ADP II, FH, PAL, PEL: administrador, reporta, revisa.
- CDC: administrador, reporta.
- Administrador general: la jefatura de Planificación; puede nombrar a otros administradores de instrumento.

## 4. Mantenedor de establecimientos y directores

Recomendado, y no solo por este módulo. Con él, ADP, FH, PAL y la futura mesa de ayuda comparten la misma lista de establecimientos.
- **Establecimiento**: RBD, nombre, tipo, dirección, estado (vigente o cerrado).
- **Director**: relación de un establecimiento con una persona del organigrama, con fecha de inicio y término. Así quedan el director actual y los anteriores. El correo y el celular se leen de la ficha de la persona.
- Carga inicial desde el directorio; después se edita en pantalla.
- Un convenio ADP se asocia a establecimiento y director, y no copia sus datos.

## 5. Propuesta de orden

1. Mantenedor de establecimientos y directores, con carga del directorio.
2. Asignaciones de acceso por instrumento (la base de la matriz de módulos y perfiles).
3. ADP EE: carga de la base de convenios con vista previa, ficha del convenio, carga de medios de verificación, bitácora UATP, evaluación de comisión, descarga Excel y ficha imprimible.
4. ADP II (mismo patrón con hitos a los 6 meses y anual).
5. FH, CDC y PAL (reportes periódicos con numerador y denominador).
6. PEL (reporte anual por indicador).
7. PMG y CGE cuando existan sus matrices.
8. Alertas por correo de plazos y revisiones, cuando exista el buzón.

## 6. Decisiones (05-12-2026) y estado

Decisiones:
- La administradora general del módulo es Claudia Oyarzún Serpa. La administración de la plataforma ve todo.
- Los respaldos se guardan en la plataforma (almacenamiento propio) y dejan de usar Drive. Tipos admitidos: PDF, Word, Excel, PowerPoint, PNG y JPG, hasta 10 MB, validados por su firma.
- Perfiles de ADP EE: administrador, coordinación UATP y comisión (con la resolución que la designa y el año de evaluación). Los directores no ven su convenio por ahora.
- Las cargas las hace la administración desde pantalla, con vista previa y detección de inconsistencias.
- Las matrices de CDC, PMG y CGE aún no existen: esos instrumentos muestran una página «En construcción».

Construido:
- Mantenedor de establecimientos y directores: carga del directorio, historial de directores, contactos visibles solo para la administración.
- Accesos por instrumento (`InstrumentGrant`): instrumento, perfil y alcance por RBD.
- ADP EE: carga de convenios, ficha por año de gestión, medios de verificación con respaldo y versiones, bitácora UATP y evaluación de comisión.
- Informe de calidad sin tocar la base: `npx tsx src/scripts/planificacion-informe.ts <Base_Convenios_ADP_EE.xlsx> [Directorio.csv]` (en `apps/api`).

Resultado del informe sobre los archivos reales:
- Convenios: 32, con 335 indicadores y 794 medios de verificación.
- Hallazgos: 22 indicadores sin metas, 1 medio de verificación vacío, 6 convenios cuyas ponderaciones no suman 100 %, 3 convenios sin ponderaciones y 2 cerrados por renuncia.
- Directorio: 66 establecimientos y 2 filas con el RBD 1541 repetido y datos distintos. Hay 4 celulares con formato no estándar o doble.
- Cruce: los 32 RBD están en el directorio. En 6 convenios el director del convenio no es el del directorio, y 34 de los 66 establecimientos no tienen convenio ADP.

Pendiente en esa fecha (estado actual en las secciones 7 a 10):
- Descarga del historial en Excel y ficha imprimible de revisión: **hecho** (sección 10).
- Alertas de plazos: **hecho** en la campanita y el resumen diario; el envío por correo espera el buzón.
- ADP II, FH, PAL, PEL y CDC: **hecho** (sección 7). PMG y CGE esperan su matriz.
- Asociar al director de cada convenio con su ficha de funcionario (hoy el convenio guarda el nombre).

## 7. Estado al 07-12-2026: módulo listo para usar

| Instrumento | Qué está cargado | Monitoreo |
|---|---|---|
| ADP EE | 32 convenios, 335 indicadores, 794 medios de verificación; 66 establecimientos con su director | Medios con respaldo, bitácora UATP, evaluación de comisión, memo |
| ADP II | Convenio SGDP 2026-2029 (5 indicadores, ponderaciones, metas por año) | 6 hitos: revisión a 6 meses y evaluación anual de cada año |
| FH 2027 | 7 indicadores DIPRES con notas técnicas y fórmulas | Mensual (12 cortes) |
| PAL 2027 | 8 acciones con ficha completa | 3 monitoreos (marzo, julio, diciembre) |
| PEL 2021-2027 | 83 compromisos y 498 antecedentes 2021-2026 con estado, resultado y fuente | Anual |
| CDC 2027 | 9 indicadores con ponderación por equipo | Mensual (12 cortes) |
| PMG, CGE | Sin matriz | «En construcción» |

Cómo funciona el monitoreo (FH, PAL, PEL, CDC, ADP II):
- Cada indicador tiene su ficha: fórmula, meta, ponderación, unidad responsable, medios de verificación, notas técnicas y antecedentes.
- **Reporta** (perfil «reporta» del instrumento, por indicador o «*»): numerador y denominador, o resultado en texto, avance, y respaldo en la plataforma. El resultado se calcula según el tipo: porcentaje, variación porcentual (FH 1-3) o razón (FH 6-7, M$).
- **Revisa** (perfil «revisa», administración del instrumento o de Planificación): valida u observa. La observación llega por correo a quien reportó; quien reporta corrige con un registro nuevo, y el anterior queda en el historial.
- **Matriz en Excel** por instrumento: estado y resultado vigente de cada indicador en cada corte.

## 8. Carga masiva

Desde la pantalla: Planificación > Administración del módulo:
1. **Establecimientos y directores** (CSV del directorio).
2. **Cargar convenios ADP EE** (Base_Convenios_ADP_EE.xlsx).
3. **Cargar catálogos FH, PAL, PEL, CDC y ADP II** (Recursos_Monitoreo_*.json del aplicativo anterior, la versión más reciente).

O de una vez en el servidor (copiar los tres archivos a una carpeta, por ejemplo `/opt/slep-digital/cargas/plani`, que es la carpeta del ejemplo):
```
sudo bash -c 'cd /opt/slep-digital/app && RELEASE=$(cat /opt/slep-digital/release.qa) docker compose -f infra/compose/docker-compose.yml run --rm --no-deps -v /opt/slep-digital/cargas/plani:/cargas:ro api-qa node dist/scripts/planificacion-carga.js /cargas <RUN de quien carga>'
```
Primero muestra la vista previa; agregue `--aplicar` al final para guardar. Es idempotente: se puede repetir.

## 9. Pendiente para terminar

- **Asignar quién reporta y quién revisa** cada indicador (Planificación > Accesos por instrumento). Lo hace Claudia Oyarzún. Sin esto, solo la administración ve y registra.
- **Matrices de PMG y CGE**, cuando existan.
- **Aclaraciones del propio catálogo**: PAL2027-04 (universo de establecimientos) y PAL2027-05 (meta «Diagnóstico inicial» frente a 100 %); la corrección del convenio ADP II remitida el 01-12-2026, pendiente de formalizar (se cargó el convenio firmado).
- **Datos del directorio**: el RBD 1541 aparece dos veces con datos distintos; un celular de 8 dígitos (Escuela Pacífico). Se corrigen en el mantenedor (sección 10).
- **ADP EE**: 22 indicadores sin metas y 6 convenios con ponderaciones que no suman 100 % (vienen así en la base). Se corrigen en la ficha del convenio, con respaldo (sección 10).
- **Buzón institucional y clave de aplicación** para que salgan los correos; mientras tanto, los avisos quedan en la campanita.

## 10. Mantenedor, correcciones y avisos

**Perfil de plataforma.** El perfil **Planificación y Control de Gestión** (`PLANIFICACION_CONTROL`) se asigna en Administración → Usuarios y da la administración completa del módulo: todos los instrumentos, cargas, correcciones, revisión de reportes (recibe los avisos «por revisar») y Accesos por instrumento, donde se da a cada persona lo que reporta o revisa. Equivale al acceso «Planificación (administración general)», que se mantiene por compatibilidad.

**Por qué el catálogo es un JSON.** El aplicativo anterior (Google Apps Script) guardaba las fichas de FH, PAL, PEL, CDC y ADP II en un archivo de recursos `Recursos_Monitoreo_*.json`. Ese es el único lugar donde están juntas las notas técnicas, fórmulas, metas, ponderaciones, cortes y los antecedentes 2021-2026 del PEL; no existe una planilla equivalente. Por eso la carga lo lee directamente. Cuando un instrumento tenga su matriz oficial en Excel (PMG, CGE o una versión nueva), se puede agregar un cargador para ese formato.

**Directores y ADP.** Solo los directores con convenio de desempeño son ADP (32 de 66). El listado de establecimientos muestra la columna «ADP» con el número de convenios. Los directores que llegan desde el directorio quedan registrados **sin acceso a la plataforma** (inactivos), porque no son funcionarios del Servicio central. Si alguno debe ingresar, TI lo activa en Usuarios o con `user-status.js <RUN> activar`.

**Mantenedor editable** (Establecimientos y directores > Editar, solo administración):
- Nombre, dirección y vigencia del establecimiento.
- Cambio de director: RUN de la nueva persona, su nombre si no está en la plataforma y fecha de asunción. El anterior queda en el historial con fecha de término.
- Corrección del celular del director vigente (9 dígitos, empieza con 9).
- Historial de directores del establecimiento.
- Cada cambio queda en la auditoría (`planning.school.update`, `planning.school.director`).

**Accesos con buscador.** En Accesos por instrumento se busca a la persona por nombre, RUN o correo (solo personas activas) y el alcance se elige de una lista: establecimientos con convenio (ADP EE) o indicadores del instrumento agrupados por unidad responsable. «Todos» guarda `*` e incluye lo que se cargue después.

**Correcciones de ADP EE.** La administración ve en la ficha del convenio las observaciones de la carga (indicadores sin metas, ponderaciones que no suman 100 %) y corrige cada indicador con «Corregir metas y ponderación». La corrección exige un respaldo de al menos 10 caracteres (por ejemplo, «convenio firmado, página 4») y queda en la auditoría con el valor anterior (`planning.adp-ee.indicator.update`). Volver a cargar la base no pisa las correcciones: los convenios que ya existen se omiten y solo se crean los nuevos.

**Descargas de ADP EE** (quien tenga acceso al convenio):
- «Imprimir ficha de revisión (PDF)»: metas del año de gestión, estado de cada medio, bitácora UATP y evaluación de comisión.
- «Descargar historial (Excel)»: CSV con todos los registros del convenio en todos los años.

**Avisos de monitoreo** (campanita, página Pendientes y resumen diario):
- Por reportar: cortes mensuales desde el día 20 del mes; anuales (PEL) desde noviembre; monitoreos de PAL (fecha: día 1 del mes del corte) e hitos de ADP II desde 15 días antes hasta 30 días después de su fecha. Solo de los indicadores asignados a la persona.
- Observado: el reporte propio observado aparece hasta que se corrige.
- Por revisar: reportes pendientes de revisión, para quien revisa (nunca los propios).

Manual de uso: `docs/manuales/manual-planificacion.md`.

## Carga de catálogos desde Excel (FH, PAL, PEL, CDC, ADP II)

Planificación puede armar y migrar el catálogo de un instrumento sin depender del JSON del aplicativo anterior.

- **Plantilla:** Planificación → Cargar catálogos → «Descargar plantilla de Excel». Un libro por instrumento y año, con las hojas `Plan`, `Cortes`, `Indicadores` y `Medios`.
- **Medios de verificación:** una fila por medio (`MV-01`…), con periodicidad (MENSUAL, TRIMESTRAL, SEMESTRAL, ANUAL, PUNTUAL) y plazos propios (fechas separadas por `;`). Se guardan en la ficha del indicador (`extra.medios`), de modo que un decreto nuevo se carga como libro nuevo, sin cambios de código.
- **Corregir lo ya cargado:** en cada instrumento, «Descargar catálogo para editar (Excel)» entrega el mismo libro con los datos vigentes; se edita y se vuelve a subir.
- **Seguridad de la carga:** primero vista previa con errores y advertencias; importar es repetible, actualiza fichas, agrega indicadores y medios nuevos, conserva las otras claves de la ficha y nunca borra reportes. El libro de ejemplo no se puede importar sin reemplazar el título.
- **Cuando salga el decreto:** se carga un libro con el código nuevo (por ejemplo `CDC-2027`); los reportes de años anteriores no se tocan.
- El archivo JSON de recursos del aplicativo anterior se sigue aceptando en la misma pantalla.

## CDC

El Convenio de Desempeño Colectivo tiene sus propias pantallas (listado, ficha, reporte mensual, medios de verificación, monitoreo, revisión e historial). Ver `cdc-antecedentes.md`: reglas, lo que hay que definir con Planificación y los datos que faltan para probar con información real.
