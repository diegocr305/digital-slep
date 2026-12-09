# SLEP Digital · Manual para Gestión de Personas

Servicio Local de Educación Pública Valparaíso. Versión de diciembre de 2026.

Gestión de Personas (GDP) mantiene los datos que la plataforma necesita para funcionar: el organigrama, los saldos, los festivos y el libro de asistencia. También firma, como último paso, las solicitudes de permisos, y recibe el consolidado de asistencia. Para todo esto se requiere el perfil **Gestión de Personas**, que asigna TI o la administración en **Administración → Usuarios**.

Todas las cargas funcionan igual: **subir el archivo → Vista previa → revisar los hallazgos → Importar**. La vista previa no guarda nada. Si hay **errores**, no se puede importar; las **advertencias** se revisan, pero no bloquean. Se puede volver a cargar las veces que haga falta: lo que no cambió queda igual.

## 1. Organigrama y funcionarios (primera vez y cada vez que cambie)

Menú **Cargar organigrama** (sección Gestión de Personas).

| Archivo | Obligatorio | Para qué |
|---|---|---|
| `funcionarios_rows.csv` | Sí | Ficha de cada persona: RUN, nombre, correo institucional, cargo, unidad, **jefatura directa**, estado (activo o inactivo) y datos laborales |
| `rutas_aprobacion_rows.csv` | Recomendado | Responsable de cada centro de responsabilidad (la segunda firma de los permisos) |
| `area_usuarios_rows.csv` | Opcional | Solo para contrastar jefaturas |

Qué hace la carga:
- Crea o actualiza a las personas, sus unidades, su jefatura directa y los responsables de unidad.
- Quien figure **inactivo** queda desactivado: ya no puede ingresar. Si tenía equipos asignados, se abre automáticamente un caso de **equipos por recuperar** para TI.
- Nunca quita perfiles ni desactiva a administradores.
- Quien no tenga jefatura en el archivo queda bajo el Director Ejecutivo, que es la máxima autoridad y no tiene jefatura.

Revisa en la vista previa:
- **Jefatura que no existe**: el RUN de jefatura no está en el archivo ni en la plataforma.
- **Correo**: cada persona debe tener su correo `@slepvalparaiso.cl`, distinto para cada una. Con Google se ingresa por correo, y dos personas con el mismo correo no pueden entrar.

Cargue el organigrama **antes** del libro de asistencia de cada mes, para que estén las personas nuevas y las jefaturas correctas.

### 1.1 Ver el organigrama

Menú **Gestión de Personas → Organigrama**. Es una vista de **solo lectura** para comprobar cómo quedaron las jefaturas después de una carga. Los cambios se hacen cargando el organigrama.

- **Por jefatura**: el árbol de quién depende de quién, desde la Dirección Ejecutiva. Pulse **+** para abrir el equipo de una persona, o **Expandir todo**. Debajo, en **Sin jefatura registrada**, quedan las personas activas que no tienen jefatura: esas no pueden enviar solicitudes que requieran visación.
- **Por unidad**: las unidades y quiénes las integran, con la jefatura de cada unidad.
- **Buscar**: por nombre, cargo o unidad. Abre la rama hasta la persona.
- **Mostrar personas inactivas**: por defecto no se ven, salvo las inactivas que todavía tienen gente activa a su cargo (conviene corregirlas).
- **Ficha de la persona** (al hacer clic en un nombre): cargo, unidad, estado, RUN, correo y perfiles; **quién aprueba sus solicitudes** (jefatura directa, responsable del centro de responsabilidad y Gestión de Personas, que es la ruta real de los permisos); su equipo directo; y avisos de lo que revisar (sin jefatura, jefatura inactiva, sin correo). En el árbol se marcan la jefatura directa y el responsable de la persona elegida.

Los totales de arriba y el recuadro «Conviene revisar» resumen los problemas de datos. Cada consulta de una ficha queda en la auditoría. Los directores de establecimientos del directorio no aparecen: no son personal del Servicio central.
## 2. Festivos

Menú **Gestión de Personas**, pestaña **Festivos**. Agrega cada feriado del año (fecha y nombre). Se usan para contar los días hábiles de los permisos. Cárguelos antes de que empiece el año.

## 3. Saldos de feriado legal, permisos administrativos y horas compensatorias

Menú **Gestión de Personas**, pestaña **Saldos**. Archivo CSV con las columnas:

```
run;anio;feriado_legal;permiso_administrativo;horas_compensatorias;fecha_corte
12.345.678-5;2026;15;6;10,5;01-12-2026
```

- La **fecha de corte** es el día al que corresponde el saldo informado. La plataforma descuenta solo lo solicitado **después** de esa fecha.
- Se aceptan coma decimal y fechas DD-MM-AAAA.
- Si a una persona no se le carga saldo, igual puede pedir permisos, pero la plataforma no controla su saldo.

## 4. Firmar solicitudes de permisos

Cualquier persona con el perfil Gestión de Personas firma, como último paso, las solicitudes que ya firmaron la jefatura y el responsable. Todas reciben un correo «… espera tu firma» y lo ven en la campana. Basta con que una firme. En el menú **Gestión de Personas**, pestaña **Solicitudes**, se ven todas las solicitudes, con filtros. La firma de GDP se hace con **Firmar y aprobar**.

## 5. Rectificación de asistencia (cada mes)

Menú **Rectificación de asistencia** (sección Gestión de Personas).

### 5.1 Cargar el libro

1. Exporta del reloj control el **libro de asistencia** del mes (archivo C-AUSEN, CSV).
2. Súbelo y presiona **Vista previa**. Revisa:
   - cuántas personas tienen días por justificar;
   - **sin ficha en la plataforma**: personas que no están activas en el organigrama (por ejemplo, desvinculadas). Sus días no se cargan;
   - **sin jefatura directa**: sus justificaciones solo las puede autorizar GDP.
3. Presiona **Importar**. Cada persona con días recibe un correo y un aviso en la campana.

Se detectan los días hábiles sin permiso registrado con falta de marca de entrada o de salida, sin marcas, o con jornada incompleta (desde 1 minuto de diferencia).

Si vuelves a cargar el mismo mes (por ejemplo, porque registraste permisos en el reloj): se agregan los días nuevos, **se conserva lo ya justificado** y se anulan los días pendientes que ya no figuran. Solo reciben correo quienes tienen días nuevos.

### 5.2 Seguimiento

La tabla **Períodos cargados** muestra, por mes, cuántos días están sin justificar, esperando a la jefatura, aprobados y rechazados. Presiona **Ver consolidado** para verlo por unidad y por persona, con el motivo, la explicación, la **hora declarada** y quién autorizó.

GDP también puede autorizar o rechazar los días de las personas sin jefatura.

### 5.3 Consolidado y cierre

- **Descargar consolidado (CSV)**: se abre en Excel. Trae la unidad, el RUN, el nombre, el cargo, la jefatura, el día, la incidencia, las marcas, las horas declaradas, los minutos, el estado, el motivo, la justificación, quién autorizó y la observación.
- **Memorándum por unidad**: el mismo que preparan los responsables, con el anexo por funcionario. El número y la fecha los pone el gestor documental.
- **Cerrar período**: cuando termine el plazo. Después de cerrar, nadie puede justificar ni autorizar, y el mes no admite nuevas cargas.

## 6. Desvinculaciones

Al desvincular a una persona, márcala inactiva en el archivo de funcionarios y vuelve a cargar el organigrama. Si tenía equipos, se abre automáticamente un caso en **Equipos por recuperar** (TI y GDP), con un plazo de 30 días.

## 6 bis. Subrogancias

«Subrogancias» permite registrar la ausencia de cualquier jefatura (feriado, licencia, comisión, cese), con o sin subrogante, y terminarla. Sin subrogante, las solicitudes suben al siguiente nivel. Registre el número de resolución o memo en «Documento de respaldo».

## 7. Calendario sugerido

| Cuándo | Qué |
|---|---|
| Antes de enero | Festivos del año y saldos iniciales |
| Cada vez que haya ingresos, egresos o cambios de jefatura | Cargar organigrama |
| Primeros días de cada mes | Cargar organigrama si cambió → cargar el libro del mes anterior |
| Plazo de justificación (por ejemplo, 5 días hábiles) | Seguimiento del consolidado; recordar a jefaturas con pendientes |
| Al vencer el plazo | Descargar consolidado, memorándum y cerrar el período |
