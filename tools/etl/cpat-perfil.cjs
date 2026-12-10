/**
 * Perfil del catálogo de procedimientos administrativos del diagnóstico CPAT (Secretaría de Gobierno Digital).
 * Lee el Excel «Consolidado de procedimientos administrativos y tramitaciones» y entrega:
 *   - la frecuencia de cada dimensión de la hoja «Nómina» (una fila por procedimiento o trámite),
 *   - el resumen por procedimiento: área, usuarios, nivel de digitalización, canales, expediente, autenticación, notificaciones, pagos,
 *   - opcionalmente el catálogo completo como JSON (para cargarlo después), con --json salida.json.
 * No sube nada ni modifica el archivo. Los datos del catálogo son de uso institucional: no se guardan en el repositorio.
 *   node cpat-perfil.cjs archivo.xlsx [--json salida.json] [--detalle]
 */
const fs = require('node:fs');
const { readSheets } = require('./xlsx-estructura.cjs');

const [file, ...rest] = process.argv.slice(2);
if (!file) { console.error('Uso: node cpat-perfil.cjs archivo.xlsx [--json salida.json] [--detalle]'); process.exit(2); }
const jsonOut = rest.includes('--json') ? rest[rest.indexOf('--json') + 1] : null;
const detalle = rest.includes('--detalle');

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const table = (sheet) => {
  const rows = sheet.rows.filter((r) => r.some((c) => c));
  const header = rows[0] ?? [];
  return { header, records: rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? '']))) };
};

readSheets(fs.readFileSync(file)).then((sheets) => {
  const by = Object.fromEntries(sheets.map((s) => [norm(s.name), s]));
  const nomina = table(by.nomina);
  const catalog = {
    procedimientos: nomina.records,
    marcoNormativo: by['marco normativo'] ? table(by['marco normativo']).records : [],
    otrosDocumentos: by['otros documentos requeridos'] ? table(by['otros documentos requeridos']).records : [],
    pagos: by.pagos ? table(by.pagos).records : [],
  };
  const col = (re) => nomina.header.find((h) => re.test(norm(h)));
  const freq = (name) => {
    const f = new Map();
    for (const r of nomina.records) { const v = (r[name] ?? '').trim() || '(vacío)'; f.set(v, (f.get(v) ?? 0) + 1); }
    return [...f].sort((a, b) => b[1] - a[1]);
  };
  console.log(`Registros en la nómina: ${nomina.records.length}. Dimensiones (columnas): ${nomina.header.length}.`);
  console.log(`Marco normativo: ${catalog.marcoNormativo.length} filas · Otros documentos requeridos: ${catalog.otrosDocumentos.length} · Pagos: ${catalog.pagos.length}\n`);
  const KEYS = [/^tipo de registro/, /^estado registro/, /^area responsable/, /^tipo de inicio/, /^tipo de usuario/, /^segmento/, /^disponibilidad/, /^nivel de digitalizacion/, /^ingreso de solicitudes/,
    /^canal digital/, /^canal presencial/, /^canal telefonico/, /^tipo de expediente/, /^acceso al expediente/, /^cuenta con un gestor/, /^cuenta con registro de trazabilidad/, /^no cuento con estos/,
    /^numero de plataformas/, /^utiliza simple con modalidad saas/, /^utiliza plataformas desarrolladas por la institucion \(equipo propio\)/, /^utiliza plataformas desarrolladas por la institucion \(provisto/, /^utiliza plataformas transversales/,
    /^utiliza clave.nica/, /^no utiliza mecanismo de autenticacion/, /^firma electronica avanzada/, /^notificacion\(es\) practicada/, /^utiliza notificador sgd/, /^dato, documentos/, /^documento\(s\) notarial/,
    /^medio utilizado para enviar comunicaciones/, /^pago asociado/];
  for (const re of KEYS) {
    const name = col(re);
    if (!name) continue;
    console.log(`## ${name}`);
    for (const [v, n] of freq(name).slice(0, 12)) console.log(`   ${String(n).padStart(3)}  ${v.slice(0, 110)}`);
  }
  if (detalle) {
    const c = { code: col(/^codigo del registro/), tipo: col(/^tipo de registro/), name: col(/^nombre del registro/), area: col(/^area responsable/), user: col(/^tipo de usuario/), level: col(/^nivel de digitalizacion/), ingreso: col(/^ingreso de solicitudes/), auth: col(/^utiliza clave.nica/), exp: col(/^tipo de expediente/) };
    console.log('\n## Detalle (código · tipo · nombre · área · usuarios · nivel · ingreso · ClaveÚnica · expediente)');
    for (const r of nomina.records) console.log([r[c.code], (r[c.tipo] ?? '').slice(0, 24), (r[c.name] ?? '').slice(0, 60), (r[c.area] ?? '').slice(0, 28), (r[c.user] ?? '').slice(0, 30), (r[c.level] ?? '').slice(0, 30), (r[c.ingreso] ?? '').slice(0, 24), r[c.auth], (r[c.exp] ?? '').slice(0, 28)].join(' · '));
  }
  if (jsonOut) { fs.writeFileSync(jsonOut, JSON.stringify(catalog, null, 1)); console.log(`\nCatálogo completo escrito en ${jsonOut} (${catalog.procedimientos.length} procedimientos).`); }
});
