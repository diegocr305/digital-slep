/**
 * Arma el archivo de carga del «Catálogo de procedimientos» a partir del diagnóstico CPAT.
 *   node cpat-catalogo.cjs procedimientos.xlsx transacciones.xlsx reglas.json salida.json [--md clasificacion.md]
 *
 * - procedimientos.xlsx: «Consolidado de procedimientos administrativos y tramitaciones» (hoja Nómina).
 * - transacciones.xlsx: «Consolidado de transacciones» (suma la columna «Total año» por código de registro).
 * - reglas.json: lista ordenada de reglas; la primera cuyo `texto` (expresión regular, sin tildes ni mayúsculas) calce con el nombre gana:
 *     [{ "texto": "permiso sin goce", "patron": "SOLICITUD_APROBACION", "ola": "V1", "sistema": "Permisos administrativos", "nota": "…", "estado": "PENDIENTE" }]
 *   Los patrones válidos son los de `apps/api/src/procedures/procedures.module.ts`. Las reglas son la clasificación del área y no se guardan en el repositorio.
 * - salida.json: es el archivo que se sube en «Catálogo de procedimientos > Cargar o actualizar el catálogo».
 * - --md: además escribe una tabla de trabajo legible, agrupada por ola.
 * Lo no calzado sale en la consola y queda fuera del archivo. No modifica los Excel.
 */
const fs = require('node:fs');
const { readSheets } = require('./xlsx-estructura.cjs');
const [procFile, trxFile, rulesFile, outFile, ...rest] = process.argv.slice(2);
if (!procFile || !trxFile || !rulesFile || !outFile) { console.error('Uso: node cpat-catalogo.cjs procedimientos.xlsx transacciones.xlsx reglas.json salida.json [--md clasificacion.md]'); process.exit(2); }
const mdOut = rest.includes('--md') ? rest[rest.indexOf('--md') + 1] : null;
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const table = (sheet) => {
  const rows = sheet.rows.filter((r) => r.some((c) => c));
  const header = rows[0] ?? [];
  return rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
};
const KIND = (t) => (/espec/i.test(t) ? 'FUNCION_ESPECIFICA' : /otra/i.test(t) ? 'OTRA_TRAMITACION' : 'FUNCION_COMUN');
/** Columnas que no son dimensiones del diagnóstico: identifican el registro o son texto largo. */
const SKIP = /^(codigo del registro|nombre del registro|tipo de registro|area responsable|descripcion|url |numero ley|estado registro)/;
const WAVES = ['HECHO', 'V1', 'V2', 'V3', 'EXTERNO'];
const PATTERNS = ['SOLICITUD_APROBACION', 'SOLICITUD_ESTABLECIMIENTO', 'TICKETS', 'EXPEDIENTE_JURIDICO', 'PLANIFICACION', 'INTERNO', 'ORGANO_COLEGIADO', 'CIUDADANIA', 'EXTERNO'];
(async () => {
  const rules = JSON.parse(fs.readFileSync(rulesFile, 'utf8')).map((r) => ({ ...r, re: new RegExp(r.texto) }));
  for (const r of rules) if (!WAVES.includes(r.ola) || !PATTERNS.includes(r.patron)) { console.error(`Regla inválida: ${r.texto} (${r.ola}, ${r.patron})`); process.exit(1); }
  const by = (sheets) => Object.fromEntries(sheets.map((s) => [norm(s.name), s]));
  const nomina = table(by(await readSheets(fs.readFileSync(procFile))).nomina);
  const trxSheet = (await readSheets(fs.readFileSync(trxFile)))[0];
  const volume = {};
  for (const r of trxSheet.rows.filter((r) => r.some((c) => c)).slice(1)) volume[r[0]] = (volume[r[0]] ?? 0) + (parseInt(String(r[r.length - 1]).replace(/\D/g, ''), 10) || 0);
  const items = [];
  const unmatched = [];
  for (const p of nomina) {
    const name = String(p['Nombre del registro'] ?? '').trim();
    const rule = rules.find((r) => r.re.test(norm(name)));
    if (!rule) { unmatched.push(name); continue; }
    const dimensions = {};
    for (const [k, v] of Object.entries(p)) { const s = String(v ?? '').trim(); if (s && !SKIP.test(norm(k))) dimensions[k] = s.slice(0, 240); }
    const code = String(p['Código del registro']).trim();
    items.push({ code, name, kind: KIND(p['Tipo de registro'] ?? ''), area: String(p['Área responsable'] ?? '').trim() || 'Sin área', dimensions, volume: volume[code] ?? 0, pattern: rule.patron, wave: rule.ola, system: rule.sistema ?? null, note: rule.nota ?? null, status: rule.estado ?? (rule.ola === 'HECHO' ? 'LISTO' : 'PENDIENTE') });
  }
  fs.writeFileSync(outFile, JSON.stringify({ items }, null, 1), 'utf8');
  const count = (f) => items.reduce((m, i) => ({ ...m, [f(i)]: (m[f(i)] ?? 0) + 1 }), {});
  console.log(`Procedimientos: ${nomina.length}. Clasificados: ${items.length}. Sin regla: ${unmatched.length}${unmatched.length ? ` → ${unmatched.join('; ')}` : ''}`);
  console.log('Por ola:', count((i) => i.wave));
  console.log('Por patrón:', count((i) => i.pattern));
  if (mdOut) {
    const title = { HECHO: 'Ya cubierto', V1: 'Versión 1', V2: 'Versión 2', V3: 'Versión 3', EXTERNO: 'Sistema externo: no reconstruir' };
    let md = '# Clasificación de procedimientos CPAT por versión\n\nDocumento de trabajo (no va al repositorio).\n';
    for (const w of WAVES) {
      const g = items.filter((i) => i.wave === w).sort((a, b) => b.volume - a.volume);
      if (!g.length) continue;
      md += `\n## ${title[w]} (${g.length} procedimientos, ${g.reduce((s, i) => s + i.volume, 0)} trámites)\n\n| Cód. | Procedimiento | Área | Trámites | Patrón | Dónde | Nota |\n|---|---|---|---|---|---|---|\n`;
      md += g.map((i) => `| ${i.code.slice(-5)} | ${i.name} | ${i.area} | ${i.volume} | ${i.pattern} | ${i.system ?? ''} | ${i.note ?? ''} |`).join('\n') + '\n';
    }
    fs.writeFileSync(mdOut, md, 'utf8');
  }
})();
