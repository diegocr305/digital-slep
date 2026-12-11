/** Planilla de ejemplo descargable para una carga masiva. Los datos son ficticios: sirven para ver el formato, no para cargarlos. */
export interface CsvTemplate { filename: string; header: string[]; rows: string[][] }

const cell = (v: string, sep: string) => (v.includes(sep) || v.includes('"') || /[\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** CSV con «;» (Excel en configuración de Chile) y BOM UTF-8 para que se vean bien las tildes. */
export function csvText(t: CsvTemplate, sep = ';') {
  return `\uFEFF${[t.header, ...t.rows].map((r) => r.map((c) => cell(c, sep)).join(sep)).join('\r\n')}\r\n`;
}
export function downloadCsv(t: CsvTemplate) {
  const url = URL.createObjectURL(new Blob([csvText(t)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = t.filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
/** Descarga un texto como archivo (UTF-8 con BOM, para que Excel muestre bien las tildes). */
export function downloadTextFile(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
/** Lee un archivo de texto: UTF-8 o, si no lo es (Excel en español guarda en Windows-1252), Windows-1252. Quita el BOM. */
export async function readTextFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
  return text.replace(/^\uFEFF/, '');
}
