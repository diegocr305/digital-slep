/**
 * PDF de un documento jurídico (acta, citación, oficio, escrito). Texto continuo con encabezado institucional y, al pie de cada página,
 * el expediente, la versión, el folio y el hash corto del contenido. Los expedientes reservados llevan la leyenda «RESERVADO».
 * La firma no se dibuja: cada documento trae sus líneas de firma en el propio texto.
 */
import * as path from 'node:path';
import { richBlocks, toRichHtml } from '@slep/shared';
import PDFDocument from 'pdfkit';

const LOGO_DIR = path.join(__dirname, '..', '..', 'assets', 'logos');
export const LEGAL_PDF_TEMPLATE = { name: 'juridica-documento', version: '1.0.0' };

export interface LegalPdfData {
  title: string;
  content: string;
  caseCode: string;
  version: number;
  reserved: boolean;
  /** Folio de la primera página; cada página siguiente suma uno. */
  folioFrom: number;
  /** Hash del contenido, para el pie. */
  contentHash: string;
  createdAt: Date;
  watermark: string | null;
  author?: string;
}
export interface LegalPdfResult { pdf: Buffer; pages: number }

export function renderLegalDocument(d: LegalPdfData): Promise<LegalPdfResult> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', margins: { top: 96, bottom: 64, left: 64, right: 64 }, bufferPages: true, compress: false,
      info: { Title: d.title, Author: d.author ?? 'SLEP Digital', CreationDate: d.createdAt },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    // El número de páginas se toma antes de cerrar: después de end() el documento ya no lo informa.
    let pages = 0;
    doc.on('end', () => resolve({ pdf: Buffer.concat(chunks), pages }));
    doc.on('error', reject);
    const INK = '#1B2A4A';
    const W = doc.page.width - 128;
    doc.font('Helvetica-Bold').fontSize(13).fillColor(INK).text(d.title.toUpperCase(), 64, 96, { width: W, align: 'center' });
    doc.moveDown(1.2).fillColor('black');
    const L = 64;
    const SIZE = { p: 11, li: 11, quote: 11, h1: 16, h2: 13.5, h3: 12, hr: 11 } as const;
    const fontOf = (kind: string, r: { bold?: boolean; italic?: boolean }) => {
      const bold = !!r.bold || kind === 'h1' || kind === 'h2' || kind === 'h3';
      const italic = !!r.italic || kind === 'quote';
      return bold ? (italic ? 'Helvetica-BoldOblique' : 'Helvetica-Bold') : italic ? 'Helvetica-Oblique' : 'Helvetica';
    };
    // El contenido es el HTML saneado del editor (o texto plano anterior, que se convierte en párrafos).
    for (const b of richBlocks(toRichHtml(d.content))) {
      if (b.kind === 'hr') { doc.moveDown(0.3); doc.moveTo(L, doc.y).lineTo(L + W, doc.y).lineWidth(0.6).stroke('#888'); doc.moveDown(0.7); continue; }
      const runs = b.runs.filter((r) => r.text.length);
      if (!runs.length) { doc.moveDown(0.8); continue; }
      const indent = b.indent * 18 + (b.kind === 'quote' ? 24 : 0) + (b.kind === 'li' ? 14 : 0);
      const x = L + indent;
      const width = W - indent;
      const align = b.align ?? (b.kind === 'p' || b.kind === 'li' || b.kind === 'quote' ? 'justify' : 'left');
      if (b.kind === 'h1' || b.kind === 'h2' || b.kind === 'h3') doc.moveDown(0.3);
      if (b.kind === 'li' && b.bullet) doc.font('Helvetica').fontSize(11).text(b.bullet, x - 14, doc.y, { width: 14, lineBreak: false, continued: false }).moveUp();
      const first = runs[0].text.replace(/^\s+/, '');
      runs.forEach((r, i) => {
        const text = i === 0 ? first : r.text;
        const last = i === runs.length - 1;
        // El último tramo se recorta por la derecha para que no sobre un espacio.
        const opts = { width, align, lineGap: 2, continued: !last, underline: !!r.underline, strike: !!r.strike };
        const piece = last ? text.replace(/\s+$/, '') : text;
        doc.font(fontOf(b.kind, r)).fontSize(SIZE[b.kind]).fillColor('black');
        if (i === 0) doc.text(piece, x, doc.y, opts); else doc.text(piece, opts);      });
      doc.moveDown(b.kind === 'li' ? 0.25 : b.kind.startsWith('h') ? 0.5 : 0.6);
    }
    // Encabezado y pie en cada página, con su folio.
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(i);
      if (d.watermark) {
        doc.save().rotate(-35, { origin: [300, 420] }).font('Helvetica-Bold').fontSize(44).fillColor('#D0D0D0').opacity(0.4).text(d.watermark, 20, 400, { width: 560, align: 'center' }).restore().opacity(1).fillColor('black');
      }
      doc.page.margins.top = 0; doc.page.margins.bottom = 0;
      doc.image(path.join(LOGO_DIR, 'slep-gobierno.png'), 64, 22, { fit: [50, 42] });
      doc.image(path.join(LOGO_DIR, 'slep-valparaiso.png'), 64 + W - 150, 24, { fit: [150, 40], align: 'right' });
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(INK).text('Servicio Local de Educación Pública Valparaíso · Unidad de Asesoría Jurídica', 64, 70, { width: W, lineBreak: false });
      doc.rect(64, 84, W, 1.5).fill('#C8C8C8');
      const folio = d.folioFrom + i;
      doc.font('Helvetica').fontSize(7.5).fillColor('#444')
        .text(`${d.reserved ? 'RESERVADO · ' : ''}Expediente ${d.caseCode} · Versión ${d.version} · Hash ${d.contentHash.slice(0, 12)}`, 64, 790, { width: W - 90, lineBreak: false })
        .text(`Fojas ${folio}`, 64 + W - 80, 790, { width: 80, align: 'right', lineBreak: false });
      doc.fillColor('black');
    }
    pages = range.count;
    doc.end();
  });
}
