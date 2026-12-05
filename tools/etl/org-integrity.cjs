// Informe de calidad del organigrama a partir de tres CSV exportados del sistema anterior:
//   funcionarios_rows*.csv, area_usuarios_rows.csv, rutas_aprobacion_rows.csv
// Revisa RUN, duplicados, jefaturas inexistentes o inactivas, ciclos, raíces, consistencia entre archivos y rutas de aprobación.
// Solo imprime conteos y RUN enmascarados. Ver docs/organigrama.md.
//   node org-integrity.cjs <carpeta con los CSV>
const fs = require('fs'); const path = require('path');
const dir = process.argv[2];
function load(f) { let t = fs.readFileSync(path.join(dir, f)); try { t = new TextDecoder('utf-8', { fatal: true }).decode(t); } catch { t = new TextDecoder('windows-1252').decode(t); }
  t = t.replace(/^\uFEFF/, ''); const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += c; }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const h = rows[0]; return rows.slice(1).filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(h.map((k, i) => [k, (r[i] ?? '').trim()]))); }
const norm = (s) => { const c = (s || '').replace(/[.\s]/g, '').toUpperCase(); const m = /^(\d{1,8})-?([0-9K])$/.exec(c); return m ? `${parseInt(m[1], 10)}-${m[2]}` : ''; };
const dv = (n) => { let s = 0, m = 2; for (const d of String(n).split('').reverse()) { s += d * m; m = m === 7 ? 2 : m + 1; } const r = 11 - (s % 11); return r === 11 ? '0' : r === 10 ? 'K' : String(r); };
const valid = (s) => { const n = norm(s); if (!n) return false; const [b, d] = n.split('-'); return dv(b) === d; };
const mask = (r) => r.replace(/^(\d*?)(\d{1,3})-(.)$/, '***$2-$3');
const F = load('funcionarios_rows (4).csv'), A = load('area_usuarios_rows.csv'), R = load('rutas_aprobacion_rows.csv');
console.log('--- RUN');
console.log('funcionarios RUN inválidos:', F.filter((f) => !valid(f.rut)).map((f) => mask(f.rut)));
console.log('area_usuarios RUN inválidos:', A.filter((a) => !valid(a.rut)).map((a) => mask(a.rut)));
const byRun = new Map(F.map((f) => [norm(f.rut), f]));
console.log('duplicados de RUN en funcionarios:', F.length - byRun.size);
console.log('--- estado');
const act = F.filter((f) => f.activo === 'true');
console.log('activos', act.length, 'inactivos', F.length - act.length, '| estado_datos', JSON.stringify(F.reduce((o, f) => (o[f.estado_datos] = (o[f.estado_datos] || 0) + 1, o), {})));
console.log('fuente_registro', JSON.stringify(F.reduce((o, f) => (o[f.fuente_registro] = (o[f.fuente_registro] || 0) + 1, o), {})));
console.log('--- jefaturas');
const sinJef = act.filter((f) => !f.rut_jefatura); console.log('activos sin jefatura:', sinJef.length, sinJef.map((f) => `${mask(f.rut)} (${f.unidad_codigo})`));
const jefInv = act.filter((f) => f.rut_jefatura && !byRun.has(norm(f.rut_jefatura))); console.log('jefatura que no existe en funcionarios:', jefInv.length);
const jefInact = act.filter((f) => f.rut_jefatura && byRun.get(norm(f.rut_jefatura))?.activo === 'false'); console.log('jefatura INACTIVA:', jefInact.length, jefInact.map((f) => mask(f.rut)));
const auto = act.filter((f) => norm(f.rut_jefatura) === norm(f.rut)); console.log('es su propia jefatura:', auto.length);
// ciclos
const cyc = []; for (const f of act) { const seen = new Set([norm(f.rut)]); let c = norm(f.rut_jefatura); let n = 0; while (c && n++ < 30) { if (seen.has(c)) { cyc.push(mask(f.rut)); break; } seen.add(c); c = norm(byRun.get(c)?.rut_jefatura); } }
console.log('en un ciclo de jefaturas:', cyc.length);
// profundidad y raíces
const depth = (r) => { let d = 0, c = norm(byRun.get(r)?.rut_jefatura), s = new Set([r]); while (c && !s.has(c) && d < 30) { d++; s.add(c); c = norm(byRun.get(c)?.rut_jefatura); } return d; };
const dist = {}; act.forEach((f) => { const d = depth(norm(f.rut)); dist[d] = (dist[d] || 0) + 1; }); console.log('profundidad (nivel -> personas):', JSON.stringify(dist));
const roots = act.filter((f) => !f.rut_jefatura); console.log('raíces:', roots.map((f) => `${mask(f.rut)} ${f.unidad_codigo} ${f.cargo}`));
const jefes = {}; act.forEach((f) => { if (f.rut_jefatura) jefes[norm(f.rut_jefatura)] = (jefes[norm(f.rut_jefatura)] || 0) + 1; }); console.log('jefaturas distintas:', Object.keys(jefes).length, 'mayor equipo directo:', Math.max(...Object.values(jefes)));
console.log('--- por unidad (activos)'); const u = {}; act.forEach((f) => { u[f.unidad_codigo] = (u[f.unidad_codigo] || 0) + 1; }); console.log(JSON.stringify(u, null, 1));
console.log('--- consistencia area_usuarios vs funcionarios');
const aByRun = new Map(A.map((a) => [norm(a.rut), a])); console.log('en area_usuarios y no en funcionarios:', A.filter((a) => !byRun.has(norm(a.rut))).length, '| activos de funcionarios sin fila en area_usuarios:', act.filter((f) => !aByRun.has(norm(f.rut))).length);
console.log('jefatura distinta entre ambos:', A.filter((a) => byRun.has(norm(a.rut)) && norm(a.rut_jefatura) !== norm(byRun.get(norm(a.rut)).rut_jefatura)).length);
const areaUnidad = {}; A.forEach((a) => { const f = byRun.get(norm(a.rut)); if (f) { (areaUnidad[a.area_id.slice(0, 8)] ||= new Set()).add(f.unidad_codigo); } }); console.log('area_id -> unidad_codigo (¿1 a 1?):', Object.entries(areaUnidad).map(([k, v]) => `${k}=${[...v].length}`).join(' '));
console.log('es_principal true:', A.filter((a) => a.es_principal === 'true').length, 'principal_manual:', A.filter((a) => a.principal_manual === 'true').length);
console.log('--- rutas de aprobación (nivel 2)');
R.forEach((r) => { const ap = byRun.get(norm(r.rut_aprobador_nivel_2)); console.log(`${r.unidad_codigo.padEnd(42)} aprobador ${mask(norm(r.rut_aprobador_nivel_2))} existe=${!!ap} activo=${ap?.activo} cargo="${ap?.cargo}"`); });
console.log('--- normalización');
const cnt = (k) => JSON.stringify(F.reduce((o, f) => (o[f[k]] = (o[f[k]] || 0) + 1, o), {}));
console.log('escalafon', cnt('escalafon')); console.log('calidad_juridica', cnt('calidad_juridica'));
console.log('correos faltantes en activos:', act.filter((f) => !f.correo_electronico).length, '| correos fuera de slepvalparaiso:', act.filter((f) => f.correo_electronico && !/@slepvalparaiso\.(cl|gob\.cl)$/i.test(f.correo_electronico)).length);
console.log('contrato vencido (termino < hoy) en activos:', act.filter((f) => f.termino_contrato && f.termino_contrato < new Date().toISOString().slice(0, 10)).length);
console.log('cargos_adicionales no vacíos:', F.filter((f) => f.cargos_adicionales && f.cargos_adicionales !== '[]').length);
