# Digitalización de procedimientos: análisis del catálogo CPAT

Estado: propuesta para decidir. Fuente: diagnóstico CPAT de la Secretaría de Gobierno Digital (cierre 20-11-2026) y dos Excel: el consolidado de procedimientos y tramitaciones, y el consolidado de transacciones (enero a agosto de 2026). Los archivos y la tabla procedimiento por procedimiento están fuera del repositorio, en `sources/cpat/clasificacion-versiones.md`. Aquí solo hay método, conteos y propuesta.

## 1. Qué contiene el catálogo

69 registros, todos «Completado»: 52 procedimientos de función común, 14 de función específica y 3 otras tramitaciones.

| Dimensión | Resultado |
|---|---|
| Área responsable | Recursos humanos 16, Administración y finanzas 14, Otro 13, Áreas del mandato 8, Fiscalía-jurídica 4, Atención de usuarios 4, Control de gestión 4, Oficina de partes 3, Gabinete 2, Tecnología 1 |
| Tipo de inicio | Solicitud de partes 29, de oficio 26, ambos 11 |
| Nivel de digitalización | Nivel 0: 23, Nivel 1: 15, Nivel 3: 18, Nivel 5: 13 (no hay 2 ni 4) |
| Canal | Presencial 58, digital 13 |
| Expediente | Sin expediente 28, mixto 19, electrónico 13, físico 9 |
| Autenticación | ClaveÚnica 22, sin autenticación 11 |
| Firma electrónica avanzada | 30 |
| Plataformas | Transversales del Estado 35, externas 16, propia 4 |
| Comunicaciones oficiales | DOC Digital 7, medios propios 13 |

La escala de «Nivel de digitalización» no está definida en el archivo. Hay que confirmarla con Gobierno Digital antes de usarla para priorizar.

## 2. Brecha frente a los estándares del diagnóstico

De los 14 procedimientos de función específica, 7 atienden a personas naturales o jurídicas.

| Estándar | Resultado |
|---|---|
| Autenticación oficial (ClaveÚnica) | 1 de 7 (14 %) |
| Interoperabilidad (Red de Interoperabilidad del Estado) | 0 procedimientos evaluables |
| Notificaciones por el Sistema de Gestión Documental (SGD) | 0 de 2 (0 %) |
| Expediente electrónico con acceso del interesado | 0 de 7 (0 %) |
| Comunicaciones oficiales por DOC Digital | 1 de 1 (100 %) |

Lo que la plataforma ya aporta a esos estándares: ingreso con ClaveÚnica (en certificación), expediente electrónico con trazabilidad y bitácora (Jurídica, Permisos, CDP) y firma electrónica simple con constancia verificable. Falta: acceso del interesado a su expediente y notificación por el canal oficial (ver Jurídica, portal aislado de declarantes).

## 3. Método

1. Se perfiló el catálogo con `tools/etl/cpat-perfil.cjs` (frecuencias por dimensión y resumen por procedimiento).
2. Se sumaron las transacciones de enero a agosto por procedimiento.
3. Cada procedimiento se asignó a un patrón de flujo, a un módulo existente o futuro, y a una oleada. Los sistemas externos ya en uso no se reconstruyen.

## 4. Patrones de flujo

Un patrón es un motor que sirve a varios procedimientos. Construir el motor una vez y configurar cada procedimiento es más barato que hacer un módulo por trámite.

| Patrón | Procedimientos | Motor ya existente |
|---|---|---|
| Solicitud con aprobación (firma por jerarquía, subrogancia) | 16 | Permisos administrativos |
| Solicitud desde el establecimiento | 4 | Portal de establecimientos y mesa de ayuda |
| Solicitud con seguimiento (tickets) | 2 | Mesa de ayuda (cola propia) |
| Expediente jurídico | 6 | Jurídica (casos, plazos hábiles, hitos, firma) |
| Proceso de planificación | 6 | Planificación y control de gestión |
| Proceso interno | 7 | Parcial (CDP, inventario) |
| Órgano colegiado (citación, acta, acuerdos) | 7 | No existe |
| Atención a la ciudadanía | 3 | No existe; requiere ClaveÚnica |
| Compras, finanzas, plataformas del Estado, gestión documental | 18 | Sistemas externos |

## 5. Propuesta por oleadas

| Oleada | Procedimientos | Transacciones 2026 | Contenido |
|---|---|---|---|
| Ya cubierto | 8 | 41 | Permisos con goce, procedimientos disciplinarios, gestión presupuestaria (CDP), instrumentos de planificación (PAL, PEL, PMG, CDC, riesgos). Faltan datos de las áreas, no código. |
| V1 | 12 | 550 | Reutiliza motores existentes. Permiso sin goce y cometidos (flujo de Permisos, el cometido con CDP); vehículos fiscales; salidas pedagógicas, modificaciones del calendario y solicitud de acompañamiento técnico (inician los establecimientos); mantenimiento de infraestructura (cola de la mesa); denuncias de maltrato y acoso, respuestas a Contraloría y a la Superintendencia (Jurídica). |
| V2 | 15 | 2.816 | Gestión de Personas: reemplazos y su continuidad, ampliaciones, licencias, cargas, sala cuna, honorarios, calificaciones, dotación, acreditación de experiencia. Es donde está el volumen: priorizar con RRHH. Incluye inventario y formularios reservados. |
| V3 | 15 | 341 | Órganos colegiados (consejos, comité directivo, conferencia de directores), portal ciudadano, instrumentos de auditoría y proyectos. Volumen bajo. |
| Externo | 19 | 4.763 | Compras (Mercado Público), finanzas (recepciones conforme, Acepta, SIGFE), Lobby, Transparencia, DOC Digital. No se reconstruye. |

Criterio: primero lo que reutiliza un motor que ya existe (poco código, mucho resultado), después lo de mayor volumen (V2), al final lo de bajo volumen o que depende de ClaveÚnica ciudadana.

## 6. Sistemas externos: integrar o enlazar

Finanzas ya tiene un módulo de recepciones conforme y usa Acepta (seguimiento de facturas) y SIGFE. Compras se hace en Mercado Público. La oficina de partes usa DOC Digital, que es además el gestor documental del Servicio (nivel 5, el mayor volumen del catálogo con unas 4.000 transacciones). Propuesta: no construir nada que compita. Solo vínculos, por ejemplo el número de CDP visible en la compra y en la recepción conforme, si Finanzas lo pide.

## 7. Decisiones y avance

Aprobado el 9 de diciembre de 2026: las oleadas V1, V2 y V3 como están, el catálogo de procedimientos dentro de la plataforma y el motor genérico de solicitudes con aprobación. DOC Digital queda como gestor documental: no se compite con él.

1. **Catálogo de procedimientos: hecho.** Módulo «Catálogo de procedimientos» (Administración). Muestra el avance por versión, filtra por área y busca. La administración corrige versión y estado y carga el catálogo desde un archivo. Repetir la carga actualiza nombre, área, dimensiones y volumen, y no pisa lo editado. Archivo de carga: `tools/etl/cpat-catalogo.cjs` con las reglas de clasificación, que se guardan fuera del repositorio (`sources/cpat/reglas-clasificacion.json`).
2. **Motor genérico de solicitudes con aprobación: hecho** (docs/solicitudes.md): formulario configurable, pasos de revisión con subrogancia, firma electrónica simple, períodos, plazo, expediente, carta con folio y registro del envío por DocDigital. Primer procedimiento: salidas pedagógicas (borrador cargable, falta confirmar los campos con el área). El permiso sin goce espera los datos de Gestión de Personas.
3. Reunión con RRHH para priorizar V2 y con Gobierno Digital para la escala de niveles.

Herramientas: `tools/etl/cpat-perfil.cjs` (perfil del catálogo) y `tools/etl/cpat-catalogo.cjs` (archivo de carga). La clasificación por procedimiento se mantiene fuera del repositorio.