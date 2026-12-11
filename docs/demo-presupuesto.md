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