# Gestión de Personas: diseño de módulos

Estado: **base jerárquica implementada**; flujos de permisos y rectificación de asistencia **en diseño** (faltan insumos de GDP).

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

## 2. Solicitudes de permisos (siguiente)

Tipos: día administrativo (completo o medio día), horas compensadas, permiso administrativo.

```
Funcionario solicita (FES) -> Jefatura directa aprueba/rechaza (FES) -> Gestión de Personas registra (FES) -> PDF final con QR
```

- Firma electrónica simple con código de verificación, QR y logo, igual que las actas TI (`/verificar`).
- Reglas sencillas en la primera versión: fechas válidas, sin solapamiento con otra solicitud vigente, motivo obligatorio cuando corresponda.
- Futuro: saldo de días y horas informado por GDP para mostrarlo al solicitar.

## 3. Rectificación de asistencia (necesita el TXT de GDP)

```
GDP carga el TXT del mes -> el sistema detecta por funcionario los días a justificar
  -> correo al funcionario -> justifica en la plataforma
  -> jefatura directa -> subdirección
  -> consolidado + memorándum tipo (sin folio, materia "lista de asistencia", mes, funcionarios y áreas) para el gestor documental
Alertas diarias: funcionario y jefatura directa, mientras haya pendientes.
```

- El lector del TXT se guardará como módulo del repositorio con pruebas (ETL documentado).
- El TXT y la base de funcionarios contienen datos personales: se procesan en la plataforma y **no** se suben a Git.

## Pendiente de GDP

| Insumo | Para qué |
|---|---|
| TXT de marcaciones de un mes (anonimizado o en `../sources/gdp/`) | Formato, tipos de incidencia (salida anticipada, sin marca de entrada/salida, atraso) |
| Base de funcionarios: RUN, nombre, correo, unidad, cargo, RUN de jefatura | Cargar la jerarquía (columna `jefatura_run`) |
| Memorándum de asistencia de un mes anterior | Plantilla del memo tipo |
| Formularios actuales de permisos (si existen) | Campos y textos que GDP ya usa |
| Reglas: tope de días administrativos, fraccionamiento, horas compensadas | Validaciones de la primera versión |
