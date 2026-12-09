# Jurídica: sumarios, descargos y recursos, y documentos judiciales

Submódulos de Jurídica (sección «Jurídica» del menú). Reemplazan el trámite en el Gestor Documental: el expediente, los plazos, las citaciones, los documentos y los archivos se llevan aquí, con bitácora y auditoría.

## Perfiles y submódulos
- **Perfiles genéricos:** `JURIDICA_ADMIN` administra Jurídica (ve todos los expedientes, arma el equipo, enciende los submódulos y edita las plantillas). `JURIDICA` es quien trabaja en Jurídica. Solo la administración de la plataforma designa a quien administra Jurídica.
- **Submódulos:** `juridica_sumarios` (sumarios administrativos e investigaciones sumarias), `juridica_recursos` (descargos y recursos administrativos), `juridica_judicial` (documentos para procesos judiciales) y `juridica_admin`.
- **Habilitar por persona:** en «Administrar Jurídica» se suma a una persona al equipo y se marca qué submódulos verá. Usa el mismo mecanismo de «Módulos y accesos» (acceso por persona), así que también se puede ver y ajustar ahí. Apagar un submódulo lo cierra para todos.
- **Quien interviene sin ser de Jurídica** (fiscal, actuario, investigador) recibe el submódulo al ser designado en un expediente y lo pierde cuando termina su última designación. Eso solo le abre el menú: para ver un expediente necesita una calidad vigente en él.

## Reserva y calidades
Todo expediente es reservado. Lo ve quien tiene una calidad vigente y quienes administran Jurídica. Para el resto el expediente «no existe» (404). Cada archivo y cada PDF se descarga con la misma regla y queda en la auditoría.

| Calidad | Qué hace |
|---|---|
| Fiscal / Investigador/a / Abogado/a responsable | Conduce: registra hitos, cambia de etapa, plazos. |
| Actuario/a, Colaborador/a | Trabaja: participantes, diligencias, documentos y archivos. No conduce. |
| Lectura | Solo mira. |

- Solo administra el equipo del expediente quien administra Jurídica o la abogada responsable.
- Fiscal, investigador, actuario y abogado responsable son una persona a la vez. Designar a otra termina la calidad de la anterior, le quita el acceso y deja el historial.
- Quien figura como inculpado, recurrente o demandado no puede ser designado en el expediente.

## Etapas, hitos y plazos
Cada tipo tiene etapas y hitos. Registrar un hito (con su fecha) mueve la etapa y arranca o cumple los plazos que corresponden. Los plazos corren en **días hábiles** (lunes a viernes, sin festivos de la tabla `Holiday`), desde el día siguiente al hito.

| Plazo | Sumario | Investigación sumaria |
|---|---|---|
| Investigación | 20 | 5 |
| Recusación | 2 | 2 |
| Formular cargos o sobreseer | 3 | — |
| Descargos (se amplían hasta 10 en el sumario) | 5 | 2 |
| Período probatorio especial | 20 | 3 |
| Vista fiscal | 5 | 2 |
| Resolución del Director | — | 2 |
| Reposición, y resolverla | 5 y 5 | 2 y 2 |

Fuente: Manual de sumario administrativo e investigación sumaria, REX N.º 3494 de 2021, tabla N.º 2 y etapas del punto 3.2. Los plazos de descargos y recursos administrativos (5 días hábiles) son **provisorios** y se marcan así. Un plazo se puede ampliar con razón (queda la fecha original); la investigación advierte si pasa de 60 días desde la apertura (art. 135 del Estatuto Administrativo). También se pueden agregar plazos manuales por días hábiles o por fecha.

Los plazos por vencer, vencidos y las diligencias de hoy y mañana aparecen en los pendientes de quienes intervienen.

## Diligencias y notificaciones
- Cada citación guarda modalidad, fecha, lugar y participante. **Reprogramar exige la razón**; la fecha anterior queda en la bitácora. No compareció, suspendida y realizada se registran con su constancia.
- Una **notificación formal** es distinta de confirmar la agenda por correo: se registra cada intento (vía y resultado). Con dos intentos infructuosos el sistema recuerda que Jurídica indicó carta certificada, a validar por acto y régimen.

## Documentos, versiones y foliación
- Se crean desde una plantilla (propuesta basada en los formatos del manual, editable) o en blanco. Las variables `{{fiscal}}`, `{{expediente}}`, etc. se completan solas con los datos del expediente.
- Un documento se **finaliza** cuando no quedan datos pendientes: se genera el PDF con encabezado institucional, hash y fojas, y se guarda con su huella. La versión final no se edita: una corrección crea una **versión nueva con su razón**; la anterior sigue disponible.
- **Foliación provisoria:** una foja por página, correlativa en el expediente, para documentos finalizados y PDF adjuntos. La regla definitiva la define Jurídica.
- Editar una plantilla sube su versión; los documentos ya generados no cambian.
- **Editor con formato:** el texto de los documentos y de las plantillas se edita con un editor de texto (estilos de párrafo, negrita, cursiva, subrayado, tachado, alineación, listas, citas, línea divisoria, línea de firma y «Insertar dato…» en las plantillas). El PDF respeta ese formato. El texto se guarda como un subconjunto de HTML que el servidor sanea (solo etiquetas permitidas y alineación; se descartan scripts, estilos y enlaces). Los documentos y plantillas anteriores, en texto plano, se convierten al abrirlos: cada línea pasa a ser un párrafo y los títulos en mayúsculas quedan en negrita. Los datos del expediente se insertan escapados.

## Archivos
Se adjuntan PDF, Office o imágenes (hasta 10 MB, validados por su contenido). Cada archivo guarda su hash y se verifica al descargarlo.

## Qué no incluye esta versión
- **Firma de actas** (ClaveÚnica / FirmaGob) y firma del declarante: el documento se genera en PDF con sus líneas de firma. Falta definir con Jurídica el tipo de firma por acto y rol.
- Portal aislado para declarantes, correo automático de citaciones y confirmaciones.
- Entrega del expediente con acuse y exportación autorizada del índice.
- Alertas por correo de plazos (hoy aparecen en pendientes).

## Decisiones pendientes
Ver `docs/juridica-checklist.md`.