/**
 * Cruce del libro de asistencia con el archivo de funcionarios del organigrama, sin tocar la base.
 * Dice cuántas personas con días por justificar quedarían sin ficha o sin jefatura al cargar el libro.
 *   npx tsx src/scripts/asistencia-cruce.ts "<C-AUSEN.csv>" "<funcionarios_rows.csv>"
 */
import { readFileSync } from 'node:fs';
import { decodeBook, detectIncidences, parseAttendanceBook } from '../attendance/libro-asistencia';
import { planOrganigrama } from '../org/etl/organigrama-etl';

const [bookFile, funcFile] = process.argv.slice(2);
if (!bookFile || !funcFile) { console.error('Uso: asistencia-cruce <C-AUSEN.csv> <funcionarios_rows.csv>'); process.exit(2); }
const book = parseAttendanceBook(decodeBook(readFileSync(bookFile)));
const plan = planOrganigrama({ funcionarios: decodeBook(readFileSync(funcFile)) });
const people = new Map(plan.people.map((p) => [p.run, p]));
const withDays = book.employees.map((e) => ({ e, n: detectIncidences(e).length })).filter((x) => x.n > 0);
const noFicha = withDays.filter((x) => !x.e.run || !people.get(x.e.run)?.active);
const noBoss = withDays.filter((x) => x.e.run && people.get(x.e.run)?.active && !people.get(x.e.run)!.managerRun);
console.log(`Período ${book.periodFrom} a ${book.periodTo}: ${book.employees.length} personas en el libro, ${withDays.length} con días por justificar (${withDays.reduce((s, x) => s + x.n, 0)} días).`);
console.log(`Sin ficha activa en funcionarios: ${noFicha.length} (${noFicha.reduce((s, x) => s + x.n, 0)} días).`);
for (const x of noFicha) console.log(`  - ${x.e.name} · ${x.e.department} · ${x.n} día(s)${x.e.run ? '' : ' · RUT inválido en el libro'}`);
console.log(`Sin jefatura directa (solo GDP podrá autorizar): ${noBoss.length}.`);
for (const x of noBoss) console.log(`  - ${x.e.name} · ${people.get(x.e.run!)?.position ?? ''}`);
const inactive = book.employees.filter((e) => e.run && people.has(e.run) && !people.get(e.run)!.active);
console.log(`En el libro pero inactivos en funcionarios: ${inactive.length}.`);
for (const e of inactive) console.log(`  - ${e.name} · ${e.department} · ${detectIncidences(e).length} día(s) por justificar`);
const absent = plan.people.filter((p) => p.active && !book.employees.some((e) => e.run === p.run));
console.log(`Activos en funcionarios que no aparecen en el libro: ${absent.length}.`);
for (const a of absent) console.log(`  - ${a.fullName} · ${a.position ?? 'sin cargo'} · ${a.unitCode ?? 'sin unidad'}`);
