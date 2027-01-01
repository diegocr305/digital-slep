import ExcelJS from 'exceljs';
import JSZip from 'jszip';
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
  try { await wb.xlsx.load(data as unknown as ExcelJS.Buffer); } catch { return readWorkbookZip(data); }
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

// ---- Lector de respaldo ----
// Algunos libros (por ejemplo los que genera Open XML SDK con prefijo «x:») no los abre exceljs aunque Excel sí. Este lector lee solo valores: hojas,
// textos compartidos, textos en línea y números. No ejecuta fórmulas ni macros.
const MAX_XML = 40 * 1024 * 1024;
const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const noNs = (x: string) => x.replace(/<(\/?)[A-Za-z0-9]+:/g, '<$1').replace(/\sxmlns(:\w+)?="[^"]*"/g, '');
const attr = (tag: string, name: string) => tag.match(new RegExp(`(?:^|\\s)(?:\\w+:)?${name}="([^"]*)"`))?.[1];
const colIndex = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const joinT = (x: string) => [...x.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join('');
async function entry(zip: JSZip, path: string): Promise<string | null> {
  const f = zip.file(path.replace(/^\//, ''));
  if (!f) return null;
  const s = await f.async('string');
  if (s.length > MAX_XML) throw new Error('El libro es demasiado grande.');
  return s;
}
async function readWorkbookZip(data: Buffer): Promise<SheetGrid[]> {
  const zip = await JSZip.loadAsync(data);
  const wbXml = await entry(zip, 'xl/workbook.xml');
  if (!wbXml) throw new Error('No es un libro de Excel válido.');
  const rels = noNs((await entry(zip, 'xl/_rels/workbook.xml.rels')) ?? '');
  const target = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) { const id = attr(m[0], 'Id'), t = attr(m[0], 'Target'); if (id && t) target.set(id, t); }
  const sst = noNs((await entry(zip, 'xl/sharedStrings.xml')) ?? '');
  const shared = [...sst.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => joinT(m[1]));
  const out: SheetGrid[] = [];
  for (const m of noNs(wbXml).matchAll(/<sheet\b[^>]*>/g)) {
    if (attr(m[0], 'state') && attr(m[0], 'state') !== 'visible') continue;
    const name = unxml(attr(m[0], 'name') ?? ''), t = target.get(attr(m[0], 'id') ?? '');
    if (!name || !t) continue;
    const xml = await entry(zip, t.startsWith('/') ? t : `xl/${t}`);
    if (!xml) continue;
    const rows: string[][] = [];
    let auto = 0;
    for (const rm of noNs(xml).matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const n = Number(attr(rm[1], 'r') ?? auto + 1); auto = n;
      if (n > MAX_ROWS) break;
      const cells: string[] = [];
      for (const cm of (rm[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(cm[1], 'r'); const col = ref ? colIndex(ref) : cells.length;
        if (col >= MAX_COLS) continue;
        const kind = attr(cm[1], 't'), body = cm[2] ?? '';
        const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        cells[col] = (kind === 'inlineStr' ? joinT(body) : kind === 's' ? shared[Number(v)] ?? '' : v != null ? unxml(v).trim() : '').trim();
      }
      rows[n - 1] = Array.from(cells, (c) => c ?? '');
    }
    out.push({ name, rows: Array.from(rows, (r) => r ?? []) });
  }
  return out;
}