
# Herramientas reutilizables

Scripts de apoyo que no forman parte de la aplicación. Se guardan aquí para reutilizarlos. Ninguno contiene credenciales ni datos personales; los archivos que procesan (manuales, fuentes, planillas de GDP) quedan **fuera del repositorio** (`../sources`, `../manuales`).

Regla: cada script o ETL que se use más de una vez se guarda aquí (o en `apps/api/src/scripts` si corre en el servidor), con un comentario de uso al inicio y una entrada en esta tabla.

## `tools/documentos` (PDF e imágenes)

Instalar una vez: `cd tools/documentos && npm install`.

| Script | Para qué | Uso |
|---|---|---|
| `pdf2txt.cjs` | Extrae el texto de todos los PDF de una carpeta (REX, manuales, normativa) a `.txt` | `node pdf2txt.cjs ../../../manuales` |
| `pdf2png.cjs` | Convierte páginas de un PDF a PNG para revisar actas o constancias | `node pdf2png.cjs acta.pdf salida/acta 1,2 1400` |
| `pdf-links.cjs` | Lista los enlaces de un PDF (anexos citados en manuales) | `node pdf-links.cjs manual.pdf` |
| `trim-resize.cjs` | Recorta los márgenes vacíos de un logo y lo reduce a un ancho máximo | `node trim-resize.cjs logo.png salida.png 640` |
| `logo-blanco.cjs` | Versión de un logo para fondo oscuro: letras a blanco, isotipo de colores intacto | `node logo-blanco.cjs logo.png logo-blanco.png` |
| `favicon.cjs` | Íconos del sitio (favicon.ico, PNG de Apple y de la app, imagen para compartir) desde el isotipo en vector `apps/web/public/favicon.svg` | `node favicon.cjs ../../apps/web/public/favicon.svg ../../apps/web/public ../../apps/web/public/logos/slep-valparaiso.png` |
| `resize.cjs` | Redimensiona logos manteniendo la proporción | `node resize.cjs logo.png logo-400.png 400` |

## `tools/freshdesk` (importación de tickets antiguos; ver `docs/freshdesk-importacion.md`)
| Script | Para qué | Uso |
|---|---|---|
| `descargar.cjs` | Baja de Freshdesk (API, solo lectura) los tickets con conversaciones y notas, en el formato del importador. Usa la clave en `FRESHDESK_API_KEY` | `node descargar.cjs <subdominio> ..\..\..\sources\freshdesk\tickets.json` |
| `convertir-csv.cjs` | Convierte el CSV exportado de Freshdesk al mismo formato (sin conversaciones) y resume estados, tipos y prioridades | `node convertir-csv.cjs export.csv tickets.json` |
| `apps/api/src/scripts/freshdesk-import.ts` | Importa el archivo a la Mesa de ayuda (simula por defecto; `--aplicar` guarda) | `node dist/scripts/freshdesk-import.js tickets.json mapeo.json --por <RUN>` |
## ADP II: matriz de monitoreo
Se carga desde la plataforma (Planificación > ADP II > Documentos y medios). Alternativa por consola: `apps/api/src/scripts/adp-matriz.ts` (`node dist/scripts/adp-matriz.js matriz.xlsx --por <RUN> [--aplicar]`). Ver `docs/adp-ii-matriz.md`.

## `tools/etl` (análisis de archivos de GDP, sin imprimir datos personales)

| Script | Para qué | Uso |
|---|---|---|
| `csv-profile.cjs` | Perfil de cualquier CSV: columnas, tipos, vacíos, valores distintos | `node csv-profile.cjs archivo.csv` |
| `inventario-ti-calidad.cjs` | Calidad de la planilla de inventario TI (series, nombres de equipo, RUN, ubicaciones) y cruce con funcionarios | `node inventario-ti-calidad.cjs planilla.csv [funcionarios.csv]` |
| `inventario-xlsx-perfil.cjs` | Perfil del Excel de inventario (todas las pestañas): conteos, series repetidas y personas sin ficha de funcionario | `node inventario-xlsx-perfil.cjs inventario.xlsx funcionarios.csv [--nombres]` |
| `apps/api/src/scripts/inventario-informe.ts` | Informe del ETL de inventario sobre el Excel de TI (conteos y hallazgos), sin escribir en la base | `npx tsx src/scripts/inventario-informe.ts inventario.xlsx` (desde apps/api) |
| `cpat-perfil.cjs` | Perfil del catálogo CPAT (Excel «Consolidado de procedimientos administrativos»): frecuencias por dimensión, resumen por procedimiento y JSON opcional. Los datos no se guardan en el repositorio | `node cpat-perfil.cjs archivo.xlsx [--json salida.json] [--detalle]` |
| `cpat-catalogo.cjs` | Arma el archivo de carga del «Catálogo de procedimientos» desde los Excel de CPAT y un archivo de reglas de clasificación (el área lo guarda fuera del repo). Opción `--md` escribe la tabla de trabajo | `node cpat-catalogo.cjs procedimientos.xlsx transacciones.xlsx reglas.json salida.json [--md tabla.md]` |
| `xlsx-estructura.cjs` | Estructura de un Excel (pestañas, filas, primeras filas). Lector propio con jszip que abre libros que exceljs rechaza (generados por Apps Script) | `node xlsx-estructura.cjs archivo.xlsx [filas] [ancho] [pestaña]` |
| `apps/api/src/scripts/planificacion-informe.ts` | Calidad de los convenios ADP EE y del directorio de establecimientos, y cruce entre ambos, sin escribir en la base | `npx tsx src/scripts/planificacion-informe.ts base.xlsx directorio.csv` (desde apps/api) |
| `org-integrity.cjs` | Calidad de los CSV de funcionarios y organigrama: RUN, jefaturas, ciclos, consistencia | `node org-integrity.cjs <carpeta>` |

Resultados y plan en `docs/organigrama.md`.

## Scripts de la aplicación (corren en el servidor o en local)

| Script | Para qué |
|---|---|
| `apps/api/src/scripts/preflight.ts` | Verifica configuración, base, privilegios y bucket antes de arrancar |
| `apps/api/src/scripts/create-admin.ts` | Crea o habilita el primer Administrador de Plataforma |
| `apps/api/src/scripts/firmagob-test.ts` | Prueba de firma contra FirmaGob TEST |
| `apps/api/src/scripts/libro-asistencia-resumen.ts <csv> [tol]` | ETL del Libro de Asistencia (C-AUSEN) de GDP: valida el archivo y resume días a justificar sin datos personales |
| `apps/api/src/scripts/user-status.ts <RUN> activar\|desactivar` | Activa o desactiva a una persona (por ejemplo, un director que debe ingresar) |
| `apps/api/src/scripts/login-check.ts [RUN\|correo]` | Diagnostica por qué una persona no puede ingresar (estado, correo, perfiles) |
| `apps/api/src/scripts/grant-role.ts <PERFIL> "nombre"... [--aplicar]` | Asigna un perfil a personas buscadas por nombre; sin `--aplicar` solo muestra a quién encontró |
| `apps/api/src/scripts/send-digest.ts [--prueba] [--solo correo]` | Resumen diario de pendientes por correo (asistencia, permisos, actas, monitoreo) |
| `apps/api/src/scripts/presupuesto-demo.ts <carpeta>` | Genera archivos de EJEMPLO para probar el CDP de punta a punta: catálogos (ley, imputaciones, PAC), marco presupuestario simulado en Excel y respaldo de saldo en PDF. Ver `docs/demo-presupuesto.md` |
| `apps/api/src/scripts/org-ajustes.ts <json> --por <RUN> [--aplicar]` | Cargos vacantes con subrogante, cargos locales, perfiles y firmantes del CDP que la carga de GDP no deshace. Ver `docs/organigrama.md` |
| `apps/api/src/scripts/planificacion-carga.ts <carpeta> <RUN> [--aplicar]` | Carga masiva de Planificación: directorio (`*Directorio*.csv`), convenios ADP EE (`*Base_Convenios_ADP_EE*.xlsx`) y el catálogo más reciente (`Recursos_Monitoreo_*.json`). Sin `--aplicar` es vista previa |
| `apps/api/src/scripts/asistencia-cruce.ts` | Cruce del libro de asistencia con el organigrama (personas ausentes o inactivas), sin escribir en la base |

| `infra/scripts/local-stack-test.ps1` | Prueba de extremo a extremo del stack de servidor (prod + QA) en Docker Desktop |
| `infra/scripts/setup-database.sh <prod\|qa> <endpoint>` | Crea base y roles de un ambiente y genera sus `.env` sin exponer contraseñas |
| `infra/scripts/rds-ca.sh <endpoint>` | Extrae del bundle de AWS la CA exacta de la base (Prisma solo lee el primer certificado de `sslcert`) |
| `infra/scripts/certs-letsencrypt.sh <correo>` | Certificado TLS de origen (Let's Encrypt) con renovación automática |
| `infra/scripts/backup-db.sh`, `restore-test.sh` | Respaldo y prueba de restauración por ambiente |

En el servidor estos scripts se ejecutan compilados (`node dist/scripts/<script>.js`) dentro del contenedor de la API; el comando completo está en `docs/deployment.md` y en `docs/planificacion-control-gestion.md` (sección 8). Con `tsx` fallan los que levantan la aplicación de Nest (falta la metadata de los decoradores): compilar antes con `npm run build`.



## Notas para Windows PowerShell 5.1

- Las variables no distinguen mayúsculas: `$c` y `$C` son la misma variable.
- Al pasar argumentos a programas nativos (`docker`, `psql`), se pierden las comillas dobles internas. Para SQL con identificadores entre comillas (`"User"`), enviar la consulta por stdin: `'select count(*) from "User";' | docker run -i ... psql`.
