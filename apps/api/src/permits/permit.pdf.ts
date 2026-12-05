/**
 * PDF de las solicitudes de permisos de Gestión de Personas. Conserva el diseño de los formularios en papel
 * (logos, fecha, título, texto de solicitud, datos y bloques de V°B°) con el orden de firma digital:
 * solicitante -> jefatura directa -> responsable del centro de responsabilidad -> Gestión de Personas.
 * Las firmas no se dibujan: cada bloque nombra a quien debe firmar y la constancia (última página, con QR y hash) las respalda.
 */
import { PERMIT_KIND_LABEL, PermitKind, fmtAmount } from '@slep/shared';
import * as path from 'node:path';
import PDFDocument from 'pdfkit';

const LOGO_DIR = path.join(__dirname, '..', '..', 'assets', 'logos');
export const PERMIT_TEMPLATE = { name: 'solicitud-permiso-gdp', version: '1.0.0' };

export interface PermitPdfData {
  requestId: string;
  version: number;
  createdAt: Date;
  kind: PermitKind;
  requester: { name: string; run: string; position?: string | null; unit?: string | null };
  /** AAAA-MM-DD */
  startDate: string;
  endDate: string;
  amount: number;
  dayPart: 'MANANA' | 'TARDE' | null;
  startTime?: string | null;
  endTime?: string | null;
  reason?: string | null;
  exceptionReason?: string | null;
  /** Saldo informado por GDP al momento de la solicitud; null si no estaba cargado. */
  balanceAtRequest: number | null;
  /** Firmantes designados, en orden de firma. */
  signers: { role: 'SOLICITANTE' | 'JEFATURA' | 'RESPONSABLE' | 'GDP'; name: string | null; title: string }[];
  watermark: string | null;
  verification?: { code: string; url: string; qrPng: Buffer };
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
/** "2026-07-31" -> "31 de julio de 2026" */
export function longDate(iso: string, withWeekday = false) {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${withWeekday ? `${wd} ` : ''}${d} de ${MONTHS[m - 1]} de ${y}`;
}
const dmy = (iso: string) => iso.split('-').reverse().join('-');
const title: Record<PermitKind, string> = {
  FERIADO_LEGAL: 'SOLICITUD DE FERIADO LEGAL',
  PERMISO_ADMINISTRATIVO: 'SOLICITUD DE PERMISO ADMINISTRATIVO',
  PERMISO_COMPENSATORIO: 'SOLICITUD DE PERMISO COMPENSATORIO',
};

export function renderPermit(d: PermitPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', margins: { top: 40, bottom: 20, left: 50, right: 50 }, bufferPages: true, compress: false,
      info: { Title: title[d.kind], Author: 'SLEP Digital', CreationDate: d.createdAt },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const L = 50;
    const W = doc.page.width - 100;
    const INK = '#1B2A4A';

    if (d.watermark) {
      doc.save().rotate(-35, { origin: [300, 420] }).font('Helvetica-Bold').fontSize(46).fillColor('#D0D0D0').opacity(0.45)
        .text(d.watermark, 20, 400, { width: 560, align: 'center' }).restore().opacity(1).fillColor('black');
    }
    doc.image(path.join(LOGO_DIR, 'slep-gobierno.png'), L, 28, { fit: [62, 50] });
    doc.image(path.join(LOGO_DIR, 'slep-valparaiso.png'), L + W - 170, 30, { fit: [170, 48], align: 'right' });
    doc.rect(L, 88, W, 5).fill('#C8C8C8');
    doc.fillColor('black');

    doc.font('Helvetica-Bold').fontSize(10).text(`VALPARAÍSO, ${longDate(d.createdAt.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }))}`, L, 106, { width: W, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(16).fillColor(INK).text(title[d.kind], L, 134, { width: W }).fillColor('black');

    const who = `${d.requester.name}, RUN ${d.requester.run}`;
    const intro = d.kind === 'FERIADO_LEGAL'
      ? `${who}, funcionario(a) del Servicio Local de Educación Pública Valparaíso, tiene a bien dirigirse a usted, a fin de solicitar Feriado Legal:`
      : `${who}, funcionario(a) del Servicio Local de Educación Pública Valparaíso, tiene a bien dirigirse a la jefatura responsable de su centro de responsabilidad, a fin de solicitar ${PERMIT_KIND_LABEL[d.kind]} por motivos que se detallan a continuación:`;
    doc.font('Helvetica').fontSize(10.5).text(intro, L, 168, { width: W, align: 'justify' });

    // Cuadro de datos
    const rows: [string, string][] = [];
    if (d.kind === 'FERIADO_LEGAL') {
      rows.push(['N° de días hábiles', fmtAmount(d.amount)], ['Desde', dmy(d.startDate)], ['Hasta', dmy(d.endDate)]);
    } else if (d.kind === 'PERMISO_ADMINISTRATIVO') {
      rows.push(['Motivo', d.reason ?? ''], ['N° de días', fmtAmount(d.amount) + (d.dayPart ? (d.dayPart === 'MANANA' ? ' (medio día, mañana)' : ' (medio día, tarde)') : '')], ['A contar de', longDate(d.startDate, true)]);
      if (d.amount > 1) rows.push(['Hasta', longDate(d.endDate, true)]);
    } else {
      rows.push(['Motivo', d.reason ?? ''], ['N° de horas a compensar', fmtAmount(d.amount) + ' horas'], ['A contar de', longDate(d.startDate, true)]);
      if (d.startTime && d.endTime) rows.push(['Horario', `${d.startTime} a ${d.endTime}`]);
    }
    if (d.exceptionReason) rows.push(['Solicitud excepcional', d.exceptionReason]);
    let y = doc.y + 14;
    for (const [k, v] of rows) {
      doc.font('Helvetica').fontSize(10);
      const h = Math.max(24, doc.heightOfString(v, { width: W - 190 }) + 12);
      doc.rect(L, y, 170, h).stroke('#888');
      doc.rect(L + 170, y, W - 170, h).stroke('#888');
      doc.font('Helvetica-Bold').fillColor('black').text(k, L + 6, y + 6, { width: 160 });
      doc.font('Helvetica').text(v, L + 176, y + 6, { width: W - 182 });
      y += h;
    }

    // Bloques de aprobación (orden de firma digital)
    y += 14;
    const blockH = 58;
    const label = (role: string) => ({
      SOLICITANTE: 'Firma del Solicitante',
      JEFATURA: 'V° B° Jefatura Directa',
      RESPONSABLE: 'V° B° Responsable del Centro de Responsabilidad',
      GDP: 'Verificación de disponibilidad. Jefatura de Gestión de Personas y/o Encargado(a) de Procesos Administrativos',
    }[role] ?? role);
    d.signers.forEach((s, i) => {
      doc.rect(L, y, 250, blockH).stroke('#888');
      doc.rect(L + 250, y, W - 250, blockH).stroke('#888');
      doc.font('Helvetica-Bold').fontSize(9).fillColor('black').text(`${i + 1}. ${label(s.role)}`, L + 6, y + 6, { width: 238 });
      doc.font('Helvetica').fontSize(9).fillColor('#333');
      const lines = [s.name ? `${s.name}` : s.title, 'Firma electrónica simple: ver constancia de firma (última página)'];
      if (s.role === 'GDP') {
        const unit = d.kind === 'PERMISO_COMPENSATORIO' ? 'horas' : 'días';
        lines.splice(1, 0, `Saldo informado al solicitar: ${d.balanceAtRequest == null ? 'no informado por Gestión de Personas' : `${fmtAmount(d.balanceAtRequest)} ${unit}`}`);
      }
      doc.text(lines.join('\n'), L + 256, y + 6, { width: W - 262 });
      doc.fillColor('black');
      y += blockH;
    });

    if (d.kind === 'PERMISO_ADMINISTRATIVO') {
      doc.font('Helvetica-Bold').fontSize(9).text('Nota: ', L, y + 10, { continued: true }).font('Helvetica').text('El Permiso Administrativo debe ser solicitado con 48 horas de anticipación.');
    } else if (d.kind === 'FERIADO_LEGAL') {
      doc.font('Helvetica').fontSize(7.2).fillColor('#333').text(
        'ARTÍCULO 103. El feriado corresponderá a cada año calendario y será de quince días hábiles para los funcionarios con menos de quince años de servicios, de veinte días hábiles para los ' +
        'funcionarios con quince o más años de servicios y menos de veinte, y de veinticinco días hábiles para los funcionarios con veinte o más años de servicio. Para estos efectos, no se ' +
        'considerarán como días hábiles los días sábado y se computarán los años trabajados como dependiente, en cualquier calidad jurídica, sea en el sector público o privado. ' +
        'De acuerdo con la normativa, los funcionarios podrán solicitar hacer uso del feriado en forma fraccionada, pero una de las fracciones no podrá ser inferior a diez días (Art. 104 Ley N° 18.834 Estatuto Administrativo).',
        L, y + 8, { width: W, align: 'justify' },
      ).fillColor('black');
    }

    // Registro del sistema
    const zy = Math.max(doc.y + 10, y + 40);
    const zh = 70;
    const textW = d.verification ? W - 84 : W - 12;
    doc.rect(L, zy, W, zh).dash(3, { space: 2 }).stroke('#888').undash();
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#555').text('REGISTRO DEL SISTEMA (no forma parte del formulario institucional)', L + 6, zy + 5, { width: textW });
    const verifyLine = d.verification
      ? `Verifique la autenticidad y el estado de firma escaneando el código QR o en ${d.verification.url}\nCódigo de verificación: ${d.verification.code}`
      : 'Documento preliminar: no tiene código de verificación ni validez de firma.';
    doc.font('Helvetica').text(
      `Identificador de solicitud: ${d.requestId}   Versión: ${d.version}\nGenerado: ${d.createdAt.toISOString()}   Plantilla: ${PERMIT_TEMPLATE.name} v${PERMIT_TEMPLATE.version}\n${verifyLine}`,
      L + 6, zy + 18, { width: textW },
    ).fillColor('black');
    if (d.verification) doc.image(d.verification.qrPng, L + W - 66, zy + 4, { width: 62, height: 62 });

    const fy = doc.page.height - 62;
    doc.moveTo(L, fy).lineTo(L + W, fy).lineWidth(0.5).stroke('#999');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#444').text('Servicio Local de Educación Pública Valparaíso | Gobierno de Chile', L, fy + 5, { width: W, align: 'center', lineBreak: false });
    doc.font('Helvetica').text('Blanco 937, segundo piso, Valparaíso · Gestión de Personas', L, fy + 17, { width: W, align: 'center', lineBreak: false }).fillColor('black');
    doc.end();
  });
}
