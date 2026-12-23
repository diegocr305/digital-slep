import ExcelJS from 'exceljs';
export interface MonthlyReport {
  month: string; queueName: string; generatedAt: Date;
  summary: { created: number; resolvedInMonth: number; openNow: number; overdueNow: number; merged: number; autoClosed: number; firstResponsePct: number | null; firstResponseAvgMin: number | null; resolutionPct: number | null; ratingAvg: number | null; ratingCount: number };
  byCategory: { name: string; created: number; resolved: number; withinPct: number | null }[];
  byAgent: { name: string; assigned: number; resolved: number; withinPct: number | null }[];
  bySchool: { rbd: string; name: string; count: number }[];
  detail: { code: string; createdAt: Date; queue: string; category: string; priority: string; status: string; requester: string; school: string; assignee: string; firstResponseAt: Date | null; resolvedAt: Date | null; dueAt: Date; firstResponseOk: string; resolutionOk: string; rating: number | null }[];
}
const HEAD = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B2559' } } } as const;
const pct = (n: number | null) => (n === null ? 'sin datos' : `${n} %`);
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;
function table(ws: ExcelJS.Worksheet, headers: string[], rows: (string | number | Date | null)[][], widths: number[]) {
  const h = ws.addRow(headers);
  h.eachCell((c) => { c.font = HEAD.font; c.fill = HEAD.fill; c.alignment = { vertical: 'middle', wrapText: true }; });
  for (const r of rows) ws.addRow(r);
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}
/** Libro mensual de la mesa de ayuda: resumen, por tipo, por agente, por establecimiento y detalle de cada solicitud. */
export async function buildMonthlyWorkbook(r: MonthlyReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SLEP Digital';
  wb.created = r.generatedAt;
  const s = wb.addWorksheet('Resumen');
  s.addRow([`Mesa de ayuda · ${monthLabel(r.month)}`]).font = { bold: true, size: 14 };
  s.addRow([`Cola: ${r.queueName}. Generado el ${r.generatedAt.toLocaleString('es-CL', { timeZone: 'America/Santiago' })}. Solo solicitudes creadas en el mes, sin importadas de Freshdesk; las duplicadas fusionadas no cuentan.`]);
  s.addRow([]);
  const k = r.summary;
  const rows: [string, string | number][] = [
    ['Solicitudes creadas', k.created], ['Resueltas o cerradas en el mes', k.resolvedInMonth], ['Abiertas hoy (de las creadas en el mes)', k.openNow], ['Vencidas hoy', k.overdueNow],
    ['Cerradas automáticamente', k.autoClosed], ['Duplicadas fusionadas (no cuentan arriba)', k.merged],
    ['Primera respuesta a tiempo', pct(k.firstResponsePct)], ['Tiempo promedio de primera respuesta (minutos hábiles)', k.firstResponseAvgMin ?? 'sin datos'],
    ['Solución a tiempo', pct(k.resolutionPct)], ['Calificación promedio', k.ratingAvg === null ? 'sin calificaciones' : `${k.ratingAvg} de 5 (${k.ratingCount})`],
  ];
  for (const [a, b] of rows) { const row = s.addRow([a, b]); row.getCell(1).font = { bold: true }; }
  s.getColumn(1).width = 58; s.getColumn(2).width = 28;
  table(wb.addWorksheet('Por tipo'), ['Tipo de solicitud', 'Creadas', 'Resueltas', 'Solución a tiempo'], r.byCategory.map((x) => [x.name, x.created, x.resolved, pct(x.withinPct)]), [44, 12, 12, 20]);
  table(wb.addWorksheet('Por agente'), ['Agente', 'Asignadas', 'Resueltas', 'Solución a tiempo'], r.byAgent.map((x) => [x.name, x.assigned, x.resolved, pct(x.withinPct)]), [40, 12, 12, 20]);
  table(wb.addWorksheet('Por establecimiento'), ['RBD', 'Establecimiento', 'Solicitudes'], r.bySchool.map((x) => [x.rbd, x.name, x.count]), [12, 50, 14]);
  const d = wb.addWorksheet('Detalle');
  table(d, ['Código', 'Creada', 'Cola', 'Tipo', 'Prioridad', 'Estado', 'Solicita', 'Establecimiento', 'Atiende', 'Primera respuesta', 'Resuelta o cerrada', 'Plazo de solución', '1ª respuesta a tiempo', 'Solución a tiempo', 'Calificación'],
    r.detail.map((x) => [x.code, x.createdAt, x.queue, x.category, x.priority, x.status, x.requester, x.school, x.assignee, x.firstResponseAt, x.resolvedAt, x.dueAt, x.firstResponseOk, x.resolutionOk, x.rating]),
    [16, 18, 18, 30, 11, 13, 28, 34, 28, 18, 18, 18, 16, 16, 12]);
  for (const col of [2, 10, 11, 12]) d.getColumn(col).numFmt = 'dd-mm-yyyy hh:mm';
  d.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 15 } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}