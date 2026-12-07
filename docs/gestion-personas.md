# Gestión de Personas: diseño de módulos

Estado: **jerarquía, lector del libro de asistencia y API de permisos implementados** y pantallas web de permisos; rectificación de asistencia **implementada** (justificación, autorización por la jefatura directa y consolidado para GDP).

## 1. Base común: jerarquía de derivación (implementada)

- Cada usuario tiene una **jefatura directa** (`User.managerId`). Se carga en **Administración → Usuarios** (campo "RUN de la jefatura directa") o por CSV con la columna `jefatura_run`.
  - En el CSV la jefatura puede estar más abajo en el mismo archivo (se importa en dos pasadas).
  - Si la columna no viene, las jefaturas existentes no se tocan; si viene vacía, se quita la jefatura.
  - Se rechazan jefaturas inexistentes, propias (también por restricción en la base) y ciclos.
- Roles nuevos: `SUBDIRECTOR` y `GESTION_PERSONAS`.
- Resolución (`apps/api/src/org/hierarchy.ts`, reutilizable por cualquier flujo):
  - **Jefatura directa:** primera persona activa subiendo por la cadena (si la jefatura está inactiva, pasa a la siguiente).
  - **Subdirección:** primera persona activa con rol `SUBDIRECTOR` subiendo por la cadena.
  - **Gestión de Personas:** usuarios con rol `GESTION_PERSONAS` (no depende de la cadena).
- `GET /api/v1/me/approval-chain` muestra al funcionario a quién se derivará antes de enviar.

## 2. Formato del libro de asistencia (implementado: `apps/api/src/attendance/libro-asistencia.ts`)

Archivo `C-AUSEN` del sistema de control horario (CSV, Windows-1252). Una línea por funcionario:
datos (Código, N.Tarjeta, Nombre, R.U.T, Departamento, Dirección, Sección), un bloque de 14 celdas por día
(`DD|Ddd`, Entrada, Sal.Col, Ent.Col, Salida, N°Días, Permisos, Desde, Hasta, **Atrasos**, 25 %, 50 %) y totales.

- **Atrasos = tiempo no cumplido de la jornada** calculado por el sistema: jornada completa (09:00 lun-jue, 08:00 vie) si falta una marca, o la diferencia si fue incompleta. La plataforma usa ese valor; no recalcula horarios.
- **Permisos** justifican el día: LICENCIA MEDICA, FERIADO LEGAL, PERMISO ADMINISTRATIV, TIEMPO COMPENSADO, P.S.G.R., FESTIVO.
- **Días a justificar** (lun-vie sin permiso): sin marcas, falta entrada, falta salida, jornada incompleta (Atrasos > tolerancia).
- Octubre 2026: 74 funcionarios, 62 con días a justificar (24 sin marcas, 43 sin entrada, 82 sin salida, 61 jornada incompleta; con tolerancia 5 min: 44).
- Validar un archivo nuevo sin mostrar datos personales: `npx tsx src/scripts/libro-asistencia-resumen.ts <archivo> [tolerancia]`.
- El archivo trae el departamento con nombres inconsistentes (`SUBDEPTO` / `SUBDEPARTAMENTO GESTION DE PERSONAS Y DO`): el área del memo se toma de la unidad del usuario en la plataforma.

## 3. Solicitudes de permisos (API implementada: `apps/api/src/permits`)

**Orden de firma (decidido con GDP, distinto al papel):** solicitante → jefatura directa → responsable del centro de responsabilidad → Gestión de Personas registra al final. Si la jefatura directa es también la responsable, firma una sola vez. El responsable es el primer Subdirector(a) o Director(a) Ejecutivo(a) activo hacia arriba en la cadena de jefaturas.

- **Saldos:** GDP importa un CSV (`run;anio;feriado_legal;permiso_administrativo;horas_compensatorias;fecha_corte`). El saldo disponible es el valor informado menos lo solicitado (en trámite o aprobado) **después** de la fecha de corte, así GDP puede reimportar sin doble descuento. Sin saldo cargado, la solicitud se permite y el formulario indica "no informado".
- **Festivos:** los carga GDP (`PUT /api/v1/personas/holidays`); no cuentan como días hábiles.
- **Reglas:** 48 h de anticipación en permisos administrativos (si no se cumple, el funcionario debe explicar la excepción y queda en el documento); medios días (mañana o tarde); feriado legal en días hábiles con fracción mínima de 10 días (art. 104); sin solapamiento de fechas; fecha pasada = regularización con explicación.
- **Documento:** PDF con el diseño del formulario en papel, QR y código; constancia de firma como última página; verificación pública en `/verificar`.
- **Pantallas:** `/permisos` (mis solicitudes, saldos, por firmar), `/permisos/nueva` (con cálculo en vivo, saldo y excepción de 48 h), `/permisos/:id` (revisar, firmar, rechazar, anular, descargar) y `/personas` para Gestión de Personas (solicitudes, carga de saldos, festivos).
- **Diseño:** el aspecto está centralizado en `apps/web/src/styles/tokens.css` y `components/ui`. El UI Kit oficial es solo un archivo de Figma (sin código) y exige sesión, así que los valores actuales son aproximados; ajustar esos dos lugares cuando se tenga el diseño exacto.
- **Rechazo** (con motivo) y **anulación** (solicitante) cierran el trámite y liberan el saldo.

Digitaliza los tres formularios en papel de GDP (`sources/formatos-permisos`), con el mismo diseño (logos, textos y bloques de V°B°):

| Formulario | Datos | V°B° en el papel | Regla |
|---|---|---|---|
| Solicitud de Permiso Administrativo | motivo, N° días (1 o 0,5), a contar de | GDP verifica días disponibles → Jefe Directo → Director Ejecutivo | 48 h de anticipación; saldo anual (6 días) |
| Solicitud de Feriado Legal | N° días hábiles, desde, hasta | GDP verifica días disponibles → Jefatura Directa → Jefatura de Subdirección | saldo anual (15/20/25 días hábiles, art. 103); una fracción ≥ 10 días (art. 104) |
| Solicitud de Permiso Compensatorio | motivo, N° días u horas, a contar de, horario | Jefe Directo → Director Ejecutivo | saldo de horas compensatorias |

**Saldos** (días administrativos, feriado legal, horas compensatorias): GDP los carga a inicio de año y los actualiza importando un archivo; la plataforma descuenta lo aprobado después de cada carga y muestra el disponible al solicitar.

```
Funcionario solicita (FES) -> Jefatura directa aprueba/rechaza (FES) -> Gestión de Personas registra (FES) -> PDF final con QR
```

- Firma electrónica simple con código de verificación, QR y logo, igual que las actas TI (`/verificar`).
- Reglas sencillas en la primera versión: fechas válidas, sin solapamiento con otra solicitud vigente, motivo obligatorio cuando corresponda.
- Futuro: saldo de días y horas informado por GDP para mostrarlo al solicitar.

## 4. Rectificación de asistencia (implementada)

```
GDP carga el libro C-AUSEN del mes (Gestión de Personas > Rectificación de asistencia)
  -> vista previa: personas con días por justificar, quién no tiene ficha o jefatura
  -> cada persona justifica sus días (Asistencia: justificar horas), con motivo y explicación
  -> su jefatura directa los aprueba o rechaza (rechazo con observación; la persona puede justificar de nuevo)
  -> GDP ve el consolidado por unidad y persona, lo descarga en CSV y cierra el período
```

- **Detección:** días lun-vie sin permiso con falta de marca de entrada, de salida, sin marcas o jornada incompleta, desde 1 minuto de diferencia (`toleranceMinutes = 0`).
- **Quién autoriza:** la jefatura directa de la ficha de la persona (`managerId`, que viene de la carga del organigrama). Si la persona no tiene jefatura o la jefatura está inactiva, solo GDP puede autorizar. Nadie autoriza sus propias justificaciones.
- **Recarga del libro:** se pueden volver a cargar el mismo período. Se agregan los días nuevos, se conserva lo ya justificado y se anulan los días pendientes que ya no figuran (por ejemplo, GDP registró un permiso).
- **Cierre:** al cerrar el período nadie puede justificar ni autorizar y no admite nuevas cargas.
- **CSV del consolidado:** unidad, RUN, nombre, cargo, jefatura, día, incidencia, marcas, minutos, estado, motivo, justificación, quién autorizó y observación. Separado por `;` y con BOM para abrir en Excel.
- **Avisos:** por ahora son los avisos de Inicio y los contadores de la página. Los correos y alertas diarias esperan el buzón institucional.
- **Memorándum tipo:** pendiente de la plantilla (un memo de un mes anterior).
- El libro y los nombres son datos personales: se procesan en la plataforma y no se suben a Git.
## Pendiente

| Insumo | Para qué |
|---|---|
| Base de funcionarios: RUN, nombre, correo, unidad, cargo, RUN de jefatura | Cargar la jerarquía (columna `jefatura_run`) |
| Archivo de saldos de GDP (formato actual) | Importar días administrativos, feriado legal y horas compensatorias disponibles |
| Memorándum de asistencia de un mes anterior | Plantilla del memo tipo |
| Envío de correos (relay de Google Workspace o Amazon SES) | Avisos y alertas diarias |

## Organigrama visual

Vista de solo lectura en Gestión de Personas → Organigrama (módulo organigrama_visual, solo perfil Gestión de Personas y administración). Datos: GET /api/v1/personas/organigrama (árbol sin RUN ni correo, con totales) y GET /api/v1/personas/organigrama/people/:id (ficha con la cadena de aprobación de HierarchyService.chainFor, equipo directo y avisos; cada consulta se audita como org.person.view). Quedan fuera los usuarios de origen directorio. Primera versión: árbol por jefatura, vista por unidad, búsqueda y ficha. Pendiente: impresión o PDF, edición arrastrando, historial por fecha y vista para cada jefatura sobre su propio equipo.
