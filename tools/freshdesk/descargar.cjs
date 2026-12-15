/**
 * Descarga de Freshdesk todos los tickets con su descripción y conversaciones (incluye notas privadas) y los guarda en el
 * formato normalizado que lee apps/api/src/scripts/freshdesk-import.ts. Solo lee: no modifica nada en Freshdesk.
 *
 *   $env:FRESHDESK_API_KEY = '<clave>'      (Perfil > Ver clave de API. NO la escriba en archivos ni la comparta)
 *   node descargar.cjs <subdominio> <salida.json> [--desde 2020-01-01] [--hasta 2024-12-31]
 *   Ejemplo: node descargar.cjs slepvalparaiso ..\..\..\sources\freshdesk\tickets.json
 *
 * - <subdominio> es la parte antes de .freshdesk.com.
 * - La salida contiene datos personales: guárdela fuera del repositorio (carpeta sources\freshdesk).
 * - Freshdesk limita las consultas por minuto: el script espera solo cuando recibe el aviso 429 y puede tardar bastante
 *   (un ticket = 1 consulta de conversaciones). Si se corta, vuelva a ejecutarlo: retoma desde el archivo parcial «<salida>.parcial».
 * - La API entrega como máximo 300 páginas por búsqueda (30.000 tickets): si tiene más, ejecute por rangos con --desde y --hasta.
 * - Los adjuntos no se descargan (sus enlaces vencen): quedan sus nombres en el historial.
 */
const fs = require('node:fs');

const [domain, out] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !String(all[i - 1] || '').startsWith('--'));
const opt = (name) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : undefined; };
const key = process.env.FRESHDESK_API_KEY;
if (!domain || !out || !key) { console.error('Uso: $env:FRESHDESK_API_KEY=... ; node descargar.cjs <subdominio> <salida.json> [--desde AAAA-MM-DD] [--hasta AAAA-MM-DD]'); process.exit(2); }
const base = `https://${domain.replace(/\.freshdesk\.com.*/, '')}.freshdesk.com/api/v2`;
const auth = 'Basic ' + Buffer.from(`${key}:X`).toString('base64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(`${base}${path}`, { headers: { Authorization: auth, 'Content-Type': 'application/json' } });
    if (res.status === 429) { const wait = Number(res.headers.get('retry-after') || 60); console.log(`  límite de consultas: espera ${wait} s`); await sleep((wait + 1) * 1000); continue; }
    if (res.status >= 500) { await sleep(3000 * (attempt + 1)); continue; }
    if (res.status === 401 || res.status === 403) throw new Error('Freshdesk rechazó la clave de API (401/403). Revise la clave y que el usuario sea administrador.');
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Freshdesk respondió ${res.status} en ${path}: ${(await res.text()).slice(0, 200)}`);
    return res.json();
  }
  throw new Error(`Sin respuesta estable de Freshdesk en ${path}`);
}
async function all(path, max = 300) {
  const rows = [];
  for (let page = 1; page <= max; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const chunk = await api(`${path}${sep}per_page=100&page=${page}`);
    if (!chunk || !chunk.length) break;
    rows.push(...chunk);
    if (chunk.length < 100) break;
  }
  return rows;
}
const STATUS = { 2: 'Abierto', 3: 'Pendiente', 4: 'Resuelto', 5: 'Cerrado' };
const SOURCE = { 1: 'Correo', 2: 'Portal', 3: 'Teléfono', 7: 'Chat', 9: 'Widget', 10: 'Correo saliente' };

(async () => {
  const people = new Map();
  for (const a of await all('/agents')) people.set(a.id, { nombre: a.contact?.name || '', correo: (a.contact?.email || '').toLowerCase() });
  const groups = new Map((await all('/groups')).map((g) => [g.id, g.name]));
  console.log(`Agentes: ${people.size}. Grupos: ${groups.size}.`);

  const since = opt('desde') || '2000-01-01';
  const until = opt('hasta') ? new Date(`${opt('hasta')}T23:59:59Z`) : null;
  const partial = `${out}.parcial`;
  const done = fs.existsSync(partial) ? JSON.parse(fs.readFileSync(partial, 'utf8')) : [];
  const doneIds = new Set(done.map((t) => String(t.id)));
  if (done.length) console.log(`Se retoma: ${done.length} tickets ya descargados.`);

  const tickets = [];
  for (let page = 1; page <= 300; page++) {
    const chunk = await api(`/tickets?include=requester,stats,description&updated_since=${encodeURIComponent(`${since}T00:00:00Z`)}&order_by=created_at&order_type=asc&per_page=100&page=${page}`);
    if (!chunk || !chunk.length) break;
    tickets.push(...chunk);
    if (chunk.length < 100) break;
  }
  const list = tickets.filter((t) => !until || new Date(t.created_at) <= until);
  console.log(`Tickets a descargar: ${list.length}.`);

  const result = [...done];
  let n = 0;
  for (const t of list) {
    if (doneIds.has(String(t.id))) continue;
    const conv = await all(`/tickets/${t.id}/conversations`, 30);
    result.push({
      id: t.id, asunto: t.subject, descripcion: t.description_text || t.description || '', estado: STATUS[t.status] ? STATUS[t.status] : String(t.status), prioridad: t.priority,
      tipo: t.type || '', origen: SOURCE[t.source] || String(t.source ?? ''), grupo: groups.get(t.group_id) || '', etiquetas: t.tags || [],
      solicitante: { nombre: t.requester?.name || '', correo: (t.requester?.email || '').toLowerCase(), telefono: t.requester?.phone || t.requester?.mobile || '' },
      agente: people.get(t.responder_id) || {},
      creado: t.created_at, actualizado: t.updated_at, vence: t.due_by || null, primeraRespuesta: t.stats?.first_responded_at || null, resuelto: t.stats?.resolved_at || null, cerrado: t.stats?.closed_at || null,
      adjuntos: (t.attachments || []).map((a) => ({ nombre: a.name, tamano: a.size })),
      conversaciones: conv.map((c) => ({
        id: c.id, privada: !!c.private, entrante: !!c.incoming,
        autor: c.incoming ? { nombre: t.requester?.name || '', correo: (c.from_email || t.requester?.email || '').toLowerCase().replace(/^.*<(.+)>$/, '$1') } : people.get(c.user_id) || { correo: (c.from_email || '').toLowerCase().replace(/^.*<(.+)>$/, '$1') },
        texto: c.body_text || c.body || '', creado: c.created_at, adjuntos: (c.attachments || []).map((a) => ({ nombre: a.name, tamano: a.size })),
      })),
    });
    if (++n % 50 === 0) { fs.writeFileSync(partial, JSON.stringify(result)); console.log(`  ${result.length}/${list.length + done.length}`); }
  }
  fs.mkdirSync(require('node:path').dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ tickets: result }, null, 1));
  if (fs.existsSync(partial)) fs.unlinkSync(partial);
  console.log(`Listo: ${result.length} tickets en ${out}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
