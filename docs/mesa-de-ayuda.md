# Mesa de ayuda institucional

Módulo `mesa_ayuda` (solicitudes de cualquier persona del Servicio a las áreas) y `mesa_ayuda_admin` (configuración). Está en `/mesa-ayuda`.

## Cómo funciona
- **Colas:** una por área que recibe solicitudes (TI, Infraestructura, Servicios Generales y las que se agreguen). Cada una tiene categorías con prioridad y plazo de atención en horas, y la lista de personas que la atienden (agentes).
- **Quien solicita** elige área y categoría, escribe el asunto y la descripción, y puede adjuntar un archivo (PDF, Office, PNG o JPG, hasta 10 MB, validado por su firma). Recibe un código correlativo por año (`MA-2026-0001`). Ve solo lo suyo, escribe mensajes, cancela mientras esté abierta, y confirma la solución o la reabre.
- **Quien atiende** ve la bandeja de sus colas ordenada por vencimiento y prioridad. Puede tomar la solicitud, asignarla a otro agente de la cola, cambiar prioridad y estado, escribir notas internas (no las ve quien solicita) y derivarla a otra cola.
- **Estados:** Nuevo, En curso, Esperando respuesta, Resuelto, Cerrado y Cancelado. Al resolver, cerrar o dejar en espera hay que escribir un mensaje para la persona. Si quien solicita responde en «Esperando respuesta», vuelve a «En curso».
- **Plazo:** se calcula al crear (o al derivar) con las horas de la categoría y se marca «Vencido» en las listas. No hay aún horario hábil ni pausa por espera.
- **Auditoría:** crear, tomar, asignar, cambiar estado o prioridad, derivar, cancelar, confirmar y reabrir quedan en la auditoría. Cada cambio visible queda además como evento en la conversación.

## Administración
La hace la administración de la plataforma o TI (módulo «Administrar mesa de ayuda»), y se puede ampliar a una persona o área desde «Módulos y accesos». El botón «Cargar colas sugeridas» crea TI, Infraestructura y Servicios Generales con categorías de ejemplo; se pueden editar o apagar.

## Pendiente
- Avisos por correo (falta el buzón institucional): hoy los avisos son el aviso en Inicio y los contadores de la mesa.
- Horario hábil y pausa del plazo mientras se espera respuesta.
- Vincular un ticket de TI con el equipo del inventario desde la pantalla (el API ya acepta `assetId`).
- Vista para jefaturas con las solicitudes de su equipo, e informes por cola.
