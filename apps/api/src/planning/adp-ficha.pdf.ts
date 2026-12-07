/**
 * Ficha de revisión de un convenio ADP de director de establecimiento para un año de gestión (reemplaza «Imprimir ficha» del aplicativo anterior).
 */
import * as path from 'node:path';
import PDFDocument from 'pdfkit';

const LOGO_DIR = path.join(__dirname, '..', '..', 'assets', 'logos');
const INK = '#1B2A4A';
const fmt = (d: Date | string) => new Date(d).toISOString().slice(0, 10).split('-').reverse().join('-');

interface Rec { type: string; data: unknown; author: string; at: Date; evidence: { filename: string } | null }
export interface FichaData {
  rbd: string; school: string; director: string; currentDirector: string | null; startDate: Date; endDate: Date; status: string; statusNote: string | null; year: number; managementYear: number;
  indicators: { position: number; area: string; objective: string; name: string; formula: string | null; goal: string | null; weight: number | null; verifiers: { number: number; medium: string; current: Rec | null }[] }[];
  accompaniment: Rec[]; commission: Rec | null; quality: { issues: string[] };
}

export function renderAdpFicha(d: FichaData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 40, bottom: 45, left: 50, right: 50 }, info: { Title: `Ficha ADP ${d.school} ${d.year}`, Author: 'SLEP Digital' } });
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
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text('FICHA DE REVISIÓN · CONVENIO DE DESEMPEÑO ADP', L, doc.y, { width: W, align: 'center' });
    doc.moveDown(0.2).fontSize(10.5).text(`${d.school} · RBD ${d.rbd}`, { width: W, align: 'center' });
    doc.moveDown(0.8).font('Helvetica').fontSize(9.5).fillColor('black');
    const field = (k: string, v: string) => { doc.font('Helvetica-Bold').text(`${k}: `, { continued: true }).font('Helvetica').text(v); };
    field('Director/a del convenio', d.director);
    if (d.currentDirector && d.currentDirector !== d.director) field('Director/a vigente', d.currentDirector);
    field('Vigencia', `${fmt(d.startDate)} al ${fmt(d.endDate)}`);
    field('Estado', d.status === 'CERRADO' ? `Cerrado${d.statusNote ? ` (${d.statusNote})` : ''}` : 'En seguimiento');
    field('Año de revisión', `${d.year} (año de gestión ${d.managementYear})`);
    if (d.quality.issues.length) { doc.moveDown(0.4).fillColor('#9a3412').text(`Observaciones de la base: ${d.quality.issues.join(' ')}`, { width: W }).fillColor('black'); }

    for (const i of d.indicators) {
      ensure(80);
      doc.moveDown(0.8).fillColor(INK).font('Helvetica-Bold').fontSize(10).text(`${i.position}. ${i.name}`, L, doc.y, { width: W });
      doc.fillColor('black').font('Helvetica').fontSize(8.5).text(`${i.area}${i.weight != null ? ` · ponderación ${Math.round(i.weight * 100)} %` : ''}`, { width: W });
      if (i.formula) doc.text(`Fórmula: ${i.formula}`, { width: W });
      doc.font('Helvetica-Bold').text(`Meta del año ${d.managementYear}: `, { continued: true }).font('Helvetica').text(i.goal || 'sin meta definida', { width: W });
      for (const v of i.verifiers) {
        ensure(20);
        const c = v.current;
        const st = !c ? 'Sin registro' : (c.data as { loaded?: boolean }).loaded ? 'Con carga informada' : 'Sin carga informada';
        doc.text(`   Medio ${v.number}: ${v.medium}`, { width: W, continued: false });
        doc.fillColor(c && (c.data as { loaded?: boolean }).loaded ? '#1b7f3b' : '#666666').text(`      ${st}${c ? ` · ${c.author} · ${fmt(c.at)}${c.evidence ? ` · ${c.evidence.filename}` : ''}` : ''}`, { width: W }).fillColor('black');
      }
    }

    ensure(60);
    doc.moveDown(1).fillColor(INK).font('Helvetica-Bold').fontSize(10).text('Bitácora de acompañamiento UATP', L, doc.y).fillColor('black').font('Helvetica').fontSize(8.5);
    if (!d.accompaniment.length) doc.text('Sin entradas de acompañamiento en el año.');
    for (const r of d.accompaniment) {
      ensure(24);
      const x = r.data as { date?: string; comment?: string; commitment?: string; dueDate?: string };
      doc.text(`${x.date ? fmt(x.date) : ''} · ${r.author}: ${x.comment ?? ''}${x.commitment ? ` Compromiso: ${x.commitment}${x.dueDate ? ` (plazo ${fmt(x.dueDate)})` : ''}.` : ''}`, { width: W });
    }
    ensure(50);
    doc.moveDown(1).fillColor(INK).font('Helvetica-Bold').fontSize(10).text('Evaluación de comisión', L, doc.y).fillColor('black').font('Helvetica').fontSize(8.5);
    if (!d.commission) doc.text('Sin evaluación registrada para el año.');
    else {
      const x = d.commission.data as { result?: string; observations?: string; resolution?: string };
      doc.text(`${x.result ?? ''} · ${d.commission.author} · ${fmt(d.commission.at)}${x.resolution ? ` · ${x.resolution}` : ''}`, { width: W });
      if (x.observations) doc.text(x.observations, { width: W });
    }
    doc.moveDown(1.5).fontSize(7.5).fillColor('#666666').text(`Ficha generada por SLEP Digital el ${fmt(new Date())}. Refleja los registros de la plataforma a esa fecha.`, L, doc.y, { width: W });
    doc.end();
  });
}
