# OIRS en SLEP Digital

Migración del proceso OIRS de SIMPLE (V5 y V6) a la plataforma propia. Diseño completo y decisiones en `proyecto-oirs/DISENO-OIRS.md` (carpeta de trabajo, fuera del repositorio).

## Qué hay

| Parte | Dónde |
|---|---|
| Reglas puras (plazos, derivación, estados, códigos) | `apps/api/src/oirs/oirs.rules.ts` (+ `.spec.ts`) |
| Servicio y rutas | `apps/api/src/oirs/oirs.service.ts`, `oirs.module.ts` |
| Pruebas con base de datos | `apps/api/test/oirs.e2e.ts` |
| Tablas | `Oirs*` en `schema.prisma`; migración `20261227000000_oirs` |
| Página pública y consulta | `apps/web/src/features/oirs/OirsPublicPages.tsx` (`/oirs`, `/oirs/ingresar`, `/oirs/consultar`, `/oirs/privacidad`) |
| Bandejas del personal | `OirsInboxPage.tsx` (`/oirs/bandeja`), `OirsCasePage.tsx` (`/oirs/casos/:id`) |
| Perfil | `OIRS` (equipo de atención ciudadana) |

## Flujo

1. La persona escribe su correo y recibe un código de 6 dígitos (vence en 10 minutos, 5 intentos).
2. Con el código verificado obtiene un permiso de 30 minutos para crear **una** solicitud. El correo del caso es el verificado, no el que venga en el formulario.
3. Recibe el número (`OIRS-2027-0001`) y un código de seguimiento de 12 caracteres. Para consultar el estado necesita el código de seguimiento y un código nuevo enviado al correo.
4. OIRS (perfil `OIRS`) clasifica y **deriva a una o más personas a la vez**, o responde directamente.
5. Cada persona acepta, devuelve a OIRS con motivo o entrega su aporte. No ve el correo ni el teléfono de la persona.
6. Cuando todas las derivaciones vigentes entregaron su aporte, el caso pasa a revisión de OIRS. OIRS puede pedir ajustes a un aporte (vuelve a esa persona) o redactar la respuesta final y aprobarla.
7. Al aprobar se envía el correo. Si el envío falla, el caso queda en `ERROR_ENVIO` (no se cierra) y se reintenta.

## Reglas que vienen de SIMPLE V6

- Solicitudes, sugerencias y felicitaciones se derivan a cualquier persona activa. Reclamos y denuncias, solo a una subdirección (rol `SUBDIRECTOR`) o, con fundamento de al menos 5 caracteres, a una jefatura (rol `JEFATURA`).
- Solo la persona asignada actúa sobre su derivación; ni OIRS responde por ella.
- Devolver exige motivo de al menos 5 caracteres. No hay "rechazar" aparte.
- Con dato sensible y sin identidad validada (hoy siempre, sin ClaveÚnica), la respuesta es presencial: el correo solo avisa que está lista y OIRS registra la entrega.
- Pie de firma con nombre y cargo de quien responde, guardado como copia.

## Cambios respecto de SIMPLE

- Varias derivaciones activas por caso (V6 permitía una). OIRS arma **una** respuesta final con los aportes; antes la respuesta era de una sola persona.
- OIRS redacta la respuesta final (en V6 solo aprobaba o devolvía).
- El envío no cierra el caso si el correo falla.
- Sin tokens ni secretos en archivos de proceso.

## Valores de ejemplo y qué se muestra en pantalla

Los plazos (20 días; reclamos, 10; internos, 5), el contacto, el horario y las plantillas de respuesta **son de ejemplo** hasta que OIRS y Jurídica los validen. Se guardan en `OirsSetting` y `OirsTemplate` con `validated = false`.

- En QA y desarrollo, la página muestra un aviso con lo que falta validar y una marca "Ejemplo: por validar" junto a cada valor.
- En producción, un valor sin validar **no se publica**: no se muestran plazos ni contacto, y el aviso no aparece.
- La administración (`ADMIN_PLATAFORMA`) los valida con `PUT /api/v1/oirs/admin/settings/policy|contact` (`{ value, validated }`) y `PUT /api/v1/oirs/admin/templates/:code`.
- La base normativa de cada plazo va en `policy.<tipo>.basis`. Mientras no se informe, la página dice "plazo máximo de respuesta" sin citar una norma.

## Correo

- En QA y desarrollo, el correo a la ciudadanía **solo sale a direcciones @slepvalparaiso.cl** (el resto se rechaza con un mensaje claro). En producción sale a cualquier dirección.
- Sin SMTP configurado, fuera de producción, la pantalla muestra el código para poder probar. Nunca en producción.
- `Notice.footer` permite cambiar el pie del aviso (el de siempre remite a la Mesa de ayuda, que no corresponde a la ciudadanía).

## Protecciones de la página pública

Campo trampa, un minuto entre códigos, 5 códigos por correo y 20 por IP por hora, 5 intentos por código, mismas respuestas exista o no el caso, permiso de un solo uso. **Pendiente de infraestructura:** Cloudflare Turnstile (hay que permitirlo en la política de contenido de nginx) y adjuntos con revisión de archivos.

## Pendiente

- Validar con OIRS: plazos y su base normativa, contacto y horario, las 9 plantillas reales (están en `oirs.plantillas_respuesta` de Supabase), quiénes tienen el perfil `OIRS` y qué personas pueden recibir derivaciones.
- Jurídica: aviso de privacidad, plazo de conservación, definición de "dato sensible".
- Adjuntos de la persona y de las respuestas.
- Recordatorios por plazo (ver `OirsAssignment.dueAt`) y envío del resumen diario.
- ClaveÚnica ciudadana: cuando esté certificada, el canal pasa a `CLAVE_UNICA` con identidad validada.
- Salida de SIMPLE: casos nuevos por SLEP Digital; SIMPLE solo cierra los abiertos. Actualizar la URL de la ficha del CPAT.
