import { MOVEMENT_TYPES, MOVEMENT_TYPE_LABEL, MovementType } from '@slep/shared';
import * as path from 'node:path';
import PDFDocument from 'pdfkit';

const LOGO_DIR = path.join(__dirname, '..', '..', 'assets', 'logos');
const LOGO_GOB = path.join(LOGO_DIR, 'slep-gobierno.png');
const LOGO_SLEP = path.join(LOGO_DIR, 'slep-valparaiso.png');

export const ACTA_TEMPLATE = { name: 'formulario-entrega-recepcion-equipamiento-tecnologico', version: '1.2.0' };

export const CONSTANCIA =
  'El/la funcionario/a declara recibir o devolver los bienes individualizados en este formulario, en el estado y con los accesorios consignados. ' +
  'En caso de recepción, se compromete a utilizarlos para fines institucionales, velar por su adecuado cuidado y resguardo, informar oportunamente ' +
  'cualquier pérdida, daño o falla';

export interface ActaData {
  actaId: string;
  version: number;
  createdAt: Date;
  type: MovementType;
  recipient: { name: string; run: string; position?: string | null; unit?: string | null; email?: string | null };
  operatorName: string;
  items: { position: number; description: string; brandModel: string; serialOrInventory: string; condition: string; conditionDetail?: string | null }[];
  observations?: string | null;
  expectedReturnDate?: Date | null;
  /** Marca de agua; null = sin marca. */
  watermark: string | null;
  /** Verificación pública (actas finales): código, URL y QR en PNG. */
  verification?: { code: string; url: string; qrPng: Buffer };
}

/** Genera el PDF del formulario único (REX 5339/2026). Contenido y campos fieles al formulario institucional. */
export function renderActa(d: ActaData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', margins: { top: 40, bottom: 20, left: 40, right: 40 }, bufferPages: true, compress: false,
      info: { Title: 'Formulario Único Entrega - Recepción Equipamiento Tecnológico', Author: 'SLEP Digital', CreationDate: d.createdAt },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const W = doc.page.width - 80;
    const h2 = (t: string) => {
      doc.moveDown(0.8).font('Helvetica-Bold').fontSize(10).fillColor('#1B2A4A').text(t).fillColor('black').moveDown(0.3);
    };
    const kv = (k: string, v?: string | null) => {
      doc.font('Helvetica-Bold').fontSize(10).text(`${k}: `, { continued: true }).font('Helvetica').text(v || '—');
    };

    if (d.watermark) {
      doc.save().rotate(-35, { origin: [300, 420] }).font('Helvetica-Bold').fontSize(46).fillColor('#D0D0D0').opacity(0.45)
        .text(d.watermark, 20, 400, { width: 560, align: 'center' }).restore().opacity(1).fillColor('black');
      doc.x = 40;
      doc.y = 40;
    }

    // Encabezado institucional: logos oficiales
    doc.image(LOGO_GOB, 40, 28, { fit: [62, 50] });
    doc.image(LOGO_SLEP, 40 + W - 170, 30, { fit: [170, 48], align: 'right' });
    doc.moveTo(40, 86).lineTo(40 + W, 86).lineWidth(0.6).stroke('#1B2A4A');
    doc.x = 40;
    doc.y = 92;
    const fecha = d.createdAt.toLocaleDateString('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric' }).split('-').join('/');
    doc.font('Helvetica').fontSize(8.5).fillColor('#555').text('Área de Tecnología e Informática · SLEP Valparaíso', 40, 92, { width: W / 2 });
    doc.text('Fecha: ' + fecha + '     Folio: —', 40 + W / 2, 92, { width: W / 2, align: 'right' });
    doc.moveDown(0.6).font('Helvetica-Bold').fontSize(13).fillColor('#1B2A4A').text('FORMULARIO ÚNICO ENTREGA - RECEPCIÓN', 40, 108, { width: W, align: 'center' }).text('EQUIPAMIENTO TECNOLÓGICO', { width: W, align: 'center' }).fillColor('black');
    h2('IDENTIFICACIÓN DEL FUNCIONARIO');
    kv('Nombre', d.recipient.name);
    kv('RUT', d.recipient.run);
    kv('Cargo / Función', d.recipient.position);
    kv('Subdirección Área', d.recipient.unit);
    kv('Correo Institucional', d.recipient.email);

    h2('TIPO DE MOVIMIENTO');
    doc.font('Helvetica').fontSize(10).text(
      MOVEMENT_TYPES.map((t) => `${t === d.type ? '[X]' : '[  ]'} ${MOVEMENT_TYPE_LABEL[t]}`).join('     '),
    );
    if (d.expectedReturnDate) kv('Fecha esperada de devolución', d.expectedReturnDate.toISOString().slice(0, 10));

    h2('DETALLE DEL EQUIPAMIENTO Y ACCESORIOS');
    const cols = [30, 150, 120, 130, W - 430];
    const heads = ['N°', 'Equipo / Accesorio', 'Marca / Modelo', 'N° Serie / Inventario', 'Estado'];
    const row = (cells: string[], bold = false) => {
      const y = doc.y;
      let x = 40;
      let maxH = 14;
      cells.forEach((c, i) => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
        maxH = Math.max(maxH, doc.heightOfString(c, { width: cols[i] - 6 }) + 6);
      });
      if (y + maxH > doc.page.height - 120) { doc.addPage(); return row(cells, bold); }
      cells.forEach((c, i) => {
        doc.rect(x, y, cols[i], maxH).stroke('#999');
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).text(c, x + 3, y + 3, { width: cols[i] - 6 });
        x += cols[i];
      });
      doc.x = 40; doc.y = y + maxH;
    };
    row(heads, true);
    const items = [...d.items];
    while (items.length < 5) items.push({ position: items.length + 1, description: '', brandModel: '', serialOrInventory: '', condition: '' });
    items.forEach((i) =>
      row([String(i.position), i.description, i.brandModel, i.serialOrInventory, i.condition + (i.conditionDetail ? ` — ${i.conditionDetail}` : '')]),
    );
    doc.moveDown(0.4).font('Helvetica').fontSize(8).text('Estado: N = Nuevo | U = Usado | R = Reacondicionado | D = Defectuoso. Detallar defecto.');

    h2('OBSERVACIONES Y CONDICIONES DE ENTREGA');
    const oy = doc.y; doc.font('Helvetica').fontSize(10).text(d.observations || '', { height: 60 }); doc.y = Math.max(doc.y, oy + 60);

    h2('CONSTANCIA DE RECEPCIÓN Y RESPONSABILIDAD');
    doc.font('Helvetica').fontSize(9.5).text(CONSTANCIA, { align: 'justify' });
    doc.moveDown(0.5).font('Helvetica-Bold').fontSize(8.5).text('Observación: ', { continued: true }).font('Helvetica')
      .text('NO OLVIDE RESGUARDAR SU EQUIPO CON CANDADO, EL CUAL PUEDE SOLICITAR EN EL ÁREA DE TECNOLOGÍA SI NO LO POSEE.');
    doc.font('Helvetica-Bold').text('Atención: ', { continued: true }).font('Helvetica')
      .text('Es obligatorio firmar el presente documento, no obstante, cualquier observación deberá ser indicada.');

    h2('FIRMAS Y REGISTRO');
    if (doc.y > doc.page.height - 200) doc.addPage();
    const sy = doc.y + 34;
    doc.moveTo(50, sy).lineTo(250, sy).stroke();
    doc.moveTo(320, sy).lineTo(520, sy).stroke();
    doc.font('Helvetica').fontSize(9).text(`Nombre y Firma Funcionario\n${d.recipient.name}`, 60, sy + 4, { width: 190 });
    doc.text(`Nombre - Firma Tecnología e Informática\n${d.operatorName}`, 320, sy + 4, { width: 200 });

    // Zona adicional claramente delimitada (no forma parte del formulario institucional).
    doc.x = 40; doc.y = sy + 48;
    const zy = doc.y;
    const zh = d.verification ? 70 : 62;
    const textW = d.verification ? W - 84 : W - 12;
    doc.rect(40, zy, W, zh).dash(3, { space: 2 }).stroke('#888').undash();
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#555').text('REGISTRO DEL SISTEMA (no forma parte del formulario institucional)', 46, zy + 5, { width: textW });
    const verifyLine = d.verification
      ? `Verifique la autenticidad y el estado de firma escaneando el código QR o en ${d.verification.url}\nCódigo de verificación: ${d.verification.code}`
      : 'Documento preliminar: no tiene código de verificación ni validez de firma.';
    doc.font('Helvetica').text(
      `Identificador de acta: ${d.actaId}   Versión: ${d.version}\nGenerado: ${d.createdAt.toISOString()}   Plantilla: ${ACTA_TEMPLATE.name} v${ACTA_TEMPLATE.version}\n${verifyLine}`,
      46, zy + 18, { width: textW },
    ).fillColor('black');
    if (d.verification) doc.image(d.verification.qrPng, 40 + W - 66, zy + 4, { width: 62, height: 62 });

    // Pie institucional (formato vigente de TI)
    const fy = doc.page.height - 62;
    doc.moveTo(40, fy).lineTo(40 + W, fy).lineWidth(0.5).stroke('#999');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#444').text('Servicio Local de Educación Pública Valparaíso | Gobierno de Chile', 40, fy + 5, { width: W, align: 'center', lineBreak: false });
    doc.font('Helvetica').text('Blanco 937, segundo piso, Valparaíso · Departamento de TI', 40, fy + 17, { width: W, align: 'center', lineBreak: false }).fillColor('black');

    doc.end();
  });
}
