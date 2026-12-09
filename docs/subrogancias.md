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
| Permisos y feriados | El firmante de jefatura (o responsable) es el subrogante y el documento dice «Nombre (subrogante de Nombre)». | El subrogante lo ve en su bandeja y lo firma. La firma queda registrada con su nombre y su RUN como subrogante. |
| Solicitudes de CDP | La ruta de visación nombra al subrogante. | El subrogante visa, devuelve o rechaza. El registro dice «subrogante de». |
| Asistencia (justificaciones) | No cambia la jefatura directa registrada. | El subrogante ve y autoriza los días del equipo de la jefatura ausente. |
| Organigrama visual | La cadena de aprobación de la ficha muestra al subrogante. | No aplica. |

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

## Pendiente de decidir
- Cómo debe figurar la subrogancia en los documentos: «(subrogante de …)», que es lo que hoy se imprime, o «(S)». Sin respuesta todavía.
