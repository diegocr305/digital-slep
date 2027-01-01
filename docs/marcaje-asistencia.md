# Marcaje de asistencia: diseño, normativa y lista para que no quede nada al aire

Estado: versión 1 construida y probada para QA (ver sección 9). Decisiones del 11-12-2026. Alcance de la versión 1: personal de la administración central (programa P01), donde la persona elige si marca entrada o salida (puede marcar varias veces al día), sin colación.

## 1. Objetivo

Reemplazar el libro de asistencia y su archivo importado por un registro de entrada y salida que sea objetivo, trazable y verificable, como instruye la Contraloría. Debe poder usarse en tabletas de la oficina y desde el celular, sin permitir marcar desde fuera de las dependencias del Servicio (por ejemplo, Viña, Quillota o la carretera). La dirección de la sede es Blanco 937, Valparaíso.

## 2. Marco normativo y estado de la verificación

| Fuente | Qué dice, en lo que importa | Verificación |
|---|---|---|
| Oficio N.º E123145 de la Contraloría General (22-07-2025) | Los libros de asistencia en papel ya no son un mecanismo idóneo. Los servicios deben usar mecanismos tecnológicos que garanticen integridad, veracidad, transparencia, confiabilidad y oportunidad del registro de ingresos y salidas, y que acrediten la identidad de la persona. Menciona tarjetas electrónicas, biometría, software en línea y aplicaciones móviles. La jefatura superior determina el sistema mediante un acto administrativo. Varios sistemas en un mismo organismo solo proceden de modo excepcional, para personas individualizadas y con acto fundado; la jerarquía del cargo no basta. Pedía un informe por SIAD en 20 días hábiles y, para quienes no tuvieran sistema, implementarlo en 2025 o, sin presupuesto, a más tardar en el primer semestre de 2026 | Leído el original. Copia en `sources/normas/CGR-oficio-E123145-2025.pdf` (fuera del repositorio) |
| Dictamen N.º D242N26 de la Contraloría (abril 2026) | Habría validado ClaveÚnica para autenticar en un sistema de control horario y la georreferenciación para asociar la marca al centro de trabajo, cuando la ubicación se toma solo al marcar y no hay seguimiento permanente | **Sin verificar con el texto original.** Viene de un resumen de terceros. Obtener el dictamen en contraloria.cl antes de citarlo en la resolución |
| Código del Trabajo y normas de la Dirección del Trabajo sobre registro electrónico | Rigen a quienes están bajo el Código del Trabajo. Para planta y contrata se usan solo como referencia de buena práctica (identidad, comprobante, no alterar registros, respaldos) | Confirmar con Jurídica y Gestión de Personas el régimen de cada calidad jurídica de P01 |
| Ley 21.719 de protección de datos personales | La ubicación y la identidad son datos personales. Alcanza a organismos públicos. La entrada en vigencia habría sido postergada del 1-12-2026 al 15-10-2027 por la Ley 21.855 | **Sin verificar con la norma.** Hay fuentes que discrepan. Mientras tanto rige la Ley 19.628 y se diseña con los principios de la nueva |
| Ley 21.180 de Transformación Digital | La autenticación debe usar ClaveÚnica cuando requiere autenticación digital | Ver `docs/normativa-transformacion-digital.md` |

## 3. Decisiones tomadas

| Tema | Decisión |
|---|---|
| Personas incluidas | Administración central, programa P01 |
| Marcas por día | Las que la persona haga: elige con el botón verde «Marcar entrada» o el rojo «Marcar salida». Sin colación en la versión 1 |
| Identidad en producción | ClaveÚnica, cuando esté certificada |
| Identidad en las pruebas | Correo institucional (Google) |
| Vías de marcaje | Tabletas con teclado en la oficina y celular por QR dinámico |
| Fuera del área | El celular no puede marcar fuera de Blanco 937 y su entorno |
| Radio de la geocerca | 100 metros, con tolerancia por la imprecisión del GPS (ver 4.3). Se evaluó 50 metros, pero se descarta para no rechazar marcas por GPS impreciso |
| Foto de respaldo en la tableta | Apagada |
| Punto central de la geocerca | Latitud -33.040410790736296, longitud -71.62572358824164 (Blanco 937, Valparaíso), entregadas por TI el 11-12-2026. Se verifica con medición en terreno |
| Formato de archivos para remuneraciones y para otros sistemas | Pendiente: el Servicio está licitando el sistema de remuneraciones y el de marcaje. Los archivos de salida serán adaptables al sistema que se contrate. Gestión de Personas debe confirmar el formato |
| Red y ubicación de las tabletas | Red del Servicio, en las entradas o puntos estratégicos para cubrir toda la oficina |

## 4. Diseño de la versión 1

### 4.1 Vías de marcaje

1. **Tableta con teclado (principal).** La persona digita su RUN y su PIN de 6 dígitos. La identidad fuerte se verifica una sola vez, al crear el PIN con ClaveÚnica (en pruebas, con el correo institucional). Después marcar toma unos segundos y no hace cola.
2. **Celular por QR dinámico.** La tableta en reposo muestra un QR que cambia cada 20 a 30 segundos. La persona lo escanea, inicia sesión (ClaveÚnica o correo institucional en pruebas) y el celular informa su ubicación. El servidor valida todo junto y registra la marca.
3. **Marca fuera de las dependencias:** no está en la versión 1. Una persona en comisión o terreno usa los permisos y justificaciones existentes. Se evalúa para la versión siguiente, ligada a cometidos autorizados.

### 4.2 Reglas de la marca

- **La persona elige** si marca entrada o salida (Gestión de Personas decidió no automatizarlo) y puede marcar varias veces al día. El sistema no rechaza por el orden: si repite la misma marca o marca una salida sin entrada, la registra igual y avisa a la persona por correo (aviso informativo: puede ser intencional) y en pantalla. Si fue un error, lo rectifica en la justificación de asistencia.
- Se rechaza solo el doble toque (la misma marca en menos de un minuto) y una salida antes del intervalo mínimo desde una entrada (propuesto: 5 minutos).
- El día se calcula con la **primera entrada** y la **última salida**; las marcas repetidas aparecen como alerta en el resumen de Gestión de Personas. Todas las marcas se guardan sin límite de cantidad; en «Marcas del día» cada persona muestra el total («3 marcas (1 entrada, 2 salidas)») y, al abrirlo, la lista completa en orden. El CSV sigue con una fila por persona y día, con la primera entrada y la última salida.
- La hora la pone siempre el servidor, nunca el equipo de la persona ni la tableta.
- Una marca no se edita ni se borra. Lo que falte o esté mal se corrige con la rectificación de asistencia y la justificación de horas que ya existen, que conservan el original y dejan responsable, fecha y motivo.
- Cada marca guarda: persona, tipo (entrada o salida), hora del servidor, vía (tableta o celular), equipo, método de autenticación, resultado de la geocerca, distancia y precisión aproximadas, estado y un hash encadenado con la marca anterior para detectar alteraciones.
- Estados: válida, en contingencia (ver 4.5) y observada (si una regla antifraude la marca para revisión, sin impedirla en las tabletas).

### 4.3 Geocerca de Blanco 937

- Es un círculo definido por sede: latitud y longitud del punto central y radio. Los define y cambia la administración. Las coordenadas exactas se obtienen con un visor oficial y se verifican midiendo con un celular en el interior del edificio y en los accesos.
- Parámetros iniciales, todos configurables:

| Parámetro | Valor inicial | Qué hace |
|---|---|---|
| Radio | 100 m | Distancia máxima al centro de la sede |
| Tolerancia por precisión | hasta 50 m | Se suma al radio la imprecisión que informa el GPS, con ese tope. Así un GPS impreciso no rechaza a quien sí está dentro |
| Precisión máxima aceptada | 150 m | Si el GPS informa más error que esto, el celular no marca; se pide reintentar o usar la tableta |
| Reintentos | 2 | Antes de derivar a la tableta |

- La ubicación se pide solo al momento de marcar. No hay seguimiento. Se guarda el resultado, la distancia aproximada y la precisión; las coordenadas exactas, si se guardan, se eliminan en un plazo corto (propuesta: 90 días), salvo que haya un reclamo abierto.
- El QR prueba que la persona estuvo frente a una pantalla de la oficina. La geocerca es una segunda barrera contra marcar a distancia con una captura del QR. Por eso se puede ser flexible con la precisión sin abrir un hueco.

### 4.4 Medidas contra marcas indebidas

| Riesgo | Medida |
|---|---|
| Alguien marca por otra persona en la tableta | PIN personal con bloqueo por intentos fallidos; aviso a la persona cada vez que marca (en pantalla y, cuando exista el buzón, por correo); revisión de anomalías |
| Reenvío de una captura del QR | Vigencia de 20 a 30 segundos más la geocerca; el residual es alguien en la calle cerca de la puerta, que se detecta por radio ajustado y alertas |
| GPS falso | Un navegador no lo impide del todo. Se compensa con el QR de vigencia corta, el registro del equipo y de la red, y las alertas |
| Un mismo celular marca por varias personas | Se registra el equipo y se alerta si marca por más de una persona |
| Alteración posterior | Registros inmutables con hash encadenado y auditoría de cada consulta y corrección |
| Hora manipulada | La hora es del servidor |

### 4.5 Contingencia

**Decisión de la versión 1:** la tableta no guarda marcas sin conexión. Verificar un PIN sin conexión exigiría dejar en la tableta los hashes de los PIN de todas las personas, y eso aumenta el riesgo. En su lugar, ante un corte, la persona deja constancia en el registro de contingencia que fija el procedimiento (con firma de la jefatura) y Gestión de Personas ingresa después la marca en «Administrar marcaje > Contingencia y PIN». Esa marca queda con estado «contingencia», con quién la registró y su motivo, y solo se acepta si falta esa marca ese día. Un cola sin conexión con verificación del PIN queda para una versión posterior, si se justifica.

### 4.6 Tabletas y red

- Dos tabletas con teclado, en red del Servicio, puestas en las entradas o puntos estratégicos que cubran toda la oficina.
- Cada tableta se inscribe como equipo autorizado y funciona en modo quiosco (solo la pantalla de marcaje). Quien no está inscrito no puede mostrar un QR válido ni marcar.
- Se mide la cobertura de Wi-Fi en cada punto antes de fijar la tableta.
- Las tabletas se fijan físicamente o se guardan fuera del horario para evitar robo y manipulación.

### 4.7 Integración y salidas

- Las marcas alimentan el cálculo que ya existe de atrasos, ausencias y días a justificar (jornada y tolerancia de la administración).
- Para remuneraciones y para el sistema que se licite, la plataforma ofrece una exportación **con columnas configurables**: persona, fecha, hora de entrada, hora de salida y estado. Cuando Gestión de Personas confirme el formato o el sistema esté contratado, se agrega el adaptador. No se fija un formato ahora.
- El módulo se diseña desacoplado, de modo que si el sistema que se licite pasa a ser el oficial, se pueda reemplazar sin perder el historial.

## 5. Para que no quede nada al aire

Cada punto necesita un responsable y una evidencia antes de la puesta en marcha. El responsable es una propuesta.

### 5.1 Jurídico y administrativo

| Punto | Qué hay que hacer | Responsable | Evidencia |
|---|---|---|---|
| Acto administrativo que adopta el sistema | Resolución de la jefatura superior que fije: qué sistema se usa y para quién, jornada y tolerancia, vías de marcaje, geocerca, procedimiento de contingencia, rectificaciones, responsables y conservación | Dirección Ejecutiva, con Jurídica y Gestión de Personas | Resolución firmada |
| Un solo sistema o excepciones | Si conviven dos sistemas (por ejemplo, el actual y el licitado, o tabletas y celular para personas distintas), el acto debe fundarlo e individualizar a las personas. El cargo, por sí solo, no basta | Jurídica | Considerando en la resolución |
| Informe a Contraloría | Confirmar si el Servicio informó por SIAD sus sistemas de control y su cronograma. Si no, o si cambia, informar | Dirección y Gestión de Personas | Comprobante de ingreso en SIAD |
| Régimen por calidad jurídica | Confirmar qué personas de P01 están bajo el Estatuto Administrativo y cuáles bajo el Código del Trabajo, y si a estas últimas se aplica la normativa de la Dirección del Trabajo | Jurídica | Nómina por régimen |
| Dictamen D242N26 y Ley 21.719 | Obtener los textos originales y confirmar vigencia | Jurídica | Copias en `sources/normas` |
| Coherencia con la licitación | La licitación del sistema de marcaje y de remuneraciones está en curso. Definir si este módulo es piloto, transitorio o complemento, para no duplicar gasto ni crear dos sistemas sin acto que lo funde | Dirección, Administración y Finanzas y TI | Decisión escrita |

### 5.2 Datos personales

| Punto | Qué hay que hacer | Responsable | Evidencia |
|---|---|---|---|
| Aviso de privacidad | Informar a las personas qué datos se registran (identidad, hora, vía, ubicación al marcar), para qué, quién accede y por cuánto tiempo | Gestión de Personas y Jurídica | Aviso publicado y comunicado |
| Minimización | Se pide la ubicación solo al marcar, no hay seguimiento, no hay foto ni biometría, y se guarda el mínimo | TI | Diseño y pruebas |
| Retención | Definir cuánto se conservan las marcas, las coordenadas y los registros de auditoría. Propuesta: coordenadas 90 días; marcas según las reglas de conservación de documentos del Estado | Fiscalía y Archivo | Resolución o instructivo |
| Acceso | Cada persona ve sus marcas; Gestión de Personas ve las de su ámbito; la jefatura, las de su equipo; la auditoría, el registro. Toda consulta queda registrada | TI y Gestión de Personas | Matriz de perfiles |
| Derechos de las personas | Procedimiento para solicitar acceso o rectificación de sus registros | Gestión de Personas y Jurídica | Instructivo |
| Asociaciones de funcionarios | Informar y escuchar antes de la puesta en marcha | Gestión de Personas | Acta o comunicación |

### 5.3 Seguridad y continuidad

| Punto | Qué hay que hacer | Responsable | Evidencia |
|---|---|---|---|
| Autenticación | ClaveÚnica en producción; correo institucional solo en pruebas. PIN guardado con hash, con bloqueo por intentos fallidos | TI | Pruebas |
| Equipos | Tabletas inscritas, en modo quiosco, con sistema actualizado y fijas | TI | Inventario y ficha de cada tableta |
| Hora | Servidor sincronizado y hora del servidor en toda marca | TI | Prueba |
| Registro inmutable | Hash encadenado, sin edición ni borrado, auditoría de rectificaciones | TI | Prueba de alteración |
| Respaldo y recuperación | Respaldo de las marcas y prueba de restauración | TI | Informe de la prueba |
| Contingencia | Procedimiento y prueba de corte | TI y Gestión de Personas | Procedimiento y acta de prueba |
| Revisión externa | Revisión de seguridad antes de abrir a toda la administración central | TI | Informe |

### 5.4 Operación

| Punto | Qué hay que hacer | Responsable | Evidencia |
|---|---|---|---|
| Medición en terreno | Fijar el punto central y comprobar la cobertura de GPS y de Wi-Fi caminando por la oficina, los accesos y el exterior | TI | Informe con mediciones y radio definitivo |
| Personas sin celular o sin acceso | Pueden marcar en la tableta. La tableta debe ser accesible | Gestión de Personas | Prueba con usuarios |
| Olvidos y fallas | Cómo se justifica una marca olvidada y quién corrige | Gestión de Personas | Instructivo |
| Marcas indebidas | Procedimiento ante una marca hecha por otra persona o desde un lugar indebido, y a quién se informa | Fiscalía y Gestión de Personas | Instructivo |
| Capacitación y comunicación | Instructivo corto y sesión de explicación | Gestión de Personas y TI | Material y asistencia |
| Prueba paralela | Convivencia de unas semanas entre el sistema actual y el nuevo antes de apagar el actual | Gestión de Personas | Comparación de resultados |
| Soporte | Quién atiende fallas y en qué horario | TI | Canal definido en la mesa de ayuda |
| Reportes | Reportes para jefaturas, Gestión de Personas y auditoría; exportación hacia remuneraciones | TI | Reportes aprobados |

## 6. Alcance de la versión 1 y siguientes

**Versión 1 (en QA con correo institucional):** registro de marcas con hash encadenado; tableta con RUN y PIN; QR dinámico con geocerca en el celular; inscripción de tabletas y de PIN; «Mis marcas»; resumen del día para Gestión de Personas con avisos; exportación con columnas configurables; marca de contingencia que registra Gestión de Personas. Lo que se construyó está en la sección 9.

**Después:** ClaveÚnica, comprobante por correo, alertas de anomalías, marca fuera de sede con cometido autorizado, colación, turnos y adaptador al sistema licitado.

**No incluye:** biometría, foto de respaldo, seguimiento de ubicación, horas extraordinarias ni remuneraciones.

## 7. Qué falta para empezar

1. Gestión de Personas: confirmar el formato de salida o esperar el sistema que se licite, y la jornada y la tolerancia vigentes.
2. Dirección: decisión sobre la relación con la licitación (piloto, transitorio o complemento) y, con Jurídica, el borrador del acto administrativo.
3. TI: coordenadas del punto central de Blanco 937, medición del GPS y de la cobertura de Wi-Fi, modelo y ubicación de las dos tabletas.
4. Jurídica: textos del dictamen D242N26 y de la Ley 21.719, y régimen de cada calidad jurídica.
5. El punto 6 de la lista de decisiones del 11-12-2026 llegó vacío: confirmar si faltaba algo.

## 8. Cómo se probará

- Marcar entrada y salida en la tableta con RUN y PIN; bloqueo tras intentos fallidos.
- Marcar con QR dentro del área: acepta. Fuera: rechaza con mensaje claro. Con GPS impreciso: acepta si cae dentro de la tolerancia y se deriva a la tableta si no.
- QR vencido o reutilizado: rechaza.
- Una segunda entrada el mismo día o una salida sin entrada: se registra y avisa por correo (la persona elige); solo se rechaza el doble toque.
- Cortar la conexión de la tableta: no guarda marcas sin conexión (decisión de la versión 1, ver 4.5); muestra el aviso y Gestión de Personas ingresa después la marca de contingencia, con su motivo.
- Intentar editar o borrar una marca: no hay forma; la corrección pasa por la rectificación y deja el original.
- Cada persona ve solo sus marcas; una jefatura ve solo las de su equipo; todo acceso queda en la auditoría.

## 9. Qué se construyó (versión 1)

**Menú:** «Marcar asistencia» (todo el personal que no es de establecimientos) y «Administrar marcaje» (Gestión de Personas y administración de la plataforma). La tableta usa la dirección `/tableta`, que no pide sesión de persona.

**En la API** (`/api/v1/marcaje`): tabletas con código propio (solo se guarda su huella; el código se muestra una vez), QR firmado de 25 segundos de rotación y 45 de vigencia, geocerca con los parámetros de la sección 4.3, PIN con scrypt y bloqueo tras 5 intentos fallidos por 10 minutos, secuencia de una entrada y una salida con intervalo mínimo, hora del servidor, huella encadenada por persona, resumen del día, exportación configurable, restablecimiento de PIN y marca de contingencia. Rechazos y acciones administrativas quedan en la auditoría. Cada marca guarda la distancia y la precisión aproximadas y **no** las coordenadas exactas.

**Pruebas:** 15 pruebas de las reglas, 15 de punta a punta de la API y 15 de las pantallas.

**Cómo probarlo en QA**
1. Como Gestión de Personas o administración, en «Administrar marcaje > Sede y geocerca», pulsar «Crear la sede inicial» (queda con el punto central y los radios de este documento).
2. En «Tabletas», crear una tableta y copiar su código. En la tableta, abrir `/tableta` y pegar el código.
3. Cada persona entra a «Marcar asistencia» y crea su PIN.
4. Marcar en la tableta con RUN y PIN. Marcar desde el celular escaneando el QR de la tableta con la cámara: pide iniciar sesión y la ubicación.
5. En «Marcas del día» ver el resultado, y en «Exportar» descargar el CSV.

**Cambios de infraestructura que acompañan esta versión (hay que desplegarlos):**
- nginx bloqueaba la ubicación para todo el sitio (`Permissions-Policy: geolocation=()`). Se cambió a `geolocation=(self)` en `infra/nginx/snippets/security-headers.inc`. Hay que recargar nginx al desplegar; sin esto el celular no puede pedir la ubicación.
- Al entrar sin sesión a un enlace profundo (como el del QR), el ingreso ahora conserva el destino y vuelve a él. El servidor acepta destinos internos de hasta 400 caracteres.
- Variable `MARCAJE_QR_TTL_SECONDS` (por defecto 120, entre 30 y 600): segundos que vale el QR de la tableta. La tableta lo renueva cada 25 s; cada código sirve hasta vencer su vigencia. Para cambiarla en un servidor se agrega a `/opt/slep-digital/env/<ambiente>.env` y se reinicia la API (ver deployment.md).
- Variable nueva `MARCAJE_ALLOWED_METHODS` (por defecto `claveunica,google`). En producción, dejar solo `claveunica` cuando esté certificada.

**Lo que todavía no está:** ClaveÚnica como método exclusivo (depende de la certificación), comprobante por correo (depende del buzón institucional), cálculo de atrasos con la jornada y la tolerancia (depende de que Gestión de Personas confirme la jornada), alertas automáticas, marca fuera de sede con cometido autorizado, cola sin conexión en la tableta y el adaptador al formato del sistema que se licite. Tampoco están hechos los puntos de la sección 5: acto administrativo, informe a Contraloría, aviso de privacidad, medición en terreno y demás.

## 10. Versión 1.1: escáner en la app, celular de confianza y marcas observadas (17-12-2026)
**Escáner del QR dentro de la app.** En «Marcar asistencia» hay un botón «Escanear el QR de la tableta». Abre la cámara trasera, lee el QR y lleva directo a registrar la marca, con la sesión ya iniciada. Solo acepta QR de una tableta de SLEP Digital: cualquier otro código se rechaza y nunca se abre (protección contra QR falsos pegados encima). La validación en el servidor no cambia: sesión, QR firmado de 45 segundos de una tableta activa y geocerca. Requiere `camera=(self)` en la cabecera `Permissions-Policy` (nginx). En iPhone se usa la librería jsQR (se descarga solo al abrir el escáner). La cámara del teléfono sigue sirviendo.
**Celular de confianza.** La app guarda en el celular una clave aleatoria; el servidor guarda solo su huella (tabla `AttendancePhone`). El primer celular con que la persona marca queda registrado solo; puede tener hasta 2, ponerles nombre o quitarlos en «Marcar asistencia». Gestión de Personas los ve y quita en «Contingencia y PIN».
**Marcas observadas.** Una marca desde un celular distinto al registrado, sin clave, o con el celular registrado por otra persona **se registra igual** pero queda `OBSERVADA` con el motivo. La persona lo ve al marcar («Su marca quedó observada: …») y Gestión de Personas en «Marcas del día» (columna Avisos). No se bloquea: los equipos cambian y fallan, y bloquear perjudica a quien marca bien.
**Lo que no se guarda.** Ni el modelo ni el nombre del equipo (el navegador no lo entrega), ni la IP completa, ni coordenadas.
**Límites conocidos.**
- Borrar los datos del sitio, usar otro navegador o, en iPhone, alternar entre Safari y la app instalada (tienen almacenamiento separado) hace que el celular se vea como uno nuevo: la marca queda observada hasta que se registre. Recomendación: marcar siempre desde la app instalada.
- Una página web no puede saber si el GPS es simulado. La señal «red del Servicio» (IP de la oficina) quedó pendiente.
**Aviso de privacidad.** Informar a los funcionarios que se registra un identificador aleatorio del celular, la distancia aproximada a la sede y si la marca quedó observada. Debe ir en el aviso de privacidad y en el acto administrativo del marcaje (Jurídica).
## 11. PIN inicial y carga masiva (v1.2)

Gestión de Personas deja listos los PIN sin esperar a que cada persona ingrese: **Administrar marcaje → PIN de las personas**.

- **Planilla:** `GET /api/v1/marcaje/admin/pins/template` entrega un CSV (`run;nombre;estado_pin;pin`) con las personas que pueden marcar (no incluye al personal de establecimientos).
- **Carga:** `POST /api/v1/marcaje/admin/pins/import` (multipart, campo `file`). Con `dryRun=true` (valor por omisión) solo revisa y no guarda. `useRunPin=true` arma el PIN con los 6 primeros dígitos del RUN (sin dígito verificador) cuando la columna `pin` va vacía. `replaceOwn=true` reemplaza también el PIN que la persona creó. Máximo 600 filas.
- **PIN inicial:** `AttendancePin.initial = true`. Se pone en falso cuando la persona crea el suyo (`POST /marcaje/me/pin`). La marca en la tableta con un PIN inicial se registra con `authMethod = pin-inicial`, la tableta muestra el recordatorio y «Marcas del día» la avisa con «PIN inicial sin cambiar». El resumen indica cuántas personas siguen con PIN inicial.
- **Producción:** el PIN armado con el RUN se rechaza (`DEPLOYMENT_ENV=production`) y se aplica la regla «el PIN no puede ser parte del RUN» también a los PIN cargados. Cualquiera que conozca un RUN podría marcar por esa persona.
- **Vigilancia:** cada intento fallido de PIN de una persona existente queda en la auditoría (`marcaje.pin.failed`) y «Marcas del día» muestra el conteo por persona.
- El PIN nunca se guarda en claro, ni se devuelve, ni va a la auditoría. La carga deja `marcaje.pin.load` por persona.

Pendiente para producción: que la tableta obligue a cambiar el PIN inicial en el primer uso, y un aviso por ubicación sospechosa (precisión de 0 m o coordenadas idénticas repetidas).

## Casilla de envío por sede (comprobantes por correo)

Los comprobantes y avisos de marca pueden salir desde una **casilla de Google propia de cada establecimiento** (por ejemplo `asistencia.escuelaamerica@slepvalparaiso.cl`). Así la cuota de Google (2.000 correos al día por casilla) se reparta entre las sedes: con 12.000 marcas diarias en 67 sedes son unos 180 por casilla.

- **Asociación:** cada tableta pertenece a una sede; el comprobante de una marca (por tableta o por QR desde el celular) sale desde la casilla de la sede de esa tableta. La sede sin casilla usa la casilla general (`SMTP_USER`).
- **Configuración:** Administrar marcaje, pestaña «Sede y geocerca»: correo de la casilla, nombre que ve la persona y clave de aplicación. Hay un botón para enviarse un correo de prueba desde la casilla. Las sedes nuevas se agregan en la misma pestaña («Agregar otra sede»); solo piden nombre y ubicación.
- **Clave:** es la *clave de aplicación* de Google de esa casilla (requiere verificación en dos pasos y que el administrador permita claves de aplicación). Se guarda cifrada (AES-256-GCM, llave `MAIL_SECRET_KEY` o, si no existe, `SESSION_SECRET`), no se devuelve nunca por la API y no aparece en la auditoría. Si cambia la llave, hay que cargar de nuevo las claves.
- **Servidor:** todas usan el mismo servidor SMTP (`SMTP_HOST`, `SMTP_PORT`).
- **Tope:** `MARCAJE_RECEIPT_MAX_24H` se aplica **por casilla**, contando los correos enviados desde ella en 24 horas. El tope se puede subir hasta cerca de 1.800 si la casilla solo envía comprobantes.
- **Cola:** cada casilla tiene su propia cola de envío: las sedes envían en paralelo y el espaciado (`MAIL_SPACING_*`) se aplica por casilla.
- **Pasos para una sede nueva:** crear el buzón en Google Workspace, activar la verificación en dos pasos, crear la clave de aplicación, y cargar correo y clave en la sede. Para quitar la casilla, dejar el correo en blanco y guardar.
