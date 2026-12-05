import ExcelJS from 'exceljs';
import type { SheetGrid } from './inventario-etl';

const MAX_ROWS = 5000;
const MAX_COLS = 60;

function text(v: ExcelJS.CellValue): string {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as unknown as { text?: string; result?: unknown; richText?: { text: string }[]; hyperlink?: string };
    if (o.richText) return o.richText.map((r) => r.text).join('');
    if (o.result != null) return text(o.result as ExcelJS.CellValue);
    return o.text ?? '';
  }
  return String(v).trim();
}

/** Lee las pestañas visibles de un .xlsx como filas de texto (sin fórmulas ejecutables, sin macros). Limita filas y columnas. */
export async function readWorkbook(data: Buffer): Promise<SheetGrid[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as unknown as ExcelJS.Buffer);
  const out: SheetGrid[] = [];
  for (const ws of wb.worksheets) {
    if (ws.state !== 'visible') continue;
    const rows: string[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      if (n > MAX_ROWS) return;
      const cells = row.values as ExcelJS.CellValue[];
      rows[n - 1] = Array.from({ length: Math.min(cells.length - 1, MAX_COLS) }, (_, i) => text(cells[i + 1]));
    });
    out.push({ name: ws.name, rows: Array.from(rows, (r) => r ?? []) });
  }
  return out;
}
