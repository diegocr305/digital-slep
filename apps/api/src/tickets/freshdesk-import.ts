/**
 * Importación de tickets antiguos desde Freshdesk a la Mesa de ayuda.
 * Recibe un archivo normalizado (lo generan tools/freshdesk/descargar.cjs o convertir-csv.cjs) y un mapeo, y crea los
 * tickets con su historial, fechas originales y solicitante. No envía correos ni avisos. Repetirlo no duplica nada
 * (clave: source FRESHDESK + externalId). Ver docs/freshdesk-importacion.md.
 */
import { createHash } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { PrismaService } from '../prisma/prisma.service';
import { TicketSlaService } from './tickets.sla';

const text = (max: number) => z.string().max(max).nullish().transform((v) => (v ?? '').trim());
const id = z.union([z.string(), z.number()]).transform((v) => String(v).trim());
const date = z.string().trim().nullish().transform((v) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : null; });
const person = z.object({ nombre: text(200), correo: text(200).transform((v) => v.toLowerCase()), telefono: text(60).optional() }).partial().default({});
const conversation = z.object({
  id: id.optional(), privada: z.boolean().default(false), entrante: z.boolean().default(false), autor: person,
  texto: text(60000), creado: date, adjuntos: z.array(z.object({ nombre: text(255), tamano: z.number().nullish() })).default([]),
});
export const ticketSchema = z.object({
  id, asunto: text(300), descripcion: text(60000), estado: z.union([z.string(), z.number()]).transform(String), prioridad: z.union([z.string(), z.number()]).nullish().transform((v) => (v == null ? '' : String(v))),
  tipo: text(200), origen: text(60), grupo: text(200), etiquetas: z.array(z.string()).default([]), solicitante: person, agente: person,
  creado: date, actualizado: date, vence: date, primeraRespuesta: date, resuelto: date, cerrado: date,
  adjuntos: z.array(z.object({ nombre: text(255), tamano: z.number().nullish() })).default([]), conversaciones: z.array(conversation).default([]),
});
export type FdTicket = z.infer<typeof ticketSchema>;
export const fileSchema = z.object({ tickets: z.array(z.unknown()) });

export const mappingSchema = z.object({
  /** Código de la cola de destino (por ejemplo TI). */
  cola: z.string().trim().min(1),
  /** Tipo de solicitud (nombre) para los tickets cuyo «tipo» de Freshdesk no está en `tipos`. Si no existe se crea «Importado de Freshdesk», inactivo. */
  categoriaPorDefecto: z.string().trim().min(1).optional(),
  /** Tipo de Freshdesk -> nombre de tipo de solicitud de la cola. */
  tipos: z.record(z.string(), z.string()).default({}),
  /** Ajustes a los estados y prioridades de Freshdesk (clave en minúsculas, sin tildes). */
  estados: z.record(z.string(), z.enum(['NUEVO', 'EN_CURSO', 'EN_ESPERA', 'RESUELTO', 'CERRADO', 'CANCELADO'])).default({}),
  prioridades: z.record(z.string(), z.enum(['BAJA', 'MEDIA', 'ALTA', 'URGENTE'])).default({}),
  /** Correo (o nombre, si el CSV no trae correo) del agente en Freshdesk -> RUN o correo de la persona en la plataforma, cuando no coinciden. Sin esto se busca por correo y luego por nombre completo único. */
  agentes: z.record(z.string(), z.string()).default({}),
  /** mantener: los tickets abiertos siguen abiertos. cerrar: se importan como cerrados. */
  abiertos: z.enum(['mantener', 'cerrar']).default('mantener'),
});
export type FdMapping = z.infer<typeof mappingSchema>;

export const norm = (s: unknown) => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
const STATUS: Record<string, string> = {
  '2': 'EN_CURSO', open: 'EN_CURSO', abierto: 'EN_CURSO', abierta: 'EN_CURSO',
  '3': 'EN_ESPERA', pending: 'EN_ESPERA', pendiente: 'EN_ESPERA',
  '4': 'RESUELTO', resolved: 'RESUELTO', resuelto: 'RESUELTO', resuelta: 'RESUELTO',
  '5': 'CERRADO', finalizada: 'CERRADO', finalizado: 'CERRADO', closed: 'CERRADO', cerrado: 'CERRADO', cerrada: 'CERRADO',
  '6': 'EN_ESPERA', '7': 'EN_ESPERA', 'waiting on customer': 'EN_ESPERA', 'waiting on third party': 'EN_ESPERA',
  'esperando al cliente': 'EN_ESPERA', 'esperando respuesta del cliente': 'EN_ESPERA', 'esperando a un tercero': 'EN_ESPERA', 'en espera': 'EN_ESPERA',
};
const PRIORITY: Record<string, string> = { '1': 'BAJA', low: 'BAJA', lowest: 'BAJA', baja: 'BAJA', '2': 'MEDIA', medium: 'MEDIA', media: 'MEDIA', '3': 'ALTA', high: 'ALTA', highest: 'URGENTE', alta: 'ALTA', '4': 'URGENTE', urgent: 'URGENTE', urgente: 'URGENTE' };
const lookup = (custom: Record<string, string>, base: Record<string, string>, raw: string) => {
  const k = norm(raw);
  const c = Object.entries(custom).find(([key]) => norm(key) === k);
  return c?.[1] ?? base[k] ?? null;
};
export const statusOf = (m: FdMapping, raw: string) => lookup(m.estados, STATUS, raw);
export const priorityOf = (m: FdMapping, raw: string) => (raw ? lookup(m.prioridades, PRIORITY, raw) : 'MEDIA');

/** Texto plano a partir del HTML que entrega Freshdesk. */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n').replace(/<li[^>]*>/gi, '- ')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
const clean = (s: string) => (/<[a-z!/][^>]*>/i.test(s) ? htmlToText(s) : s.trim());

export type Problem = { ticket: string; message: string };
export type ImportReport = {
  total: number; created: number; existing: number; skipped: number; messages: number; newRequesters: number; matchedRequesters: number; matchedAgents: number;
  unmatchedAgents: Record<string, number>; unmappedTypes: Record<string, number>; problems: Problem[];
};

/** Origen del archivo. Freshdesk (por defecto) conserva el c\u00f3digo FD-<id>; Jira recibe c\u00f3digos correlativos MA-AAAA-NNNN. */
export type ImportOrigin = { source: string; userSource: string; runPrefix: string; label: string; codes: 'original' | 'correlative'; fallbackCategory: string; auditAction: string };
export const FRESHDESK_ORIGIN: ImportOrigin = { source: 'FRESHDESK', userSource: 'freshdesk', runPrefix: 'FD-', label: 'Freshdesk', codes: 'original', fallbackCategory: 'Importado de Freshdesk', auditAction: 'tickets.import.freshdesk' };
export const JIRA_ORIGIN: ImportOrigin = { source: 'JIRA', userSource: 'jira', runPrefix: 'JI-', label: 'Jira', codes: 'correlative', fallbackCategory: 'Importado de Jira', auditAction: 'tickets.import.jira' };
async function nextCode(tx: Prisma.TransactionClient, year: number) {
  const c = await tx.ticketCounter.upsert({ where: { year }, create: { year, last: 1 }, update: { last: { increment: 1 } } });
  return `MA-${year}-${String(c.last).padStart(4, '0')}`;
}
type Planned = { t: FdTicket; categoryName: string | null; status: string; priority: string; agentKey: string | null };

export async function importFreshdesk(prisma: PrismaClient, raw: unknown, mappingRaw: unknown, opts: { apply: boolean; actorId: string; origin?: ImportOrigin }): Promise<ImportReport> {
  const origin = opts.origin ?? FRESHDESK_ORIGIN;
  const mapping = mappingSchema.parse(mappingRaw);
  const file = fileSchema.parse(raw);
  const rep: ImportReport = { total: file.tickets.length, created: 0, existing: 0, skipped: 0, messages: 0, newRequesters: 0, matchedRequesters: 0, matchedAgents: 0, unmatchedAgents: {}, unmappedTypes: {}, problems: [] };
  const queue = await prisma.ticketQueue.findUnique({ where: { code: mapping.cola }, include: { categories: true } });
  if (!queue) throw new Error(`La cola «${mapping.cola}» no existe`);
  const catByName = new Map(queue.categories.map((c) => [norm(c.name), c]));
  for (const [fd, name] of Object.entries(mapping.tipos)) if (!catByName.has(norm(name))) throw new Error(`El tipo de solicitud «${name}» (mapeado desde «${fd}») no existe en la cola ${queue.code}`);
  if (mapping.categoriaPorDefecto && !catByName.has(norm(mapping.categoriaPorDefecto))) throw new Error(`El tipo por defecto «${mapping.categoriaPorDefecto}» no existe en la cola ${queue.code}`);

  const users = await prisma.user.findMany({ select: { id: true, run: true, email: true, fullName: true, active: true, source: true } });
  const byEmail = new Map<string, string>();
  const rank = (u: { active: boolean; source: string }) => (u.active ? 2 : 0) + (u.source === origin.userSource ? 0 : 1);
  for (const u of [...users].sort((a, b) => rank(a) - rank(b))) if (u.email) byEmail.set(u.email.toLowerCase(), u.id);
  const byRun = new Map(users.map((u) => [u.run.toLowerCase(), u.id]));
  const existingIds = new Set((await prisma.ticket.findMany({ where: { source: origin.source }, select: { externalId: true } })).map((t) => t.externalId));
  // Plazos de la mesa: horario de la cola, feriados y política por prioridad, como un ticket creado en esa fecha. Así lo importado no figura vencido solo porque no trae plazo.
  const sla = new TicketSlaService(prisma as unknown as PrismaService);
  const calendar = await sla.calendarFor(queue.id);
  const requesterCache = new Map<string, string>();
  let fallbackCategory: { id: string } | null = null;
  const seen = new Set<string>();

  const nameCount = new Map<string, string[]>();
  for (const u of users) if (u.active && u.source !== origin.userSource && u.source !== 'cargo') nameCount.set(norm(u.fullName), [...(nameCount.get(norm(u.fullName)) ?? []), u.id]);
  const resolveAgent = (key: string) => {
    if (!key) return null;
    const alias = Object.entries(mapping.agentes).find(([k]) => norm(k) === norm(key))?.[1];
    const target = alias ?? key;
    const found = byRun.get(target.toLowerCase()) ?? byEmail.get(target.toLowerCase());
    if (found) return found;
    const names = nameCount.get(norm(target));
    return names?.length === 1 ? names[0] : null;
  };
  const requesterOf = async (p: FdTicket['solicitante'], dry: boolean) => {
    const email = (p.correo ?? '').toLowerCase();
    const nameKey = norm(p.nombre ?? '');
    const key = email || (nameKey ? 'n:' + nameKey : '__none__');
    const hit = requesterCache.get(key) ?? (email ? byEmail.get(email) : undefined);
    if (hit) { if (!requesterCache.has(key)) { rep.matchedRequesters++; requesterCache.set(key, hit); } return hit; }
    rep.newRequesters++;
    if (dry) { requesterCache.set(key, 'dry'); return 'dry'; }
    const run = email || nameKey ? `${origin.runPrefix}${createHash('sha1').update(email || 'n:' + nameKey).digest('hex').slice(0, 12)}` : `${origin.runPrefix}DESCONOCIDO`;
    const u = await prisma.user.upsert({
      where: { run }, update: {},
      create: { run, fullName: (p.nombre || email || `Solicitante sin identificar (${origin.label})`).slice(0, 200), email: email || null, position: `Solicitante importado de ${origin.label}`, active: false, source: origin.userSource },
    });
    requesterCache.set(key, u.id);
    if (email) byEmail.set(email, u.id);
    return u.id;
  };

  const plan: Planned[] = [];
  for (const rawTicket of file.tickets) {
    const parsed = ticketSchema.safeParse(rawTicket);
    const label = String((rawTicket as { id?: unknown })?.id ?? '?');
    if (!parsed.success) { rep.skipped++; rep.problems.push({ ticket: label, message: `Formato no válido: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}` }); continue; }
    const t = parsed.data;
    if (seen.has(t.id)) { rep.skipped++; rep.problems.push({ ticket: t.id, message: 'ID repetido en el archivo' }); continue; }
    seen.add(t.id);
    if (existingIds.has(t.id)) { rep.existing++; continue; }
    const status = statusOf(mapping, t.estado);
    const priority = priorityOf(mapping, t.prioridad);
    if (!status) { rep.skipped++; rep.problems.push({ ticket: t.id, message: `Estado sin equivalencia: «${t.estado}» (agréguelo a «estados» del mapeo)` }); continue; }
    if (!priority) { rep.skipped++; rep.problems.push({ ticket: t.id, message: `Prioridad sin equivalencia: «${t.prioridad}» (agréguela a «prioridades»)` }); continue; }
    if (!t.creado) { rep.skipped++; rep.problems.push({ ticket: t.id, message: 'Sin fecha de creación' }); continue; }
    const mapped = Object.entries(mapping.tipos).find(([k]) => norm(k) === norm(t.tipo))?.[1] ?? null;
    if (!mapped && t.tipo) rep.unmappedTypes[t.tipo] = (rep.unmappedTypes[t.tipo] ?? 0) + 1;
    plan.push({ t, categoryName: mapped ?? mapping.categoriaPorDefecto ?? null, status, priority, agentKey: t.agente.correo || t.agente.nombre || null });
  }
  // Con códigos correlativos, el número sigue el orden en que se crearon los tickets.
  if (origin.codes === 'correlative') plan.sort((a, b) => a.t.creado!.getTime() - b.t.creado!.getTime());
  for (const p of plan) {
    const a = p.agentKey ? resolveAgent(p.agentKey) : null;
    if (a) rep.matchedAgents++; else if (p.agentKey) rep.unmatchedAgents[p.agentKey] = (rep.unmatchedAgents[p.agentKey] ?? 0) + 1;
  }

  for (const p of plan) {
    const { t } = p;
    try {
      const requesterId = await requesterOf(t.solicitante, !opts.apply);
      rep.messages += t.conversaciones.length + 1;
      if (!opts.apply) { rep.created++; continue; }
      let categoryId = p.categoryName ? catByName.get(norm(p.categoryName))?.id : undefined;
      if (!categoryId) {
        if (!fallbackCategory) {
          const f = await prisma.ticketCategory.upsert({ where: { queueId_name: { queueId: queue.id, name: origin.fallbackCategory } }, update: {}, create: { queueId: queue.id, name: origin.fallbackCategory, active: false, description: `Tickets antiguos de ${origin.label} sin tipo equivalente. No se ofrece al solicitar.` } });
          fallbackCategory = { id: f.id };
        }
        categoryId = fallbackCategory.id;
      }
      const agentId = p.agentKey ? resolveAgent(p.agentKey) : null;
      const agentReplied = t.conversaciones.some((c) => !c.entrante && !c.privada);
      let status = p.status;
      if (status === 'EN_CURSO' && !agentId && !agentReplied) status = 'NUEVO';
      const wasOpen = ['NUEVO', 'EN_CURSO', 'EN_ESPERA'].includes(status);
      const closeNow = mapping.abiertos === 'cerrar' && wasOpen;
      if (closeNow) status = 'CERRADO';
      const lastActivity = (t.actualizado ?? t.creado)!;
      const body = [
        `Ticket #${t.id} importado de ${origin.label}.`, t.tipo && `Tipo: ${t.tipo}.`, t.grupo && `Grupo: ${t.grupo}.`, t.origen && `Origen: ${t.origen}.`,
        t.etiquetas.length ? `Etiquetas: ${t.etiquetas.join(', ')}.` : '', t.agente.nombre || t.agente.correo ? `Agente en ${origin.label}: ${[t.agente.nombre, t.agente.correo && `<${t.agente.correo}>`].filter(Boolean).join(' ')}.` : '',
        t.adjuntos.length ? `Adjuntos originales (no importados): ${t.adjuntos.map((a) => a.nombre).join(', ')}.` : '', closeNow ? 'Se importó como cerrado por decisión de la migración; el estado original era abierto.' : '',
      ].filter(Boolean).join(' ');
      const entries: Prisma.TicketEntryCreateManyInput[] = [{ ticketId: '', kind: 'EVENT', body, createdAt: t.creado!, authorLabel: `Importación de ${origin.label}`, data: { freshdeskImport: true, origin: origin.source } }];
      const sorted = [...t.conversaciones].sort((a, b) => (a.creado?.getTime() ?? 0) - (b.creado?.getTime() ?? 0));
      for (const c of sorted) {
        const atts = c.adjuntos.length ? `\n\n[Adjuntos originales no importados: ${c.adjuntos.map((a) => a.nombre).join(', ')}]` : '';
        const author = c.entrante ? (c.autor.correo ? byEmail.get(c.autor.correo) : undefined) : resolveAgent(c.autor.correo || c.autor.nombre || '') ?? undefined;
        entries.push({
          ticketId: '', kind: c.privada ? 'INTERNAL' : 'PUBLIC', body: (clean(c.texto) || '(sin texto)') + atts, createdAt: c.creado ?? t.creado!, authorId: author ?? null,
          authorLabel: author ? null : c.autor.nombre || c.autor.correo || (c.entrante ? 'Solicitante' : `Agente (${origin.label})`),
        });
      }
      const done = t.cerrado ?? t.resuelto;
      const cat = queue.categories.find((c) => c.id === categoryId) ?? { useOwnSla: false, slaHours: 0 };
      const due = await sla.dueDates({ createdAt: t.creado!, queueId: queue.id, priority: p.priority, slaPausedMin: 0 }, cat, calendar);
      await prisma.$transaction(async (tx) => {
        const ticket = await tx.ticket.create({
          data: {
            code: origin.codes === 'correlative' ? await nextCode(tx, t.creado!.getFullYear()) : `FD-${t.id}`, queueId: queue.id, categoryId: categoryId!, title: (t.asunto || `Ticket ${t.id}`).slice(0, 300), description: clean(t.descripcion) || '(sin descripción)',
            priority: p.priority, status, requesterId, assigneeId: agentId, slaDueAt: t.vence ?? due.slaDueAt, firstResponseDueAt: due.firstResponseDueAt, firstResponseAt: t.primeraRespuesta, resolvedAt: status === 'RESUELTO' || status === 'CERRADO' ? t.resuelto ?? done ?? null : null,
            closedAt: status === 'CERRADO' ? (closeNow ? new Date() : t.cerrado ?? lastActivity) : null, createdAt: t.creado!, updatedAt: closeNow ? new Date() : lastActivity, source: origin.source, externalId: t.id,
            externalRequester: { name: t.solicitante.nombre ?? null, email: t.solicitante.correo ?? null, phone: t.solicitante.telefono ?? null },
          },
        });
        await tx.ticketEntry.createMany({ data: entries.map((e) => ({ ...e, ticketId: ticket.id })) });
      });
      rep.created++;
    } catch (e) {
      rep.skipped++;
      rep.problems.push({ ticket: t.id, message: e instanceof Error ? e.message.split('\n').pop()!.slice(0, 200) : 'Error desconocido' });
    }
  }
  if (opts.apply) {
    await prisma.auditEvent.create({ data: { actorId: opts.actorId, action: origin.auditAction, entity: 'TicketQueue', entityId: queue.id, diff: { created: rep.created, existing: rep.existing, skipped: rep.skipped, newRequesters: rep.newRequesters } } });
  }
  return rep;
}
