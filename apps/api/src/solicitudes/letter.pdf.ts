/**
 * Carta de término de una solicitud (por ejemplo, la comunicación al DEPROV de una salida pedagógica).
 * Lleva folio, destinatario, referencia, el texto del tipo de solicitud y quién aprobó, con el método de ingreso y la huella de cada decisión.
 */
import * as path from 'node:path';
import PDFDocument from 'pdfkit';
import { authMethodLabel } from '../documents/signature-common';
import { longDate } from '../permits/permit.pdf';

const LOGO_DIR = path.join(__dirname, '..', '..', 'assets', 'logos');
export interface LetterPdfData {
  number: number;
  year: number;
  /** AAAA-MM-DD */
  date: string;
  to: string;
  reference: string;
  paragraphs: string[];
  approvals: { name: string; step: string; at: string; authMethod: string; digest: string }[];
}

export function renderLetter(d: LetterPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 40, bottom: 40, left: 56, right: 56 }, info: { Title: `Carta N° ${d.number}/${d.year}`, Author: 'SLEP Digital' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const L = 56;
    const W = doc.page.width - 112;
    doc.image(path.join(LOGO_DIR, 'slep-gobierno.png'), L, 34, { fit: [56, 46] });
    doc.image(path.join(LOGO_DIR, 'slep-valparaiso.png'), L + W - 160, 36, { fit: [160, 44], align: 'right' });
    doc.y = 100;
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#1B2A4A').text(`CARTA N° ${d.number}/${d.year}`, L, doc.y, { width: W, align: 'left' });
    doc.font('Helvetica').fontSize(10).fillColor('black').moveDown(0.3).text(`Valparaíso, ${longDate(d.date)}`);
    doc.moveDown(1).font('Helvetica-Bold').text('A: ', { continued: true }).font('Helvetica').text(d.to || '—');
    doc.font('Helvetica-Bold').text('Ref.: ', { continued: true }).font('Helvetica').text(d.reference);
    doc.moveDown(1);
    for (const p of d.paragraphs) doc.font('Helvetica').fontSize(10.5).text(p, { width: W, align: 'justify', lineGap: 2 }).moveDown(0.8);
    doc.moveDown(1).font('Helvetica-Bold').fontSize(10).text('Revisión y aprobación');
    doc.font('Helvetica').fontSize(9);
    for (const a of d.approvals) {
      doc.moveDown(0.4).text(`${a.name}${a.step ? ` · ${a.step}` : ''}`, { continued: false });
      doc.fillColor('#555555').text(`${new Date(a.at).toLocaleString('es-CL', { timeZone: 'America/Santiago' })} · ${authMethodLabel(a.authMethod)} · huella ${a.digest.slice(0, 16)}…`).fillColor('black');
    }
    doc.moveDown(1.2).fontSize(8).fillColor('#555555').text('Documento generado por SLEP Digital. Las aprobaciones se hicieron con firma electrónica simple; la huella identifica lo aprobado.', { width: W });
    doc.end();
  });
}
