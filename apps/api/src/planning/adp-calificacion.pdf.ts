/**
 * Informe de la evaluación semestral (interna) o de la propuesta de calificación anual del ADP II.
 * Distingue lo informado por el directivo de lo evaluado por Planificación y muestra los comentarios y fundamentos completos.
 */
import * as path from 'node:path';
import PDFDocument from 'pdfkit';

const LOGO_DIR = path.join(__dirname, '..', '..', 'assets', 'logos');
const INK = '#1B2A4A';
const MUTED = '#566074';
const num = (n: number | null, dec = 2) => (n == null ? '—' : n.toLocaleString('es-CL', { maximumFractionDigits: dec }));

export interface CalificacionPdfRow {
  code: string; name: string; weight: number | null; goalText: string | null;
  informed: { numerator: number | null; denominator: number | null; result: number | null };
  evaluated: { numerator: number | null; denominator: number | null; result: number | null } | null;
  compliance: number | null; assumption: boolean; comment: string; foundation: string;
}
export interface CalificacionPdfData {
  annual: boolean; year: number; planCode: string; title: string; owner: string | null; generatedAt: Date; generatedBy: string;
  final: number | null; complete: boolean; provisional: boolean; rows: CalificacionPdfRow[];
}

export function renderCalificacionPdf(d: CalificacionPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const kind = d.annual ? 'PROPUESTA DE CALIFICACIÓN ANUAL' : 'EVALUACIÓN SEMESTRAL (INTERNA)';
    const doc = new PDFDocument({ size: 'A4', margins: { top: 40, bottom: 50, left: 50, right: 50 }, info: { Title: `${kind} ${d.planCode} año ${d.year}`, Author: 'SLEP Digital' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const L = 50;
    const W = doc.page.width - 100;
    const ensure = (h: number) => { if (doc.y + h > doc.page.height - 60) doc.addPage(); };
    doc.image(path.join(LOGO_DIR, 'slep-gobierno.png'), L, 28, { fit: [62, 50] });
    doc.image(path.join(LOGO_DIR, 'slep-valparaiso.png'), L + W - 170, 30, { fit: [170, 48], align: 'right' });
    doc.y = 95;
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text(`${kind} · ADP II`, L, doc.y, { width: W, align: 'center' });
    doc.moveDown(0.3).font('Helvetica').fontSize(9.5).fillColor(MUTED).text(`${d.planCode} · ${d.title}`, { width: W, align: 'center' });
    doc.text(`${d.owner ?? 'Directivo sin nombre registrado'} · Año de gestión ${d.year}`, { width: W, align: 'center' });
    if (!d.annual) doc.moveDown(0.4).fillColor(INK).font('Helvetica-Oblique').fontSize(9).text('Esta evaluación se conserva internamente y no se remite al Director Ejecutivo.', { width: W, align: 'center' });
    if (d.provisional) doc.moveDown(0.2).fillColor('#9a3412').font('Helvetica-Oblique').fontSize(9).text('Regla de cumplimiento provisoria: pendiente de confirmación de Planificación.', { width: W, align: 'center' });
    doc.moveDown(0.8);

    for (const r of d.rows) {
      ensure(110);
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(10.5).text(`${r.code} · ${r.name}`, L, doc.y, { width: W });
      doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(`Meta del año: ${r.goalText ?? '—'}  ·  Ponderación: ${r.weight != null ? `${num(r.weight * 100, 1)} %` : '—'}${r.assumption ? '  ·  Aplica supuesto' : ''}`, { width: W });
      doc.fillColor('#000').fontSize(9.5)
        .text(`Informado por el directivo: ${num(r.informed.numerator)} / ${num(r.informed.denominator)} = ${r.informed.result != null ? `${num(r.informed.result)} %` : '—'}`, { width: W })
        .text(`Evaluado por Planificación: ${r.evaluated ? `${num(r.evaluated.numerator)} / ${num(r.evaluated.denominator)} = ${r.evaluated.result != null ? `${num(r.evaluated.result)} %` : '—'}` : 'sin evaluar'}`, { width: W })
        .text(`Cumplimiento: ${r.compliance != null ? `${num(r.compliance)} %` : 'pendiente'}`, { width: W });
      if (r.comment) { doc.moveDown(0.2).font('Helvetica-Bold').text('Comentario del informante:', { width: W }).font('Helvetica').text(r.comment, { width: W }); }
      if (r.foundation) { doc.moveDown(0.2).font('Helvetica-Bold').text('Fundamento de la evaluación:', { width: W }).font('Helvetica').text(r.foundation, { width: W }); }
      doc.moveDown(0.5);
      doc.moveTo(L, doc.y).lineTo(L + W, doc.y).strokeColor('#c7ced9').lineWidth(0.5).stroke();
      doc.moveDown(0.5);
    }
    ensure(40);
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(11).text(`${d.annual ? 'Resultado final propuesto' : 'Resultado ponderado referencial'}: ${d.final != null ? `${num(d.final)} %` : 'incompleto'}`, L, doc.y, { width: W });
    if (!d.complete) doc.font('Helvetica').fontSize(9).fillColor(MUTED).text('Faltan indicadores por evaluar: el resultado no es definitivo.', { width: W });
    doc.moveDown(1).font('Helvetica').fontSize(8).fillColor(MUTED).text(`Generado por ${d.generatedBy} el ${d.generatedAt.toLocaleString('es-CL', { timeZone: 'America/Santiago' })} · SLEP Digital`, { width: W });
    doc.end();
  });
}
