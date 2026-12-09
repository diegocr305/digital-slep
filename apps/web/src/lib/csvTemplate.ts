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