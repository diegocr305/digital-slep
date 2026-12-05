// Perfil de un CSV sin imprimir datos personales: columnas, tipo aparente, vacíos y valores distintos.
// Los valores solo se muestran si son pocos y la columna no parece contener nombres, RUN ni correos.
//   node csv-profile.cjs <archivo.csv> [dups <indiceColumna>]
const fs = require('fs');
const file = process.argv[2];
const buf = fs.readFileSync(file);
let text; try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
text = text.replace(/^\uFEFF/, '');
const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
function parse(t) { const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += c; }
  if (cell || row.length) { row.push(cell); rows.push(row); } return rows.filter((r) => r.some((c) => c.trim())); }
const rows = parse(text); const head = rows[0]; const data = rows.slice(1);
console.log(`archivo=${require('path').basename(file)} separador="${sep}" filas=${data.length} columnas=${head.length}`);
head.forEach((h, i) => {
  const vals = data.map((r) => (r[i] ?? '').trim());
  const nonEmpty = vals.filter(Boolean); const distinct = new Set(nonEmpty);
  const looksRun = nonEmpty.length && nonEmpty.every((v) => /^\d{1,2}\.?\d{3}\.?\d{3}-?[\dkK]$/.test(v));
  const looksUuid = nonEmpty.length && nonEmpty.every((v) => /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(v));
  const looksEmail = nonEmpty.length && nonEmpty.every((v) => /@/.test(v));
  const looksDate = nonEmpty.length && nonEmpty.every((v) => /^\d{4}-\d{2}-\d{2}/.test(v));
  const kind = looksRun ? 'RUN' : looksUuid ? 'uuid' : looksEmail ? 'correo' : looksDate ? 'fecha' : nonEmpty.every((v) => /^(true|false)$/i.test(v)) && nonEmpty.length ? 'booleano' : nonEmpty.every((v) => /^-?\d+(\.\d+)?$/.test(v)) && nonEmpty.length ? 'número' : 'texto';
  const show = distinct.size <= 14 && !['RUN', 'uuid', 'correo'].includes(kind) && !/nombre|name|apellido/i.test(h);
  console.log(`  ${h.padEnd(26)} ${kind.padEnd(9)} vacíos=${vals.length - nonEmpty.length} distintos=${distinct.size}${show ? ' valores=' + JSON.stringify([...distinct].map((v) => v.slice(0, 40))) : ''}`);
});
if (process.argv[3] === 'dups') { const k = Number(process.argv[4]); const c = {}; data.forEach((r) => { const v = (r[k] ?? '').trim(); if (v) c[v] = (c[v] || 0) + 1; }); console.log('  duplicados en col', head[k], Object.values(c).filter((n) => n > 1).length); }
