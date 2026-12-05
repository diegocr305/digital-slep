// Calidad de la planilla de inventario TI (una hoja por lote de equipos). Solo imprime conteos; sin nombres, RUN ni correos.
//   node inventario-ti-calidad.cjs "<planilla.csv>" ["<funcionarios_rows.csv>"]
// Estructura esperada: fila 1 = rótulo "FECHA ENTREGA"; fila 2 = encabezados; desde la fila 3 = equipos.
const fs = require('fs');
const read = (f) => { const b = fs.readFileSync(f); try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); } };
function parse(t) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += c; }
  if (cell || row.length) { row.push(cell); rows.push(row); } return rows.filter((r) => r.some((c) => c.trim()));
}
const dv = (n) => { let s = 0, m = 2; for (const d of String(n).split('').reverse()) { s += d * m; m = m === 7 ? 2 : m + 1; } const r = 11 - (s % 11); return r === 11 ? '0' : r === 10 ? 'K' : String(r); };
const norm = (s) => { const c = (s || '').replace(/[.\s]/g, '').toUpperCase(); const m = /^(\d{1,8})-?([0-9K])$/.exec(c); return m ? `${parseInt(m[1], 10)}-${m[2]}` : ''; };
const validRun = (s) => { const n = norm(s); return !!n && dv(n.split('-')[0]) === n.split('-')[1]; };

const rows = parse(read(process.argv[2]));
const header = rows[1].map((h) => h.trim().toLowerCase()); const data = rows.slice(2);
const col = (n) => header.indexOf(n); const ci = (n) => { const i = col(n); if (i < 0) throw new Error('falta la columna ' + n); return i; };
const g = (r, n) => (r[ci(n)] ?? '').trim();
console.log(`equipos=${data.length} columnas=${header.length}: ${header.join(' | ')}`);
const count = (f) => data.reduce((o, r) => { const v = f(r) || '(vacío)'; o[v] = (o[v] || 0) + 1; return o; }, {});
const top = (o, n = 12) => JSON.stringify(Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n)));
console.log('marca', top(count((r) => g(r, 'marca'))), '| modelo', top(count((r) => g(r, 'modelo'))), '| estado inicial', top(count((r) => g(r, 'estado'))));
console.log('establecimiento', top(count((r) => g(r, 'establecimiento'))));
console.log('estado final (última columna)', top(count((r) => r[r.length - 1]?.trim())));
const series = count((r) => g(r, 'serie')); console.log('series duplicadas:', Object.values(series).filter((n) => n > 1).length, '| sin serie:', series['(vacío)'] ?? 0);
const hn = data.map((r) => g(r, 'nombre equipo')); const okHn = hn.filter((h) => /^SLEP\d{2}-[A-Z]+$/.test(h));
console.log(`nombre de equipo: ${okHn.length}/${hn.length} siguen el patrón SLEP##-INICIALAPELLIDO; distintos=${new Set(hn).size}; fuera de patrón: ${hn.filter((h) => !/^SLEP\d{2}-[A-Z]+$/.test(h)).length}`);
const ruts = data.map((r) => g(r, 'rut')); console.log('RUN: vacíos', ruts.filter((x) => !x).length, '| inválidos', ruts.filter((x) => x && !validRun(x)).length, '| personas distintas', new Set(ruts.filter(validRun).map(norm)).size, '| personas con más de 1 equipo', Object.values(count((r) => norm(g(r, 'rut')))).filter((n) => n > 1).length);
const mails = data.map((r) => g(r, 'mail')); console.log('correos: vacíos', mails.filter((x) => !x).length, '| fuera de slepvalparaiso.cl', mails.filter((x) => x && !/@slepvalparaiso\.cl$/i.test(x)).length);
const ub = count((r) => g(r, 'ubicacion')); console.log('ubicaciones distintas:', Object.keys(ub).length, top(ub, 30));
console.log('con usuario anterior:', data.filter((r) => g(r, 'usuario anterior')).length, '| distinto del actual (reasignados):', data.filter((r) => g(r, 'usuario anterior') && g(r, 'usuario anterior') !== g(r, 'nombre')).length);
console.log('fechas de entrega:', top(count((r) => `${g(r, 'dia')}/${g(r, 'mes')}/${g(r, 'año')}`)));
console.log('observaciones', top(count((r) => g(r, 'observaciones'))));
if (process.argv[3]) {
  const f = parse(read(process.argv[3])); const fh = f[0].map((h) => h.trim().toLowerCase()); const fi = fh.indexOf('rut');
  const known = new Set(f.slice(1).map((r) => norm(r[fi])));
  const withRun = data.filter((r) => validRun(g(r, 'rut')));
  console.log(`cruce con funcionarios: ${withRun.filter((r) => known.has(norm(g(r, 'rut')))).length}/${withRun.length} equipos tienen custodio en la ficha de funcionarios`);
}
