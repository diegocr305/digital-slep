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

Pendiente:
- Descarga del historial en Excel y ficha imprimible de revisión (existían en el prototipo).
- Alertas de plazos por correo (falta el buzón).
- ADP II, FH, PAL, PEL, CDC, PMG y CGE.
- Asociar al director de cada convenio con su ficha de funcionario (hoy el convenio guarda el nombre).