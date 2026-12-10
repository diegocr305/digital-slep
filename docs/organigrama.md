# Organigrama, funcionarios, reemplazos y subrogancias

Plan de trabajo (workflow) de los módulos de estructura organizacional. Estado: **análisis, diseño visual y ETL (fase 1) hechos; el resto se construye por fases**.
Ningún dato personal de los archivos de origen se guarda en Git: los CSV viven en `../sources/kit-digital/funcionarios-organigrama/`.

## 1. Datos de origen y hallazgos

Tres archivos exportados del sistema anterior (Supabase):

| Archivo | Contenido | Filas |
|---|---|---|
| `funcionarios_rows` | Ficha laboral: RUN, nombre, correo, cargo, cargos adicionales, unidad, RUN de la jefatura, escalafón, calidad jurídica, grado, jornada, contrato, bienios, estado | 89 (84 activos) |
| `area_usuarios_rows` | Asignación a área, jefatura, marca de principal | 83 |
| `rutas_aprobacion_rows` | Por unidad, el aprobador de nivel 2 y los grupos del flujo anterior (SIMPLE) | 10 |

Calidad (`node tools/etl/org-integrity.cjs <carpeta>`):

- **Bien:** RUN todos válidos y sin duplicados; toda jefatura existe y está activa; sin ciclos ni personas que sean su propia jefatura; correos institucionales completos; sin contratos vencidos entre los activos. Profundidad de la jerarquía: 0 a 3 niveles; 20 jefaturas; el equipo directo más grande es de 16 personas.
- **A resolver:**
  1. Dos raíces en Dirección: Director Ejecutivo (S) y Jefe de Gabinete. Solo el Director debería ser raíz.
  2. **34 personas con jefatura distinta** entre `funcionarios` y `area_usuarios`, y 3 activos sin fila en `area_usuarios`. Hay que decidir cuál archivo manda.
  3. Una ruta con un aprobador de nivel 2 que no corresponde al cargo esperado (Infraestructura y Mantenimiento).
  4. Normalización: `escalafon` y `calidad_juridica` mezclan mayúsculas y minúsculas; `cargos_adicionales` viene como texto JSON.
  5. Seis personas tienen cargos adicionales; las "rutas" usan aprobadores **subrogantes** ("(S)" y "Suplente"), es decir, la subrogancia ya es una práctica real.
- El archivo trae datos laborales sensibles (grado, bienios, contrato). Deben verse solo con rol de Gestión de Personas.

## 2. Ideas

### Organigrama visual
- Dos vistas: **por jefaturas** (personas) y **por unidades** (estructura). Árbol que se expande y contrae, con buscador, zoom y mapa de miniatura.
- Cada nodo muestra iniciales o foto, nombre, cargo y unidad, con la etiqueta **(S)** cuando la persona subroga.
- Filtro **"vigente a la fecha"** para ver cómo era el organigrama en el pasado.
- Indicadores en pantalla: personas sin jefatura, vacantes, contratos por vencer, jefaturas con más de N personas a cargo.
- Exportar a **PDF y PNG** con el logo institucional, para memorias y presentaciones.

### Mantenedor del organigrama
- **Arrastrar y soltar** una persona o equipo para cambiar su jefatura, con **vista previa del impacto**: a cuántas personas afecta y qué solicitudes pendientes cambiarían de aprobador.
- Cada cambio exige **fecha de vigencia, motivo y N° de resolución o decreto** (con el PDF adjunto).
- **Borrador y publicación:** se arma el cambio, se revisa y recién al publicar rige. El historial queda registrado y se puede revertir.
- Rutas de aprobación por unidad editables (jefatura, responsable del centro, Gestión de Personas), reemplazando la tabla `rutas_aprobacion`.

### Subrogancias
- La persona subrogante **hereda temporalmente** las aprobaciones de la titular, con **desde/hasta**, motivo (feriado, licencia, comisión, vacancia) y alcance (todas las funciones o solo permisos).
- Al firmar, el documento deja constancia: **"Nombre (S)"**, en la constancia y en el PDF.
- **Detección automática:** si una jefatura tiene feriado o licencia aprobado en la plataforma (o aparece en el libro de asistencia), el sistema propone a su subrogante, o alerta si no hay nadie que pueda aprobar.
- Nunca puede quedar una cadena sin persona activa que apruebe.

### Reemplazos (cambio definitivo de titular)
- Traspasa en un solo paso: equipo directo, roles, rutas de aprobación, solicitudes en trámite y custodia de equipos.
- **Lista de ingreso y salida:** usuario en la plataforma, correo, equipos TI por entregar o devolver (genera las actas del módulo de Equipamiento), jefatura, saldos de permisos.

### Mantenedor de funcionarios
- Ficha con datos laborales y **historial de cambios**; estados (activo, inactivo, contrata, planta, honorarios, practicante) y alertas de contrato por vencer.
- Datos sensibles protegidos por rol; auditoría de quién consultó o cambió qué.
- Carga masiva desde CSV con vista previa y errores por fila (ya existe una base en Administración → Usuarios) y sincronización periódica con el archivo de GDP.

## 3. Modelo de datos propuesto

Se apoya en lo que ya existe: `User.managerId`, `OrgUnit` (árbol), `OrgMembership` (`isHead`), `UserRole`.

| Tabla nueva | Para qué |
|---|---|
| `Position` (cargo) | Cargo como entidad, para vacantes y para que la subrogancia apunte al cargo y no solo a la persona |
| `OrgChange` | Historial: qué cambió, quién, motivo, N° de resolución, vigencia, estado (borrador, publicado, revertido) |
| `Subrogation` | Titular, subrogante, desde, hasta, motivo, alcance, estado, documento |
| `ApprovalRoute` | Por unidad y nivel: aprobador y suplentes (reemplaza `rutas_aprobacion`) |
| Campos en `User` | Escalafón, calidad jurídica, grado, jornada, contrato, bienios, género, iniciales, identificadores externos (RRHH y SIMPLE) |

La resolución de la cadena de aprobación (`apps/api/src/org/hierarchy.ts`) pasa a considerar subrogancias vigentes **a la fecha de la solicitud**; los documentos ya firmados conservan su instantánea.

## 4. Workflow de trabajo

| Fase | Entregable | Criterio de aceptación | Tamaño |
|---|---|---|---|
| **0. Diseño** | Kit Digital aplicado: tokens, tipografías, logos, botones, encabezado, menú | Revisión visual y pruebas de la web en verde | **Hecha** (resto de componentes: tablas con paginación, pestañas, avisos y estados vacíos, se ajusta al construir) |
| **1. ETL de funcionarios** | **Hecha.** `Administración → Cargar organigrama`: lee los 3 CSV, normaliza, valida, muestra vista previa con hallazgos y aplica todo o nada. Idempotente; no quita roles ni desactiva administradores | Probada con los datos reales (0 errores, 1 raíz) y en QA | M |
| **2. Mantenedor de funcionarios y unidades** | CRUD, ficha laboral, historial, permisos por rol | Pruebas de API y web; datos sensibles solo para GDP | M |
| **3. Organigrama (solo lectura)** | Árbol por jefaturas y por unidades, buscador, zoom, exportar PDF/PNG | Se ve igual al de GDP; accesible por teclado; 90 personas en menos de 1 s | M |
| **4. Edición del organigrama** | Arrastrar y soltar, borrador y publicación, vigencias, impacto, historial | Un cambio publicado altera la ruta de nuevas solicitudes y no las ya firmadas | L |
| **5. Subrogancias y reemplazos** | Tabla, resolución en la cadena, constancia "firma como subrogante", detección por feriado o licencia, lista de ingreso y salida | Una solicitud con jefatura ausente llega al subrogante y queda registrada | L |
| **6. Rutas de aprobación editables** | Mantenedor por unidad y nivel | Las 10 rutas actuales cargadas y verificadas | S |
| **7. Integraciones** | Equipos TI en reemplazos; alertas por correo; reportes de dotación | Flujo completo de punta a punta en QA | M |

Pistas paralelas: **correos y alertas diarias** (requiere el buzón de Workspace), **rectificación de asistencia** con el libro de ausentismo, y **deploy** de lo ya construido.

Cada fase termina con pruebas, la prueba de servidor local en verde, documentación y despliegue primero a QA.

## 5. Decisiones tomadas

1. **Fuente de verdad de las jefaturas:** el archivo `funcionarios`. Las 34 diferencias con `area_usuarios` se informan en cada carga.
2. **Jefe de Gabinete:** depende del Director Ejecutivo (el ETL lo asigna si queda sin jefatura).
3. **Infraestructura y Mantenimiento:** área aislada, sin subdirección. Su responsable es la aprobadora de la ruta (Patricia Flores).
4. **Subrogancia:** hereda **todas las funciones del cargo** (no los asuntos personales), con vigencia desde-hasta y registro de "firma como subrogante". El rol de administrador de plataforma no se hereda salvo marca expresa. Si el subrogante es quien solicita, su solicitud sube al siguiente en la cadena.
5. **Datos laborales sensibles:** se cargan a la plataforma; los ve y mantiene solo Gestión de Personas.

### Cómo se decide el responsable del centro de responsabilidad
1. Si la unidad del funcionario tiene **responsable explícito** (`OrgUnit.responsibleId`, que carga la ruta de aprobación), ese manda.
2. Si no, el primer Subdirector(a) o Director(a) Ejecutivo(a) activo hacia arriba en la cadena de jefaturas.
3. La propia persona responsable responde ante quien esté sobre ella en la cadena.

### Qué agrega la carga (ETL)
- Ficha laboral: cargos adicionales, género, iniciales, tipo, escalafón, calidad jurídica, grado, jornada, contrato, bienios, observaciones, identificadores del sistema anterior.
- Unidades con código estable y nombre oficial, colgadas de la Dirección Ejecutiva; su responsable y su jefe de unidad.
- Roles que **solo se agregan**: `FUNCIONARIO` a todos, `JEFATURA` a quien tiene personas a cargo, `SUBDIRECTOR` y `DIRECTOR_EJECUTIVO` a los aprobadores de las rutas. El rol de Gestión de Personas no viene en los archivos y se asigna en Usuarios.
- Informe sin datos personales por consola: `npx tsx src/scripts/org-etl-informe.ts <carpeta>`.

## 6. Pendiente

1. Asignar el rol **Gestión de Personas** a las personas que corresponda (Administración → Usuarios).
2. Revisar uno a uno los casos con jefatura distinta entre los archivos, si hace falta.
3. Buzón de Workspace para correos y alertas.

## Cargos y ajustes que la carga de GDP no deshace

La carga de Gestión de Personas manda sobre cargo, jefatura y unidad de cada persona. Lo que la plataforma necesita y GDP aún no informa se registra con `apps/api/src/scripts/org-ajustes.ts` (en el servidor: `node dist/scripts/org-ajustes.js`). Es idempotente, queda en la auditoría y sin `--aplicar` solo muestra lo que haría. El archivo de ajustes lleva nombres de personas, así que no va al repositorio.

- **Cargo vacante.** Un cargo que existe pero no tiene titular (por ejemplo, Encargado/a de Calidad de Vida) se representa con un registro de origen `cargo`: sin RUN real, sin correo, sin acceso y sin aparecer en buscadores. Ocupa su lugar en la cadena (`quien depende del cargo -> cargo -> jefatura del cargo`). Quien lo ejerce se registra como subrogante con motivo «Cargo vacante»: recibe y firma lo que llega al cargo y aparece como «Nombre (S)». Sin subrogante, las solicitudes suben a la jefatura del cargo. En el organigrama el cargo sale como «Cargo vacante. Lo ejerce Nombre (S)».
- **Cuando haya titular.** GDP carga al titular como jefatura de esas personas: la carga lo respeta y el cargo vacante deja de intervenir. Mientras el archivo siga indicando como jefatura a quien está sobre el cargo, la carga no deshace la configuración. Para cambiar quién lo ejerce, se repite el ajuste con otra persona o se termina la subrogancia en Subrogancias.
- **Cargo local.** Un cargo adicional de una persona (por ejemplo, Encargada de Presupuesto) se suma al cargo de GDP en el organigrama y no lo pisa la carga.
- **Perfiles y firmantes del CDP.** El mismo archivo agrega perfiles y firmantes del CDP con su calidad.

Archivo de ejemplo (nombres de fantasía):

```json
{
  "cargosVacantes": [{ "nombre": "Encargado/a de Calidad de Vida", "reportaA": "Ana Subdirectora", "dependen": ["Beatriz Analista"], "ejerce": "Carla Encargada", "documento": "Memo 123" }],
  "cargosLocales": [{ "persona": "Diana Presupuesto", "cargo": "Encargada de Presupuesto (titular)" }],
  "perfiles": [{ "persona": "Diana Presupuesto", "perfil": "PRESUPUESTO" }, { "persona": "Esteban Analista", "perfil": "PRESUPUESTO" }],
  "firmantesCdp": [{ "persona": "Diana Presupuesto", "puesto": "PRESUPUESTO", "calidad": "Encargada de Presupuesto" }]
}
```

Uso: `node dist/scripts/org-ajustes.js ajustes.json --por <RUN de quien ejecuta> [--aplicar]`. Quien ejecuta debe ser administrador de la plataforma o de Gestión de Personas.

En el servidor el script corre dentro del contenedor de la API y no ve archivos del servidor. El archivo se entrega por la entrada estándar (`-`):

```
sudo bash -c 'cd /opt/slep-digital/app && RELEASE=$(cat /opt/slep-digital/release.qa) docker compose -f infra/compose/docker-compose.yml run --rm -T --no-deps api-qa node dist/scripts/org-ajustes.js - --por 12.345.678-5 < /tmp/ajustes.json'
```

Agregar `--aplicar` al final para guardar. Para producción cambiar `release.qa` por `release.prod` y `api-qa` por `api-prod`. Al terminar, borrar `/tmp/ajustes.json`.