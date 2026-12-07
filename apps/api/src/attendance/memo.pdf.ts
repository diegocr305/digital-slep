/**
 * Memorándum «Libro de asistencia» que cada subdirección envía a Gestión de Personas, y su anexo por funcionario.
 * Sigue el formato del memo SPCG-00071/2026. El número (folio) y la fecha quedan en blanco: los asigna el gestor documental (Ceropapel)
 * al registrar y firmar el documento.
 */
import * as path from 'node:path';
import PDFDocument from 'pdfkit';
import { longDate } from '../permits/permit.pdf';

const LOGO_DIR = path.join(__dirname, '..', '..', 'assets', 'logos');
const INK = '#1B2A4A';
const MONTHS = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
export const monthTitle = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

export interface Person { name: string; position: string | null }
export interface MemoData {
  periodFrom: string;
  to: { name: string | null; position: string | null; unit: string | null };
  from: { name: string | null; position: string | null; unit: string };
  programs: string;
  unit: string;
  people: Person[];
  initials: string;
}
export interface AnnexDay { date: string; type: string; entry: string | null; exit: string | null; minutes: number; status: string; reason: string | null; justification: string | null; reviewer: string | null; reviewNote: string | null }
export interface AnnexData { periodFrom: string; periodTo: string; name: string; position: string | null; unit: string; manager: string | null; days: AnnexDay[] }

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const upper = (s: string | null | undefined) => (s ?? '').toUpperCase();

/** Texto del memo para copiar en el gestor documental. Mismo contenido que el PDF. */
export function memoText(d: MemoData) {
  const units = [d.unit];
  return [
    'MEMORÁNDUM N°: ____________',
    `LIBRO DE ASISTENCIA MES DE ${monthTitle(d.periodFrom)}`,
    'Valparaíso, ____ de ____________ de ______',
    '',
    `A: ${upper(d.to.name) || '____________________'}`,
    `${upper(d.to.position)} ${upper(d.to.unit)}`.trim(),
    `De: ${upper(d.from.name) || '____________________'}`,
    `${upper(d.from.position)} ${upper(d.from.unit)}`.trim(),
    '',
    `Junto con saludar cordialmente, informo y adjunto a usted el detalle del libro de asistencia correspondiente a los funcionarios ${d.programs} de las siguientes Unidades:`,
    ...units.map((u, i) => `${LETTERS[i]}. ${u}`),
    'Por lo anterior se adjuntan las siguientes planillas de asistencias.',
    ...units.flatMap((u, i) => [`${LETTERS[i]}. ${u}`, ...d.people.map((p, k) => `${k + 1}. ${p.name}`)]),
    'Sin otro particular, le saluda cordialmente.',
    d.initials,
    '',
    'Anexos',
    ...d.people.map((p) => `Asistencia ${p.name}`),
    '',
    'Distribución:',
    `${d.from.name ?? ''}`.trim(),
    `• ${d.to.unit ?? 'Subdirección de Gestión y Desarrollo de Personas'}`,
  ].join('\n');
}

function begin(title: string) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 40, bottom: 40, left: 60, right: 60 }, info: { Title: title, Author: 'SLEP Digital' } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.image(path.join(LOGO_DIR, 'slep-gobierno.png'), 60, 28, { fit: [62, 50] });
  doc.image(path.join(LOGO_DIR, 'slep-valparaiso.png'), doc.page.width - 230, 30, { fit: [170, 48], align: 'right' });
  doc.y = 100;
  return { doc, done };
}

export function renderMemo(d: MemoData): Promise<Buffer> {
  const { doc, done } = begin(`Memorándum libro de asistencia ${monthTitle(d.periodFrom)}`);
  const L = 60;
  const W = doc.page.width - 120;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text('MEMORÁNDUM N°: ____________', L, doc.y, { width: W, align: 'center' });
  doc.moveDown(0.3).text(`LIBRO DE ASISTENCIA MES DE ${monthTitle(d.periodFrom)}`, { width: W, align: 'center' });
  doc.moveDown(0.8).font('Helvetica').fontSize(10.5).fillColor('black').text('Valparaíso, ____ de ____________ de ______', { width: W, align: 'right' });
  doc.moveDown(1);
  const block = (label: string, p: { name: string | null; position: string | null; unit: string | null }) => {
    doc.font('Helvetica-Bold').text(`${label} `, { continued: true }).text(upper(p.name) || '____________________');
    doc.font('Helvetica').text(`${upper(p.position)} ${upper(p.unit)}`.trim(), { width: W });
    doc.moveDown(0.6);
  };
  block('A:', d.to);
  block('De:', d.from);
  doc.moveTo(L, doc.y).lineTo(L + W, doc.y).strokeColor('#BBBBBB').stroke().moveDown(0.8);
  doc.text(`Junto con saludar cordialmente, informo y adjunto a usted el detalle del libro de asistencia correspondiente a los funcionarios ${d.programs} de las siguientes Unidades:`, { width: W, align: 'justify' });
  doc.moveDown(0.4).text(`A. ${d.unit}`, L + 20);
  doc.moveDown(0.6).text('Por lo anterior se adjuntan las siguientes planillas de asistencias.', L, doc.y, { width: W });
  doc.moveDown(0.4).font('Helvetica-Bold').text(`A. ${d.unit}`, L + 20).font('Helvetica');
  d.people.forEach((p, i) => doc.text(`${i + 1}. ${p.name}`, L + 40));
  doc.moveDown(0.8).text('Sin otro particular, le saluda cordialmente.', L, doc.y, { width: W });
  doc.moveDown(2).fontSize(8).text(d.initials, L);
  doc.moveDown(1.2).fontSize(10).font('Helvetica-Bold').text('Anexos', L).font('Helvetica').fontSize(9.5);
  d.people.forEach((p) => doc.text(`Asistencia ${p.name}  ·  Digital`, L + 10));
  doc.moveDown(1).fontSize(10).font('Helvetica-Bold').text('Distribución:', L).font('Helvetica').fontSize(9.5);
  if (d.from.name) doc.text(d.from.name, L + 10);
  doc.text(`• ${d.to.unit ?? 'Subdirección de Gestión y Desarrollo de Personas'}`, L + 10);
  doc.moveDown(1.5).fontSize(7.5).fillColor('#666666').text('Borrador generado por SLEP Digital. El número y la fecha los asigna el gestor documental al registrar y firmar el memorándum.', L, doc.y, { width: W });
  doc.end();
  return done;
}

const hhmm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
export function renderAnnex(d: AnnexData): Promise<Buffer> {
  const { doc, done } = begin(`Asistencia ${d.name}`);
  const L = 60;
  const W = doc.page.width - 120;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text(`ASISTENCIA ${upper(d.name)}`, L, doc.y, { width: W, align: 'center' });
  doc.moveDown(0.3).font('Helvetica').fontSize(10).fillColor('black').text(`Período: ${longDate(d.periodFrom)} al ${longDate(d.periodTo)}`, { width: W, align: 'center' });
  doc.moveDown(0.8).fontSize(9.5);
  doc.text(`Unidad: ${d.unit}`).text(`Cargo: ${d.position ?? '—'}`).text(`Jefatura directa: ${d.manager ?? '—'}`);
  doc.moveDown(0.8);
  if (!d.days.length) {
    doc.font('Helvetica-Bold').text('Sin días con diferencias de asistencia en el período.').font('Helvetica');
    doc.end();
    return done;
  }
  const cols = [{ h: 'Fecha', w: 52 }, { h: 'Incidencia', w: 92 }, { h: 'Entrada', w: 40 }, { h: 'Salida', w: 40 }, { h: 'Horas', w: 32 }, { h: 'Estado', w: 62 }, { h: 'Justificación y autorización', w: W - 318 }];
  const header = () => {
    let x = L;
    doc.font('Helvetica-Bold').fontSize(8).fillColor(INK);
    const y = doc.y;
    for (const c of cols) { doc.text(c.h, x, y, { width: c.w - 4 }); x += c.w; }
    doc.moveTo(L, doc.y + 2).lineTo(L + W, doc.y + 2).strokeColor('#999999').stroke();
    doc.y += 6;
    doc.font('Helvetica').fillColor('black');
  };
  header();
  for (const r of d.days) {
    const just = [r.reason ? `${r.reason}: ${r.justification ?? ''}` : 'Sin justificar', r.reviewer ? `Autorizó: ${r.reviewer}` : null, r.reviewNote ? `Obs.: ${r.reviewNote}` : null].filter(Boolean).join('\n');
    const cells = [r.date.split('-').reverse().join('-'), r.type, r.entry ?? '—', r.exit ?? '—', hhmm(r.minutes), r.status, just];
    const h = Math.max(...cells.map((c, i) => doc.heightOfString(c, { width: cols[i].w - 4 }))) + 6;
    if (doc.y + h > doc.page.height - 50) { doc.addPage(); doc.y = 50; header(); }
    const y = doc.y;
    let x = L;
    cells.forEach((c, i) => { doc.text(c, x, y, { width: cols[i].w - 4 }); x += cols[i].w; });
    doc.y = y + h;
    doc.moveTo(L, doc.y - 3).lineTo(L + W, doc.y - 3).strokeColor('#E0E0E0').stroke();
  }
  doc.moveDown(1).fontSize(7.5).fillColor('#666666').text('Generado por SLEP Digital a partir del libro de asistencia y de las justificaciones registradas en la plataforma.', L, doc.y, { width: W });
  doc.end();
  return done;
}
