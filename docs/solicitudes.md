# Solicitudes con aprobación (motor de procedimientos)

Motor genérico para digitalizar los procedimientos que son «una persona o un establecimiento pide, alguien revisa y se responde». Cada procedimiento es un **tipo de solicitud** que se configura desde «Administrar solicitudes», sin escribir código. Cumple los criterios de `docs/normativa-transformacion-digital.md`.

## Qué hace

- **Formulario configurable** por tipo (mismos campos que las categorías de la mesa de ayuda: texto, texto largo, lista, fecha, RUN, correo, establecimiento).
- **Pasos de revisión en orden.** Cada paso tiene una o más personas; resuelve cualquiera de ellas o quien la subroga (si la persona está ausente, no resuelve ella, sino su subrogante, que ve y firma como «Nombre (S)»).
- **Decisiones:** aprobar, pedir correcciones o rechazar. Aprobar y rechazar se firman con firma electrónica simple (método de ingreso y huella SHA-256 de lo aprobado). Pedir correcciones y rechazar exigen un motivo. Nadie revisa su propia solicitud.
- **Observaciones:** quien solicitó corrige los datos y responde; la solicitud vuelve a revisión en el mismo paso.
- **Períodos de solicitud:** el tipo puede pedirse solo en ciertos períodos (por ejemplo, salidas pedagógicas).
- **Plazo de respuesta** en días hábiles (considera los feriados cargados) y aviso visible de vencimiento.
- **Expediente electrónico:** cada solicitud conserva historial de cada acto (quién, cuándo, qué), con el método de ingreso y la huella en las decisiones. Lo ve quien solicita, el personal del mismo establecimiento, quienes revisan y la administración. Nadie más.
- **Carta de término:** si el tipo tiene texto de carta, al aprobarse se emite con folio correlativo por tipo y año, se descarga en PDF (con logos y firmantes) y se registra el envío por DocDigital, lo que cierra la solicitud. Sin texto de carta, la solicitud se cierra al aprobarse.
- **Avisos** a quien debe revisar, a quien solicitó (observaciones, rechazo, aprobación, cierre) y al siguiente paso.
- **Auditoría** de cada acción.

## Tipos sugeridos (borradores, apagados)

«Cargar trámites sugeridos» crea tres tipos, sin revisores y apagados: **Salida pedagógica** (campos y carta de ejemplo para el DEPROV), **Modificación del calendario escolar** y **Acompañamiento técnico en formación integral**. Para usarlos hay que confirmar los campos con el área, indicar quién revisa y encenderlos. No se piden datos de estudiantes, solo cantidades.

## Acceso

- Módulo `solicitudes`: lo abre cualquier persona, también el personal de establecimientos (que solo ve los trámites de su audiencia y debe haber confirmado sus datos de contacto). La ruta `/api/v1/solicitudes` está habilitada para el perfil ESTABLECIMIENTO.
- Módulo `solicitudes_admin`: solo la administración de la plataforma.

## Qué falta (no está construido)

1. **Adjuntos en la solicitud.** La ley pide que los documentos entren al expediente. Hoy el formulario solo recibe datos y texto. Falta subir archivos (con el mismo almacenamiento de la mesa y de Jurídica) y foliarlos.
2. **Verificación pública de la carta** (código y QR como en el CDP y los permisos). Hoy la carta lleva folio y la huella de cada aprobación, pero no una página pública para verificarla.
3. **Integración con DocDigital.** El envío se registra a mano con su número. Si Gobierno Digital ofrece integración, se reemplaza.
4. **Firma avanzada.** Las decisiones usan firma electrónica simple. Si alguna norma exige FirmaGob para un acto, hay que integrarla en ese paso.
5. **Alertas por correo de plazos vencidos** (depende del buzón institucional SMTP).
6. **Exportar el expediente completo** en un PDF foliado, para entregarlo a un interesado o a Contraloría.
7. **Quién responde las observaciones.** Hoy solo quien creó la solicitud; el resto del establecimiento la ve pero no responde. Decidir si debe poder hacerlo el director o quien lo subroga.
8. **Campos de tipo «establecimiento» al responder observaciones.** El formulario de respuesta no los rehidrata bien; ningún tipo sugerido los usa.
9. **Datos del área.** Campos definitivos, plazo, quién revisa, períodos y texto de la carta de cada tipo (ver `docs/salidas-pedagogicas.md`, sección 4).
10. **Conexión con el Catálogo de procedimientos.** El tipo guarda el código CPAT, pero el estado del procedimiento en el catálogo se actualiza a mano.
11. **Pruebas en navegador, accesibilidad con lector de pantalla y revisión de seguridad** de estas pantallas (ver `docs/pendientes.md`, sección 4).
12. **Procedimientos que no calzan con este motor:** vehículos fiscales (reserva de vehículo y conductor), permiso sin goce (depende de Gestión de Personas y de remuneraciones) y los de Gestión de Personas con volumen. Necesitan su propio diseño sobre este motor.
