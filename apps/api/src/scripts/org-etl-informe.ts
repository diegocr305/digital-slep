/**
 * Informe del ETL del organigrama sobre los CSV de GDP, sin tocar la base ni mostrar nombres (RUN enmascarados).
 *   npx tsx src/scripts/org-etl-informe.ts <carpeta con los CSV>
 *   (la carpeta debe tener funcionarios_rows*.csv, area_usuarios_rows.csv y rutas_aprobacion_rows.csv)
 */
import { readdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { decodeBook } from '../attendance/libro-asistencia';
import { planOrganigrama } from '../org/etl/organigrama-etl';

const dir = process.argv[2];
if (!dir) { console.error('Uso: org-etl-informe <carpeta>'); process.exit(2); }
const find = (re: RegExp) => { const f = readdirSync(dir).find((n) => re.test(n)); return f ? decodeBook(readFileSync(path.join(dir, f))) : undefined; };
const plan = planOrganigrama({ funcionarios: find(/^funcionarios_rows/)!, areaUsuarios: find(/^area_usuarios_rows/), rutas: find(/^rutas_aprobacion_rows/) });
console.log('Resumen:', JSON.stringify(plan.summary));
console.log('Unidades:', plan.units.map((u) => `${u.name} [${u.kind}]`).join(' | '));
const roles = new Map<string, number>();
for (const p of plan.people) for (const r of p.roles) roles.set(r, (roles.get(r) ?? 0) + 1);
console.log('Roles que se agregarían:', JSON.stringify(Object.fromEntries(roles)));
for (const f of plan.findings) console.log(`[${f.severity.toUpperCase()}] ${f.code}${f.run ? ` (${f.run})` : ''}: ${f.message}`);
