/**
 * PDF de un documento jurídico (acta, citación, oficio, escrito). Texto continuo con encabezado institucional y, al pie de cada página,
 * el expediente, la versión, el folio y el hash corto del contenido. Los expedientes reservados llevan la leyenda «RESERVADO».
 * La firma no se dibuja: cada documento trae sus líneas de firma en el propio texto.
 */
import * as path from 'node:path';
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
    doc.on('end', () => resolve({ pdf: Buffer.concat(chunks), pages: doc.bufferedPageRange().count }));
    doc.on('error', reject);
    const INK = '#1B2A4A';
    const W = doc.page.width - 128;
    doc.font('Helvetica-Bold').fontSize(13).fillColor(INK).text(d.title.toUpperCase(), 64, 96, { width: W, align: 'center' });
    doc.moveDown(1.2).font('Helvetica').fontSize(11).fillColor('black');
    for (const para of d.content.replace(/\r\n/g, '\n').split('\n')) {
      if (!para.trim()) { doc.moveDown(0.6); continue; }
      const heading = /^[A-ZÁÉÍÓÚÑ0-9 .,:;/()ºN°-]{6,}$/.test(para.trim()) && para.trim().length < 80;
      doc.font(heading ? 'Helvetica-Bold' : 'Helvetica').text(para, { width: W, align: heading ? 'left' : 'justify', lineGap: 2 });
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
    doc.end();
  });
}
