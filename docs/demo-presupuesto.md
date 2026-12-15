# Demostración de Presupuesto (CDP) con datos de ejemplo

Para probar el CDP de punta a punta en QA o en una demostración sin usar cifras reales.

## Generar los archivos

Desde `apps/api`: `npx tsx src/scripts/presupuesto-demo.ts <carpeta de salida>`. No toca la base de datos. Crea:

- `01-ley-presupuestos-2026.csv`, `02-imputaciones.csv` y `03-plan-anual-de-compras.csv`: se cargan en Administrar Presupuesto > Catálogos con «Cargar desde archivo», «Vista previa» e «Importar».
- `04-marco-presupuestario-slep-2026.xlsx`: presupuesto 2026 simulado del Servicio, asignado a ocho establecimientos por subvención (regular, SEP, PIE, mantenimiento, Pro-retención, JUNJI) y fondos a nivel de Servicio (FAEP, mantenimiento).
- `05-respaldo-saldo-rbd-1520-SEP.pdf`: consulta de saldo de un establecimiento, para adjuntar como «Respaldo del saldo».
- `LEEME-demo-presupuesto.md`: la compra de prueba paso a paso, con las cifras que hay que escribir.

Todos los datos son ficticios. No se cargan en producción.

## Qué muestra y qué no

El módulo de CDP no guarda un presupuesto por establecimiento. El saldo lo acredita Presupuesto con la consulta que hace hoy (por ejemplo, en SIGFE) y se adjunta como respaldo; el sistema valida que la distribución cuadre con el monto, que la imputación y el código PAC existan en el catálogo, que exista la ley del año y que haya respaldo. El Excel simulado representa esa consulta.

Si el área quiere que la plataforma lleve el presupuesto asignado por establecimiento y calcule el saldo con cada CDP emitido, es una etapa aparte (ver `docs/pendientes.md`, Presupuesto). Se define con el Área de Presupuesto, porque hoy la fuente de verdad es SIGFE.

## Qué acepta el respaldo del saldo

Solo PDF, imágenes (PNG o JPEG) y archivos de Excel o Word. No acepta CSV.

## Guion del demo (unos 12 minutos)

Compra de prueba: **P02, SEP, dentro del PAC, de bajo monto** («P02 Renovación de licencias del simulador», RBD 1520, 2.380.000 con IVA). Es una compra del nivel central distribuida a un establecimiento, que es el caso vigente del módulo.

Antes de empezar (la tarde anterior, en QA):
1. Catálogos cargados (ley 2026, imputaciones y PAC) y firmantes del CDP registrados (Administrar Presupuesto > Firmantes).
2. Perfil Presupuesto asignado a quien revisa y emite.
3. Revisar en el formulario a qué jefatura se envía la solicitud (la ruta sale del organigrama).
4. Dejar una segunda solicitud igual ya visada y esperando en la bandeja de Presupuesto, por si hay que saltar pasos.

Pasos:
1. **Solicitud** (requirente, Solicitudes de CDP > Nueva solicitud): programa P02, subvención SEP, nombre, «Sí» está en el PAC con el código `9910001-1-PC26`, un producto de cantidad 1 y precio neto 2.000.000. Mostrar que el IVA y el total se calculan solos. Adjuntar `06-bases-tecnicas-ejemplo.pdf` (bases técnicas) y `07-evidencia-pme-ejemplo.pdf` (evidencia del PME). Pulsar «Guardar y enviar a mi jefatura». Mostrar que el sistema bloquea si falta un adjunto.
2. **Visación** (jefatura y responsable del centro de responsabilidad): «Visar como …». Mostrar el aviso, la bitácora y, si hay una ausencia, el «(S)».
3. **Revisión de Presupuesto** (Bandeja de Presupuesto > Tomar la solicitud): revisar los chequeos (programa, PME, PAC) y abrir el panel de emisión.
4. **Certificado**: imputación 29 07 001, ejercicio 2026, total presupuestado 12.000.000, comprometido 4.350.000, monto del acto 2.380.000. Distribución: RBD 1520, SEP, 2.380.000. Primero se muestran los avisos de bloqueo (ley y respaldo del saldo), luego se resuelven: adjuntar `05-respaldo-saldo-rbd-1520-SEP.pdf` y ver cómo desaparecen. Guardar borrador del CDP.
5. **Número y firmantes**: elegir firma de Presupuesto y de la Subdirección (la misma persona en dos calidades) y pulsar «Asignar número y enviar a firma». El número sugerido es el siguiente al máximo; la regla definitiva la define Presupuesto, y este es un buen momento para preguntarla.
6. **Firma**: la persona firmante ve «Vas a firmar como: …», acepta y pulsa «Firmar como …». Repite en la segunda calidad.
7. **CDP emitido**: descargar el PDF firmado con la constancia y el código de verificación; mostrar la bitácora y el libro de CDP (exportar a Excel).

Si algo falla: usar la solicitud preparada de antemano y mostrar los PDF y capturas ya guardados.