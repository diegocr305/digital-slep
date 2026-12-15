# Importar tickets antiguos de Freshdesk

Trae a la Mesa de ayuda los tickets históricos de Freshdesk con su asunto, descripción, conversaciones (incluidas las notas privadas), fechas originales, solicitante y agente. No envía correos ni avisos. Repetirlo no duplica nada.

## Qué queda en la plataforma
| Freshdesk | Mesa de ayuda |
|---|---|
| ID del ticket | Código `FD-<ID>` (por ejemplo `FD-4821`), origen `FRESHDESK`. Se busca por ese código. Los códigos `MA-…` siguen su propia numeración. |
| Asunto y descripción | Título y descripción (el HTML se convierte en texto). |
| Estado | Nuevo, En curso, En espera, Resuelto o Cerrado (tabla abajo). |
| Prioridad | Baja, Media, Alta o Urgente. |
| Tipo | El tipo de solicitud que usted indique en el mapeo. Si no hay equivalencia, «Importado de Freshdesk» (inactivo, no se ofrece al solicitar). |
| Respuestas y notas | Mensajes públicos y notas internas con su fecha y autor. |
| Grupo, etiquetas, origen, agente y adjuntos | Quedan escritos en la primera línea del historial («Ticket #… importado de Freshdesk»). |
| Fechas de creación, primera respuesta, resolución, cierre y vencimiento | Se conservan. |
| Solicitante | Se busca por correo entre las personas de la plataforma. Si no existe se crea una cuenta **inactiva** (no puede entrar) para conservar quién escribió. Sin correo: «Solicitante sin identificar (Freshdesk)». |
| Agente | Se busca por correo y, si no, por nombre completo único. Si no se encuentra, queda sin asignar y la nota de origen dice quién era. |

Equivalencias de estado: Abierto (2) = En curso; Pendiente (3), Esperando al cliente (6) y Esperando a un tercero (7) = En espera; Resuelto (4) = Resuelto; Cerrado (5) = Cerrado. Un ticket abierto sin agente ni respuestas del equipo queda Nuevo. Un estado que no está en la tabla se informa y ese ticket no se importa hasta agregarlo en `estados` del mapeo.

Lo importado **no cuenta en el informe de cumplimiento de plazos** (sus plazos eran los de Freshdesk).

## Límites que conviene conocer
- **Adjuntos:** no se descargan (los enlaces de Freshdesk vencen). En el historial queda el nombre de cada archivo. Si se necesitan, hay que bajarlos aparte antes de cancelar la cuenta de Freshdesk.
- **Escuela (RBD):** no se deduce. Los tickets importados no aparecen en el informe por establecimiento.
- **Los tickets abiertos** se importan abiertos (aparecerán vencidos). Con `"abiertos": "cerrar"` se importan cerrados, con una nota que lo explica. Recomendado si la mesa nueva parte desde cero.
- **Personas que ingresan después:** si un solicitante entra más tarde a la plataforma, sus tickets importados siguen asociados a la cuenta inactiva anterior. Quien atiende los ve igual, con su nombre.

## Procedimiento
Todo se hace con archivos **fuera del repositorio** (`sources\freshdesk`), porque contienen datos personales.

1. **Obtener los datos.** Dos caminos:
   - **Con conversaciones (recomendado):** necesita la clave de API de un administrador de Freshdesk (Perfil > Ver clave de API). No la escriba en archivos ni en un chat.
     ```powershell
     $env:FRESHDESK_API_KEY = '<clave>'
     node tools\freshdesk\descargar.cjs <subdominio> ..\sources\freshdesk\tickets.json
     ```
     Puede tardar horas si hay miles de tickets (Freshdesk limita las consultas por minuto). Si se corta, se vuelve a ejecutar y retoma.
   - **Solo con el CSV de tickets** (sin conversaciones, solo la descripción):
     ```powershell
     node tools\freshdesk\convertir-csv.cjs ..\sources\freshdesk\export.csv ..\sources\freshdesk\tickets.json
     ```
     Informa las columnas reconocidas y cuenta los estados, tipos y prioridades que trae.
2. **Preparar el mapeo** `sources\freshdesk\mapeo.json` (ejemplo abajo). Los tipos de solicitud de destino deben existir en la cola («Cargar catálogo sugerido de TI» los crea).
3. **Simular** (no guarda nada). Se ejecuta con una cuenta de administrador de la plataforma:
   ```powershell
   node dist/scripts/freshdesk-import.js tickets.json mapeo.json --por <RUN>
   ```
   Muestra cuántos tickets se crearían, cuántos solicitantes son nuevos, los agentes sin cuenta, los tipos de Freshdesk sin equivalencia y los problemas. Se corrige el mapeo y se repite hasta que quede conforme.
4. **Aplicar**: el mismo comando con `--aplicar`. Primero en QA, revisar algunos tickets, y recién después en producción.

### En el servidor
El contenedor no ve los archivos del servidor. Se suben `tickets.json` y `mapeo.json` a `/opt/slep-digital/tmp/` y se montan en el contenedor:
```bash
sudo bash -c 'cd /opt/slep-digital/app && RELEASE=$(cat /opt/slep-digital/release.qa) docker compose -f infra/compose/docker-compose.yml run --rm -T --no-deps -v /opt/slep-digital/tmp:/datos:ro api-qa node dist/scripts/freshdesk-import.js /datos/tickets.json /datos/mapeo.json --por <RUN>'
```
Agregue `--aplicar` para guardar. Al terminar, borre los archivos de `/opt/slep-digital/tmp/` (tienen datos personales).

## Ejemplo de `mapeo.json`
```json
{
  "cola": "TI",
  "categoriaPorDefecto": "Otra consulta de TI",
  "tipos": {
    "Incidente": "Falla de equipo",
    "Solicitud de servicio": "Otra consulta de TI"
  },
  "estados": { "En revisión": "EN_CURSO" },
  "prioridades": {},
  "agentes": { "soporte.antiguo@slep.cl": "<correo o RUN de la persona actual>" },
  "abiertos": "mantener"
}
```
- `cola`: código de la cola de destino.
- `tipos`: tipo de Freshdesk → nombre exacto de un tipo de solicitud de la cola.
- `estados` y `prioridades`: solo para valores personalizados de su cuenta.
- `agentes`: cuando el correo (o el nombre, si viene de un CSV) del agente en Freshdesk no coincide con la persona en la plataforma.
- `abiertos`: `mantener` o `cerrar`.

## Después de importar
Revisar en la bandeja una muestra de tickets (historial, fechas, quién respondió). Los datos personales de los archivos de trabajo se eliminan del servidor y de los equipos cuando termine el proceso.
