# SLEP Digital · Manual de Planificación y Control de Gestión

Servicio Local de Educación Pública Valparaíso. Versión de diciembre de 2026.

El módulo **Planificación y Control de Gestión** reemplaza al aplicativo anterior de monitoreo y a las carpetas de Drive. Reúne los instrumentos de gestión del Servicio: ADP de directores de establecimientos (ADP EE), ADP II, FH, PAL, PEL y CDC. PMG y CGE aparecen como «En construcción» hasta que exista su matriz.

Cada persona ve **solo los instrumentos y los indicadores que tiene asignados**. Quien no tiene asignaciones ve el aviso «Aún no tiene instrumentos asignados».

Este manual tiene tres partes:
1. Administración del módulo (Claudia Oyarzún Serpa, administradora general).
2. Quien reporta.
3. Quien revisa.

---

## Parte 1. Administración del módulo

La administración del módulo se da con el perfil de plataforma **Planificación y Control de Gestión**. Lo asigna la administración de la plataforma o TI en **Administración → Usuarios**: editar a la persona, marcar el perfil y guardar. Con ese perfil se ve la tarjeta **Administración del módulo** en la portada de Planificación y se administran todos los instrumentos.

También existe el acceso «Planificación (administración general)» dentro de Accesos por instrumento, con el mismo efecto. Se recomienda usar el perfil de plataforma, porque queda junto a los demás perfiles de la persona.

### 1.1 Cargas iniciales (una vez, y cuando cambien los archivos)

Todas las cargas funcionan igual: **subir el archivo → Vista previa → revisar los hallazgos → Importar**. La vista previa no guarda nada. Se pueden repetir: lo que ya existe no se duplica.

| Botón | Archivo | Qué carga |
|---|---|---|
| Establecimientos y directores | Directorio de establecimientos (CSV) | Los 66 establecimientos y su director vigente, con correo y celular |
| Cargar convenios ADP EE | `Base_Convenios_ADP_EE.xlsx` | Convenios de desempeño de directores, indicadores, metas por año, ponderaciones y medios de verificación |
| Cargar catálogos FH, PAL, PEL, CDC y ADP II | `Recursos_Monitoreo_*.json` (la versión más reciente) | Fichas de indicadores, cortes de monitoreo y antecedentes históricos del PEL |

Notas:
- Los directores que llegan desde el directorio quedan registrados **sin acceso** a la plataforma, porque no son funcionarios del Servicio central. Si alguno debe ingresar, pida a TI que lo active en Usuarios.
- Solo los directores con convenio de desempeño son ADP. El listado de establecimientos lo muestra en la columna «ADP».
- Volver a cargar la base de convenios no pisa las correcciones hechas en pantalla: los convenios existentes se omiten.

### 1.2 Asignar accesos (quién reporta y quién revisa)

Menú: **Planificación → Administración del módulo → Accesos por instrumento**.

1. En **Buscar persona**, escriba al menos 2 letras del nombre, el RUN o el correo, y pulse **Elegir** junto a la persona. Solo aparecen personas activas en la plataforma. Para cambiar de persona, pulse la ✕ junto a su nombre.
2. Elija el **Instrumento** y el **Perfil**:

   | Perfil | Puede |
   |---|---|
   | Administrador/a | Todo en ese instrumento: ver, reportar, revisar y corregir |
   | Reporta | Registrar los avances de los indicadores elegidos |
   | Revisa | Validar u observar los reportes de los indicadores elegidos |
   | Coordinación UATP (ADP EE) | Registrar medios de verificación y la bitácora de acompañamiento de los establecimientos elegidos |
   | Comisión evaluadora (ADP EE) | Registrar la evaluación anual; requiere la resolución que la designa y el año, y marcar «Habilitada para evaluar» |

3. En **Alcance**, deje marcado «Todos» (incluye también lo que se cargue después) o desmárquelo y elija los establecimientos o indicadores de la lista. Los indicadores aparecen agrupados por unidad responsable.
4. Pulse **Guardar acceso**. El acceso aparece en la tabla **Accesos asignados**, donde también se puede **Quitar**.

Una persona puede tener varios accesos: por ejemplo, reportar en FH y revisar en PAL. Nadie revisa su propio reporte, aunque tenga ambos perfiles.

### 1.3 Mantener establecimientos y directores

Menú: **Establecimientos y directores**, botón **Editar** en la fila del establecimiento.

- **Datos del establecimiento**: nombre, dirección y si está vigente. Pulse **Guardar datos**.
- **Cambio de director**: escriba el RUN de la nueva persona, su nombre completo si aún no está en la plataforma y la fecha en que asumió. Pulse **Guardar director/a**. El director anterior queda en el **Historial de directores** con su fecha de término.
- **Solo el celular**: deje el RUN vacío, corrija el celular (9 dígitos, empieza con 9) y pulse **Guardar director/a**.

Cada cambio queda registrado en la auditoría.

### 1.4 Corregir metas y ponderaciones de un convenio ADP EE

Algunos convenios vienen de la base con metas vacías o con ponderaciones que no suman 100 %. Al abrir el convenio, la administración ve el recuadro **Observaciones de la carga** con lo que falta.

1. En la pestaña **Indicadores y medios**, pulse **Corregir metas y ponderación** en el indicador.
2. Complete las metas de cada año y la ponderación en porcentaje (por ejemplo, 25).
3. En **Respaldo de la corrección**, indique de dónde sale el dato (por ejemplo, «convenio firmado, página 4»). Es obligatorio.
4. Pulse **Guardar corrección**.

La corrección queda en la auditoría con el valor anterior, quién la hizo y el respaldo.

### 1.5 Descargas

- En cada instrumento de monitoreo: **Descargar matriz (Excel)**, con el estado y el resultado vigente de cada indicador en cada corte.
- En cada convenio ADP EE:
  - **Imprimir ficha de revisión (PDF)**: metas del año de gestión, estado de cada medio, bitácora UATP y evaluación de comisión.
  - **Descargar historial (Excel)**: todos los registros del convenio, en todos los años.

---

## Parte 2. Quien reporta

### 2.1 Cuándo reportar

La **campanita** (arriba a la derecha) y la página **Pendientes** avisan qué hay que reportar. También llega un resumen diario por correo cuando el buzón institucional esté habilitado.

| Instrumento | Corte | Desde cuándo aparece el aviso |
|---|---|---|
| FH, CDC | Mensual | Desde el día 20 de cada mes |
| PAL | Marzo, julio y diciembre | Desde 15 días antes del día 1 del mes del corte hasta 30 días después |
| PEL | Anual | Desde noviembre |
| ADP II | Hitos (revisión a 6 meses y evaluación anual) | Desde 15 días antes hasta 30 días después de la fecha del hito |

Solo aparecen los indicadores asignados a usted.

### 2.2 Registrar un monitoreo

1. Entre a **Planificación** y elija el instrumento.
2. Elija el año (o convenio, en ADP II) y el corte. Puede buscar por indicador, objetivo o unidad, y filtrar por grupo o equipo.
3. Pulse **Revisar / registrar** en el indicador. Se abre su ficha: fórmula, meta, ponderación, medios de verificación, notas técnicas y antecedentes.
4. En **Registrar monitoreo**, complete:
   - **Numerador** y **Denominador**. La plataforma calcula el resultado según el tipo del indicador (porcentaje, variación o razón).
   - O bien **Resultado en texto**, cuando el indicador no se mide con numerador y denominador.
   - **Respaldo**: PDF, Word, Excel, PowerPoint o imagen, hasta 10 MB. Reemplaza la carpeta de Drive.
   - **Avances, dificultades y medidas**: obligatorio.
5. Pulse **Registrar monitoreo**.

Un reporte no se modifica: si hay que corregirlo, se registra uno nuevo y el anterior queda en el **Historial**.

### 2.3 Si su reporte fue observado

Recibe un aviso en la campanita (y por correo, cuando esté habilitado) con la observación de quien revisó. El aviso **Observado** se mantiene hasta que registre un reporte nuevo en ese corte con la corrección.

---

## Parte 3. Quien revisa

1. La campanita muestra **Por revisar** cuando hay reportes de sus indicadores esperando revisión.
2. Abra el indicador con **Revisar**. Verá el reporte vigente, su respaldo y el historial.
3. Pulse **Validar** si el reporte está correcto.
4. Si hay que corregir, escriba la **Observación de la revisión** (obligatoria) y pulse **Observar**. La persona que reportó recibe el aviso.

No puede revisar un reporte que usted mismo registró: lo revisa otra persona con el perfil «Revisa» o la administración.

---

## Preguntas frecuentes

- **No veo un instrumento.** No tiene acceso asignado. Pídalo a la administración de Planificación.
- **No encuentro a una persona en el buscador de accesos.** Debe estar activa en la plataforma. Si es funcionaria del Servicio, Gestión de Personas la agrega con la carga del organigrama; si no, TI la activa en Usuarios.
- **Un indicador dice «sin meta definida».** La base de convenios no traía la meta. La administración la corrige (sección 1.4).
- **¿Dónde quedan los respaldos?** En la plataforma, asociados al reporte. Se descargan desde el historial del indicador o del convenio.
