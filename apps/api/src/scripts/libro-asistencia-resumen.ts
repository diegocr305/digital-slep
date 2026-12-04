/**
 * Resumen de un Libro de Asistencia (C-AUSEN) sin datos personales: período, funcionarios, días a justificar por tipo
 * y permisos encontrados. Sirve para validar un archivo nuevo de GDP antes de cargarlo.
 *   npx tsx src/scripts/libro-asistencia-resumen.ts "<ruta al CSV>" [toleranciaMinutos]
 *   (en el servidor: node dist/scripts/libro-asistencia-resumen.js <ruta>)
 */
import { readFileSync } from 'node:fs';
import { decodeBook, detectIncidences, INCIDENCE_LABEL, parseAttendanceBook, summarize } from '../attendance/libro-asistencia';

const [file, tol] = process.argv.slice(2);
if (!file) {
  console.error('Uso: libro-asistencia-resumen <archivo.csv> [toleranciaMinutos]');
  process.exit(2);
}
const rules = { toleranceMinutes: Number(tol ?? 0) || 0 };
const book = parseAttendanceBook(decodeBook(readFileSync(file)));
const s = summarize(book, rules);
console.log(`Período: ${s.periodFrom} a ${s.periodTo}`);
console.log(`Funcionarios: ${s.employees} (con días a justificar: ${s.withIncidences}); advertencias: ${s.warnings}`);
for (const [k, v] of Object.entries(s.byType)) console.log(`  ${INCIDENCE_LABEL[k as keyof typeof INCIDENCE_LABEL]}: ${v}`);
const permits = new Map<string, number>();
for (const e of book.employees) for (const d of e.days) if (d.permit) permits.set(d.permit, (permits.get(d.permit) ?? 0) + 1);
console.log('Permisos registrados (días):', [...permits.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${v}`).join(', '));
const depts = new Map<string, number>();
for (const e of book.employees) if (detectIncidences(e, rules).length) depts.set(e.department, (depts.get(e.department) ?? 0) + 1);
console.log('Funcionarios con días a justificar por departamento:');
for (const [k, v] of [...depts.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${v}`);
for (const w of book.warnings) console.log('ADVERTENCIA', w);
