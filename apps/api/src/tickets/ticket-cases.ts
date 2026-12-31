/**
 * Consulta de casos de la mesa de ayuda para informes: tickets que calzan con unas palabras (por ejemplo «internet», «cámara», «office»),
 * su cumplimiento de plazos (primera respuesta y resolución) y el contraste con el total de la mesa en el mismo período.
 * Funciones puras: no tocan la base de datos.
 */
import ExcelJS from 'exceljs';
import { Calendar, businessMinutesBetween, humanMinutes } from './business-time';

export type CaseTicket = {
  id: string; code: string; externalId: string | null; source: string; title: string; status: string; priority: string; createdAt: Date; resolvedAt: Date | null; closedAt: Date | null;
  firstResponseAt: Date | null; firstResponseDueAt: Date | null; slaDueAt: Date; queueId: string; category: { name: string }; queue: { name: string }; assignee: { fullName: string } | null;
};
export type CaseRow = {
  id: string; code: string; externalId: string | null; source: string; title: string; category: string; queue: string; assignee: string | null; status: string; priority: string;
  createdAt: string; firstResponseAt: string | null; resolvedAt: string | null; slaDueAt: string;
  /** Minutos hábiles (horario de la cola y feriados) hasta la primera respuesta y hasta resolver. */
  frMin: number | null; resMin: number | null; frWithin: boolean | null; resWithin: boolean | null;
};
export type SlaStats = {
  n: number; resMeasured: number; resWithin: number; resPct: number | null; frMeasured: number; frWithin: number; frPct: number | null;
  avgResMin: number | null; medResMin: number | null; avgFrMin: number | null; medFrMin: number | null;
};

export function caseRow(t: CaseTicket, cal: Calendar): CaseRow {
  const done = t.status === 'CANCELADO' ? null : t.resolvedAt ?? t.closedAt;
  const frMeasured = !!t.firstResponseAt && !!t.firstResponseDueAt;
  return {
    id: t.id, code: t.code, externalId: t.externalId, source: t.source, title: t.title, category: t.category.name, queue: t.queue.name, assignee: t.assignee?.fullName ?? null, status: t.status, priority: t.priority,
    createdAt: t.createdAt.toISOString(), firstResponseAt: t.firstResponseAt?.toISOString() ?? null, resolvedAt: done?.toISOString() ?? null, slaDueAt: t.slaDueAt.toISOString(),
    frMin: t.firstResponseAt ? Math.round(businessMinutesBetween(t.createdAt, t.firstResponseAt, cal)) : null, resMin: done ? Math.round(businessMinutesBetween(t.createdAt, done, cal)) : null,
    frWithin: frMeasured ? t.firstResponseAt!.getTime() <= t.firstResponseDueAt!.getTime() : null, resWithin: done ? done.getTime() <= t.slaDueAt.getTime() : null,
  };
}

const avg = (v: number[]) => (v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null);
const median = (v: number[]) => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
export function slaStats(rows: Pick<CaseRow, 'frMin' | 'resMin' | 'frWithin' | 'resWithin'>[]): SlaStats {
  const res = rows.filter((r) => r.resWithin !== null);
  const fr = rows.filter((r) => r.frWithin !== null);
  const resMin = rows.map((r) => r.resMin).filter((x): x is number => x !== null);
  const frMin = rows.map((r) => r.frMin).filter((x): x is number => x !== null);
  const resWithin = res.filter((r) => r.resWithin).length;
  const frWithin = fr.filter((r) => r.frWithin).length;
  return { n: rows.length, resMeasured: res.length, resWithin, resPct: pct(resWithin, res.length), frMeasured: fr.length, frWithin, frPct: pct(frWithin, fr.length), avgResMin: avg(resMin), medResMin: median(resMin), avgFrMin: avg(frMin), medFrMin: median(frMin) };
}

const STATUS: Record<string, string> = { NUEVO: 'Nuevo', EN_CURSO: 'En curso', EN_ESPERA: 'En espera', RESUELTO: 'Resuelto', CERRADO: 'Cerrado', CANCELADO: 'Cancelado' };
const PRIORITY: Record<string, string> = { BAJA: 'Baja', MEDIA: 'Media', ALTA: 'Alta', URGENTE: 'Urgente' };
const SOURCE: Record<string, string> = { PLATAFORMA: 'Plataforma', JIRA: 'Jira', FRESHDESK: 'Freshdesk' };
const yn = (v: boolean | null) => (v === null ? 'Sin dato' : v ? 'Sí' : 'No');
const hours = (min: number | null) => (min === null ? null : Math.round((min / 60) * 10) / 10);
const date = (iso: string | null) => (iso ? new Date(iso) : null);

/** Libro de Excel con los casos elegidos y el contraste de plazos con el total de la mesa. No lleva nombres de las personas que solicitaron. */
export async function casesWorkbook(o: { rows: CaseRow[]; global: SlaStats; filter: { words: string[]; excluded: string[]; from?: string; to?: string; queue?: string; status: string }; generatedAt: Date }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sel = slaStats(o.rows);
  const sum = wb.addWorksheet('Resumen de plazos');
  sum.getColumn(1).width = 46; sum.getColumn(2).width = 22; sum.getColumn(3).width = 22;
  sum.addRow(['Casos seleccionados frente al total de la mesa de ayuda']).font = { bold: true, size: 13 };
  sum.addRow([]);
  sum.addRow(['Indicador', 'Casos seleccionados', 'Total de la mesa']).font = { bold: true };
  const p = (v: number | null) => (v === null ? 'sin datos' : `${v} %`);
  const h = (v: number | null) => (v === null ? 'sin datos' : humanMinutes(v));
  const rowsOut: [string, string | number, string | number][] = [
    ['Tickets', sel.n, o.global.n],
    ['Cumplen el plazo de resolución', `${sel.resWithin} de ${sel.resMeasured} (${p(sel.resPct)})`, `${o.global.resWithin} de ${o.global.resMeasured} (${p(o.global.resPct)})`],
    ['Cumplen el plazo de primera respuesta', `${sel.frWithin} de ${sel.frMeasured} (${p(sel.frPct)})`, `${o.global.frWithin} de ${o.global.frMeasured} (${p(o.global.frPct)})`],
    ['Tiempo promedio hasta resolver (horas hábiles)', h(sel.avgResMin), h(o.global.avgResMin)],
    ['Tiempo mediano hasta resolver (horas hábiles)', h(sel.medResMin), h(o.global.medResMin)],
    ['Tiempo promedio hasta la primera respuesta (horas hábiles)', h(sel.avgFrMin), h(o.global.avgFrMin)],
    ['Tiempo mediano hasta la primera respuesta (horas hábiles)', h(sel.medFrMin), h(o.global.medFrMin)],
  ];
  for (const r of rowsOut) sum.addRow(r);
  sum.addRow([]);
  sum.addRow(['Cómo se mide']).font = { bold: true };
  for (const t of [
    'Los plazos son los de la mesa de ayuda: horario de atención de la cola, feriados y política por prioridad y tipo de solicitud. Corren solo en horario hábil.',
    'Cumple la resolución si se resolvió o cerró hasta el plazo; cumple la primera respuesta si el equipo respondió hasta su plazo.',
    'Los tickets abiertos o cancelados no se miden. El total de la mesa incluye todos los tickets del mismo período y cola, sin filtrar por palabras.',
    `Filtro: ${o.filter.words.length ? `palabras «${o.filter.words.join('», «')}»` : 'sin palabras'}${o.filter.excluded.length ? `, sin «${o.filter.excluded.join('», «')}»` : ''}${o.filter.from ? `, desde ${o.filter.from}` : ''}${o.filter.to ? `, hasta ${o.filter.to}` : ''}${o.filter.queue ? `, cola ${o.filter.queue}` : ''}, estado: ${o.filter.status}. Generado el ${o.generatedAt.toLocaleDateString('es-CL', { timeZone: 'America/Santiago' })}.`,
  ]) { const r = sum.addRow([t]); sum.mergeCells(r.number, 1, r.number, 3); r.getCell(1).alignment = { wrapText: true, vertical: 'top' }; r.height = 32; }
  const ws = wb.addWorksheet('Casos', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow(['N.º de ticket', 'Clave externa (Jira)', 'Origen', 'Asunto', 'Tipo de solicitud', 'Prioridad', 'Estado', 'Atiende', 'Creado', 'Primera respuesta', 'Resuelto o cerrado', 'Plazo de resolución', 'Horas hábiles hasta responder', 'Horas hábiles hasta resolver', 'Cumple primera respuesta', 'Cumple resolución']).font = { bold: true };
  for (const r of o.rows) ws.addRow([r.code, r.externalId ?? '', SOURCE[r.source] ?? r.source, r.title, r.category, PRIORITY[r.priority] ?? r.priority, STATUS[r.status] ?? r.status, r.assignee ?? 'Sin asignar', date(r.createdAt), date(r.firstResponseAt), date(r.resolvedAt), date(r.slaDueAt), hours(r.frMin), hours(r.resMin), yn(r.frWithin), yn(r.resWithin)]);
  [16, 18, 12, 60, 28, 11, 12, 26, 18, 18, 18, 18, 14, 14, 14, 14].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  for (const c of [9, 10, 11, 12]) ws.getColumn(c).numFmt = 'dd-mm-yyyy hh:mm';
  return Buffer.from(await wb.xlsx.writeBuffer());
}
