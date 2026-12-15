/**
 * Vista previa de los documentos de Presupuesto en cualquier momento: la solicitud de CDP (formulario del requirente) y el
 * certificado (CDP) a medio preparar. Ninguno es un documento oficial: llevan marca de agua «VISTA PREVIA» y no tienen código
 * de verificación. El certificado oficial es el que se emite y se firma (ver cdp.pdf.ts).
 * Los esquemas son tolerantes: lo que falta o viene mal queda en blanco o en cero, para poder ver el documento antes de completarlo.
 */
import * as path from 'node:path';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { longDate } from '../permits/permit.pdf';
import { clp } from './cdp.pdf';
const LOGO_DIR = path.join(__dirname, '..', '..', 'assets', 'logos');
export const PREVIEW_MARK = 'VISTA PREVIA - SIN VALIDEZ';

const str = (max: number) => z.string().max(max).catch('').transform((s) => s.trim());
const amount = z.number().finite().min(0).max(99_999_999_999_999).catch(0).transform((n) => Math.round(n));
/** Certificado a medio llenar, tal como lo envía el formulario de Presupuesto. */
export const cdpPreviewBody = z.object({
  activity: str(250), financing: str(120), budgetFolio: str(30), projectCode: str(30), subtitle: str(2), item: str(2), assignment: str(3),
  exerciseYear: z.number().int().min(2000).max(2100).catch(new Date().getFullYear()),
  totalBudget: amount, committed: amount, actAmount: amount, observations: str(1000),
  lines: z.array(z.object({ rbd: str(12), subsidy: str(60), name: str(200), amount })).max(80).catch([]),
  number: z.number().int().min(1).max(999999).optional().catch(undefined),
  signers: z.object({ PRESUPUESTO: z.string().uuid().optional().catch(undefined), SUBDIRECCION: z.string().uuid().optional().catch(undefined) }).catch({}),
});
export type CdpPreviewBody = z.infer<typeof cdpPreviewBody>;

const itemPreview = z.object({ cmCode: str(40), quantity: z.number().finite().min(0).max(1_000_000).catch(0), detail: str(300), unitPrice: amount });
/** Solicitud a medio llenar (antes de guardarla). */
export const requestPreviewBody = z.object({
  program: z.enum(['P01', 'P02']).catch('P01'), title: str(200), subsidy: str(40), justification: str(2000), uatpApproval: z.boolean().catch(false), inPac: z.boolean().catch(true), pacCode: str(60),
  projectId: str(60), imputationHint: str(60), taxExempt: z.boolean().catch(false), dispatchAddress: str(250), contact: str(200), items: z.array(itemPreview).max(40).catch([]),
});

export interface RequestPdfView {
  code: string | null; program: string; subsidy: string; title: string; statusLabel: string; requester: { name: string; unit: string | null }; formNumber: string | null;
  form: { justification: string; uatpApproval: boolean; inPac: boolean; pacCode: string; projectId: string; imputationHint: string; taxExempt: boolean; dispatchAddress: string; contact: string; items: { cmCode: string; quantity: number; detail: string; unitPrice: number }[] };
  totals: { net: number; tax: number; total: number; lines: number[] };
  route: { label: string; approverName: string; state: string }[];
  attachments: { kindLabel: string; filename: string }[];
  cdpNumber: number | null;
  createdAt: Date;
}
const STATE_LABEL: Record<string, string> = { VISADO: 'Visado', PENDIENTE: 'Pendiente de visar', ESPERA: 'En espera de la etapa anterior' };

export function renderRequestPreview(d: RequestPdfView): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 36, bottom: 40, left: 46, right: 46 }, bufferPages: true, compress: false, info: { Title: `Solicitud de CDP ${d.code ?? '(sin guardar)'} - vista previa`, Author: 'SLEP Digital', CreationDate: d.createdAt } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const L = 46;
    const W = doc.page.width - 92;
    const INK = '#1B2A4A';
    const mark = () => doc.save().rotate(-35, { origin: [300, 420] }).font('Helvetica-Bold').fontSize(46).fillColor('#D0D0D0').opacity(0.4).text(PREVIEW_MARK, 20, 400, { width: 560, align: 'center', lineBreak: false }).restore().opacity(1).fillColor('black');
    mark();
    doc.on('pageAdded', mark);
    doc.image(path.join(LOGO_DIR, 'slep-gobierno.png'), L, 26, { fit: [56, 46] });
    doc.image(path.join(LOGO_DIR, 'slep-valparaiso.png'), L + W - 160, 28, { fit: [160, 44], align: 'right' });
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text('Servicio Local de Educación Pública Valparaíso', L, 80, { width: W }).text('Subdirección de Planificación y Control de Gestión').text('Área de Presupuesto');
    doc.rect(L, doc.y + 4, W, 3).fill('#C8C8C8');
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(14).text('SOLICITUD DE CERTIFICADO DE DISPONIBILIDAD PRESUPUESTARIA', L, doc.y + 16, { width: W, align: 'center' });
    doc.fillColor('black');
    const row = (k: string, v: string, y: number, kw = 170) => {
      doc.font('Helvetica').fontSize(9);
      const h = Math.max(18, doc.heightOfString(v || ' ', { width: W - kw - 12 }) + 8);
      if (y + h > doc.page.height - 84) { doc.addPage(); y = 40; }
      doc.rect(L, y, kw, h).stroke('#888');
      doc.rect(L + kw, y, W - kw, h).stroke('#888');
      doc.font('Helvetica-Bold').fillColor('black').text(k, L + 5, y + 5, { width: kw - 10 });
      doc.font('Helvetica').text(v || '(sin completar)', L + kw + 5, y + 5, { width: W - kw - 12 });
      return y + h;
    };
    let y = doc.y + 10;
    y = row('Solicitud', d.code ?? '(aún sin guardar)', y);
    y = row('Estado', d.statusLabel, y);
    if (d.formNumber) y = row('N.º de formulario', d.formNumber, y);
    if (d.cdpNumber) y = row('CDP asociado', `N.º ${d.cdpNumber}`, y);
    y = row('Fecha', longDate(d.createdAt.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' })), y);
    y = row('Solicitante', `${d.requester.name}${d.requester.unit ? ` · ${d.requester.unit}` : ''}`, y);
    y = row('Programa', d.program === 'P01' ? 'Programa 01 (Gestión Institucional)' : 'Programa 02 (Servicio Educativo)', y);
    y = row('Subvención', d.subsidy, y);
    y = row('Compra o actividad', d.title, y);
    y = row('Plan Anual de Compras', d.form.inPac ? `Está en el PAC${d.form.pacCode ? `: ${d.form.pacCode}` : ''}` : 'Fuera del PAC (con justificación)', y);
    if (d.form.projectId) y = row('Proyecto', d.form.projectId, y);
    if (d.form.imputationHint) y = row('Imputación sugerida', d.form.imputationHint, y);
    y = row('Aprobación UATP', d.form.uatpApproval ? 'Sí' : 'No', y);
    if (d.form.justification) y = row('Justificación', d.form.justification, y);
    if (d.form.dispatchAddress) y = row('Dirección de despacho', d.form.dispatchAddress, y);
    if (d.form.contact) y = row('Contacto', d.form.contact, y);
    // Ítems
    y += 10;
    const cols = [70, W - 70 - 50 - 80 - 85, 50, 80, 85];
    const head = ['Código CM', 'Producto o servicio', 'Cant.', 'P. unitario', 'Total neto'];
    const drawRow = (vals: string[], yy: number, bold = false, fill?: string) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.6);
      const h = Math.max(16, doc.heightOfString(vals[1] || ' ', { width: cols[1] - 8 }) + 8);
      if (yy + h > doc.page.height - 84) { doc.addPage(); yy = 40; }
      let x = L;
      vals.forEach((v, i) => { if (fill) doc.rect(x, yy, cols[i], h).fillAndStroke(fill, '#888'); else doc.rect(x, yy, cols[i], h).stroke('#888'); doc.fillColor('black').text(v, x + 4, yy + 4, { width: cols[i] - 8, align: i >= 2 ? 'right' : 'left' }); x += cols[i]; });
      return yy + h;
    };
    y = drawRow(head, y, true, '#E8ECF3');
    if (!d.form.items.length) y = drawRow(['', '(aún no hay productos o servicios)', '', '', ''], y);
    d.form.items.forEach((it, i) => { y = drawRow([it.cmCode, it.detail, String(it.quantity).replace('.', ','), clp(it.unitPrice), clp(d.totals.lines[i] ?? 0)], y); });
    const tot = (k: string, v: number, yy: number) => { const w = cols[3] + cols[4]; if (yy + 16 > doc.page.height - 84) { doc.addPage(); yy = 40; } doc.font('Helvetica-Bold').fontSize(8.6).fillColor('black').text(k, L + W - w - 140, yy + 4, { width: 135, align: 'right' }); doc.rect(L + W - w, yy, w, 16).stroke('#888'); doc.text(`$ ${clp(v)}`, L + W - w + 4, yy + 4, { width: w - 8, align: 'right' }); return yy + 16; };
    y = tot('Neto', d.totals.net, y);
    y = tot(d.form.taxExempt ? 'Impuesto (exenta)' : 'IVA 19 %', d.totals.tax, y);
    y = tot('TOTAL', d.totals.total, y) + 12;
    // Visaciones
    if (d.route.length) {
      if (y + 40 > doc.page.height - 84) { doc.addPage(); y = 40; }
      doc.font('Helvetica-Bold').fontSize(10).fillColor(INK).text('Visaciones', L, y); y = doc.y + 4;
      for (const r of d.route) y = row(r.label, `${r.approverName} · ${STATE_LABEL[r.state] ?? r.state}`, y, 230);
      y += 8;
    }
    if (d.attachments.length) {
      if (y + 40 > doc.page.height - 84) { doc.addPage(); y = 40; }
      doc.font('Helvetica-Bold').fontSize(10).fillColor(INK).text('Antecedentes adjuntos', L, y); y = doc.y + 4;
      for (const a of d.attachments) y = row(a.kindLabel, a.filename, y, 230);
    }
    doc.fillColor('#555').font('Helvetica').fontSize(8).text('Vista previa generada por SLEP Digital. No es un documento oficial: el certificado de disponibilidad presupuestaria válido es el que emite y firma el Área de Presupuesto.', L, doc.page.height - 66, { width: W, align: 'center' });
    doc.end();
  });
}
