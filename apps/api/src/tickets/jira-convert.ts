/**
 * Convierte la exportación CSV de Jira (proyecto de soporte) al formato normalizado que lee `importFreshdesk`
 * (con `origin: JIRA_ORIGIN`). Es una función pura: no toca la base de datos. Ver docs/mesa-de-ayuda.md.
 *
 * Por defecto: se omiten los correos automáticos (boletines, notificaciones), se tapan las claves provisorias y se
 * enmascaran los RUN, para que no queden credenciales ni datos personales en la mesa de ayuda.
 */
import { parseCsv } from '../users/csv';
import { norm } from './freshdesk-import';

export type JiraOptions = {
  /** Incluir los correos automáticos (boletines, notificaciones). */
  includeSpam?: boolean;
  /** 'enmascarar' (por defecto) deja solo el dígito verificador visible; 'completo' conserva el RUN. */
  rut?: 'enmascarar' | 'completo';
  /** Nombre de la persona en Jira -> RUN o correo en la plataforma (se pasa a `agentes` del mapeo). */
  agentes?: Record<string, string>;
};

export type JiraConversion = {
  tickets: Record<string, unknown>[];
  /** Nombres de tipo de solicitud usados por la clasificación (deben existir en la cola de destino). */
  categories: string[];
  skippedSpam: { key: string; sender: string }[];
  redactions: number;
  unparsed: { key: string; message: string }[];
};

/** Autores que no cuentan como primera respuesta de una persona del equipo. */
export const AUTOMATION = new Set(['Automatización de Jira', 'Jira']);
const SPAM_SENDER = /^(seminarios|compras|message|notifications?|no-?reply|noreply|cloud_noreply|mailer-daemon|postmaster)@/i;
export const JIRA_FALLBACK_CATEGORY = 'Importado de Jira';

const MONTHS: Record<string, number> = { ene: 0, feb: 1, mar: 2, abr: 3, may: 4, jun: 5, jul: 6, ago: 7, sep: 8, set: 8, oct: 9, nov: 10, dic: 11 };
const tzOffsetMinutes = (utc: number) => {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(utc));
  const g = (t: string) => Number(p.find((x) => x.type === t)!.value);
  return (Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - utc) / 60000;
};
/** «06/abr/26 11:35 AM» (hora de Chile) -> ISO UTC. Devuelve null si no se entiende. */
export function parseJiraDate(raw: string): string | null {
  const m = /^\s*(\d{1,2})\/([A-Za-zñÑ]{3,4})\.?\/(\d{2,4})\s+(\d{1,2}):(\d{2})\s*([AP]M)?\s*$/i.exec(raw ?? '');
  if (!m) return null;
  const month = MONTHS[norm(m[2]).slice(0, 3)];
  if (month === undefined) return null;
  let h = Number(m[4]);
  if (m[6]) { const pm = m[6].toUpperCase() === 'PM'; if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const local = Date.UTC(year, month, Number(m[1]), h, Number(m[5]));
  let utc = local - tzOffsetMinutes(local) * 60000;
  utc = local - tzOffsetMinutes(utc) * 60000;
  return new Date(utc).toISOString();
}

/** Marcado wiki de Jira -> texto plano. */
export function jiraToText(src: string): string {
  return src
    .replace(/\r\n?/g, '\n')
    .replace(/\{adf(:[^}]*)?\}[\s\S]*?\{adf\}/gi, '')
    .replace(/\{color(:[^}]*)?\}/gi, '')
    .replace(/\{(quote|noformat|code(:[^}]*)?|panel(:[^}]*)?)\}/gi, '')
    .replace(/!([^!\n|]+)(\|[^!\n]*)?!/g, (_m, f: string) => `[imagen: ${f.trim()}]`)
    .replace(/\[([^\]|\n]+)\|(?:mailto:)?([^\]\n]+)\]/g, (_m, t: string, u: string) => (t.trim() === u.replace(/^mailto:/, '').trim() ? t.trim() : `${t.trim()} (${u.trim()})`))
    .replace(/\[(mailto:)?([^\]\s]+@[^\]\s]+)\]/g, '$2')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/[\u200b-\u200f\u2060\ufeff\u034f\u00ad\u200c]/g, '')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ')
    .trim();
}

const SECRETS: RegExp[] = [
  /(clave|contraseña|contrasena|password)\s+(provisoria|provisional|temporal|inicial)\s*[:=]?\s*\S+/gi,
  /(nueva\s+(clave|contraseña|contrasena)\s+(es|sera|será)\s*[:=]?\s*)\S+/gi,
  /\b(Educ\+\+\d+|Alumno\+\+\d+|slep\d{4}|235689)\b/g,
];
const RUT = /\b(\d{1,2})\.?(\d{3})\.?(\d{3})-([\dkK])\b/g;
export function redact(text: string, rut: 'enmascarar' | 'completo', counter?: { n: number }): string {
  let out = text;
  for (const re of SECRETS) out = out.replace(re, (m, a) => { if (counter) counter.n++; return /^(clave|contraseña|contrasena|password)/i.test(m) ? `${a} provisoria: [oculta]` : /^nueva/i.test(m) ? `${a}[oculta]` : '[clave oculta]'; });
  if (rut === 'enmascarar') out = out.replace(RUT, (_m, _a, _b, _c, dv: string) => { if (counter) counter.n++; return `**.***.***-${dv}`; });
  return out;
}

/** Clasificación por palabras clave en el asunto y la descripción -> tipo de solicitud de la cola TI. */
export function classify(subject: string, body: string): string {
  const s = norm(subject), t = `${s} ${norm(body).slice(0, 1500)}`;
  const has = (...w: RegExp[]) => w.some((r) => r.test(t));
  const hasS = (...w: RegExp[]) => w.some((r) => r.test(s));
  if (hasS(/intranet/)) return 'Clave o consulta de la intranet';
  if (hasS(/\b(creacion|crear|alta)\b.*\b(correo|cuenta|usuario)/, /\b(correo|cuenta)\b.*\b(nuevo|nueva)/, /ingreso.*(funcionario|nuevo)/)) return 'Creación de cuentas';
  if (hasS(/\b(clave|contrasena|password)/, /restablec/, /recuperar.*(cuenta|acceso)/, /verificacion|codigo de|bloquead/)) return 'Restablecer o cambiar contraseña';
  if (hasS(/unidad organizativa|cambio de (area|unidad|cargo)/)) return 'Cuenta, clave o acceso';
  if (hasS(/office|microsoft|licencia|365|word|excel|teams/)) return 'Office y licencias Microsoft';
  if (hasS(/visita|terreno|establecimiento/)) return 'Visita técnica a establecimiento';
  if (hasS(/internet|\bred\b|wifi|wi-fi|conectividad|sin conexion/)) return 'Internet o red';
  if (hasS(/impresora|notebook|computador|pc\b|equipo|proyector|monitor|teclado|mouse|toner/)) return 'Equipo con falla';
  if (hasS(/instal|programa|software|licencia/)) return 'Instalación de software';
  if (hasS(/correo|e-?mail|usuario|habilitacion|acceso/) && hasS(/solicit|crea|creacion|asign|habilit|nuevo|estudiante|alumno/)) return 'Creaci\u00f3n de cuentas';
  if (hasS(/correo|organizacion|lista de correo|retiro|cuenta/)) return 'Cuenta, clave o acceso';
  if (hasS(/camara|telefono|tableta|tablet|audio|sonido|pantalla/)) return 'Equipo con falla';
  if (has(/intranet/)) return 'Clave o consulta de la intranet';
  if (has(/\b(clave|contrasena)\b/)) return 'Restablecer o cambiar contraseña';
  return 'Otra consulta de TI';
}

const idOf = (s: string) => s.replace(/^.*:/, '').trim();
const prettyName = (email: string) => email.split('@')[0].split(/[._-]+/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join(' ');

export function convertJira(csv: string, opts: JiraOptions = {}): JiraConversion {
  const { header, rows } = parseCsv(csv);
  const all = (n: string) => header.map((h, i) => (h === n ? i : -1)).filter((i) => i >= 0);
  const one = (n: string) => { const i = all(n)[0]; if (i === undefined) throw new Error(`El CSV no tiene la columna «${n}». ¿Es una exportación de Jira con todos los campos?`); return i; };
  const C = {
    summary: one('resumen'), key: one('clave de incidencia'), status: one('estado'), priority: one('prioridad'), resolution: all('resolucion')[0],
    assignee: one('persona asignada'), assigneeId: one('id de la persona asignada'), reporter: one('informador'), reporterId: one('id del informador'),
    creator: all('creador')[0], creatorId: all('id del creador')[0],
    created: one('creada'), updated: one('actualizada'), resolved: all('resuelta')[0], due: all('fecha de vencimiento')[0], desc: one('descripcion'),
  };
  const commentCols = all('comentario');
  const attachCols = all('adjunto');
  const rut = opts.rut ?? 'enmascarar';
  const counter = { n: 0 };
  const agentNames = new Map<string, string>();
  for (const r of rows) {
    const id = idOf(r.cells[C.assigneeId] ?? ''), name = (r.cells[C.assignee] ?? '').trim();
    if (id && name) agentNames.set(id, name);
  }
  const out: JiraConversion = { tickets: [], categories: [], skippedSpam: [], redactions: 0, unparsed: [] };
  const cats = new Set<string>();
  for (const r of rows) {
    const cell = (i: number | undefined) => (i === undefined ? '' : (r.cells[i] ?? '').trim());
    const key = cell(C.key);
    const reporter = cell(C.reporter);
    const reporterId = idOf(cell(C.reporterId));
    const isEmail = reporter.includes('@');
    if (!opts.includeSpam && SPAM_SENDER.test(reporter)) { out.skippedSpam.push({ key, sender: reporter }); continue; }
    const created = parseJiraDate(cell(C.created));
    if (!created) { out.unparsed.push({ key, message: `Fecha de creación no válida: «${cell(C.created)}»` }); continue; }
    const subject = jiraToText(cell(C.summary)).replace(/^(re|rv|fwd?|fw|rev)\s*:\s*/gi, '').trim() || key;
    const description = redact(jiraToText(cell(C.desc)), rut, counter);
    const category = classify(subject, description);
    cats.add(category);
    const comments = commentCols.map((i) => r.cells[i] ?? '').filter((c) => c.trim()).map((raw) => {
      const m = /^(\d{1,2}\/[^;]+?);([^;]*);([\s\S]*)$/.exec(raw);
      if (!m) return null;
      const accountId = idOf(m[2]);
      const mine = accountId === reporterId;
      const agent = agentNames.get(accountId);
      const text = redact(jiraToText(m[3]), rut, counter);
      return {
        privada: false, entrante: mine, texto: text, creado: parseJiraDate(m[1]),
        autor: mine ? { nombre: isEmail ? prettyName(reporter) : reporter, correo: isEmail ? reporter.toLowerCase() : '' } : { nombre: agent ?? (accountId.startsWith('90b1d340') ? 'Automatización de Jira' : 'Jira'), correo: '' },
      };
    }).filter((c): c is NonNullable<typeof c> => !!c && !!c.texto);
    const attachments = attachCols.map((i) => r.cells[i] ?? '').filter(Boolean).map((a) => ({ nombre: (a.split(';')[2] ?? 'adjunto').trim(), tamano: null }));
    const assignee = cell(C.assignee);
    const resolution = cell(C.resolution);
    out.tickets.push({
      id: key, asunto: subject.slice(0, 300), descripcion: description, estado: cell(C.status), prioridad: cell(C.priority),
      tipo: category, origen: 'Correo (Jira)', grupo: 'SOPORTE TI (Jira)', etiquetas: resolution ? [`Resolución en Jira: ${resolution}`] : [],
      solicitante: isEmail ? { nombre: prettyName(reporter), correo: reporter.toLowerCase() } : { nombre: reporter, correo: '' },
      agente: assignee ? { nombre: assignee, correo: '' } : {},
      creado: created, actualizado: parseJiraDate(cell(C.updated)), vence: parseJiraDate(cell(C.due)), resuelto: parseJiraDate(cell(C.resolved)), cerrado: parseJiraDate(cell(C.resolved)),
      primeraRespuesta: comments.find((c) => !c.entrante && !AUTOMATION.has(c.autor.nombre) && c.creado)?.creado ?? null,
      adjuntos: attachments, conversaciones: comments,
    });
  }
  out.categories = [...cats];
  out.redactions = counter.n;
  return out;
}
