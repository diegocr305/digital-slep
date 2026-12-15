/**
 * Convierte el CSV de tickets que exporta Freshdesk (Informes > Exportar tickets, o Admin > Exportar datos) al formato normalizado
 * que lee apps/api/src/scripts/freshdesk-import.ts. El CSV NO trae las conversaciones (solo la descripción): para el historial
 * completo use descargar.cjs.
 *
 *   node convertir-csv.cjs <tickets.csv> <salida.json> [--zona America/Santiago]
 *   Ejemplo: node convertir-csv.cjs ..\..\..\sources\freshdesk\export.csv ..\..\..\sources\freshdesk\tickets.json
 *
 * - Reconoce los encabezados en español e inglés (ID del ticket / Ticket ID, Asunto / Subject, Estado / Status, …).
 *   Si falta una columna obligatoria (ID, asunto, estado, fecha de creación) lo dice y no genera nada.
 * - Las fechas del CSV no traen zona horaria: se interpretan en la zona de la cuenta de Freshdesk (--zona; por defecto America/Santiago).
 *   Formatos: 2024-03-04 14:20[:30], 04/03/2024 14:20 (día/mes), 04 Mar, 2024 14:20.
 * - Al terminar muestra un resumen sin datos personales.
 */
const fs = require('node:fs');

const [input, out] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !String(all[i - 1] || '').startsWith('--'));
const zi = process.argv.indexOf('--zona');
const ZONE = zi > -1 ? process.argv[zi + 1] : 'America/Santiago';
if (!input || !out) { console.error('Uso: node convertir-csv.cjs <tickets.csv> <salida.json> [--zona America/Santiago]'); process.exit(2); }

const norm = (s) => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((v) => v !== '')) rows.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.some((v) => v !== '')) rows.push(row); }
  return rows;
}

const ALIASES = {
  id: ['ticket id', 'id del ticket', 'id', 'n de ticket', 'numero de ticket'],
  asunto: ['subject', 'asunto'], descripcion: ['description', 'descripcion'], estado: ['status', 'estado'], prioridad: ['priority', 'prioridad'],
  tipo: ['type', 'tipo'], origen: ['source', 'origen', 'fuente'], agente: ['agent', 'agente'], grupo: ['group', 'grupo'],
  creado: ['created time', 'created at', 'hora de creacion', 'fecha de creacion', 'creado', 'hora de creacion del ticket'],
  vence: ['due by time', 'due by', 'vence el', 'fecha de vencimiento', 'vencimiento'],
  resuelto: ['resolved time', 'hora de resolucion', 'fecha de resolucion'], cerrado: ['closed time', 'hora de cierre', 'fecha de cierre'],
  actualizado: ['last updated time', 'last update time', 'ultima actualizacion', 'hora de la ultima actualizacion'],
  primera: ['initial response time', 'first response time', 'hora de primera respuesta', 'primera respuesta'],
  nombre: ['full name', 'requester name', 'nombre completo', 'nombre del solicitante', 'contact name', 'nombre del contacto', 'name', 'nombre'],
  correo: ['email', 'requester email', 'requester', 'correo', 'correo electronico', 'contact email', 'correo del solicitante', 'email del solicitante'],
  telefono: ['phone', 'work phone', 'telefono', 'mobile', 'movil'], etiquetas: ['tags', 'etiquetas'],
};

const MONTHS = { jan: 1, ene: 1, feb: 2, mar: 3, apr: 4, abr: 4, may: 5, jun: 6, jul: 7, aug: 8, ago: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12, dic: 12 };
function offsetMinutes(utcMs, zone) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, Number(x.value)]));
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utcMs) / 60000;
}
function parseDate(s) {
  s = String(s ?? '').trim();
  if (!s) return null;
  if (/[zZ]$|[+-]\d\d:?\d\d$/.test(s) && /^\d{4}-\d\d-\d\d/.test(s)) { const d = new Date(s); return Number.isNaN(d.getTime()) ? null : d.toISOString(); }
  let m, y, mo, d, h = 0, mi = 0, se = 0;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/))) [, y, mo, d, h, mi, se] = m;
  else if ((m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/))) [, d, mo, y, h, mi, se] = m;
  else if ((m = s.match(/^(\d{1,2})\s+([A-Za-zÁÉÍÓÚáéíóú]+)\.?,?\s+(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/))) { [, d, , y, h, mi, se] = m; mo = MONTHS[norm(m[2]).slice(0, 3)]; if (!mo) return null; }
  else return null;
  const naive = Date.UTC(+y, +mo - 1, +d, +(h || 0), +(mi || 0), +(se || 0));
  let ms = naive - offsetMinutes(naive, ZONE) * 60000;
  ms = naive - offsetMinutes(ms, ZONE) * 60000;
  const out = new Date(ms);
  return Number.isNaN(out.getTime()) ? null : out.toISOString();
}

const rows = parseCsv(fs.readFileSync(input, 'utf8'));
if (rows.length < 2) { console.error('El CSV no tiene filas.'); process.exit(1); }
const header = rows[0].map(norm);
const col = {};
for (const [k, names] of Object.entries(ALIASES)) { const i = header.findIndex((h) => names.includes(h)); if (i > -1) col[k] = i; }
const missing = ['id', 'asunto', 'estado', 'creado'].filter((k) => col[k] === undefined);
if (missing.length) { console.error(`Faltan columnas obligatorias: ${missing.join(', ')}.\nEncabezados encontrados: ${rows[0].join(' | ')}`); process.exit(1); }
const get = (r, k) => (col[k] === undefined ? '' : (r[col[k]] ?? '').trim());
const looksEmail = (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);

const tickets = [];
const stat = { sinFecha: 0, sinCorreo: 0 };
const dateCols = ['creado', 'actualizado', 'vence', 'primera', 'resuelto', 'cerrado'];
for (const r of rows.slice(1)) {
  const id = get(r, 'id').replace(/^#/, '');
  if (!id) continue;
  const dates = Object.fromEntries(dateCols.map((k) => [k, parseDate(get(r, k))]));
  if (!dates.creado) stat.sinFecha++;
  const emailRaw = get(r, 'correo');
  const email = looksEmail(emailRaw) ? emailRaw.toLowerCase() : '';
  if (!email) stat.sinCorreo++;
  tickets.push({
    id, asunto: get(r, 'asunto'), descripcion: get(r, 'descripcion'), estado: get(r, 'estado'), prioridad: get(r, 'prioridad'), tipo: get(r, 'tipo'), origen: get(r, 'origen'), grupo: get(r, 'grupo'),
    etiquetas: get(r, 'etiquetas').split(/[,;]/).map((x) => x.trim()).filter(Boolean),
    solicitante: { nombre: get(r, 'nombre') || (email ? '' : emailRaw), correo: email, telefono: get(r, 'telefono') },
    agente: { nombre: get(r, 'agente') }, creado: dates.creado, actualizado: dates.actualizado, vence: dates.vence, primeraRespuesta: dates.primera, resuelto: dates.resuelto, cerrado: dates.cerrado,
    adjuntos: [], conversaciones: [],
  });
}
fs.mkdirSync(require('node:path').dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ tickets }, null, 1));
const count = (k) => Object.entries(tickets.reduce((a, t) => ((a[t[k] || '(vacío)'] = (a[t[k] || '(vacío)'] || 0) + 1), a), {})).sort((a, b) => b[1] - a[1]).map(([v, n]) => `  ${n} × ${v}`).join('\n');
console.log(`Tickets convertidos: ${tickets.length} → ${out}`);
console.log(`Columnas reconocidas: ${Object.keys(col).join(', ')}`);
const noCols = Object.keys(ALIASES).filter((k) => col[k] === undefined);
if (noCols.length) console.log(`Columnas no encontradas (quedan vacías): ${noCols.join(', ')}`);
console.log(`Sin fecha de creación válida (no se importarán): ${stat.sinFecha}. Sin correo de solicitante: ${stat.sinCorreo}.`);
console.log(`Estados:\n${count('estado')}\nTipos:\n${count('tipo')}\nPrioridades:\n${count('prioridad')}`);
