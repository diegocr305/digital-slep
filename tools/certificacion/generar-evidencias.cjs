/**
 * Genera las capturas de código para la certificación de ClaveÚnica a partir de los archivos REALES del repositorio.
 * Nada se redacta a mano: cada imagen muestra las líneas tal como están en el código, con su número de línea.
 *
 *   01_endpoint_token.png        claveunica.client.ts: constante de la URL y llamada POST a token/
 *   02_endpoint_userinfo.png     claveunica.client.ts: constante de la URL y llamada POST a userinfo/
 *   03_credenciales_seguras.png  .env.example (sin valores), env.ts, auth.ts, claveunica.client.ts y .gitignore
 *
 * Seguridad: el script lee apps/api/.env solo para comprobar que NINGÚN valor real aparece en lo que se dibuja;
 * si apareciera, aborta sin escribir imágenes. Nunca imprime ni dibuja ese archivo.
 *
 * Uso (desde slep-digital):  node tools/certificacion/generar-evidencias.cjs [carpeta-salida]
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const out = path.resolve(process.argv[2] ?? path.join(root, 'docs', 'certificacion-claveunica', 'evidencias'));

function loadCanvas() {
  const candidates = [undefined, path.resolve(root, '..', '.tools', 'node_modules')];
  for (const c of candidates) {
    try { return c ? require(require.resolve('@napi-rs/canvas', { paths: [c] })) : require('@napi-rs/canvas'); } catch { /* siguiente */ }
  }
  throw new Error('Falta @napi-rs/canvas (instalado en ../.tools/node_modules o con npm i -D @napi-rs/canvas)');
}
const { createCanvas } = loadCanvas();

const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').split(/\r?\n/);

/** Líneas [desde, hasta] (1-based, inclusivas) cuyo inicio/fin se ubican por texto, no por número fijo. */
function slice(rel, startRe, endRe, { endOffset = 0 } = {}) {
  const lines = read(rel);
  const a = lines.findIndex((l) => startRe.test(l));
  if (a < 0) throw new Error(`No se encontró ${startRe} en ${rel}`);
  let b = a;
  if (endRe) {
    b = lines.findIndex((l, i) => i >= a && endRe.test(l));
    if (b < 0) throw new Error(`No se encontró ${endRe} en ${rel}`);
  }
  b += endOffset;
  return { rel, from: a + 1, to: b + 1, lines: lines.slice(a, b + 1) };
}

/** Valores reales de credenciales (solo para verificar que no se filtran). */
function secretValues() {
  const p = path.join(root, 'apps', 'api', '.env');
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').split(/\r?\n/)
    .map((l) => l.match(/^(CLAVEUNICA_CLIENT_ID|CLAVEUNICA_CLIENT_SECRET|SESSION_SECRET|DATABASE_URL)\s*=\s*"?([^"#]+?)"?\s*$/))
    .filter(Boolean).map((m) => m[2]).filter((v) => v.length >= 6);
}

const C = { bg: '#1e1e2e', gutter: '#8b8fa3', text: '#e6e6ef', bar: '#2b2d42', accent: '#ffd166', hi: 'rgba(255,209,102,0.16)', comment: '#7f849c', key: '#89b4fa', str: '#a6e3a1' };
const FONT = '15px Consolas, "Cascadia Mono", "Courier New", monospace';
const LH = 22, PAD = 18, GUT = 56, W = 1500;

function color(line) {
  const t = line.trim();
  if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') || t.startsWith('#')) return C.comment;
  return C.text;
}

/** blocks: [{ title, rel, from, lines, highlight: RegExp? }] */
function render(file, heading, blocks, footer) {
  const rows = [];
  for (const b of blocks) {
    rows.push({ kind: 'title', text: `${b.rel}   (líneas ${b.from}-${b.to})` });
    b.lines.forEach((l, i) => rows.push({ kind: 'code', n: b.from + i, text: l, hi: b.highlight ? b.highlight.test(l) : false }));
    rows.push({ kind: 'gap' });
  }
  const H = 56 + rows.reduce((h, r) => h + (r.kind === 'gap' ? 10 : LH + (r.kind === 'title' ? 6 : 0)), 0) + (footer ? 44 : 14);
  const cv = createCanvas(W, H);
  const g = cv.getContext('2d');
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  g.fillStyle = C.bar; g.fillRect(0, 0, W, 42);
  g.font = 'bold 17px Segoe UI, Arial, sans-serif'; g.fillStyle = C.accent; g.textBaseline = 'middle';
  g.fillText(heading, PAD, 22);
  let y = 56;
  g.textBaseline = 'alphabetic';
  for (const r of rows) {
    if (r.kind === 'gap') { y += 10; continue; }
    if (r.kind === 'title') {
      g.fillStyle = C.bar; g.fillRect(0, y - 2, W, LH + 4);
      g.font = 'bold 14px Segoe UI, Arial, sans-serif'; g.fillStyle = C.key; g.fillText(r.text, PAD, y + 15);
      y += LH + 6; continue;
    }
    if (r.hi) { g.fillStyle = C.hi; g.fillRect(0, y - 3, W, LH); }
    g.font = FONT;
    g.fillStyle = C.gutter; g.textAlign = 'right'; g.fillText(String(r.n), GUT, y + 13);
    g.textAlign = 'left'; g.fillStyle = color(r.text); g.fillText(r.text.replace(/\t/g, '  '), GUT + 16, y + 13);
    y += LH;
  }
  if (footer) {
    g.font = '14px Segoe UI, Arial, sans-serif'; g.fillStyle = C.accent; g.fillText(footer, PAD, H - 18);
  }
  return { png: cv.toBuffer('image/png'), text: rows.filter((r) => r.kind === 'code').map((r) => r.text).join('\n') + (footer ?? '') };
}

const CLIENT = 'apps/api/src/auth/claveunica.client.ts';
const urlLine = slice(CLIENT, /export const CLAVEUNICA_TOKEN_URL/);
const userinfoUrlLine = slice(CLIENT, /export const CLAVEUNICA_USERINFO_URL/);
const exchange = slice(CLIENT, /async exchangeCode\(/, /^  }$/);
const userInfo = slice(CLIENT, /async userInfo\(/, /^  }$/);

const evidences = [
  {
    file: '01_endpoint_token.png',
    heading: 'SLEP Digital · ClaveÚnica · Backend (NestJS) · Llamada al endpoint token/',
    blocks: [{ ...urlLine, highlight: /accounts\.claveunica\.gob\.cl/ }, { ...exchange, highlight: /CLAVEUNICA_TOKEN_URL|method: 'POST'/ }],
    footer: 'URL utilizada: https://accounts.claveunica.gob.cl/openid/token/  ·  POST desde el servidor; client_secret proviene de variables de entorno.',
  },
  {
    file: '02_endpoint_userinfo.png',
    heading: 'SLEP Digital · ClaveÚnica · Backend (NestJS) · Llamada al endpoint userinfo/',
    blocks: [{ ...userinfoUrlLine, highlight: /accounts\.claveunica\.gob\.cl/ }, { ...userInfo, highlight: /CLAVEUNICA_USERINFO_URL|method: 'POST'|Bearer/ }],
    footer: 'URL utilizada: https://accounts.claveunica.gob.cl/openid/userinfo/  ·  POST con Bearer access_token desde el servidor.',
  },
  {
    file: '03_credenciales_seguras.png',
    heading: 'SLEP Digital · ClaveÚnica · client_id y client_secret mediante variables de entorno (valores no mostrados)',
    blocks: [
      { ...slice('apps/api/.env.example', /^CLAVEUNICA_ENV=/, /^CLAVEUNICA_LOGOUT_REDIRECT_URI=/), highlight: /CLIENT_(ID|SECRET)/ },
      { ...slice('apps/api/src/config/env.ts', /^\s*CLAVEUNICA_ENV:/, /^\s*CLAVEUNICA_LOGOUT_REDIRECT_URI:/), highlight: /CLIENT_(ID|SECRET)/ },
      { ...slice('apps/api/src/config/env.ts', /if \(env\.loginMethods\.includes\('claveunica'\)\)/, /missing\.length/), highlight: /CLIENT_(ID|SECRET)/ },
      { ...slice('apps/api/src/auth/auth.ts', /provide: CLAVEUNICA_CLIENT/, /^    },$/), highlight: /env\.CLAVEUNICA_CLIENT_(ID|SECRET)/ },
      { ...slice(CLIENT, /async exchangeCode\(/, /client_secret:/), highlight: /client_(id|secret)/ },
      { ...slice('.gitignore', /^\.env$/, /^!\.env\.example$/) },
    ],
    footer: 'Valores reales: solo en el archivo .env del servidor (fuera del repositorio, excluido por .gitignore). Este archivo no se muestra.',
  },
];

// Verificación previa: ningún valor real aparece en lo que se va a dibujar.
const secrets = secretValues();
const rendered = evidences.map((e) => ({ e, ...render(e.file, e.heading, e.blocks, e.footer) }));
for (const r of rendered) {
  for (const s of secrets) if (r.text.includes(s)) { console.error(`ABORTADO: ${r.e.file} contendría un valor real de credencial. No se escribió ninguna imagen.`); process.exit(2); }
}
fs.mkdirSync(out, { recursive: true });
for (const r of rendered) {
  fs.writeFileSync(path.join(out, r.e.file), r.png);
  console.log(`OK ${r.e.file}  ${r.e.blocks.map((b) => `${path.basename(b.rel)}:${b.from}-${b.to}`).join('  ')}`);
}
console.log(`Comprobación: ${secrets.length} valor(es) sensibles de .env verificados como ausentes de las imágenes.`);
