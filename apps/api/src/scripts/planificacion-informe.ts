/**
 * Informe de calidad de los datos de Planificación y Control de Gestión, sin tocar la base.
 *   npx tsx src/scripts/planificacion-informe.ts <Base_Convenios_ADP_EE.xlsx> [Directorio.csv]
 * Con el directorio también cruza RBD y directores entre ambos archivos.
 */
import { readFileSync } from 'node:fs';
import { readWorkbook } from '../assets/etl/xlsx-reader';
import { slug } from '../assets/etl/inventario-etl';
import { planAdpEe } from '../planning/etl/adp-ee-etl';
import { planDirectorio } from '../planning/etl/directorio-etl';

const [adpFile, dirFile] = process.argv.slice(2);
if (!adpFile) { console.error('Uso: planificacion-informe <Base_Convenios_ADP_EE.xlsx> [Directorio.csv]'); process.exit(2); }
const show = (title: string, findings: { severity: string; code: string; message: string }[]) => {
  const by = new Map<string, { severity: string; n: number; sample: string }>();
  for (const f of findings) { const e = by.get(f.code) ?? { severity: f.severity, n: 0, sample: f.message }; e.n++; by.set(f.code, e); }
  console.log(`\n${title}`);
  for (const [code, e] of by) console.log(`  [${e.severity.toUpperCase()}] ${code} x${e.n}: ${e.sample}`);
};
(async () => {
  const adp = planAdpEe(await readWorkbook(readFileSync(adpFile)));
  console.log('ADP EE:', JSON.stringify(adp.summary));
  show('Hallazgos ADP EE', adp.findings);
  if (!dirFile) return;
  const dir = planDirectorio(readFileSync(dirFile, 'utf8'));
  console.log('\nDirectorio:', JSON.stringify(dir.summary));
  show('Hallazgos directorio', dir.findings);
  const schools = new Map(dir.schools.map((s) => [s.rbd, s]));
  const directors = new Map(dir.directors.map((d) => [d.rbd, d]));
  const missing = adp.agreements.filter((a) => !schools.has(a.rbd));
  const differs = adp.agreements.filter((a) => directors.has(a.rbd) && slug(directors.get(a.rbd)!.name) !== slug(a.director));
  console.log(`\nCruce: ${missing.length} convenios con RBD fuera del directorio; ${differs.length} con director distinto al del directorio (RBD ${differs.map((a) => a.rbd).join(', ')}).`);
  const withAgreement = new Set(adp.agreements.map((a) => a.rbd));
  console.log(`Establecimientos del directorio sin convenio ADP: ${dir.schools.filter((s) => !withAgreement.has(s.rbd)).length} de ${dir.schools.length}.`);
})();
