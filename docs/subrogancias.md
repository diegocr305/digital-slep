# Subrogancias

Módulo `subrogancias` (`/subrogancias`). Resuelve qué pasa con las solicitudes cuando una jefatura no está: las toma su subrogante o, si no hay, suben al siguiente nivel de la jerarquía.

## Cómo funciona
- Una **subrogancia** dice quién se ausenta, quién la reemplaza (o nadie), desde cuándo, hasta cuándo (o «hasta nuevo aviso») y por qué. Se puede guardar el número de resolución o memo de respaldo.
- **Con subrogante:** mientras rija, el subrogante ocupa su lugar en la ruta de aprobación. Si la persona ausente era subdirección o dirección, el subrogante actúa también con esa calidad.
- **Sin subrogante («suspender»):** ocupa su lugar la primera persona activa, y no ausente, que esté sobre ella en la cadena de jefaturas.
- **Si el subrogante también está ausente,** actúa quien lo reemplaza a él. Si ya nadie queda arriba, la ruta sigue sin esa persona.
- **Quien subroga a su propia jefatura** no se aprueba a sí mismo: para sus solicitudes se salta ese nivel.
- Rige solo entre las fechas indicadas (hora de Santiago) y se puede **terminar** antes. Las programadas, terminadas o vencidas no cambian nada.

## Qué cambia en cada flujo
| Flujo | Solicitudes nuevas | Lo que ya estaba en curso |
|---|---|---|
| Permisos y feriados | El firmante de jefatura (o responsable) es el subrogante y el documento dice «Nombre (S)». | El subrogante lo ve en su bandeja y lo firma. La firma queda registrada con su nombre y su RUN como subrogante. |
| Solicitudes de CDP | La ruta de visación nombra al subrogante. | El subrogante visa, devuelve o rechaza. El registro dice «Nombre (S)». |
| Asistencia (justificaciones) | No cambia la jefatura directa registrada. | El subrogante ve y autoriza los días del equipo de la jefatura ausente. |
| Organigrama visual | La cadena de aprobación de la ficha muestra al subrogante. | No aplica. |

**Quien está ausente deja de resolver lo suyo.** Mientras rige la subrogancia (con subrogante o pasando al siguiente nivel):
- Lo que estaba pendiente a su nombre (firmas de permisos, visaciones de CDP, justificaciones de asistencia) sale de su bandeja y llega a quien lo reemplaza.
- En la solicitud y en la verificación pública el firmante pendiente figura como «Nombre (S)», con el RUN de quien resuelve. Las firmas que la persona ya hizo se conservan con su nombre.
- Si la persona ausente intenta firmar o visar, el sistema se lo impide y le indica quién lo resuelve. A quien está ausente le aparece un aviso arriba.
- Al terminar la subrogancia todo vuelve a la jefatura titular, sin tocar los documentos.
- Si no hay subrogante, «el siguiente nivel» es la primera persona activa y no ausente que esté sobre la persona en su cadena de jefaturas (jefatura directa registrada en Usuarios). En la lista de Subrogancias, la columna «La reemplaza» muestra quién es hoy. Si no es quien se espera, corrija la jefatura directa de la persona ausente.
Cada vez que alguien actúa por otra persona queda un aviso en el inicio («Está subrogando») y el registro de auditoría.

## Quién puede registrar
- Gestión de Personas y la administración de la plataforma: cualquier persona.
- Una jefatura: la propia ausencia y la de quien está bajo su cadena (por ejemplo, la subdirección registra a sus jefaturas).
- Quien registra puede terminarla; la persona ausente también.
- Al registrar o terminar, el subrogante recibe un aviso (por correo cuando se configure el buzón).

## Límites de esta versión
- Los **firmantes del CDP** (calidades de Presupuesto y Subdirección) se configuran aparte en Administrar Presupuesto: si la persona que firma se ausenta, hay que cambiarla allí.
- Las colas de la **mesa de ayuda** no cambian: allí se administra el equipo por separado.
- La subrogancia no concede otros perfiles ni módulos; solo la ruta de aprobación.
- El aviso de justificaciones sigue llegando a la jefatura titular; el subrogante las ve en su bandeja de Asistencia.

## Decisiones
- **Documento de respaldo:** queda opcional (decidido).
- **Fórmula en los documentos:** «Nombre (S)» (decidido). La persona a quien reemplaza consta en la subrogancia registrada y en la bitácora.
