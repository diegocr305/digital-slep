// Perfil del Excel de inventario TI (todas las pestañas). Imprime conteos por pestaña; con --nombres lista las personas
// con equipo que no están en la ficha de funcionarios. Requiere "exceljs" (npm i exceljs en una carpeta fuera del repositorio).
//   node inventario-xlsx-perfil.cjs "<INVENTARIO EQUIPOS.xlsx>" "<funcionarios_rows.csv>" [--nombres]
const fs = require('fs');
const ExcelJS = require(process.env.EXCELJS_PATH || 'exceljs');
const [xlsx, funCsv, flag] = process.argv.slice(2);
const cellText = (v) => (v == null ? '' : typeof v === 'object' ? (v.text ?? v.result ?? (v.richText ? v.richText.map((r) => r.text).join('') : v instanceof Date ? v.toISOString().slice(0, 10) : '')) : String(v)).toString().trim();
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const dv = (n) => { let s = 0, m = 2; for (const d of String(n).split('').reverse()) { s += d * m; m = m === 7 ? 2 : m + 1; } const r = 11 - (s % 11); return r === 11 ? '0' : r === 10 ? 'K' : String(r); };
const norm = (s) => { const c = (s || '').replace(/[.\s]/g, '').toUpperCase(); const m = /^(\d{1,8})-?([0-9K])$/.exec(c); return m ? `${parseInt(m[1], 10)}-${m[2]}` : ''; };
const validRun = (s) => { const n = norm(s); return !!n && dv(n.split('-')[0]) === n.split('-')[1]; };
const csvRuns = () => { if (!funCsv) return new Set(); const t = fs.readFileSync(funCsv, 'utf8').replace(/^\uFEFF/, ''); const rows = t.split(/\r?\n/).slice(1); return new Set(rows.map((r) => norm(r.split(',')[0])).filter(Boolean)); };
const known = csvRuns();

(async () => {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(xlsx);
  const people = new Map(); // run -> {name, sheets:Set}
  for (const ws of wb.worksheets.filter((w) => w.state === 'visible')) {
    const grid = []; ws.eachRow({ includeEmpty: false }, (row, n) => { grid[n] = row.values.slice(1).map(cellText); });
    const hi = [1, 2, 3].find((i) => grid[i] && grid[i].filter(Boolean).length >= 4 && grid[i].some((c) => /serie|nombre|rut|marca|n°|unidad|ubicaci/i.test(c)));
    if (!hi) { console.log(`== ${ws.name}: sin encabezado reconocible (${ws.rowCount} filas) — hoja auxiliar`); continue; }
    const head = grid[hi].map(slug); const rows = grid.slice(hi + 1).filter((r) => r && r.some(Boolean));
    const idx = (re) => head.findIndex((h) => re.test(h)); const col = (r, re) => { const i = idx(re); return i >= 0 ? (r[i] ?? '') : ''; };
    const withSerie = rows.filter((r) => col(r, /^serie$/));
    const count = (f, src = rows) => src.reduce((o, r) => { const v = f(r) || '(vacío)'; o[v] = (o[v] || 0) + 1; return o; }, {});
    const top = (o, n = 8) => JSON.stringify(Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n)));
    console.log(`== ${ws.name}: filas con datos=${rows.length}, con serie=${withSerie.length} | columnas: ${head.filter(Boolean).join(', ')}`);
    if (idx(/^marca$/) >= 0) console.log(`   marca ${top(count((r) => col(r, /^marca$/)))} | modelo ${top(count((r) => col(r, /^modelo$/)))}`);
    if (idx(/^tipo$/) >= 0) console.log(`   tipo ${top(count((r) => col(r, /^tipo$/)))}`);
    const st = idx(/^estado$/); if (st >= 0) console.log(`   estado ${top(count((r) => r[head.lastIndexOf('estado')]))}`);
    if (idx(/establecimiento/) >= 0) console.log(`   sede ${top(count((r) => col(r, /establecimiento/)))}`);
    const ser = withSerie.map((r) => col(r, /^serie$/).toUpperCase()); const dupS = ser.length - new Set(ser).size; if (ser.length) console.log(`   series duplicadas dentro de la hoja=${dupS}`);
    if (idx(/activo fijo/) >= 0) console.log(`   con activo fijo=${rows.filter((r) => col(r, /activo fijo/)).length}`);
    const ri = idx(/^rut$/); if (ri >= 0) {
      const ruts = rows.map((r) => r[ri]).filter(Boolean); const inv = ruts.filter((x) => !validRun(x));
      console.log(`   RUN informados=${ruts.length} inválidos=${inv.length} sin RUN=${rows.length - ruts.length}`);
      if (known.size) { const ok = ruts.filter(validRun).filter((x) => known.has(norm(x))).length; console.log(`   RUN con ficha de funcionario=${ok}/${ruts.filter(validRun).length}`); }
      for (const r of rows) { const run = validRun(r[ri]) ? norm(r[ri]) : ''; if (run) { const e = people.get(run) ?? { name: col(r, /^nombre$/), sheets: new Set() }; e.sheets.add(ws.name); people.set(run, e); } }
    }
    if (ws.name === 'DATOS') console.log(`   (listas auxiliares: ${rows.length} filas)`);
  }
  console.log(`\nPersonas con equipo en alguna hoja: ${people.size}; sin ficha de funcionario: ${[...people.keys()].filter((r) => known.size && !known.has(r)).length}`);
  if (flag === '--nombres') for (const [run, e] of people) if (known.size && !known.has(run)) console.log(` - ${e.name} [${[...e.sheets].join(', ')}]`);
})();
