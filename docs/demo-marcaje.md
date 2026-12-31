# Demo del marcaje de asistencia: preparación, guion y respuestas

Para presentar la versión 1 en QA (https://digital-qa.slepvalparaiso.gob.cl). Duración sugerida: 12 a 15 minutos. Diseño y normativa: `docs/marcaje-asistencia.md`.

## 1. La víspera: dejar QA listo (30 a 40 minutos)
| # | Qué | Cómo | Listo |
|---|---|---|---|
| 1 | Subir y desplegar lo pendiente | `git push`, luego en el servidor `pull` y `deploy.sh qa`. **Sin esto el celular no puede pedir la ubicación** (el despliegue recarga nginx con `geolocation=(self)`) y faltan las migraciones | [ ] |
| 2 | Crear la sede | Administrar marcaje > Sede y geocerca > «Crear la sede inicial» (Blanco 937, radio 100 m) | [ ] |
| 3 | Inscribir la tableta | Administrar marcaje > Tabletas > crear «Recepción» y **copiar el código (se muestra una sola vez)** | [ ] |
| 4 | Abrir la tableta | En el equipo que hará de tableta, abrir `…/tableta` y pegar el código. Dejarlo en pantalla completa | [ ] |
| 5 | Dejar 3 o 4 personas de prueba con PIN | Cada una entra a «Marcar asistencia» y crea su PIN de 6 dígitos (anótalos en un papel, no en el sistema). Incluye a una persona con perfil de jefatura y a una de Gestión de Personas | [ ] |
| 6 | Ajustar el intervalo para la demo | En «Sede y geocerca», **Minutos mínimos entre entrada y salida = 0** (por defecto son 5: sin esto la salida se rechaza si la haces enseguida). Anota el valor para devolverlo | [ ] |
| 7 | Probar el celular **dentro del edificio** | Escanear el QR, iniciar sesión y marcar. El correo debe estar en `GOOGLE_ALLOWED_DOMAINS` | [ ] |
| 8 | Ensayo completo | Las marcas son por día: lo que ensayes hoy no estorba mañana (cada persona tiene entrada y salida nuevas al día siguiente) | [ ] |
| 9 | Plan B | Una captura de cada pantalla, por si falla la red o el GPS | [ ] |

**Dónde presentas importa.** El QR solo marca dentro del área de Blanco 937 (punto -33.040410, -71.625723; 100 m más hasta 50 m de tolerancia por imprecisión del GPS). Si presentas en otro lugar o por videollamada desde fuera, el celular será rechazado. Solución: antes de la demo, mover el punto central de la sede a donde estés (latitud y longitud en «Sede y geocerca») y **devolverlo después**.

## Si la tableta dice «Esta tableta no está inscrita o fue desactivada»
El servidor compara el código exacto que recibe. Casi siempre es un carácter mal copiado, un código que ya se reemplazó, o un código guardado de antes en esa pantalla.
1. En Administrar marcaje > Tabletas, pulsar **Código nuevo** (el anterior queda inválido). Pulsar **Copiar código** y pegarlo en `/tableta`; no escribirlo a mano. Los códigos nuevos usan letras sin confusiones (sin I, L, O, 0 ni 1), se muestran con guiones y se aceptan con o sin ellos, en mayúsculas o minúsculas.
2. Si `/tableta` ya muestra el terminal con el aviso, pulsar **Volver a inscribir** (hay un código viejo guardado en el navegador).
3. Confirmar que se usa la dirección de QA (`digital-qa…`): producción no tiene el marcaje.
4. Comprobar el código sin la pantalla, desde cualquier equipo: `curl.exe -i -H "x-device-token: CODIGO" -H "x-requested-with: slep-digital" https://digital-qa.slepvalparaiso.gob.cl/api/v1/marcaje/kiosk/qr`. Si responde 200, el código sirve y el problema es el navegador; si responde 401, el código no coincide.
5. Un código mostrado en pantalla o en un mensaje queda expuesto: pulsar **Código nuevo** antes de dejar la tableta en uso.
## Demo desde fuera de la oficina (por ejemplo, desde la casa)
Cambiar en **Administrar marcaje > Sede y geocerca** el punto central de la sede (anota antes los valores originales):
| Campo | Para la demo en casa | Valor original (Blanco 937) |
|---|---|---|
| Latitud del punto central | -32.853356626065214 | -33.040410790736296 |
| Longitud del punto central | -71.23365493512786 | -71.62572358824164 |
| Minutos mínimos entre entrada y salida | 0 | 5 |
- La «tableta» puede ser el computador (`…/tableta` con el código de la tableta) y el celular escanea el QR de la pantalla. La ubicación que importa es la del celular: debe estar a menos de unos 100 m de ese punto (más hasta 50 m de tolerancia por el GPS).
- Para mostrar el rechazo fuera del área, vuelve a poner el punto de Blanco 937 con el celular en casa: debe rechazar. Luego vuelve a poner el de la demo.
- **Al terminar, devolver los valores originales.** Los cambios de la sede quedan en la auditoría.
## Cómo marca un funcionario (los dos caminos)
| | Tableta de la oficina | Celular propio (app SLEP Digital) |
|---|---|---|
| Qué es | Un equipo inscrito por Gestión de Personas (por ejemplo «Recepción»), fijo en la entrada, que solo muestra la pantalla de marcaje | El teléfono de cada persona. **No se inscribe**: la identifica su sesión |
| Cómo se identifica | RUN + PIN de 6 dígitos (se crea una vez en «Marcar asistencia»). Cuando ClaveÚnica esté certificada, se reemplaza por ClaveÚnica | Su cuenta (ClaveÚnica; en pruebas, correo institucional), con la sesión abierta en la app |
| Qué prueba que está presente | Que está parado frente a la tableta | El **QR de la tableta** (cambia cada 25 s, vale 2 minutos por defecto) y que el GPS lo ubica en Blanco 937 |
| Pasos | 1) Se acerca. 2) Digita RUN y PIN. 3) Toca «Marcar entrada» o «Marcar salida» | 1) Abre la app. 2) Escanea con la cámara el QR de la tableta. 3) Si no tiene sesión, inicia sesión y vuelve solo a la marca. 4) Toca «Registrar mi entrada». 5) Acepta la ubicación |
| Para quién | Quien no tiene celular, datos o la app; respaldo si falla el GPS | Quien quiere evitar la fila |
La app es la misma página instalada en la pantalla de inicio (PWA): se instala desde «Marcar asistencia > Tenga la app en su celular» (Android: botón «Instalar la app»; iPhone: Safari > Compartir > «Agregar a la pantalla de inicio»). No guarda copias de datos en el equipo: todo se consulta al servidor y sin conexión solo muestra un aviso.
**La sesión dura 8 horas.** Quien marca la entrada a las 8:30 y sale a las 17:30 deberá iniciar sesión de nuevo al marcar la salida. Se puede ampliar con `SESSION_MAX_AGE_MINUTES` (por ejemplo 720), pero es una decisión de seguridad para toda la plataforma.
**Por qué no ClaveÚnica ni correo directamente en la tableta (todavía):** es un equipo compartido. Si queda una cuenta abierta en el navegador (Google o ClaveÚnica), la siguiente persona podría marcar como ella. Para hacerlo bien hay que obligar a ingresar la clave cada vez y cerrar la sesión apenas se marca; eso se resuelve con la certificación de ClaveÚnica. Mientras tanto, el PIN es el mecanismo de la tableta.
## 2. Guion de la demo
1. **El problema (1 min).** Hoy el libro de asistencia es manual y se importa en un archivo. La Contraloría (Oficio E123145, 22-07-2025) pide un mecanismo electrónico, verificable, fijado por acto administrativo de la jefatura superior.
2. **La tableta (2 min).** En la pantalla de reposo se ve el QR que cambia cada 25 segundos. Una persona digita su RUN y su PIN y marca **entrada**. Muestra el aviso en pantalla y que la hora la pone el servidor, no la tableta.
3. **Un PIN equivocado (1 min).** Digita mal el PIN varias veces: tras 5 intentos fallidos se bloquea 10 minutos. Explica que el PIN se crea una sola vez con identidad fuerte (ClaveÚnica; hoy el correo institucional en las pruebas).
4. **El celular con QR (3 min).** Descongestiona la entrada: escanear el QR, iniciar sesión, aceptar la ubicación y marcar. Mostrar el resultado.
5. **«¿Y si marco desde Viña?» (2 min).** Truco para demostrarlo sin salir: en «Sede y geocerca», cambiar la latitud y longitud a un punto de Viña del Mar, volver a marcar con el celular: **rechaza con un mensaje claro**. Devolver las coordenadas originales (-33.040410790736296, -71.62572358824164) y repetir: acepta. Aclarar que la plataforma **no guarda las coordenadas**, solo la distancia y la precisión aproximadas.
6. **El QR no se reutiliza (2 min).** Una foto del QR sirve solo 2 minutos (`MARCAJE_QR_TTL_SECONDS`, por defecto 120): sacar la foto, esperar y mostrar que se rechaza.
7. **Lo que ve cada uno (2 min).** «Mis marcas» de la persona. Como Gestión de Personas: «Marcas del día» con resumen y avisos, y «Exportar» (CSV con columnas configurables, adaptable al sistema que se licite).
8. **Contingencia y trazabilidad (1 min).** La marca de contingencia que ingresa Gestión de Personas con motivo, y que **ninguna marca se edita ni se borra**: cada una guarda un hash encadenado con la anterior. Auditoría de cada acción.
9. **Qué falta y qué se necesita (2 min).** Ver la sección 4.

## 3. Preguntas que te pueden hacer
| Pregunta | Respuesta |
|---|---|
| ¿Es legal? | Aplica el Oficio E123145 de Contraloría (mecanismo electrónico y verificable, fijado por la jefatura superior mediante acto administrativo). Falta ese acto y que Jurídica lo revise (sección 4). |
| ¿Reemplaza la licitación de remuneraciones y marcaje? | No lo decide TI: es de Dirección. Se diseñó desacoplado y exportable para convivir como piloto, transitorio o complemento. |
| ¿Y si el GPS no es preciso? | Tolerancia de 50 m sobre los 100 m; si el error del GPS supera 150 m, el celular no marca y se deriva a la tableta. |
| ¿Se puede marcar por otra persona? | En la tableta, solo con su PIN personal (bloqueo a los 5 intentos y aviso a la persona). En el celular, con su sesión y dentro del área. Las marcas anómalas quedan observadas. |
| ¿Dónde se guarda la ubicación? | No se guardan coordenadas: solo distancia y precisión. No hay seguimiento. |
| ¿Y la ClaveÚnica? | Es lo ideal; depende de la certificación. En pruebas se usa el correo institucional. |
| ¿Sin internet? | La tableta no guarda marcas sin conexión (por seguridad no lleva PIN de nadie). Gestión de Personas ingresa la marca después como contingencia, con motivo. |
| ¿Calcula atrasos y horas? | Todavía no: necesita la jornada y la tolerancia vigentes que confirme Gestión de Personas. |
| ¿Colación? | No en la versión 1 (una entrada y una salida). |
| ¿Foto o huella? | No. La foto quedó apagada; no hay biometría. |

## 4. Qué falta definir (preséntalo como los siguientes pasos)
1. **Dirección:** si este módulo es **piloto, transitorio o complemento** del sistema que se licita. Es la decisión que más condiciona todo lo demás.
2. **Acto administrativo** de la jefatura superior que fije el mecanismo, con Jurídica. Si conviven dos sistemas, el acto debe fundarlo e individualizar a las personas (el cargo por sí solo no basta).
3. **Gestión de Personas:** jornada y tolerancia vigentes (para atrasos), formato del archivo de salida (o esperar el sistema licitado), y quiénes participan del piloto.
4. **TI:** medir GPS y cobertura Wi-Fi en cada entrada de Blanco 937, y definir modelo y ubicación de las dos tabletas (fijas, en modo quiosco).
5. **Jurídica:** revisar el dictamen D242N26 y la Ley 21.719 de datos personales (no verificados en fuente oficial), aviso de privacidad e informe a Contraloría.
6. **Identidad:** certificación de ClaveÚnica y buzón institucional para el comprobante por correo.
7. El punto 6 de la lista de decisiones del 11-12-2026 llegó vacío: confirmar si faltaba algo.

## 5. Después de la demo
- Devolver en «Sede y geocerca» el punto central original y los **5 minutos** entre entrada y salida.
- Dejar a las personas de prueba o desactivar la tableta de prueba (Administrar marcaje > Tabletas).
- Anotar los comentarios que salgan en `docs/pendientes.md` (sección 2.6).

## 6. Todo lo construido que falta cargar en QA
| Qué | Dónde | Estado |
|---|---|---|
| Cargos vacantes y ajustes de la estructura (Calidad de Vida, Presupuesto) | Script `org-ajustes` con `sources\org-ajustes.json` (`docs/organigrama.md`) | Por cargar |
| Catálogo de Mesa de ayuda TI y plazos sugeridos | Administrar la mesa > «Cargar catálogo sugerido de TI» y «Usar los plazos sugeridos» | Por cargar |
| Trámites de Solicitudes con aprobación | Solicitudes > Administrar > «Cargar trámites sugeridos» | Por cargar |
| Catálogo de procedimientos (CPAT) | Catálogo de procedimientos > cargar `sources\cpat\catalogo-procedimientos.json` | Por cargar |
| Catálogos de Presupuesto para la demo (ley, imputaciones, PAC) y firmantes | Administrar Presupuesto > «Cargar desde archivo» (`docs/demo-presupuesto.md`) | Por cargar |
| Matriz del ADP II | Planificación > ADP II > Documentos y medios > subir el Excel, Revisar, Aplicar (`docs/adp-ii-matriz.md`) | Por cargar |
| Acceso «Reporta» al directivo titular del convenio ADP II | Planificación > Accesos por instrumento | Por asignar |
| Tickets antiguos de Freshdesk | `docs/freshdesk-importacion.md` | Espera el archivo (otro formato) |
| Personal de establecimientos | Mesa de ayuda > Establecimientos | Espera el listado |
