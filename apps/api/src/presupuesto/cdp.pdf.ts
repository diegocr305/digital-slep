/**
 * PDF del Certificado de Disponibilidad Presupuestaria, con el contenido del certificado vigente del Área de Presupuesto
 * (encabezado, texto legal, imputación, montos, distribución por RBD y bloques de firma).
 * Las firmas no se dibujan: cada bloque nombra a quien firma y en qué calidad; la constancia (última página, con QR y hash) las respalda.
 */
import * as path from 'node:path';
import PDFDocument from 'pdfkit';
import { longDate } from '../permits/permit.pdf';

const LOGO_DIR = path.join(__dirname, '..', '..', 'assets', 'logos');
export const CDP_TEMPLATE = { name: 'cdp-presupuesto', version: '1.0.0' };
/** Identificador codificador del Estado que figura en los certificados vigentes del Servicio. */
export const CDP_SERVICE_ID = 'PE-SER-00605';

export interface CdpPdfData {
  number: number;
  /** AAAA-MM-DD */
  issuedOn: string;
  lawName: string;
  activity: string;
  program: string;
  financing: string;
  budgetFolio: string;
  projectCode: string;
  imputation: { subtitle: string; item: string; assignment: string; glosa: string };
  exerciseYear: number;
  totalBudget: number;
  committed: number;
  actAmount: number;
  finalBalance: number;
  observations: string;
  lines: { rbd: string; subsidy: string; name: string; amount: number }[];
  /** Firmantes designados, en orden de firma. */
  signers: { slotLabel: string; name: string; capacity: string }[];
  requestCode: string;
  documentVersion: number;
  createdAt: Date;
  watermark: string | null;
  verification?: { code: string; url: string; qrPng: Buffer };
}

export const clp = (n: number) => n.toLocaleString('es-CL');

export function renderCdp(d: CdpPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', margins: { top: 36, bottom: 20, left: 46, right: 46 }, bufferPages: true, compress: false,
      info: { Title: `Certificado de Disponibilidad Presupuestaria N° ${d.number}`, Author: 'SLEP Digital', CreationDate: d.createdAt },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const L = 46;
    const W = doc.page.width - 92;
    const INK = '#1B2A4A';
    if (d.watermark) {
      doc.save().rotate(-35, { origin: [300, 420] }).font('Helvetica-Bold').fontSize(46).fillColor('#D0D0D0').opacity(0.45)
        .text(d.watermark, 20, 400, { width: 560, align: 'center' }).restore().opacity(1).fillColor('black');
    }
    doc.image(path.join(LOGO_DIR, 'slep-gobierno.png'), L, 26, { fit: [56, 46] });
    doc.image(path.join(LOGO_DIR, 'slep-valparaiso.png'), L + W - 160, 28, { fit: [160, 44], align: 'right' });
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK)
      .text('Servicio Local de Educación Pública Valparaíso', L, 80, { width: W })
      .text('Subdirección de Planificación y Control de Gestión')
      .text('Área de Presupuesto');
    doc.rect(L, doc.y + 4, W, 3).fill('#C8C8C8');
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(14).text('CERTIFICADO DE DISPONIBILIDAD PRESUPUESTARIA', L, doc.y + 16, { width: W, align: 'center' });
    doc.fillColor('black');

    const row = (k: string, v: string, y: number, kw = 190) => {
      doc.font('Helvetica').fontSize(9);
      const hv = doc.heightOfString(v, { width: W - kw - 12 });
      doc.font('Helvetica-Bold');
      const h = Math.max(18, Math.max(hv, doc.heightOfString(k, { width: kw - 10 })) + 8);
      doc.font('Helvetica');
      doc.rect(L, y, kw, h).stroke('#888');
      doc.rect(L + kw, y, W - kw, h).stroke('#888');
      doc.font('Helvetica-Bold').fillColor('black').text(k, L + 5, y + 5, { width: kw - 10 });
      doc.font('Helvetica').text(v, L + kw + 5, y + 5, { width: W - kw - 12 });
      return y + h;
    };
    let y = doc.y + 10;
    y = row('CERTIFICADO N°', String(d.number), y);
    y = row('NOMBRE DEL SERVICIO', 'SERVICIO LOCAL DE EDUCACIÓN PÚBLICA VALPARAÍSO', y);
    y = row('IDENTIFICADOR CODIFICADOR DEL ESTADO', CDP_SERVICE_ID, y);
    y = row('FECHA DE EMISIÓN', longDate(d.issuedOn), y);
    doc.font('Helvetica').fontSize(8.6).fillColor('black').text(
      `De conformidad a ${d.lawName}, donde se aprueba el presupuesto del Sector Público para el año ${d.exerciseYear}, quien suscribe certifica que, a la fecha del presente documento, ` +
      'el SLEP Valparaíso cuenta con recursos para financiar el proyecto, iniciativa, programa, servicios o bienes que indica, según el siguiente detalle:',
      L, y + 8, { width: W, align: 'justify' });
    y = doc.y + 8;
    y = row('Nombre Actividad', d.activity, y);
    y = row(d.program === 'P01' ? 'PROGRAMA 01' : 'PROGRAMA 02', d.program === 'P01' ? 'Gestión Institucional' : 'Servicio Educativo Valparaíso', y);
    y = row('FINANCIAMIENTO', d.financing, y);
    y = row('FOLIO PRESUPUESTARIO', d.budgetFolio, y);
    y = row('CÓDIGO (BIP O INI)', d.projectCode || '0', y);
    y = row('N° IMPUTACIÓN PRESUPUESTARIA', `${d.imputation.subtitle} ${d.imputation.item} ${d.imputation.assignment}  ${d.imputation.glosa}`, y);
    y = row('AÑO EJERCICIO PRESUPUESTARIO', String(d.exerciseYear), y);
    y = row('MONTO TOTAL CONTEMPLADO EN EL PRESUPUESTO', `$ ${clp(d.totalBudget)}`, y);
    y = row('MONTO COMPROMETIDO A LA FECHA', `$ ${clp(d.committed)}`, y);
    y = row('MONTO COMPROMETIDO POR EL ACTO ADMINISTRATIVO', `$ ${clp(d.actAmount)}`, y);
    y = row('SALDO FINAL', `$ ${clp(d.finalBalance)}`, y);
    if (d.observations) y = row('Observaciones', d.observations, y);
    // Distribución
    y += 8;
    const cols = [60, 70, W - 60 - 70 - 90, 90];
    const head = ['RBD', 'SUBV.', 'NOMBRE', 'TOTAL'];
    let x = L;
    doc.font('Helvetica-Bold').fontSize(8.6);
    head.forEach((h, i) => { doc.rect(x, y, cols[i], 16).fillAndStroke('#E8ECF3', '#888'); doc.fillColor('black').text(h, x + 4, y + 4, { width: cols[i] - 8 }); x += cols[i]; });
    y += 16;
    for (const ln of d.lines) {
      doc.font('Helvetica').fontSize(8.6);
      const h = Math.max(16, doc.heightOfString(ln.name, { width: cols[2] - 8 }) + 8);
      if (y + h > doc.page.height - 250) { doc.addPage(); y = 40; }
      x = L;
      [ln.rbd, ln.subsidy, ln.name, clp(ln.amount)].forEach((v, i) => { doc.rect(x, y, cols[i], h).stroke('#888'); doc.fillColor('black').text(v, x + 4, y + 4, { width: cols[i] - 8, align: i === 3 ? 'right' : 'left' }); x += cols[i]; });
      y += h;
    }
    doc.font('Helvetica-Bold').fontSize(8.6);
    doc.rect(L, y, cols[0] + cols[1] + cols[2], 16).stroke('#888'); doc.rect(L + cols[0] + cols[1] + cols[2], y, cols[3], 16).stroke('#888');
    doc.text('TOTAL', L + 4, y + 4, { width: cols[0] + cols[1] + cols[2] - 8 }).text(clp(d.lines.reduce((n, l) => n + l.amount, 0)), L + cols[0] + cols[1] + cols[2] + 4, y + 4, { width: cols[3] - 8, align: 'right' });
    y += 30;
    // Firmas
    if (y + 110 > doc.page.height - 130) { doc.addPage(); y = 50; }
    const bw = W / Math.max(1, d.signers.length);
    d.signers.forEach((s, i) => {
      const bx = L + i * bw;
      doc.moveTo(bx + 14, y + 30).lineTo(bx + bw - 14, y + 30).lineWidth(0.5).stroke('#555');
      doc.font('Helvetica-Bold').fontSize(9).fillColor('black').text(s.name, bx + 8, y + 36, { width: bw - 16, align: 'center' });
      doc.font('Helvetica').fontSize(8.4).text(s.capacity, bx + 8, doc.y, { width: bw - 16, align: 'center' });
      doc.fontSize(7.6).fillColor('#555').text('Firma electrónica simple: ver constancia de firma (última página)', bx + 8, doc.y + 2, { width: bw - 16, align: 'center' }).fillColor('black');
    });
    y = Math.max(doc.y + 16, y + 100);
    // Registro del sistema
    const zh = 64;
    const textW = d.verification ? W - 84 : W - 12;
    doc.rect(L, y, W, zh).dash(3, { space: 2 }).stroke('#888').undash();
    doc.font('Helvetica-Bold').fontSize(7.8).fillColor('#555').text('REGISTRO DEL SISTEMA (no forma parte del certificado institucional)', L + 6, y + 5, { width: textW });
    const verifyLine = d.verification
      ? `Verifique la autenticidad y el estado de firma escaneando el código QR o en ${d.verification.url}\nCódigo de verificación: ${d.verification.code}`
      : 'Documento preliminar: no tiene código de verificación ni validez de firma.';
    doc.font('Helvetica').text(`Solicitud: ${d.requestCode}   Versión del documento: ${d.documentVersion}   Plantilla: ${CDP_TEMPLATE.name} v${CDP_TEMPLATE.version}\n${verifyLine}`, L + 6, y + 17, { width: textW }).fillColor('black');
    if (d.verification) doc.image(d.verification.qrPng, L + W - 62, y + 3, { width: 58, height: 58 });
    const fy = doc.page.height - 56;
    doc.moveTo(L, fy).lineTo(L + W, fy).lineWidth(0.5).stroke('#999');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#444').text('Servicio Local de Educación Pública Valparaíso | Gobierno de Chile', L, fy + 5, { width: W, align: 'center', lineBreak: false });
    doc.font('Helvetica').text('Subdirección de Planificación y Control de Gestión · Área de Presupuesto', L, fy + 17, { width: W, align: 'center', lineBreak: false }).fillColor('black');
    doc.end();
  });
}
