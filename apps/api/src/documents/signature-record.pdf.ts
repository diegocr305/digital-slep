/**
 * Constancia de firma electrónica simple: se agrega como página final al acta original (que no se modifica en su contenido)
 * y se estampa una leyenda en el pie de cada página. El original sin la constancia se conserva aparte con su propio hash.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';

export interface SignatureRecordSigner {
  role: string;
  name: string;
  runMasked: string;
  signedAt: Date;
  authMethod: string;
}

export interface SignatureRecordData {
  documentTitle: string;
  actaId: string;
  /** Etiqueta del identificador en la constancia (por defecto: acta). */
  idLabel?: string;
  version: number;
  generatedAt: Date;
  originalSha256: string;
  completedAt: Date;
  signers: SignatureRecordSigner[];
  verification: { code: string; url: string; qrPng: Buffer };
  /** Leyenda destacada para ambientes de prueba (identidad simulada). */
  testEnvironmentNote?: string | null;
  /** true si alguna identidad fue simulada (desarrollo): la constancia no afirma autenticación con ClaveÚnica. */
  simulatedIdentity?: boolean;
}

const LOGO = path.join(__dirname, '..', '..', 'assets', 'logos', 'slep-valparaiso.png');
const INK = rgb(0.106, 0.165, 0.29);
const MUTED = rgb(0.36, 0.39, 0.45);

export const fmtDateTime = (d: Date) =>
  new Intl.DateTimeFormat('es-CL', {
    timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'short',
  }).format(d);

/** Las fuentes estándar de PDF usan WinAnsi: reemplaza caracteres no representables en lugar de fallar. */
function safe(font: PDFFont, text: string) {
  return [...text].map((ch) => {
    try {
      font.encodeText(ch);
      return ch;
    } catch {
      return '?';
    }
  }).join('');
}

function wrap(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n').map((p) => safe(font, p))) {
    let line = '';
    for (const word of para.split(' ')) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) > maxWidth && line) {
        lines.push(line);
        line = word;
      } else line = candidate;
    }
    lines.push(line);
  }
  return lines;
}

export async function appendSignatureRecord(original: Buffer, d: SignatureRecordData): Promise<Buffer> {
  const pdf = await PDFDocument.load(original);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const qr = await pdf.embedPng(d.verification.qrPng);
  const logo = await pdf.embedPng(readFileSync(LOGO));

  // Leyenda en el pie de cada página original.
  const stamp = `Firmado con firma electrónica simple · Código ${d.verification.code} · Ver constancia en la última página`;
  for (const p of pdf.getPages()) {
    p.drawText(safe(font, stamp), { x: 40, y: 22, size: 7, font, color: MUTED });
  }

  const page: PDFPage = pdf.addPage([595.28, 841.89]);
  const W = 595.28 - 80;
  let y = 841.89 - 40;
  const text = (s: string, opts: { size?: number; f?: PDFFont; color?: ReturnType<typeof rgb>; x?: number; width?: number; gap?: number } = {}) => {
    const size = opts.size ?? 9.5;
    const f = opts.f ?? font;
    for (const line of wrap(f, s, size, opts.width ?? W)) {
      page.drawText(line, { x: opts.x ?? 40, y: y - size, size, font: f, color: opts.color ?? rgb(0, 0, 0) });
      y -= size + (opts.gap ?? 3.5);
    }
  };

  const logoDims = logo.scaleToFit(170, 48);
  page.drawImage(logo, { x: 40 + W - logoDims.width, y: y - logoDims.height, ...logoDims });
  y -= logoDims.height + 14;
  page.drawLine({ start: { x: 40, y }, end: { x: 40 + W, y }, thickness: 0.6, color: INK });
  y -= 18;
  text('CONSTANCIA DE FIRMA ELECTRÓNICA SIMPLE', { size: 13, f: bold, color: INK });
  text(d.documentTitle, { size: 10, f: bold, color: INK, gap: 10 });

  if (d.testEnvironmentNote) {
    page.drawRectangle({ x: 40, y: y - 26, width: W, height: 26, color: rgb(1, 0.95, 0.84) });
    y -= 8;
    text(d.testEnvironmentNote, { size: 9, f: bold, color: rgb(0.54, 0.35, 0), x: 48, width: W - 16 });
    y -= 10;
  }

  text('Documento', { size: 10.5, f: bold, color: INK, gap: 6 });
  text(`${d.idLabel ?? 'Identificador de acta'}: ${d.actaId}   Versión: ${d.version}`);
  text(`Generado: ${fmtDateTime(d.generatedAt)}`);
  text(`Firmas completadas: ${fmtDateTime(d.completedAt)}`);
  text(`SHA-256 del documento firmado (sin esta constancia): ${d.originalSha256}`, { size: 8.5, gap: 12 });

  text('Firmantes', { size: 10.5, f: bold, color: INK, gap: 6 });
  const cols = [110, 170, 70, W - 350];
  const heads = ['Calidad', 'Nombre', 'RUN', 'Fecha y hora · Autenticación'];
  const row = (cells: string[], f: PDFFont, size: number) => {
    const wrapped = cells.map((c, i) => wrap(f, c, size, cols[i] - 8));
    const h = Math.max(...wrapped.map((w) => w.length)) * (size + 3) + 8;
    let x = 40;
    wrapped.forEach((lines, i) => {
      page.drawRectangle({ x, y: y - h, width: cols[i], height: h, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.5 });
      lines.forEach((ln, k) => page.drawText(ln, { x: x + 4, y: y - 4 - size - k * (size + 3), size, font: f }));
      x += cols[i];
    });
    y -= h;
  };
  row(heads, bold, 8.5);
  for (const s of d.signers) row([s.role, s.name, s.runMasked, `${fmtDateTime(s.signedAt)}\n${s.authMethod}`], font, 8.5);
  y -= 16;

  const qrSize = 110;
  page.drawImage(qr, { x: 40, y: y - qrSize, width: qrSize, height: qrSize });
  const yQr = y;
  y -= 6;
  text('Verificación', { size: 10.5, f: bold, color: INK, x: 40 + qrSize + 14, width: W - qrSize - 14, gap: 6 });
  text(`Código: ${d.verification.code}`, { size: 11, f: bold, x: 40 + qrSize + 14, width: W - qrSize - 14 });
  text(d.verification.url, { size: 8.5, x: 40 + qrSize + 14, width: W - qrSize - 14 });
  text('Escanee el código QR o ingrese el código en la página de verificación para revisar los firmantes, las fechas, el estado del documento y comparar el hash de este archivo.',
    { size: 8.5, color: MUTED, x: 40 + qrSize + 14, width: W - qrSize - 14 });
  y = Math.min(y, yQr - qrSize) - 16;

  text('Alcance de la firma', { size: 10.5, f: bold, color: INK, gap: 6 });
  text(
    (d.simulatedIdentity
      ? 'En este ambiente de pruebas la identidad de los firmantes fue SIMULADA; el documento no tiene validez de firma. '
      : 'Cada firmante se autenticó con el método indicado en la tabla y aceptó expresamente el contenido de este documento, identificado por su hash SHA-256. ') +
    'Corresponde a firma electrónica simple según el artículo 2, letra f) de la Ley N° 19.799. No es firma electrónica avanzada.',
    { size: 8.5, color: MUTED },
  );

  page.drawLine({ start: { x: 40, y: 62 }, end: { x: 40 + W, y: 62 }, thickness: 0.5, color: rgb(0.6, 0.6, 0.6) });
  const foot = safe(bold, 'Servicio Local de Educación Pública Valparaíso | Gobierno de Chile');
  page.drawText(foot, { x: 40 + (W - bold.widthOfTextAtSize(foot, 8)) / 2, y: 50, size: 8, font: bold, color: MUTED });

  pdf.setTitle(`${d.documentTitle} (firmado)`);
  pdf.setProducer('SLEP Digital');
  return Buffer.from(await pdf.save());
}
