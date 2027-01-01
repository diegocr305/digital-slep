# Pendientes de SLEP Digital

Estado al 9 de diciembre de 2026. Cada punto indica quién lo resuelve: **SLEP** (decisión o dato), **Desarrollo** (hay que construirlo) o **Externo** (otra institución o proveedor). Los detalles de cada área están en su checklist; aquí se resume qué falta y a quién se le pide.

## 1. Para operar lo ya construido

| # | Pendiente | De quién | Detalle |
|---|---|---|---|
| 1.1 | Desplegar a QA, probar y luego producción. Hay migraciones de mesa TI, establecimientos, subrogancias y Jurídica. | SLEP (TI) | `docs/deployment.md` |
| 1.2 | Agregar el dominio de correo de las escuelas a `GOOGLE_ALLOWED_DOMAINS` si ingresarán con correo institucional. | SLEP (TI) | Variable del servidor. Sin ella, el personal de escuelas no puede entrar con correo. |
| 1.3 | Cargar en QA: catálogo de TI («Cargar catálogo sugerido de TI», que además deja a quien lo ejecuta como supervisor), plantillas de Jurídica, equipo de Jurídica y personal de establecimientos. | SLEP (TI) | Administrar mesa de ayuda y Administrar Jurídica. |
| 1.4 | Aplicar «Usar los plazos sugeridos» en QA (Horario y plazos). Las categorías creadas antes de esta versión quedaron con plazo propio apagado o antiguo. | SLEP (TI) | Reemplaza los plazos por prioridad y los de cuatro tipos de solicitud. |
| 1.5 | Configurar el buzón institucional (SMTP). Hoy los avisos por correo quedan registrados como `mail.skipped`. | SLEP (TI) | Sin buzón no hay correos de avisos ni de claves. |
| 1.6 | Certificación de ClaveÚnica (en proceso). Después, probar el ingreso real con funcionarios y con personal de escuelas. | Externo | `docs/claveunica-certificacion.md` |
| 1.7 | Probar el ambiente de pruebas de FirmaGob y decidir si se usa para actos que exijan firma avanzada. | SLEP | `docs/firmagob.md` |
| 1.8 | Entregar la nómina de personal de los establecimientos (formato del directorio). La carga masiva ya existe, con planilla de ejemplo. | SLEP (escuelas) | Pestaña «Establecimientos» de la mesa. |
| 1.9 | Exportar de Freshdesk tickets, conversaciones, adjuntos y respuestas frecuentes. | SLEP (TI) | El importador ya existe (`docs/freshdesk-importacion.md`): falta el CSV o la clave de API para ejecutarlo. |

## 2. Decisiones que bloquean desarrollo, por área

### 2.1 Planificación (Claudia Oyarzún y equipo)

- **Ajustes de ADP II pedidos por Planificación (10-12-2026):** carátula con año e hito separados, carga por medio de verificación, revisión de Planificación, propuesta de calificación y vista preliminar con firma del Director Ejecutivo. Etapas A, B y C construidas (sección 7 de docs/adp-ii-ajustes.md). Esperan a Planificación: lista literal de medios, versión del convenio, asignación de quién informa y revisa, reglas de cumplimiento y respuesta de los indicadores cualitativos. La firma del Director Ejecutivo será simple.
- **ADP II, respuestas de Planificación (14-12-2026):** respondió medios, versión del convenio (rige el firmado, REX 04510/2026; la corrección queda identificada), responsables (solo el directivo titular reporta; Planificación revisa; la jefatura evaluadora evalúa) y que no hay indicadores cualitativos. Entregó la matriz de monitoreo (un convenio, 5 indicadores, 21 medios). **Hecho:** carga de la matriz desde la plataforma (subir el Excel, revisar y aplicar), aviso de la corrección en la ficha, carga restringida al titular y núcleo de cálculo parametrizable. **Por ejecutar:** subir el Excel en QA (Planificación > ADP II > Documentos y medios; `docs/adp-ii-matriz.md`, sección 3) y asignar «Reporta» al directivo titular. **Pendiente con Planificación para la etapa D:** confirmar la regla de cumplimiento (hoy provisoria: proporcional con tope de 100 %, ponderada), quién es la jefatura evaluadora, cómo evalúa las condiciones adicionales de las notas técnicas, fechas oficiales de los hitos y las matrices de los demás convenios.
- **Matriz de PMG** (Programa de Mejoramiento de la Gestión, anual). Hoy el instrumento aparece como «En construcción». Hace falta el Excel con: objetivos o etapas, indicadores, fórmulas, metas, ponderaciones, cortes, medios de verificación, quién reporta y quién revisa.
- **Matriz de CGE** (Convenio de Gestión Educacional, convenios directivos). Misma estructura. Aclarar si reemplaza o convive con ADP EE y a qué establecimientos aplica.
- **CDC: Planificación respondió (correo de Claudia Oyarzún, diciembre de 2026) y está construido** (reporte a mes vencido, parámetros, bloqueo, reapertura con motivo, resultados validados, reporte consolidado para la DEP, resolución, recordatorio mensual, archivos de 80 MB). Detalle y nueve definiciones que siguen abiertas en `docs/cdc-antecedentes.md` («Qué falta definir con Planificación»). **Por ejecutar:** desplegar a QA y probar con el manual (sección 3 de `docs/manual-de-pruebas.md`), programar el cron de `cdc-recordatorio.js` y pedir la **matriz de CDC 2027** en Excel (hoy solo existe en el código del prototipo anterior: 9 indicadores, meta 98 %). **Sin construir:** visación previa de las jefaturas, a la espera de Claudia.
- **Asignar quién reporta y quién revisa cada indicador** (Planificación > Accesos por instrumento). Sin esto solo la administración ve y registra.
- **Aclaraciones del catálogo:** PAL2027-04 (universo de establecimientos) y PAL2027-05 (meta «Diagnóstico inicial» frente a 100 %). Formalizar la corrección del convenio ADP II remitida el 01-12-2026.
- **ADP EE:** 22 indicadores sin metas y 6 convenios con ponderaciones que no suman 100 %. Se corrigen en la ficha del convenio con respaldo.
- Cuando lleguen las matrices: Desarrollo agrega un cargador para ese formato y habilita las pantallas (`InstrumentPending`). Ver `docs/planificacion-control-gestion.md`, secciones 7 a 10.

### 2.2 Presupuesto (Jocelyn González, encargada)

Se le pregunta a ella. La lista completa está en `docs/presupuesto-checklist-area.md`. Lo principal:

**Para la próxima reunión con Jocelyn** (respondió que el correlativo es anual y que los números no se guardan: se asignan a medida que caen las solicitudes):
- **¿P01 y P02 comparten una sola secuencia por año** (1, 2, 3… sin importar el programa)? Hoy el sistema numera por año y programa. Si comparten, se cambia la unicidad a año y número (cambio chico, no hecho hasta que lo confirme).
- **¿«A medida que caen las solicitudes» significa que el número se asigna cuando la solicitud llega a Presupuesto?** Hoy se asigna al enviar el CDP a firma (sin reservar números; propone el máximo + 1; si un firmante lo devuelve, conserva el mismo; los anulados no se reutilizan).
- **Imputación presupuestaria:** qué le pareció interesante exactamente. Opciones: (1) que quien solicita no elija la imputación y la defina solo Presupuesto; (2) que al elegir el folio se complete la imputación y el «comprometido a la fecha» sumando los CDP anteriores del mismo folio (hoy se escriben a mano).
- **Documentos que sube Compras a Mercado Público:** confirmar que es el CDP firmado y si piden además el formulario con otro formato (la vista previa de la solicitud no es documento oficial).
- Numeración del CDP: correlativo por año o por año y programa, cuándo se asigna, reutilización de anulados y formato (`292`, `0292`, `01`).
- N.º de formulario y folio presupuestario: quién los asigna y con qué criterio.
- Firmantes y calidades; si una misma persona firma dos veces en distinta calidad; si alcanza la firma electrónica simple.
- Etapas posteriores a la emisión del CDP (compromiso, OC, REX): hoy el módulo se detiene en la emisión.
- Finanzas ya usa recepciones conforme, Acepta (seguimiento de facturas) y SIGFE. **Pregunta:** ¿se necesita que el CDP se vincule con alguno de ellos (por ejemplo, el número de CDP en la OC o en la recepción conforme)? Si no, no se construye nada de finanzas.

### 2.3 Jurídica

Ver `docs/juridica-checklist.md`. Sin respuesta todavía:

- Firma por acto y rol (fiscal, actuario, declarante, inculpado) y mecanismo de firma del declarante.
- Foliación: si se folia al finalizar cada documento o al entregar el expediente.
- Notificaciones: efectos de cada vía y cuándo corresponde carta certificada, por acto y régimen.
- Tipos de recurso administrativo y documentos que exige cada uno (reposición, jerárquico, revisión, otros).
- Plazos de descargos y recursos (hoy 5 días hábiles provisorios) y cómputo de la prórroga del art. 135.
- Vigencia del manual (REX 3494 de 2021), reglas por régimen P01 y P02, custodia y retención de expedientes, equipo y administración.
- Revisión de las 29 plantillas iniciales.

### 2.4 Mesa de ayuda TI (resuelto por ahora)

- **Supervisor:** Diego Cabrera (ADMIN_PLATAFORMA), hasta que la jefatura designe a otra persona.
- **Plazos:** fijados por TI con criterio propio (`docs/mesa-de-ayuda.md`, sección Plazos). Revisar con la jefatura cuando haya meses de datos reales; el informe de la mesa muestra cuántos se cumplen.
- Pendiente: definir el equipo con roles y grupos (quién es agente, quién lector).

### 2.5 Digitalización de procedimientos (Ley 21.180)

- **Normas técnicas y guías de la wiki de Gobierno Digital:** dejar los PDF en sources/normas/ (la wiki no se puede leer desde la herramienta). Ver docs/normativa-transformacion-digital.md.
- **Motor de solicitudes ya construido** (docs/solicitudes.md). Falta que el área defina, por trámite, los campos, el plazo, quién revisa y los períodos; con eso se enciende cada tipo en «Administrar solicitudes».
- **Salidas pedagógicas:** el área debe confirmar los requisitos, el formulario actual, quién revisa y cómo se envía la carta al DEPROV (docs/salidas-pedagogicas.md, sección 4).
- **Permiso sin goce de remuneraciones:** esperando los datos de Gestión de Personas.
- **DocDigital:** definir si el envío entre órganos se registra a mano o por integración.

### 2.6 Marcaje de asistencia (administración central)

Diseño, lista de verificación y estado en `docs/marcaje-asistencia.md`. La versión 1 está construida para QA; falta lo siguiente antes de usarla con el personal:

- **Dirección:** decidir cómo se relaciona con la licitación del sistema de marcaje y de remuneraciones (piloto, transitorio o complemento) y firmar el acto administrativo que adopta el sistema.
- **Gestión de Personas:** confirmar el formato de salida de las marcas (adaptable al sistema que se contrate), jornada y tolerancia.
- **Jurídica:** régimen de cada calidad jurídica de P01, textos del dictamen D242N26 de Contraloría y de la Ley 21.719, aviso de privacidad y retención de datos.
- **TI:** coordenadas de Blanco 937, medición del GPS y de la cobertura de Wi-Fi, modelo y ubicación de las dos tabletas.
- **Contraloría:** confirmar si el Servicio informó por SIAD sus sistemas de control de asistencia y su cronograma.

### 2.6.1 Marcaje: escala a P02 (66 establecimientos)
- **Correo de los comprobantes.** Construido: cada sede envía desde su casilla de Google con clave de aplicación (`docs/marcaje-asistencia.md`, «Casilla de envío por sede»). **Por ejecutar:** crear los buzones (uno por establecimiento), activar la verificación en dos pasos, confirmar que el administrador de Google permite claves de aplicación y cargar correo y clave en cada sede. Alternativa si no se puede: Amazon SES (subdominio `avisos.slepvalparaiso.cl`, DKIM, un solo SPF con Google y Amazon, salir del modo de pruebas, credenciales SMTP; ~0,10 USD por 1.000 correos).
- **Carga de sedes y tabletas** de los 66 establecimientos (coordenadas y radio de cada uno).
- **Dimensionamiento ofrecido** (3.700 marcas en 30 minutos, 12.000 al día, balanceo de carga y procesamiento asíncrono): hoy cada ambiente corre en una sola instancia. Falta una prueba de carga que lo respalde y decidir si se justifica un servidor mayor.
- **Respaldos de la base de datos:** confirmar que hay un respaldo diario fuera del servidor.
- **Usuarios, roles y contratos:** ver 2.8.

### 2.7 Subrogancias

Sin decisiones pendientes. El viernes cierra a las 18:00 y el respaldo es opcional.

### 2.8 Usuarios, roles y contratos (personal de los 66 establecimientos)
La consulta al mercado ofreció un perfil único por RUT vinculado a uno o varios contratos y establecimientos (P02: 3.712 personas, 5.934 contratos vigentes, 1.387 con dos o más contratos), con reglas configurables para asociar cada marca al vínculo correspondiente y el control de asistencia desacoplado del cálculo de remuneraciones.

**Hoy el modelo no lo cubre:** `User.run` es único (bien), pero la ficha laboral son columnas sueltas en `User` (un solo contrato), `SchoolStaff` fuerza a una persona a un solo establecimiento, `UserRole` no tiene alcance por establecimiento ni contrato, y la marca no registra a qué vínculo corresponde.

**Propuesta de construcción:** (1) tabla de contratos (persona, establecimiento o unidad, tipo, jornada, fechas, cargo, identificador externo), migrando la ficha actual como primer contrato; (2) roles con alcance por establecimiento o unidad; (3) la marca busca los contratos de la persona en la sede: uno, lo asocia; varios, aplica la regla configurada o pide elegir.

**Por pedir (bloquean el diseño):**
1. **Origen de la nómina con contratos** (RRHH, Excel u otro sistema) y el **identificador del contrato**.
2. **Regla cuando hay dos o más contratos en el mismo establecimiento:** ¿la decide el sistema (por jornada, por horario) o la persona?
3. **Roles del personal de los establecimientos** además de director/a y encargado/a de informática, y quién los asigna.
4. **Documento de la consulta al mercado**, para que el modelo cumpla lo que se ofreció.
5. **Prioridad:** modelo de contratos primero, o primero cargar la nómina de los establecimientos (pendiente desde antes).

## 3. Por desarrollar

| Módulo | Qué falta | Depende de |
|---|---|---|
| Jurídica | Firma de actas con ClaveÚnica (fiscal y actuario) y mecanismo para el declarante; portal aislado para declarantes; entrega del expediente con acuse y exportación autorizada; alertas por correo de los plazos; foliación definitiva. | ClaveÚnica, decisiones de 2.3 |
| Mesa de ayuda | Importación desde Freshdesk (V3); correo entrante como ticket; que el personal de un establecimiento vea las solicitudes de su colegio; avisos por correo. | Buzón SMTP, exportación de Freshdesk |
| Subrogancias | Los firmantes del CDP (Presupuesto y Subdirección) se cambian aparte: integrarlos; aviso a quien reemplaza cuando llegan justificaciones nuevas. | Presupuesto |
| Presupuesto | Etapas posteriores a la emisión del CDP; numeración definitiva. Opcional, a definir con el área: llevar en la plataforma el presupuesto asignado por establecimiento y subvención, con saldo calculado con cada CDP emitido y carga masiva desde Excel (hoy el saldo se acredita con la consulta de SIGFE y se adjunta). Ver docs/demo-presupuesto.md. | 2.2 |
| Planificación | Pantallas y cargadores de PMG, CGE y CDC. | 2.1 |
| Organigrama | Exportación a PDF o impresión. | Nada |
| Solicitudes con aprobación | Adjuntos y foliación del expediente; verificación pública de la carta; exportar el expediente en PDF; alertas de plazos; integración con DocDigital; firma avanzada si la norma la exige. Lista completa en docs/solicitudes.md. | Normas técnicas, buzón SMTP, Gobierno Digital |
| Plataforma | Que el estado del procedimiento en el catálogo se actualice solo desde el trámite configurado. | Nada |

## 4. Por probar y asegurar (no existe hoy)

- **Pruebas en navegador** (por ejemplo Playwright): las pruebas actuales son de API y de componentes. Falta recorrer los flujos completos como una persona.
- **Accesibilidad:** revisión con lector de pantalla y teclado de mesa de ayuda, Jurídica, editor de texto y subrogancias.
- **Seguridad:** revisión externa o prueba de intrusión antes de abrir a todo el Servicio; revisión de permisos de las rutas nuevas.
- **Respaldo y recuperación:** probar una restauración real de la base y de los archivos.
- **Carga:** prueba con volumen real (tickets, expedientes, usuarios).
- **Monitoreo:** alertas ante caídas, errores y espacio en disco.
- **Retención de datos:** cuánto tiempo se conservan expedientes, tickets, claves temporales y auditoría.

## 5. Digitalización de procedimientos (CPAT)

Análisis y propuesta en `docs/cpat-digitalizacion.md`. La tabla procedimiento por procedimiento está fuera del repositorio.

Oleadas aprobadas. El catálogo de procedimientos y el motor de solicitudes con aprobación ya están en la plataforma. El catálogo hay que cargarlo en QA con el archivo que genera 	ools/etl/cpat-catalogo.cjs. El primer caso es salidas pedagógicas; el permiso sin goce espera los datos de Gestión de Personas.

Pendiente de confirmar con Gobierno Digital: el significado de la escala «Nivel de digitalización» 0 a 5 (el archivo no la define).

## Calendario de actividades de Planificación (idea de Claudia Oyarzún)
- **Hecho (etapa 1):** calendario en Planificación → Calendario de actividades (solo administración). Actividades propias con fechas, hora, instrumento, tipo, estado y responsable; vistas Mes y Agenda; filtros; plazos del CDC y de otros instrumentos calculados solos; feriados.
- **Pendiente, a definir con Claudia (Desarrollo/SLEP):** si el calendario es de todo el equipo o cada persona ve lo suyo (hoy lo ve toda la administración de Planificación); recordatorios por correo antes de un plazo y con cuántos días; vista Año; plazos de los medios de verificación en el calendario; calendario escolar como referencia.
- **Etapa siguiente:** enlace «Agregar a Google Calendar» por actividad y calendario suscrito (enlace .ics privado por persona, sin datos sensibles). Los recordatorios los envía la plataforma, no Google. Sincronización de ida y vuelta con Google: no se hace por ahora.
