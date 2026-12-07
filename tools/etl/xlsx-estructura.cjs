/**
 * Estructura de un Excel: pestañas (visibles u ocultas), dimensiones y las primeras filas de cada una.
 * Lector propio y tolerante (jszip + XML): abre libros que exceljs rechaza, como los generados por Google Apps Script.
 *   node xlsx-estructura.cjs archivo.xlsx [filas=4] [ancho=40] [pestaña]
 * Requiere jszip (viene con exceljs; NODE_PATH=..\.tools\node_modules o el de la raíz del repo). No modifica nada.
 */
const fs = require('node:fs');
const JSZip = require('jszip');

const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const colIndex = (ref) => ref.replace(/\d+/g, '').split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const attr = (tag, name) => { const m = new RegExp(`${name}="([^"]*)"`).exec(tag); return m ? unxml(m[1]) : undefined; };
const textOf = (xml) => [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join('');

/** Devuelve [{ name, state, rows: string[][] }] con todas las celdas como texto (fechas quedan como número de serie). */
async function readSheets(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  /** Lee un XML y le quita el prefijo de espacio de nombres de las etiquetas (<x:row> -> <row>); algunos generadores lo usan. */
  const read = async (p) => (zip.file(p) ? (await zip.file(p).async('string')).replace(/<(\/?)[A-Za-z][\w.-]*:/g, '<$1') : '');
  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => textOf(m[1] ?? ''));
  const wb = await read('xl/workbook.xml');
  const rels = await read('xl/_rels/workbook.xml.rels');
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target')]));
  const out = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const t = target.get(attr(m[0], 'r:id') ?? attr(m[0], 'id'));
    if (!t) continue;
    const path = t.startsWith('/') ? t.slice(1) : `xl/${t}`;
    const xml = await read(path);
    const rows = [];
    for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const n = Number(attr(r[1], 'r')) || rows.length + 1;
      const cells = [];
      for (const c of (r[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(c[1], 'r');
        const type = attr(c[1], 't');
        const body = c[2] ?? '';
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let val = '';
        if (type === 's') val = shared[Number(v)] ?? '';
        else if (type === 'inlineStr') val = textOf(body);
        else if (v != null) val = unxml(v);
        cells[ref ? colIndex(ref) : cells.length] = val.replace(/\s+/g, ' ').trim();
      }
      rows[n - 1] = Array.from(cells, (x) => x ?? '');
    }
    out.push({ name: attr(m[0], 'name'), state: attr(m[0], 'state') ?? 'visible', rows: Array.from(rows, (x) => x ?? []) });
  }
  return out;
}
module.exports = { readSheets };

if (require.main === module) {
  const [file, rowsArg, widthArg, only] = process.argv.slice(2);
  if (!file) { console.error('Uso: node xlsx-estructura.cjs archivo.xlsx [filas] [ancho] [pestaña]'); process.exit(2); }
  const nRows = Number(rowsArg) || 4;
  const width = Number(widthArg) || 40;
  readSheets(fs.readFileSync(file)).then((sheets) => {
    for (const s of sheets) {
      if (only && s.name !== only) continue;
      const filled = s.rows.filter((r) => r.some((c) => c));
      console.log(`\n### ${s.name} [${s.state}] filas=${filled.length} columnas=${s.rows.reduce((n, r) => Math.max(n, r.length), 0)}`);
      filled.slice(0, nRows).forEach((r, i) => console.log(`  ${i + 1}: ${r.map((c) => (c ?? '').slice(0, width)).join(' | ')}`));
    }
  });
}
