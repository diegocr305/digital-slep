/**
 * Genera los archivos de EJEMPLO para probar el módulo de Presupuesto (CDP) de punta a punta en QA o en una demostración.
 * No toca la base de datos. Todos los datos son ficticios: no se usan en producción.
 *   npx tsx src/scripts/presupuesto-demo.ts <carpeta de salida>
 * Crea: catálogos (ley, imputaciones y plan anual de compras) para cargar en Administrar Presupuesto > Catálogos, un marco presupuestario
 * del Servicio con asignaciones por establecimiento y subvención (Excel) para adjuntar como respaldo del saldo, el mismo respaldo en PDF
 * para un establecimiento y un LEEME con la compra de prueba paso a paso.
 */
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

const out = resolve(process.argv[2] ?? 'demo-presupuesto');
mkdirSync(out, { recursive: true });
const clp = (n: number) => n.toLocaleString('es-CL');
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });

/** Establecimientos de ejemplo: RBD, nombre ficticio y asignación 2026 por subvención (asignado, comprometido a la fecha). */
const SCHOOLS: { rbd: string; name: string; alloc: Record<string, [number, number]> }[] = [
  { rbd: '1511', name: 'Establecimiento de ejemplo 1511', alloc: { REGULAR: [48_000_000, 31_200_000], SEP: [15_500_000, 6_100_000], PIE: [9_800_000, 4_000_000] } },
  { rbd: '1520', name: 'Establecimiento de ejemplo 1520', alloc: { REGULAR: [62_000_000, 40_300_000], SEP: [25_700_000, 10_650_000], PIE: [12_400_000, 5_200_000], 'PRO-RETENCIÓN': [3_200_000, 900_000] } },
  { rbd: '1525', name: 'Establecimiento de ejemplo 1525', alloc: { REGULAR: [35_000_000, 21_000_000], SEP: [9_700_000, 3_900_000], 'MANTENCIÓN': [6_000_000, 2_500_000] } },
  { rbd: '1530', name: 'Establecimiento de ejemplo 1530', alloc: { REGULAR: [54_500_000, 35_800_000], SEP: [14_200_000, 8_400_000], PIE: [10_100_000, 6_300_000], 'MANTENCIÓN': [7_500_000, 1_200_000] } },
  { rbd: '1540', name: 'Establecimiento de ejemplo 1540', alloc: { REGULAR: [28_000_000, 17_500_000], SEP: [7_300_000, 2_100_000] } },
  { rbd: '1545', name: 'Jardín infantil de ejemplo 1545', alloc: { JUNJI: [22_000_000, 12_600_000], 'MANTENCIÓN': [2_800_000, 400_000] } },
  { rbd: '1550', name: 'Establecimiento de ejemplo 1550', alloc: { REGULAR: [71_000_000, 49_900_000], SEP: [21_000_000, 9_800_000], PIE: [14_800_000, 7_700_000], 'PRO-RETENCIÓN': [4_100_000, 2_000_000] } },
  { rbd: '1560', name: 'Establecimiento de ejemplo 1560', alloc: { REGULAR: [40_200_000, 26_700_000], SEP: [11_000_000, 5_500_000], PIE: [6_900_000, 3_100_000] } },
];
/** Fondos que maneja el Servicio y no son de un establecimiento. */
const CENTRAL: Record<string, [number, number]> = { FAEP: [180_000_000, 96_000_000], 'MANTENCIÓN': [95_000_000, 41_000_000] };
const SUBSIDY_LABEL: Record<string, string> = {
  REGULAR: 'Subvención general (regular)', SEP: 'Subvención Escolar Preferencial (SEP)', PIE: 'Programa de Integración Escolar (PIE)', 'MANTENCIÓN': 'Subvención de mantenimiento',
  'PRO-RETENCIÓN': 'Subvención Pro-retención', JUNJI: 'Jardines infantiles (transferencia JUNJI)', FAEP: 'Fondo de Apoyo a la Educación Pública (FAEP)',
};
/** Imputaciones de ejemplo para el RBD 1520, subvención SEP: [código, glosa, presupuesto vigente, comprometido]. */
const IMPUTATIONS: [string, string, number, number][] = [
  ['22-04-001', 'Materiales de oficina', 1_200_000, 0],
  ['22-04-002', 'Gastos en recursos de aprendizaje', 3_500_000, 1_200_000],
  ['29-06-001', 'Equipos computacionales y periféricos', 9_000_000, 5_100_000],
  ['29-07-001', 'Programas computacionales', 12_000_000, 4_350_000],
];
const PAC: [string, string][] = [
  ['9910001-1-PC26', 'Renovación de licencias del simulador (RBD 1520)'],
  ['9910002-1-PC26', 'Insumos y equipos tecnológicos'],
  ['9910003-1-PC26', 'Materiales de enseñanza y recursos de aprendizaje'],
  ['9910004-1-PC26', 'Mobiliario escolar'],
  ['9910005-1-PC26', 'Mantención menor de infraestructura'],
  ['9910006-1-PC26', 'Servicios de capacitación para docentes'],
  ['9910007-1-PC26', 'Material deportivo'],
  ['9910008-1-PC26', 'Licencias de software educativo'],
];

const GREY = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFE8EDF5' } };
const header = (ws: ExcelJS.Worksheet, row: number) => { ws.getRow(row).font = { bold: true }; ws.getRow(row).fill = GREY; };

async function workbook() {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SLEP Digital (datos de ejemplo)';
  const a = wb.addWorksheet('LEEME');
  a.addRows([
    ['DATOS DE EJEMPLO PARA DEMOSTRACIÓN. No son cifras reales del Servicio.'],
    [`Marco presupuestario 2026 simulado del Servicio Local de Educación Pública Valparaíso. Generado el ${today}.`],
    ['Hojas: «Resumen por subvención», «Por establecimiento» y «Saldo RBD 1520 SEP» (la que respalda la compra de prueba).'],
  ]);
  a.getColumn(1).width = 110;
  a.getRow(1).font = { bold: true, color: { argb: 'FFCA3E47' } };

  const rows = SCHOOLS.flatMap((s) => Object.entries(s.alloc).map(([sub, [asig, comp]]) => ({ rbd: s.rbd, name: s.name, sub, asig, comp })));
  const bySub = new Map<string, { asig: number; comp: number }>();
  for (const r of rows) { const c = bySub.get(r.sub) ?? { asig: 0, comp: 0 }; bySub.set(r.sub, { asig: c.asig + r.asig, comp: c.comp + r.comp }); }
  for (const [sub, [asig, comp]] of Object.entries(CENTRAL)) { const c = bySub.get(sub) ?? { asig: 0, comp: 0 }; bySub.set(sub, { asig: c.asig + asig, comp: c.comp + comp }); }

  const r1 = wb.addWorksheet('Resumen por subvención');
  r1.addRow(['Subvención', 'Descripción', 'Presupuesto vigente', 'Comprometido a la fecha', 'Saldo disponible']); header(r1, 1);
  for (const [sub, v] of bySub) r1.addRow([sub, SUBSIDY_LABEL[sub] ?? sub, v.asig, v.comp, v.asig - v.comp]);
  const tot = [...bySub.values()].reduce((x, v) => ({ asig: x.asig + v.asig, comp: x.comp + v.comp }), { asig: 0, comp: 0 });
  r1.addRow(['TOTAL', '', tot.asig, tot.comp, tot.asig - tot.comp]).font = { bold: true };
  r1.columns = [{ width: 16 }, { width: 46 }, { width: 22 }, { width: 24 }, { width: 20 }];
  r1.getColumn(3).numFmt = r1.getColumn(4).numFmt = r1.getColumn(5).numFmt = '#,##0';

  const r2 = wb.addWorksheet('Por establecimiento');
  r2.addRow(['RBD', 'Establecimiento', 'Subvención', 'Asignado 2026', 'Comprometido a la fecha', 'Saldo disponible']); header(r2, 1);
  for (const r of rows) r2.addRow([r.rbd, r.name, r.sub, r.asig, r.comp, r.asig - r.comp]);
  for (const [sub, [asig, comp]] of Object.entries(CENTRAL)) r2.addRow(['VS', 'Nivel Servicio (no asignado a un establecimiento)', sub, asig, comp, asig - comp]);
  r2.columns = [{ width: 8 }, { width: 46 }, { width: 16 }, { width: 18 }, { width: 24 }, { width: 18 }];
  r2.getColumn(4).numFmt = r2.getColumn(5).numFmt = r2.getColumn(6).numFmt = '#,##0';

  const r3 = wb.addWorksheet('Saldo RBD 1520 SEP');
  r3.addRows([[`Consulta de saldo presupuestario al ${today} (EJEMPLO)`], ['RBD 1520 · Subvención SEP · Ley de Presupuestos 2026'], []]);
  r3.getRow(1).font = { bold: true };
  r3.addRow(['Imputación', 'Glosa', 'Presupuesto vigente', 'Comprometido a la fecha', 'Saldo disponible']); header(r3, 4);
  for (const [code, glosa, pres, comp] of IMPUTATIONS) r3.addRow([code, glosa, pres, comp, pres - comp]);
  r3.columns = [{ width: 14 }, { width: 44 }, { width: 22 }, { width: 24 }, { width: 20 }];
  r3.getColumn(3).numFmt = r3.getColumn(4).numFmt = r3.getColumn(5).numFmt = '#,##0';
  await wb.xlsx.writeFile(join(out, '04-marco-presupuestario-slep-2026.xlsx'));
}

function pdf(): Promise<void> {
  return new Promise((done, fail) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 50, bottom: 50, left: 50, right: 50 }, info: { Title: 'Consulta de saldo (ejemplo)' } });
    const ws = createWriteStream(join(out, '05-respaldo-saldo-rbd-1520-SEP.pdf'));
    ws.on('finish', () => done());
    ws.on('error', fail);
    doc.pipe(ws);
    doc.font('Helvetica-Bold').fontSize(15).text('Consulta de saldo presupuestario');
    doc.font('Helvetica').fontSize(10).fillColor('#CA3E47').text('DOCUMENTO DE EJEMPLO PARA DEMOSTRACIÓN · datos ficticios').fillColor('black').moveDown(0.8);
    doc.text(`Fecha de la consulta: ${today.split('-').reverse().join('-')}`);
    doc.text('Servicio Local de Educación Pública Valparaíso · Ley de Presupuestos 2026');
    doc.text('Establecimiento: RBD 1520 · Subvención: SEP · Programa: P02').moveDown(1);
    const cols = [60, 250, 110, 110, 110].map((w) => w);
    let y = doc.y;
    const row = (cells: string[], bold = false) => {
      let x = 50;
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
      cells.forEach((c, i) => { doc.text(c, x, y, { width: cols[i] - 6, align: i >= 2 ? 'right' : 'left' }); x += cols[i]; });
      y += 18;
    };
    row(['Imputación', 'Glosa', 'Vigente', 'Comprometido', 'Saldo'], true);
    for (const [code, glosa, pres, comp] of IMPUTATIONS) row([code.replace(/-/g, ' '), glosa, clp(pres), clp(comp), clp(pres - comp)]);
    doc.y = y + 10;
    doc.font('Helvetica').fontSize(9).fillColor('#555555').text('Saldo acreditado de la imputación 29 07 001 (Programas computacionales), antes del acto: $ 7.650.000.', 50, y + 10, { width: 495 });
    doc.end();
  });
}

/** PDF de una página con título y párrafos: sirve de adjunto de ejemplo. */
function simplePdf(file: string, title: string, paragraphs: string[]): Promise<void> {
  return new Promise((done, fail) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 60, bottom: 60, left: 60, right: 60 }, info: { Title: title } });
    const ws = createWriteStream(join(out, file));
    ws.on('finish', () => done());
    ws.on('error', fail);
    doc.pipe(ws);
    doc.font('Helvetica-Bold').fontSize(15).text(title).moveDown(0.3);
    doc.font('Helvetica').fontSize(10).fillColor('#CA3E47').text('DOCUMENTO DE EJEMPLO PARA DEMOSTRACIÓN · datos ficticios').fillColor('black').moveDown(1);
    for (const p of paragraphs) doc.fontSize(11).text(p, { align: 'justify', lineGap: 2 }).moveDown(0.8);
    doc.end();
  });
}
const leeme = `# Demostración de Presupuesto (CDP) con datos de ejemplo

Todos los datos son ficticios. Úselos solo en QA o en una demostración, nunca en producción.

## 1. Cargar los catálogos

En **Administrar Presupuesto > Catálogos**, para cada catálogo: elija «Cargar desde archivo», seleccione el archivo, pulse «Vista previa» y luego «Importar».

| Catálogo | Archivo |
|---|---|
| Ley de presupuestos | \`01-ley-presupuestos-2026.csv\` |
| Imputaciones presupuestarias | \`02-imputaciones.csv\` |
| Plan Anual de Compras | \`03-plan-anual-de-compras.csv\` |

Con esto desaparece el aviso «Falta registrar la ley de presupuestos 2026».

## 2. Compra de prueba (RBD 1520, SEP, dentro del PAC)

1. **Solicitud** (desde un funcionario): programa P02, subvención SEP, nombre «P02 Renovación de licencias del simulador», en el PAC con código \`9910001-1-PC26\`. Un producto: cantidad 1, «Renovación de licencias del simulador», precio unitario neto 2.000.000 (con IVA 19 %: 2.380.000). Adjunte bases técnicas y evidencia del PME (cualquier PDF o imagen de ejemplo).
2. **Presupuesto** prepara el certificado con estos datos:
   - Imputación: subtítulo 29, ítem 07, asignación 001 (Programas computacionales). Ejercicio 2026.
   - Total presupuestado: 12.000.000. Comprometido a la fecha: 4.350.000. Monto del acto: 2.380.000. Saldo final: 5.270.000.
   - Fuente del saldo: «Consulta de saldo, RBD 1520, SEP (ejemplo)».
   - Distribución: RBD 1520 · SEP · «P02 Renovación de licencias del simulador» · 2.380.000.
3. **Respaldo del saldo:** adjunte \`05-respaldo-saldo-rbd-1520-SEP.pdf\` (o la hoja «Saldo RBD 1520 SEP» de \`04-marco-presupuestario-slep-2026.xlsx\`) como «Respaldo del saldo (solo Presupuesto)». El sistema solo acepta PDF, imágenes y Excel o Word, no CSV.
4. Elija los firmantes, asigne el número y envíe a firma.

Adjuntos de la solicitud (paso 1): \ 6-bases-tecnicas-ejemplo.pdf\ como bases técnicas y \ 7-evidencia-pme-ejemplo.pdf\ como evidencia del PME.

## 3. Marco presupuestario simulado

\`04-marco-presupuestario-slep-2026.xlsx\` simula el presupuesto 2026 del Servicio asignado a ocho establecimientos por subvención (regular, SEP, PIE, mantenimiento, Pro-retención, JUNJI) y fondos a nivel de Servicio (FAEP, mantenimiento). Para la demostración se muestra como la consulta de saldos que hace Presupuesto antes de emitir un CDP.
`;

async function main() {
  writeFileSync(join(out, '01-ley-presupuestos-2026.csv'), '# Ejemplo. Formato: año;nombre de la ley\r\n2026;Ley N°21.796\r\n', 'utf8');
  writeFileSync(join(out, '02-imputaciones.csv'), `# Ejemplo. Formato: subtítulo ítem asignación;glosa\r\n${IMPUTATIONS.map(([c, g]) => `${c.replace(/-/g, ' ')};${g}`).join('\r\n')}\r\n`, 'utf8');
  writeFileSync(join(out, '03-plan-anual-de-compras.csv'), `# Ejemplo. Formato: código PAC;nombre\r\n${PAC.map(([c, n]) => `${c};${n}`).join('\r\n')}\r\n`, 'utf8');
  await workbook();
  await pdf();
  await simplePdf('06-bases-tecnicas-ejemplo.pdf', 'Bases técnicas: renovación de licencias del simulador', ['Objeto: renovar por un año las licencias del software simulador usado en el taller del establecimiento RBD 1520.', 'Cantidad: 1 licencia institucional con soporte. Vigencia: 12 meses desde la entrega de las claves.', 'Monto referencial: 2.000.000 pesos netos (2.380.000 con IVA). Financiamiento: subvención SEP, programa P02.', 'Condiciones: entrega por medio electrónico, factura a nombre del Servicio y soporte técnico en horario hábil.']);
  await simplePdf('07-evidencia-pme-ejemplo.pdf', 'Evidencia del Plan de Mejoramiento Educativo (PME)', ['Establecimiento RBD 1520. Año 2026. Dimensión: Gestión pedagógica.', 'Acción del PME: Fortalecer el uso de herramientas digitales en los talleres técnico-profesionales.', 'La compra solicitada, renovación de licencias del simulador, financia esta acción con recursos SEP.']);
  writeFileSync(join(out, 'LEEME-demo-presupuesto.md'), leeme, 'utf8');
  console.log(`Archivos de ejemplo en ${out}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
