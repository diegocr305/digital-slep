/**
 * Informe del ETL de inventario sobre el Excel de TI, sin tocar la base. Muestra conteos y hallazgos por tipo.
 *   npx tsx src/scripts/inventario-informe.ts "<INVENTARIO EQUIPOS.xlsx>"
 */
import { readFileSync } from 'node:fs';
import { planInventario } from '../assets/etl/inventario-etl';
import { readWorkbook } from '../assets/etl/xlsx-reader';

const file = process.argv[2];
if (!file) { console.error('Uso: inventario-informe <archivo.xlsx>'); process.exit(2); }
(async () => {
  const plan = planInventario(await readWorkbook(readFileSync(file)));
  console.log('Resumen:', JSON.stringify(plan.summary));
  const byCode = new Map<string, { severity: string; n: number; sample: string }>();
  for (const f of plan.findings) { const e = byCode.get(f.code) ?? { severity: f.severity, n: 0, sample: f.message }; e.n++; byCode.set(f.code, e); }
  for (const [code, e] of byCode) console.log(`[${e.severity.toUpperCase()}] ${code} x${e.n}: ${e.sample}`);
  const cat = new Map<string, number>();
  for (const a of plan.assets) cat.set(a.category, (cat.get(a.category) ?? 0) + 1);
  console.log('Por categoría:', JSON.stringify(Object.fromEntries(cat)));
  console.log('Compras:', plan.acquisitions.map((a) => `${a.purchaseOrder} (${a.supplier ?? 's/proveedor'})`).join('; '));
})();
