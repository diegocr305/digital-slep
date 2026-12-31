import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isSchoolOnly } from '@slep/shared';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth';
import { ModuleAccessService } from '../catalog/modules.module';
import { MAX_TICKET_FILES, maxFor, safeName, sniffTicketEvidence } from '../common/evidence';
import { MonthlyReport, buildMonthlyWorkbook } from './tickets.workbook';
import { parse } from '../common/zod';
import { Notice, NotifyService } from '../notifications/notify.service';
import { PrismaService } from '../prisma/prisma.service';
import { DOCUMENT_STORAGE, DocumentStorage, sha256 } from '../storage/storage';
import { businessMinutesBetween } from './business-time';
import { CaseRow, caseRow, casesWorkbook, slaStats } from './ticket-cases';
import { DEFAULT_SIGNATURE, SIGNATURE_SEPARATOR, SecretData, countSecretTokens, generatePassword, protectSecrets, purgeExpired, renderVariables, revealSecrets } from './reply-text';
import { FieldDef, answerVars, fieldsSchema, validateAnswers } from './ticket-fields';
import { DEFAULT_SLA } from './tickets.defaults';
import { PRIORITIES, TicketSlaService } from './tickets.sla';
/** Qué tipos de solicitud ve cada perfil: el personal de establecimientos ve los suyos y el resto los internos. */
const audiencesFor = (u?: AuthUser): string[] => (u && isSchoolOnly(u.roles) ? ['ESTABLECIMIENTO', 'AMBOS'] : ['INTERNO', 'AMBOS']);

export const OPEN_STATUSES = ['NUEVO', 'EN_CURSO', 'EN_ESPERA', 'RESUELTO'] as const;
const WORKING = ['NUEVO', 'EN_CURSO', 'EN_ESPERA'];
const PAGE = 25;
const PRIORITY_RANK: Record<string, number> = { URGENTE: 0, ALTA: 1, MEDIA: 2, BAJA: 3 };

const createBody = z.object({
  categoryId: z.string().uuid(), title: z.string().trim().max(150).optional().default(''), description: z.string().trim().max(5000).optional().default(''),
  assetId: z.string().uuid().optional().or(z.literal('')), data: z.string().max(20_000).optional().default('{}'),
});
const optional = (re: RegExp) => z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(re).optional());
const caseFilterBody = z.object({ q: z.string().max(500).optional(), not: z.string().max(500).optional(), from: optional(/^\d{4}-\d{2}-\d{2}$/), to: optional(/^\d{4}-\d{2}-\d{2}$/), status: z.enum(['todas', 'abiertas', 'cerradas']).default('todas'), queueId: z.preprocess((v) => (v === '' ? undefined : v), z.string().uuid().optional()) });
/** Palabras separadas por coma, punto y coma o salto de línea (mínimo 2 letras, hasta 15). */
const splitWords = (s?: string) => [...new Set((s ?? '').split(/[,;\n]+/).map((w) => w.trim()).filter((w) => w.length >= 2))].slice(0, 15);
const commentBody = z.object({ body: z.string().trim().min(1).max(5000), internal: z.enum(['true', 'false']).optional() });
const replyBody = z.object({
  body: z.string().trim().min(1, 'Escriba el mensaje').max(5000), replyId: z.string().uuid().optional().or(z.literal('')), secrets: z.string().max(2000).optional().default('[]'),
  status: z.enum(['', 'EN_CURSO', 'EN_ESPERA', 'RESUELTO']).optional().default(''), signature: z.enum(['true', 'false']).optional().default('true'),
});
const actionBody = z.discriminatedUnion('action', [
  z.object({ action: z.literal('take') }),
  z.object({ action: z.literal('assign'), userId: z.string().uuid() }),
  z.object({ action: z.literal('status'), status: z.enum(['EN_CURSO', 'EN_ESPERA', 'RESUELTO', 'CERRADO']), note: z.string().trim().max(2000).optional() }),
  z.object({ action: z.literal('priority'), priority: z.enum(PRIORITIES) }),
  z.object({ action: z.literal('transfer'), categoryId: z.string().uuid(), note: z.string().trim().max(2000).optional() }),
  z.object({ action: z.literal('cancel'), note: z.string().trim().max(2000).optional() }),
  z.object({ action: z.literal('confirm'), rating: z.number().int().min(1).max(5).optional(), comment: z.string().trim().max(1000).optional() }),
  z.object({ action: z.literal('reopen'), note: z.string().trim().min(5).max(2000) }),
  z.object({ action: z.literal('merge'), targetCode: z.string().trim().min(5).max(30), note: z.string().trim().max(1000).optional() }),
]);
export const replyDef = z.object({
  title: z.string().trim().min(3).max(120), folder: z.string().trim().max(60).optional().default(''), body: z.string().trim().min(1).max(5000),
  action: z.enum(['NINGUNA', 'ESPERA', 'RESUELTO']).default('NINGUNA'), secretHours: z.number().int().min(1).max(168).default(24), active: z.boolean().default(true),
});

/** Qué cola y con qué alcance atiende una persona. */
interface AgentCtx { all: boolean; queues: Map<string, { role: string; scope: string; groups: string[] }> }

/** Texto de una respuesta para citarlo en el correo: sin saltos de línea de más y con tope de largo. */
const quoteOf = (text: string) => { const t = text.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim(); return t.length > 2500 ? `${t.slice(0, 2500).trimEnd()}…\n(Continúa en la plataforma)` : t; };
@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly modules: ModuleAccessService, private readonly sla: TicketSlaService,
    private readonly notify: NotifyService, @Inject(DOCUMENT_STORAGE) private readonly storage: DocumentStorage,
  ) {}

  // ---------- quién ve qué ----------
  private async ctx(u: AuthUser): Promise<AgentCtx> {
    const all = await this.modules.canUse(u, 'mesa_ayuda_admin');
    const rows = await this.prisma.ticketAgent.findMany({ where: { userId: u.id }, select: { queueId: true, role: true, scope: true } });
    const groups = rows.length ? await this.prisma.ticketGroupMember.findMany({ where: { userId: u.id, group: { active: true } }, select: { group: { select: { id: true, queueId: true } } } }) : [];
    return { all, queues: new Map(rows.map((r) => [r.queueId, { role: r.role, scope: r.scope, groups: groups.filter((g) => g.group.queueId === r.queueId).map((g) => g.group.id) }])) };
  }
  private isAgentAnywhere(c: AgentCtx) { return c.all || c.queues.size > 0; }
  /** Condición de Prisma con los tickets que la persona puede ver como agente; undefined = todos; null = ninguno. */
  private visibleWhere(c: AgentCtx, u: AuthUser): Prisma.TicketWhereInput | undefined | null {
    if (c.all) return undefined;
    if (!c.queues.size) return null;
    return {
      OR: [...c.queues].map(([queueId, q]) => {
        if (q.role === 'SUPERVISOR' || q.scope === 'TODOS') return { queueId };
        if (q.scope === 'GRUPO') return { queueId, OR: [{ assigneeId: u.id }, { groupId: null }, ...(q.groups.length ? [{ groupId: { in: q.groups } }] : [])] };
        return { queueId, assigneeId: u.id };
      }),
    };
  }
  private canSee(c: AgentCtx, u: AuthUser, t: { queueId: string; assigneeId: string | null; groupId: string | null }) {
    if (c.all) return true;
    const q = c.queues.get(t.queueId);
    if (!q) return false;
    if (q.role === 'SUPERVISOR' || q.scope === 'TODOS') return true;
    if (q.scope === 'GRUPO') return t.assigneeId === u.id || !t.groupId || q.groups.includes(t.groupId);
    return t.assigneeId === u.id;
  }
  private canWrite(c: AgentCtx, queueId: string) { return c.all || (c.queues.get(queueId)?.role ?? 'LECTOR') !== 'LECTOR'; }
  private isSupervisor(c: AgentCtx, queueId: string) { return c.all || c.queues.get(queueId)?.role === 'SUPERVISOR'; }

  private async nextCode(tx: Prisma.TransactionClient) {
    const year = new Date().getFullYear();
    const c = await tx.ticketCounter.upsert({ where: { year }, create: { year, last: 1 }, update: { last: { increment: 1 } } });
    return `MA-${year}-${String(c.last).padStart(4, '0')}`;
  }
  private asList(f: Express.Multer.File | Express.Multer.File[] | undefined) { return (Array.isArray(f) ? f : f ? [f] : []).filter((x) => x?.buffer?.length); }
  /** Valida y guarda todos los archivos de un envío (hasta MAX_TICKET_FILES). Si uno no sirve, no se guarda ninguno. */
  private async saveFiles(u: AuthUser, ticketId: string, input: Express.Multer.File | Express.Multer.File[] | undefined): Promise<string[]> {
    const files = this.asList(input);
    if (!files.length) return [];
    if (files.length > MAX_TICKET_FILES) throw new BadRequestException(`Puede adjuntar hasta ${MAX_TICKET_FILES} archivos por mensaje`);
    const checked = files.map((file) => {
      const type = sniffTicketEvidence(file.buffer);
      const name = safeName(file.originalname ?? 'archivo');
      if (!type) throw new BadRequestException(`«${name}»: formato no permitido. Use PDF, Word, Excel, PowerPoint, PNG, JPG, WebP o un video MP4, MOV o WebM`);
      if (file.size > maxFor(type)) throw new BadRequestException(`«${name}» supera ${type.startsWith('video/') ? '25' : '10'} MB`);
      return { file, type, name };
    });
    const ids: string[] = [];
    for (const { file, type, name } of checked) {
      const key = `mesa-ayuda/${ticketId}/${randomUUID()}-${name.replace(/ /g, '_')}`;
      await this.storage.put(key, file.buffer, type);
      ids.push((await this.prisma.evidenceFile.create({ data: { key, filename: name, contentType: type, size: file.size, sha256: sha256(file.buffer), uploadedById: u.id } })).id);
    }
    return ids;
  }
  // ---------- avisos (por correo cuando el buzón esté configurado; siempre quedan en la auditoría) ----------
  private notice(t: { id: string; code: string; title: string }, subject: string, title: string, intro: string[], extra: Partial<Notice> = {}): Notice {
    return { subject: `${t.code}: ${subject}`, title, intro, items: [`Solicitud ${t.code}`, t.title], steps: ['Ingresa a SLEP Digital con tu cuenta institucional o tu ClaveÚnica.', 'Abre la solicitud desde el botón o desde Mesa de ayuda.'], button: { label: 'Abrir la solicitud', to: `/mesa-ayuda/${t.id}` }, ...extra };
  }
  private async team(queueId: string, exclude: string[] = []) {
    const rows = await this.prisma.ticketAgent.findMany({ where: { queueId, role: { not: 'LECTOR' }, user: { active: true } }, select: { userId: true } });
    return rows.map((r) => r.userId).filter((x) => !exclude.includes(x));
  }

  // ---------- catálogo y creación ----------
  /** Lo que la persona puede elegir al solicitar: colas activas con sus categorías, sus campos y su plazo estimado. */
  async catalog(u?: AuthUser) {
    const queues = await this.prisma.ticketQueue.findMany({ where: { active: true }, orderBy: { name: 'asc' }, include: { categories: { where: { active: true, audience: { in: [...audiencesFor(u)] } }, orderBy: { name: 'asc' } }, sla: true } });
    return queues.filter((q) => q.categories.length).map((q) => ({
      id: q.id, code: q.code, name: q.name, description: q.description,
      categories: q.categories.map((c) => {
        const p = q.sla.find((s) => s.priority === c.priority) ?? DEFAULT_SLA.find((s) => s.priority === c.priority) ?? DEFAULT_SLA[2];
        const policy = { firstResponseMin: p.firstResponseMin, resolutionMin: p.resolutionMin };
        const resolutionMin = c.useOwnSla ? c.slaHours * 60 : policy.resolutionMin;
        return {
          id: c.id, name: c.name, priority: c.priority, description: c.description, fields: fieldsSchema.safeParse(c.fields).data ?? [], autoReply: !!c.autoReply, autoClose: c.autoClose,
          slaHours: c.slaHours, firstResponseMin: policy.firstResponseMin, resolutionMin,
        };
      }),
    }));
  }

  async create(u: AuthUser, body: unknown, file: Express.Multer.File | Express.Multer.File[] | undefined) {
    const input = parse(createBody, body);
    const cat = await this.prisma.ticketCategory.findFirst({ where: { id: input.categoryId, active: true, queue: { active: true } }, include: { queue: true } });
    if (!cat) throw new BadRequestException('La categoría no existe o está inactiva');
    if (!audiencesFor(u).includes(cat.audience)) throw new BadRequestException('Ese tipo de solicitud no está disponible para su perfil');
    // Personal de establecimiento: la solicitud lleva su establecimiento y su contacto, y antes debe haber confirmado sus datos.
    const staff = isSchoolOnly(u.roles) ? await this.prisma.schoolStaff.findUnique({ where: { userId: u.id }, include: { school: { select: { rbd: true, name: true } }, user: { select: { fullName: true, email: true } } } }) : null;
    if (isSchoolOnly(u.roles) && !staff) throw new ForbiddenException('Su cuenta no está asociada a un establecimiento. Pida a TI que la vincule.');
    if (staff && !staff.confirmedAt) throw new BadRequestException({ code: 'FICHA_INCOMPLETA', message: 'Antes de solicitar, confirme sus datos de contacto en «Mi establecimiento».' });
    if (input.assetId && !(await this.prisma.asset.findUnique({ where: { id: input.assetId }, select: { id: true } }))) throw new BadRequestException('El equipo no existe');
    const defs = (fieldsSchema.safeParse(cat.fields).data ?? []) as FieldDef[];
    let raw: Record<string, unknown> = {};
    try { raw = JSON.parse(input.data) as Record<string, unknown>; } catch { throw new BadRequestException('Los datos del formulario no son válidos'); }
    const answers = await validateAnswers(defs, raw, async (rbd) => this.prisma.school.findFirst({ where: { rbd, active: true }, select: { rbd: true, name: true } }));
    if (answers.errors.length) throw new BadRequestException({ code: 'DATOS_INCOMPLETOS', message: answers.errors.map((e) => e.message).join('. '), issues: answers.errors });
    // Con formulario, el asunto y la descripción se arman con las respuestas si la persona no los escribe.
    const firstText = Object.values(answers.data).find((v) => typeof v === 'string') as string | undefined;
    const title = input.title || (defs.length ? `${cat.name}${firstText ? ` · ${firstText}` : ''}`.slice(0, 150) : '');
    const contact = staff ? [`Establecimiento: ${staff.school.name} (RBD ${staff.school.rbd})`, `Contacto: ${staff.user.fullName} · ${staff.roleLabel} · tel. ${staff.phone ?? 'sin teléfono'}${staff.user.email ? ` · ${staff.user.email}` : ''}`].join('\n') : '';
    const description = [input.description, answers.text, contact].filter(Boolean).join('\n\n');
    if (title.length < 5) throw new BadRequestException('Escriba el asunto (mínimo 5 caracteres)');
    if (description.length < 10) throw new BadRequestException('Describa lo que necesita (mínimo 10 caracteres)');
    const now = new Date();
    const due = await this.sla.dueDates({ createdAt: now, queueId: cat.queueId, priority: cat.priority, slaPausedMin: 0 }, cat);
    const me = await this.prisma.user.findUnique({ where: { id: u.id }, select: { fullName: true } });
    const ticket = await this.prisma.$transaction(async (tx) => {
      const t = await tx.ticket.create({
        data: {
          code: await this.nextCode(tx), queueId: cat.queueId, categoryId: cat.id, title, description, priority: cat.priority, requesterId: u.id, assetId: input.assetId || null, groupId: cat.groupId,
          data: defs.length ? (answers.data as Prisma.InputJsonValue) : undefined, schoolRbd: answers.schoolRbd ?? staff?.school.rbd ?? null, slaDueAt: due.slaDueAt, firstResponseDueAt: due.firstResponseDueAt, createdAt: now,
        },
      });
      await tx.ticketEntry.create({ data: { ticketId: t.id, kind: 'EVENT', body: 'Solicitud creada', authorId: u.id } });
      await this.audit.record({ actorId: u.id, action: 'ticket.create', entity: 'Ticket', entityId: t.id, diff: { code: t.code, queueId: t.queueId } }, tx);
      return t;
    });
    for (const evidenceId of await this.saveFiles(u, ticket.id, file)) await this.prisma.ticketEntry.create({ data: { ticketId: ticket.id, kind: 'PUBLIC', body: 'Archivo adjunto', authorId: u.id, evidenceId } });

    // Respuesta automática (y cierre, si la categoría lo pide).
    let autoClosed = false;
    if (cat.autoReply) {
      const text = renderVariables(cat.autoReply, { nombre: me?.fullName ?? u.fullName, nombre_corto: (me?.fullName ?? u.fullName).split(' ')[0], ticket: ticket.code, categoria: cat.name, cola: cat.queue.name, ...answerVars(answers.data) }).text;
      autoClosed = cat.autoClose;
      await this.prisma.$transaction(async (tx) => {
        await tx.ticketEntry.create({ data: { ticketId: ticket.id, kind: 'PUBLIC', body: text, authorId: null, authorLabel: `Mesa de ayuda · ${cat.queue.name}` } });
        await tx.ticketEntry.create({ data: { ticketId: ticket.id, kind: 'EVENT', body: autoClosed ? 'Respuesta automática enviada y solicitud cerrada' : 'Respuesta automática enviada', authorId: null, authorLabel: 'Mesa de ayuda' } });
        await tx.ticket.update({ where: { id: ticket.id }, data: { firstResponseAt: now, status: autoClosed ? 'CERRADO' : 'EN_CURSO', ...(autoClosed ? { resolvedAt: now, closedAt: now, autoClosed: true } : {}) } });
        await this.audit.record({ actorId: u.id, action: 'ticket.auto_reply', entity: 'Ticket', entityId: ticket.id, diff: { category: cat.name, closed: autoClosed } }, tx);
      });
      this.notify.toUser(u.id, 'ticket_autorespuesta', () => this.notice(ticket, 'respuesta a tu solicitud', 'Tu solicitud tiene respuesta', ['La mesa de ayuda respondió tu solicitud automáticamente.'], { quote: quoteOf(text) }));
    }
    if (cat.queue.copyTeam) this.notify.toUsers(await this.team(cat.queueId, [u.id]), 'ticket_nuevo', () => this.notice(ticket, 'solicitud nueva', 'Llegó una solicitud nueva a la mesa', [`${me?.fullName ?? u.fullName} creó una solicitud en «${cat.name}».`], { steps: ['Abre la solicitud y toma la atención, o asígnala.'] }));
    // Quien pidió la solicitud recibe la confirmación con su código (si la respuesta es automática, ya recibe esa respuesta).
    if (!cat.autoReply) this.notify.toUser(u.id, 'ticket_recibido', () => this.notice(ticket, 'recibimos tu solicitud', 'Recibimos tu solicitud', [`Tu solicitud ${ticket.code} quedó registrada y la mesa de ayuda la atenderá.`, 'Te avisaremos por correo cuando haya una respuesta o novedades.']));
    return { id: ticket.id, code: ticket.code, autoReplied: !!cat.autoReply, autoClosed };
  }

  /** Establecimientos para los formularios que los piden: solo código y nombre. */
  async schools() {
    return this.prisma.school.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { rbd: true, name: true } });
  }

  // ---------- listas ----------
  private readonly include = { queue: true, category: true, requester: { select: { fullName: true } }, assignee: { select: { fullName: true } } } as const;
  private row(t: Prisma.TicketGetPayload<{ include: { queue: true; category: true; requester: { select: { fullName: true } }; assignee: { select: { fullName: true } } } }>) {
    const s = this.sla.state(t);
    return {
      id: t.id, code: t.code, title: t.title, status: t.status, priority: t.priority, queue: t.queue.name, category: t.category.name, requester: t.requester.fullName, assignee: t.assignee?.fullName ?? null,
      createdAt: t.createdAt, updatedAt: t.updatedAt, slaDueAt: t.slaDueAt, firstResponseDueAt: t.firstResponseDueAt, overdue: s.overdue, firstResponseOverdue: s.firstResponseOverdue, paused: s.paused, slaState: s.slaState, source: t.source,
    };
  }

  async mine(u: AuthUser, scope: string | undefined, page: number) {
    const where: Prisma.TicketWhereInput = { requesterId: u.id, ...(scope === 'cerradas' ? { status: { in: ['CERRADO', 'CANCELADO'] } } : { status: { in: [...OPEN_STATUSES] } }) };
    const [total, rows] = await Promise.all([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({ where, orderBy: { updatedAt: 'desc' }, skip: (page - 1) * PAGE, take: PAGE, include: this.include }),
    ]);
    return { total, page, pageSize: PAGE, data: rows.map((t) => this.row(t)) };
  }

  async queue(u: AuthUser, q: { queueId?: string; status?: string; who?: string; query?: string; sla?: string; page?: number }) {
    const c = await this.ctx(u);
    const visible = this.visibleWhere(c, u);
    if (visible === null) throw new ForbiddenException();
    const and: Prisma.TicketWhereInput[] = [];
    if (visible) and.push(visible);
    if (q.queueId && (c.all || c.queues.has(q.queueId))) and.push({ queueId: q.queueId });
    // Sin filtro: abiertas. «cerradas»: cerradas y canceladas (incluye lo importado de Jira o Freshdesk). «todas»: sin filtrar por estado.
    if (q.status !== 'todas') and.push({ status: q.status === 'cerradas' ? { in: ['CERRADO', 'CANCELADO'] } : q.status && (OPEN_STATUSES as readonly string[]).includes(q.status) ? q.status : { in: [...OPEN_STATUSES] } });
    if (q.who === 'yo') and.push({ assigneeId: u.id });
    else if (q.who === 'sin_asignar') and.push({ assigneeId: null });
    if (q.sla === 'vencidos') and.push({ status: { in: WORKING }, slaPausedAt: null, OR: [{ slaDueAt: { lt: new Date() } }, { firstResponseAt: null, firstResponseDueAt: { lt: new Date() } }] });
    if (q.query?.trim()) {
      const s = q.query.trim();
      and.push({ OR: [{ code: { contains: s, mode: 'insensitive' } }, { externalId: { contains: s, mode: 'insensitive' } }, { title: { contains: s, mode: 'insensitive' } }, { requester: { fullName: { contains: s, mode: 'insensitive' } } }] });
    }
    const where: Prisma.TicketWhereInput = { AND: and };
    const closedView = q.status === 'cerradas' || q.status === 'todas'; // lo más reciente primero
    const page = Math.max(1, Number(q.page) || 1);
    const [total, rows] = await Promise.all([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({ where, orderBy: closedView ? [{ createdAt: 'desc' }] : [{ slaDueAt: 'asc' }], skip: (page - 1) * PAGE, take: PAGE, include: this.include }),
    ]);
    const data = rows.map((t) => this.row(t)).sort((a, b) => Number(b.overdue || b.firstResponseOverdue) - Number(a.overdue || a.firstResponseOverdue) || (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9));
    return { total, page, pageSize: PAGE, data };
  }

  async summary(u: AuthUser) {
    const c = await this.ctx(u);
    const visible = this.visibleWhere(c, u);
    const mine = await this.prisma.ticket.findMany({ where: { requesterId: u.id, status: { in: [...OPEN_STATUSES] } }, select: { status: true } });
    const out: Record<string, number | boolean> = {
      agent: this.isAgentAnywhere(c), supervisor: c.all || [...c.queues.values()].some((v) => v.role === 'SUPERVISOR'), mineOpen: mine.length, waitingOnMe: mine.filter((t) => t.status === 'EN_ESPERA' || t.status === 'RESUELTO').length, queueNew: 0, assignedToMe: 0, overdue: 0,
    };
    if (out.agent && visible !== null) {
      const scope: Prisma.TicketWhereInput = visible ?? {};
      const now = new Date();
      [out.queueNew, out.assignedToMe, out.overdue] = await Promise.all([
        this.prisma.ticket.count({ where: { AND: [scope, { status: 'NUEVO' }] } }),
        this.prisma.ticket.count({ where: { AND: [scope, { assigneeId: u.id, status: { in: WORKING } }] } }),
        this.prisma.ticket.count({ where: { AND: [scope, { status: { in: WORKING }, slaPausedAt: null, OR: [{ slaDueAt: { lt: now } }, { firstResponseAt: null, firstResponseDueAt: { lt: now } }] }] } }),
      ]);
    }
    return out;
  }

  // ---------- un ticket ----------
  private async load(u: AuthUser, id: string) {
    const t = await this.prisma.ticket.findUnique({ where: { id }, include: { ...this.include, requester: { select: { id: true, fullName: true, email: true, position: true } } } });
    if (!t) throw new NotFoundException();
    const c = await this.ctx(u);
    const isRequester = t.requesterId === u.id;
    const isAgent = this.canSee(c, u, t);
    if (!isRequester && !isAgent) throw new NotFoundException(); // no revela que existe
    return { t, c, isRequester, isAgent, writer: isAgent && this.canWrite(c, t.queueId), supervisor: isAgent && this.isSupervisor(c, t.queueId) };
  }

  /** Aplica los cambios de plazo de un cambio de estado: pausa al esperar a la persona y reanuda al volver. */
  private async statusSla(t: { status: string; slaPausedAt: Date | null; slaPausedMin: number; createdAt: Date; queueId: string; priority: string; firstResponseAt: Date | null }, cat: { useOwnSla: boolean; slaHours: number }, to: string, now: Date) {
    const data: Prisma.TicketUncheckedUpdateInput = {};
    if (t.status === 'EN_ESPERA' && to !== 'EN_ESPERA') Object.assign(data, await this.sla.resume(t, cat, now));
    if (to === 'EN_ESPERA' && t.status !== 'EN_ESPERA') data.slaPausedAt = now;
    return data;
  }

  async get(u: AuthUser, id: string) {
    const { t, isRequester, isAgent, writer, supervisor } = await this.load(u, id);
    const now = new Date();
    const entries = await this.prisma.ticketEntry.findMany({ where: { ticketId: id, ...(isAgent ? {} : { kind: { not: 'INTERNAL' } }) }, orderBy: { createdAt: 'asc' }, include: { author: { select: { fullName: true } } } });
    // Las claves provisorias se muestran mientras vigen y después se borran de la base.
    for (const e of entries) {
      const purged = purgeExpired((e.data as { secrets?: SecretData[] } | null)?.secrets, now);
      if (purged) { const data = { ...(e.data as object), secrets: purged } as unknown as Prisma.InputJsonValue; await this.prisma.ticketEntry.update({ where: { id: e.id }, data: { data } }); e.data = data as unknown as Prisma.JsonValue; }
    }
    const evidence = await this.prisma.evidenceFile.findMany({ where: { id: { in: entries.map((e) => e.evidenceId).filter((x): x is string => !!x) } }, select: { id: true, filename: true, size: true } });
    const open = WORKING.includes(t.status);
    const base = this.row(t);
    const staffInfo = isAgent ? await this.prisma.schoolStaff.findUnique({ where: { userId: t.requesterId }, select: { roleLabel: true, phone: true } }) : null;
    const school = isAgent && t.schoolRbd ? await this.prisma.school.findFirst({ where: { rbd: t.schoolRbd }, select: { rbd: true, name: true, techProfile: true, techUpdatedAt: true } }) : null;
    const canReopen = isRequester && (t.status === 'RESUELTO' || (t.status === 'CERRADO' && (t.autoClosed || !!t.mergedIntoId)));
    const mergedInto = t.mergedIntoId ? await this.prisma.ticket.findUnique({ where: { id: t.mergedIntoId }, select: { id: true, code: true } }) : null;
    const mergedFrom = isAgent ? await this.prisma.ticket.findMany({ where: { mergedIntoId: t.id }, select: { id: true, code: true }, orderBy: { createdAt: 'asc' } }) : [];
    // Solicitudes parecidas (misma cola): de la misma persona o del mismo tipo. Solo las ve quien atiende.
    const similar = isAgent ? await this.similar(t) : [];
    return {
      ...base, similar, updatedAt: t.updatedAt, description: t.description, assetId: t.assetId, firstResponseAt: t.firstResponseAt, resolvedAt: t.resolvedAt, closedAt: t.closedAt, rating: t.rating, autoClosed: t.autoClosed,
      mergedInto: mergedInto ? { code: mergedInto.code, id: isAgent ? mergedInto.id : null } : null, mergedFrom, data: t.data, schoolRbd: t.schoolRbd, fields: fieldsSchema.safeParse(t.category.fields).data ?? [],
      requesterInfo: isAgent ? { name: t.requester.fullName, email: t.requester.email, position: t.requester.position, contact: staffInfo } : null, school, isRequester, isAgent,
      abilities: {
        comment: !['CERRADO', 'CANCELADO'].includes(t.status), internal: writer && !['CERRADO', 'CANCELADO'].includes(t.status), reply: writer && !['CERRADO', 'CANCELADO'].includes(t.status),
        take: writer && open && t.assigneeId !== u.id, assign: writer && open, status: writer && open, resolve: writer && open, close: writer && t.status === 'RESUELTO', merge: writer && open, transfer: writer && open, priority: writer && open,
        cancel: isRequester && open, confirm: isRequester && t.status === 'RESUELTO', reopen: canReopen, supervisor,
      },
      entries: entries.map((e) => ({
        id: e.id, kind: e.kind, author: e.author?.fullName ?? e.authorLabel ?? 'Mesa de ayuda', at: e.createdAt, evidence: evidence.find((x) => x.id === e.evidenceId) ?? null,
        body: revealSecrets(e.body, (e.data as { secrets?: SecretData[] } | null)?.secrets, now), secret: !!(e.data as { secrets?: SecretData[] } | null)?.secrets?.length,
      })),
      agents: isAgent ? (await this.prisma.ticketAgent.findMany({ where: { queueId: t.queueId, role: { not: 'LECTOR' } }, include: { user: { select: { id: true, fullName: true } } } })).map((a) => ({ id: a.user.id, name: a.user.fullName })) : [],
    };
  }

  private async similar(t: { id: string; queueId: string; requesterId: string; categoryId: string }) {
    const pick = { id: true, code: true, title: true, status: true, createdAt: true } as const;
    const mine = await this.prisma.ticket.findMany({ where: { id: { not: t.id }, queueId: t.queueId, requesterId: t.requesterId }, orderBy: { createdAt: 'desc' }, take: 5, select: pick });
    const sameType = await this.prisma.ticket.findMany({ where: { id: { notIn: [t.id, ...mine.map((m) => m.id)] }, queueId: t.queueId, categoryId: t.categoryId }, orderBy: { createdAt: 'desc' }, take: 5, select: pick });
    return [...mine.map((m) => ({ ...m, reason: 'Misma persona' })), ...sameType.map((m) => ({ ...m, reason: 'Mismo tipo' }))].slice(0, 5);
  }
  /** Mensaje de quien solicita o nota interna. La respuesta pública de quien atiende pasa por `reply` (con su firma). */
  async comment(u: AuthUser, id: string, body: unknown, file: Express.Multer.File | Express.Multer.File[] | undefined) {
    const input = parse(commentBody, body);
    const { t, isRequester, isAgent, writer } = await this.load(u, id);
    if (['CERRADO', 'CANCELADO'].includes(t.status)) throw new BadRequestException('El ticket está cerrado: reábralo para escribir');
    const internal = input.internal === 'true';
    if (internal && !(isAgent && writer)) throw new ForbiddenException('Solo quienes atienden la cola escriben notas internas');
    if (isAgent && !isRequester && !internal) return this.replyAs(u, id, { body: input.body, status: '', signature: true, replyId: null, secrets: [] }, file);
    const [evidenceId, ...extraIds] = await this.saveFiles(u, id, file);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.ticketEntry.create({ data: { ticketId: id, kind: internal ? 'INTERNAL' : 'PUBLIC', body: input.body, authorId: u.id, evidenceId } });
      for (const extra of extraIds) await tx.ticketEntry.create({ data: { ticketId: id, kind: internal ? 'INTERNAL' : 'PUBLIC', body: 'Archivo adjunto', authorId: u.id, evidenceId: extra } });
      if (!internal && isRequester && t.status === 'EN_ESPERA') {
        await tx.ticket.update({ where: { id }, data: { status: 'EN_CURSO', ...(await this.statusSla(t, t.category, 'EN_CURSO', now)) } }); // respondió lo que se le pedía
      }
    });
    if (!internal && isRequester && (t.queue.copyTeam || t.assigneeId)) {
      const to = t.assigneeId ? [t.assigneeId] : await this.team(t.queueId, [u.id]);
      this.notify.toUsers(to.filter((x) => x !== u.id), 'ticket_respuesta_solicitante', () => this.notice(t, 'el solicitante respondió', 'Respondieron una solicitud', [`${t.requester.fullName} escribió en la solicitud.`]));
    }
    return { id };
  }

  /** Respuesta pública de quien atiende: agrega su firma, protege las claves provisorias y puede cambiar el estado al enviarla. */
  async reply(u: AuthUser, id: string, body: unknown, file: Express.Multer.File | Express.Multer.File[] | undefined) {
    const input = parse(replyBody, body);
    let secrets: string[] = [];
    try { secrets = z.array(z.string().min(6).max(80)).max(20).parse(JSON.parse(input.secrets)); } catch { throw new BadRequestException('Las claves generadas no son válidas'); }
    return this.replyAs(u, id, { body: input.body, status: input.status, signature: input.signature === 'true', replyId: input.replyId || null, secrets }, file);
  }

  private async replyAs(u: AuthUser, id: string, input: { body: string; status: '' | 'EN_CURSO' | 'EN_ESPERA' | 'RESUELTO'; signature: boolean; replyId: string | null; secrets: string[] }, file: Express.Multer.File | Express.Multer.File[] | undefined) {
    const { t, isAgent, writer } = await this.load(u, id);
    if (!isAgent || !writer) throw new ForbiddenException('Solo quienes atienden la cola responden');
    if (['CERRADO', 'CANCELADO'].includes(t.status)) throw new BadRequestException('El ticket está cerrado: no se puede responder');
    if (countSecretTokens(input.body)) throw new BadRequestException({ code: 'CLAVES_SIN_GENERAR', message: 'El mensaje todavía tiene marcas de clave provisoria. Use «Generar claves» o bórrelas.' });
    const reply = input.replyId ? await this.prisma.ticketReply.findFirst({ where: { id: input.replyId, queueId: t.queueId, active: true, OR: [{ ownerId: null }, { ownerId: u.id }] } }) : null;
    if (input.replyId && !reply) throw new BadRequestException('La respuesta frecuente no existe');
    const now = new Date();
    let protectedBody: { body: string; secrets: SecretData[] };
    try { protectedBody = protectSecrets(input.body, input.secrets, reply?.secretHours ?? 24, now); } catch (e) { throw new BadRequestException((e as Error).message); }
    const me = await this.prisma.user.findUnique({ where: { id: u.id }, select: { fullName: true, position: true } });
    const agent = await this.prisma.ticketAgent.findUnique({ where: { queueId_userId: { queueId: t.queueId, userId: u.id } }, select: { signature: true } });
    const sig = input.signature ? renderVariables(agent?.signature || DEFAULT_SIGNATURE, { agente: me?.fullName ?? u.fullName, cargo: me?.position ?? '', cola: t.queue.name }).text.trim() : '';
    const full = sig ? `${protectedBody.body}${SIGNATURE_SEPARATOR}${sig}` : protectedBody.body;
    const from = t.status;
    const to = input.status || (t.status === 'NUEVO' ? 'EN_CURSO' : t.status === 'RESUELTO' ? 'RESUELTO' : t.status);
    if (input.status) {
      const allowed = (WORKING.includes(from) && ['EN_CURSO', 'EN_ESPERA', 'RESUELTO'].includes(to)) || (from === 'RESUELTO' && to === 'EN_CURSO');
      if (!allowed || (from === to && from !== 'EN_CURSO')) throw new ConflictException('Ese cambio de estado no es posible');
    }
    const [evidenceId, ...extraIds] = await this.saveFiles(u, id, file);
    await this.prisma.$transaction(async (tx) => {
      await tx.ticketEntry.create({ data: { ticketId: id, kind: 'PUBLIC', body: full, authorId: u.id, evidenceId, data: protectedBody.secrets.length ? ({ secrets: protectedBody.secrets } as unknown as Prisma.InputJsonValue) : undefined } });
      for (const extra of extraIds) await tx.ticketEntry.create({ data: { ticketId: id, kind: 'PUBLIC', body: 'Archivo adjunto', authorId: u.id, evidenceId: extra } });
      const patch: Prisma.TicketUncheckedUpdateInput = { firstResponseAt: t.firstResponseAt ?? now, ...(t.assigneeId ? {} : { assigneeId: u.id }) };
      if (to !== from) {
        Object.assign(patch, await this.statusSla(t, t.category, to, now), { status: to });
        if (to === 'RESUELTO') patch.resolvedAt = now;
        if (to === 'EN_CURSO') patch.resolvedAt = null;
        await tx.ticketEntry.create({ data: { ticketId: id, kind: 'EVENT', body: `Cambió el estado de ${from} a ${to}`, authorId: u.id, data: { from, to } } });
      } else if (from === 'NUEVO') patch.status = 'EN_CURSO';
      await tx.ticket.update({ where: { id }, data: patch });
      if (reply) await tx.ticketReply.update({ where: { id: reply.id }, data: { uses: { increment: 1 } } });
      await this.audit.record({ actorId: u.id, action: 'ticket.reply', entity: 'Ticket', entityId: id, diff: { status: to, template: reply?.title ?? null, secrets: protectedBody.secrets.length } }, tx);
    });
    // El aviso lleva el texto de la respuesta. Si trae una clave provisoria, el texto no sale por correo: se lee solo dentro de la plataforma.
    const withSecret = protectedBody.secrets.length > 0;
    this.notify.toUser(t.requesterId, 'ticket_respuesta', () => this.notice(
      t, 'tienes una respuesta', 'Tu solicitud tiene una respuesta',
      ['El equipo de la mesa de ayuda respondió tu solicitud.', ...(withSecret ? ['La respuesta incluye una clave provisoria: por seguridad se lee solo dentro de la plataforma.'] : [])],
      { ...(withSecret ? {} : { quote: quoteOf(full) }), ...(to === 'EN_ESPERA' ? { alert: 'Falta una respuesta tuya para continuar.' } : {}) },
    ));
    return this.get(u, id);
  }

  async act(u: AuthUser, id: string, raw: unknown) {
    const a = parse(actionBody, raw);
    const { t, isRequester, isAgent, writer } = await this.load(u, id);
    const open = WORKING.includes(t.status);
    const needAgent = () => { if (!isAgent || !writer) throw new ForbiddenException(); };
    const needOpen = () => { if (!open) throw new ConflictException('El ticket no está abierto'); };
    const now = new Date();
    let notifyAssignee: string | null = null;
    await this.prisma.$transaction(async (tx) => {
      const log = (action: string, diff?: Prisma.InputJsonValue) => this.audit.record({ actorId: u.id, action: `ticket.${action}`, entity: 'Ticket', entityId: id, diff }, tx);
      const event = (body: string, data?: Prisma.InputJsonValue) => tx.ticketEntry.create({ data: { ticketId: id, kind: 'EVENT', body, authorId: u.id, data } });
      switch (a.action) {
        case 'take': {
          needAgent(); needOpen();
          await tx.ticket.update({ where: { id }, data: { assigneeId: u.id, status: t.status === 'NUEVO' ? 'EN_CURSO' : t.status, firstResponseAt: t.firstResponseAt ?? now } });
          await event('Tomó la solicitud');
          await log('take');
          break;
        }
        case 'assign': {
          needAgent(); needOpen();
          const target = await tx.ticketAgent.findFirst({ where: { queueId: t.queueId, userId: a.userId, role: { not: 'LECTOR' } }, include: { user: { select: { fullName: true } } } });
          if (!target) throw new BadRequestException('Esa persona no atiende esta cola');
          await tx.ticket.update({ where: { id }, data: { assigneeId: a.userId, status: t.status === 'NUEVO' ? 'EN_CURSO' : t.status } });
          await event(`Asignó la solicitud a ${target.user.fullName}`);
          await log('assign', { to: a.userId });
          if (a.userId !== u.id) notifyAssignee = a.userId;
          break;
        }
        case 'status': {
          needAgent();
          const from = t.status;
          const allowed = (open && ['EN_CURSO', 'EN_ESPERA', 'RESUELTO', 'CERRADO'].includes(a.status)) || (from === 'RESUELTO' && ['EN_CURSO', 'CERRADO'].includes(a.status));
          if (!allowed || from === a.status) throw new ConflictException('Ese cambio de estado no es posible');
          if (['RESUELTO', 'CERRADO', 'EN_ESPERA'].includes(a.status) && (a.note ?? '').length < 5) throw new BadRequestException('Escriba una nota para el solicitante (mínimo 5 caracteres)');
          await tx.ticket.update({
            where: { id },
            data: {
              status: a.status, firstResponseAt: t.firstResponseAt ?? now, assigneeId: t.assigneeId ?? u.id, ...(await this.statusSla(t, t.category, a.status, now)),
              ...(a.status === 'RESUELTO' ? { resolvedAt: now } : {}), ...(a.status === 'CERRADO' ? { closedAt: now, resolvedAt: t.resolvedAt ?? now } : {}), ...(a.status === 'EN_CURSO' ? { resolvedAt: null } : {}),
            },
          });
          if (a.note) await tx.ticketEntry.create({ data: { ticketId: id, kind: 'PUBLIC', body: a.note, authorId: u.id } });
          await event(`Cambió el estado de ${from} a ${a.status}`, { from, to: a.status });
          await log('status', { from, to: a.status });
          break;
        }
        case 'priority': {
          needAgent(); needOpen();
          const due = await this.sla.dueDates({ createdAt: t.createdAt, queueId: t.queueId, priority: a.priority, slaPausedMin: t.slaPausedMin }, t.category);
          await tx.ticket.update({ where: { id }, data: { priority: a.priority, slaDueAt: due.slaDueAt, ...(t.firstResponseAt ? {} : { firstResponseDueAt: due.firstResponseDueAt }) } });
          await event(`Cambió la prioridad de ${t.priority} a ${a.priority}`);
          await log('priority', { to: a.priority });
          break;
        }
        case 'transfer': {
          needAgent(); needOpen();
          const cat = await tx.ticketCategory.findFirst({ where: { id: a.categoryId, active: true, queue: { active: true } }, include: { queue: true } });
          if (!cat) throw new BadRequestException('La categoría no existe o está inactiva');
    if (!audiencesFor(u).includes(cat.audience)) throw new BadRequestException('Ese tipo de solicitud no está disponible para su perfil');
    // Personal de establecimiento: la solicitud lleva su establecimiento y su contacto, y antes debe haber confirmado sus datos.
    const staff = isSchoolOnly(u.roles) ? await this.prisma.schoolStaff.findUnique({ where: { userId: u.id }, include: { school: { select: { rbd: true, name: true } }, user: { select: { fullName: true, email: true } } } }) : null;
    if (isSchoolOnly(u.roles) && !staff) throw new ForbiddenException('Su cuenta no está asociada a un establecimiento. Pida a TI que la vincule.');
    if (staff && !staff.confirmedAt) throw new BadRequestException({ code: 'FICHA_INCOMPLETA', message: 'Antes de solicitar, confirme sus datos de contacto en «Mi establecimiento».' });
          const due = await this.sla.dueDates({ createdAt: now, queueId: cat.queueId, priority: cat.priority, slaPausedMin: 0 }, cat);
          await tx.ticket.update({
            where: { id },
            data: { queueId: cat.queueId, categoryId: cat.id, assigneeId: null, groupId: cat.groupId, status: 'NUEVO', priority: cat.priority, slaDueAt: due.slaDueAt, firstResponseDueAt: due.firstResponseDueAt, slaPausedAt: null, slaPausedMin: 0 },
          });
          await event(`Derivó la solicitud a ${cat.queue.name} (${cat.name})${a.note ? `: ${a.note}` : ''}`);
          await log('transfer', { to: cat.queueId });
          break;
        }
        case 'cancel': {
          if (!isRequester) throw new ForbiddenException();
          needOpen();
          await tx.ticket.update({ where: { id }, data: { status: 'CANCELADO', closedAt: now, slaPausedAt: null } });
          await event(`Canceló la solicitud${a.note ? `: ${a.note}` : ''}`);
          await log('cancel');
          break;
        }
        case 'merge': {
          needAgent(); needOpen();
          const target = await tx.ticket.findUnique({ where: { code: a.targetCode.toUpperCase() }, select: { id: true, code: true, queueId: true, status: true } });
          if (!target || target.id === id) throw new BadRequestException('No se encontró esa solicitud, o es la misma que se quiere fusionar');
          if (target.queueId !== t.queueId) throw new BadRequestException('Solo se fusionan solicitudes de la misma cola');
          if (!WORKING.includes(target.status)) throw new ConflictException('La solicitud destino no está abierta');
          await tx.ticket.updateMany({ where: { mergedIntoId: id }, data: { mergedIntoId: target.id } }); // lo que ya se había fusionado en esta pasa al destino
          await tx.ticket.update({ where: { id }, data: { status: 'CERRADO', closedAt: now, resolvedAt: t.resolvedAt ?? now, firstResponseAt: t.firstResponseAt ?? now, assigneeId: t.assigneeId ?? u.id, slaPausedAt: null, mergedIntoId: target.id } });
          await tx.ticketEntry.create({ data: { ticketId: id, kind: 'PUBLIC', body: `Esta solicitud se unió a ${target.code}, que trata el mismo tema, y se atenderá allí.${a.note ? ` ${a.note}` : ''} Si no corresponde, puede reabrirla.`, authorId: u.id } });
          await event(`Se fusionó en ${target.code}`, { into: target.code });
          await tx.ticketEntry.create({ data: { ticketId: target.id, kind: 'INTERNAL', body: `Se fusionó ${t.code} (de ${t.requester.fullName}): ${t.title}\n${t.description.slice(0, 1500)}`, authorId: u.id, data: { merged: t.code } } });
          await log('merge', { into: target.id, code: target.code });
          break;
        }
        case 'confirm': {          if (!isRequester) throw new ForbiddenException();
          if (t.status !== 'RESUELTO') throw new ConflictException('El ticket no está resuelto');
          await tx.ticket.update({ where: { id }, data: { status: 'CERRADO', closedAt: now, rating: a.rating ?? null, ratingComment: a.comment || null } });
          await event(`Confirmó la solución${a.rating ? ` (calificación ${a.rating}/5)` : ''}`);
          await log('confirm', { rating: a.rating ?? null });
          break;
        }
        case 'reopen': {
          if (!isRequester) throw new ForbiddenException();
          const merged = t.status === 'CERRADO' && !!t.mergedIntoId;
          const auto = t.status === 'CERRADO' && (t.autoClosed || merged);
          if (t.status !== 'RESUELTO' && !auto) throw new ConflictException('Solo se reabre una solicitud resuelta o cerrada automáticamente');
          // Reabrir una solicitud que se cerró sola cuenta el plazo de nuevo desde ahora.
          const due = auto ? await this.sla.dueDates({ createdAt: now, queueId: t.queueId, priority: t.priority, slaPausedMin: 0 }, t.category) : null;
          await tx.ticket.update({ where: { id }, data: { status: 'EN_CURSO', resolvedAt: null, closedAt: null, ...(auto ? { autoClosed: false, firstResponseAt: null, firstResponseDueAt: due!.firstResponseDueAt, slaDueAt: due!.slaDueAt, slaPausedMin: 0, slaPausedAt: null } : {}) } });
          if (merged) await tx.ticket.update({ where: { id }, data: { mergedIntoId: null } });
          await tx.ticketEntry.create({ data: { ticketId: id, kind: 'PUBLIC', body: a.note, authorId: u.id } });
          await event(auto ? 'Reabrió una solicitud que se cerró automáticamente' : 'Reabrió la solicitud: la solución no resolvió el problema');
          await log('reopen');
          break;
        }
      }
    });
    if (notifyAssignee) this.notify.toUser(notifyAssignee, 'ticket_asignado', () => this.notice(t, 'te la asignaron', 'Te asignaron una solicitud', [`${u.fullName} te asignó una solicitud.`]));
    if (a.action === 'transfer') return { ...this.row(await this.prisma.ticket.findUniqueOrThrow({ where: { id }, include: this.include })), transferred: true };
    return this.get(u, id);
  }

  async download(u: AuthUser, ticketId: string, evidenceId: string) {
    const { isAgent } = await this.load(u, ticketId);
    const e = await this.prisma.evidenceFile.findFirst({ where: { id: evidenceId } });
    const entry = e ? await this.prisma.ticketEntry.findFirst({ where: { ticketId, evidenceId, ...(isAgent ? {} : { kind: { not: 'INTERNAL' } }) } }) : null;
    if (!e || !entry) throw new NotFoundException();
    return { file: e, data: await this.storage.get(e.key) };
  }

  // ---------- redactar: respuestas frecuentes, firma y claves ----------
  /** Datos que necesita quien responde: respuestas disponibles y su firma ya armada. */
  async composer(u: AuthUser, id: string) {
    const { t, isAgent, writer } = await this.load(u, id);
    if (!isAgent || !writer) throw new ForbiddenException();
    const replies = await this.prisma.ticketReply.findMany({ where: { queueId: t.queueId, active: true, OR: [{ ownerId: null }, { ownerId: u.id }] }, orderBy: [{ folder: 'asc' }, { title: 'asc' }] });
    const [me, agent] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: u.id }, select: { fullName: true, position: true } }),
      this.prisma.ticketAgent.findUnique({ where: { queueId_userId: { queueId: t.queueId, userId: u.id } }, select: { signature: true } }),
    ]);
    const signature = renderVariables(agent?.signature || DEFAULT_SIGNATURE, { agente: me?.fullName ?? u.fullName, cargo: me?.position ?? '', cola: t.queue.name }).text.trim();
    return { replies: replies.map((r) => ({ id: r.id, title: r.title, folder: r.folder, action: r.action, personal: !!r.ownerId, secrets: countSecretTokens(r.body) })), signature, separator: SIGNATURE_SEPARATOR };
  }
  /** El texto de una respuesta frecuente con las variables de este ticket. Las marcas de clave quedan para generarlas. */
  async renderReply(u: AuthUser, id: string, raw: unknown) {
    const { replyId } = parse(z.object({ replyId: z.string().uuid() }), raw);
    const { t, isAgent, writer } = await this.load(u, id);
    if (!isAgent || !writer) throw new ForbiddenException();
    const r = await this.prisma.ticketReply.findFirst({ where: { id: replyId, queueId: t.queueId, active: true, OR: [{ ownerId: null }, { ownerId: u.id }] } });
    if (!r) throw new NotFoundException();
    const me = await this.prisma.user.findUnique({ where: { id: u.id }, select: { fullName: true, position: true } });
    const out = renderVariables(r.body, {
      nombre: t.requester.fullName, nombre_corto: t.requester.fullName.split(' ')[0], ticket: t.code, categoria: t.category.name, cola: t.queue.name, agente: me?.fullName ?? u.fullName, cargo: me?.position ?? '',
      ...answerVars(t.data as Record<string, unknown> | null),
    });
    return { body: out.text, action: r.action, missing: out.missing, secrets: countSecretTokens(out.text), secretHours: r.secretHours };
  }
  /** Claves provisorias nuevas, una distinta por cada marca. */
  async secrets(u: AuthUser, raw: unknown) {
    const { count } = parse(z.object({ count: z.number().int().min(1).max(20) }), raw);
    const c = await this.ctx(u);
    if (!this.isAgentAnywhere(c)) throw new ForbiddenException();
    return { passwords: Array.from({ length: count }, generatePassword) };
  }
  async agentSettings(u: AuthUser) {
    const rows = await this.prisma.ticketAgent.findMany({ where: { userId: u.id }, include: { queue: { select: { name: true } } } });
    const me = await this.prisma.user.findUnique({ where: { id: u.id }, select: { fullName: true, position: true } });
    return rows.map((r) => ({
      queueId: r.queueId, queue: r.queue.name, role: r.role, scope: r.scope, signature: r.signature ?? '', defaultSignature: DEFAULT_SIGNATURE,
      preview: renderVariables(r.signature || DEFAULT_SIGNATURE, { agente: me?.fullName ?? u.fullName, cargo: me?.position ?? '', cola: r.queue.name }).text.trim(),
    }));
  }
  async setSignature(u: AuthUser, raw: unknown) {
    const b = parse(z.object({ queueId: z.string().uuid(), signature: z.string().max(600) }), raw);
    const a = await this.prisma.ticketAgent.findUnique({ where: { queueId_userId: { queueId: b.queueId, userId: u.id } } });
    if (!a) throw new ForbiddenException();
    await this.prisma.ticketAgent.update({ where: { id: a.id }, data: { signature: b.signature.trim() || null } });
    await this.audit.record({ actorId: u.id, action: 'ticket.signature', entity: 'TicketAgent', entityId: a.id });
    return { ok: true };
  }
  /** Respuestas que ve quien atiende: las de la cola y las suyas. */
  async listReplies(u: AuthUser, queueId: string | undefined) {
    const c = await this.ctx(u);
    if (!this.isAgentAnywhere(c)) throw new ForbiddenException();
    const queues = c.all ? undefined : [...c.queues.keys()];
    const rows = await this.prisma.ticketReply.findMany({ where: { ...(queueId ? { queueId } : queues ? { queueId: { in: queues } } : {}), OR: [{ ownerId: null }, { ownerId: u.id }] }, orderBy: [{ folder: 'asc' }, { title: 'asc' }] });
    return rows.map((r) => ({ id: r.id, queueId: r.queueId, title: r.title, folder: r.folder, body: r.body, action: r.action, secretHours: r.secretHours, active: r.active, personal: !!r.ownerId, uses: r.uses }));
  }
  /** Una persona que atiende crea o edita sus propias respuestas. */
  async saveOwnReply(u: AuthUser, raw: unknown, id?: string) {
    const b = parse(replyDef.extend({ queueId: z.string().uuid().optional() }), raw);
    const c = await this.ctx(u);
    if (id) {
      const r = await this.prisma.ticketReply.findFirst({ where: { id, ownerId: u.id } });
      if (!r) throw new NotFoundException();
      await this.prisma.ticketReply.update({ where: { id }, data: { title: b.title, folder: b.folder || null, body: b.body, action: b.action, secretHours: b.secretHours, active: b.active } });
      return { id };
    }
    if (!b.queueId || !(c.all || c.queues.has(b.queueId))) throw new ForbiddenException();
    const r = await this.prisma.ticketReply.create({ data: { queueId: b.queueId, ownerId: u.id, title: b.title, folder: b.folder || null, body: b.body, action: b.action, secretHours: b.secretHours, active: b.active } });
    return { id: r.id };
  }

  // ---------- informe ----------
  async report(u: AuthUser, q: { queueId?: string; days?: number }) {
    const c = await this.ctx(u);
    const supervisorOf = c.all ? null : [...c.queues].filter(([, v]) => v.role === 'SUPERVISOR').map(([k]) => k);
    if (supervisorOf && !supervisorOf.length) throw new ForbiddenException();
    const days = Math.min(365, Math.max(7, Number(q.days) || 30));
    const where: Prisma.TicketWhereInput = { source: { not: 'FRESHDESK' }, mergedIntoId: null, createdAt: { gte: new Date(Date.now() - days * 86_400_000) }, ...(q.queueId && (!supervisorOf || supervisorOf.includes(q.queueId)) ? { queueId: q.queueId } : supervisorOf ? { queueId: { in: supervisorOf } } : {}) };
    const rows = await this.prisma.ticket.findMany({ where, take: 5000, include: { category: { select: { name: true } }, queue: { select: { name: true } } } });
    const cals = new Map<string, Awaited<ReturnType<TicketSlaService['calendarFor']>>>();
    const cal = async (qid: string) => { if (!cals.has(qid)) cals.set(qid, await this.sla.calendarFor(qid)); return cals.get(qid)!; };
    let frMeasured = 0, frWithin = 0, frSum = 0, resMeasured = 0, resWithin = 0, rated = 0, ratingSum = 0, overdueOpen = 0;
    const byCategory = new Map<string, number>();
    const bySchool = new Map<string, number>();
    for (const t of rows) {
      byCategory.set(t.category.name, (byCategory.get(t.category.name) ?? 0) + 1);
      if (t.schoolRbd) bySchool.set(t.schoolRbd, (bySchool.get(t.schoolRbd) ?? 0) + 1);
      if (t.firstResponseAt && t.firstResponseDueAt) { frMeasured++; if (t.firstResponseAt <= t.firstResponseDueAt) frWithin++; frSum += businessMinutesBetween(t.createdAt, t.firstResponseAt, await cal(t.queueId)); }
      const done = t.resolvedAt ?? t.closedAt;
      if (done && t.status !== 'CANCELADO') { resMeasured++; if (done <= t.slaDueAt) resWithin++; }
      if (t.rating) { rated++; ratingSum += t.rating; }
      if (this.sla.state(t).overdue) overdueOpen++;
    }
    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
    return {
      days, total: rows.length, open: rows.filter((t) => WORKING.includes(t.status)).length, autoClosed: rows.filter((t) => t.autoClosed).length, overdueOpen,
      byCategory: [...byCategory].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count), bySchool: [...bySchool].map(([rbd, count]) => ({ rbd, count })).sort((a, b) => b.count - a.count).slice(0, 10),
      firstResponse: { measured: frMeasured, within: frWithin, pct: pct(frWithin, frMeasured), avgMinutes: frMeasured ? Math.round(frSum / frMeasured) : null },
      resolution: { measured: resMeasured, within: resWithin, pct: pct(resWithin, resMeasured) }, rating: { count: rated, avg: rated ? Math.round((ratingSum / rated) * 10) / 10 : null },
    };
  }

  // ---------- panel de supervisión y reporte mensual ----------
  // ---------- consulta de casos para informes ----------
  private async caseFilter(u: AuthUser, raw: unknown) {
    const f = parse(caseFilterBody, raw);
    const c = await this.ctx(u);
    const supervisorOf = c.all ? null : [...c.queues].filter(([, v]) => v.role === 'SUPERVISOR').map(([k]) => k);
    if (supervisorOf && !supervisorOf.length) throw new ForbiddenException();
    const words = splitWords(f.q);
    const excluded = splitWords(f.not);
    const scope: Prisma.TicketWhereInput[] = [{ source: { not: 'FRESHDESK' }, mergedIntoId: null }];
    if (f.queueId && (!supervisorOf || supervisorOf.includes(f.queueId))) scope.push({ queueId: f.queueId }); else if (supervisorOf) scope.push({ queueId: { in: supervisorOf } });
    if (f.from) scope.push({ createdAt: { gte: new Date(`${f.from}T00:00:00Z`) } });
    if (f.to) scope.push({ createdAt: { lt: new Date(new Date(`${f.to}T00:00:00Z`).getTime() + 86_400_000) } });
    const mentions = (ws: string[]): Prisma.TicketWhereInput => ({ OR: ws.flatMap((w): Prisma.TicketWhereInput[] => [{ title: { contains: w, mode: 'insensitive' } }, { description: { contains: w, mode: 'insensitive' } }, { entries: { some: { kind: { not: 'EVENT' }, body: { contains: w, mode: 'insensitive' } } } }]) });
    const status: Prisma.TicketWhereInput = f.status === 'abiertas' ? { status: { in: [...WORKING] } } : f.status === 'cerradas' ? { status: { in: ['CERRADO', 'CANCELADO', 'RESUELTO'] } } : {};
    const matching: Prisma.TicketWhereInput = { AND: [...scope, status, ...(words.length ? [mentions(words)] : []), ...(excluded.length ? [{ NOT: mentions(excluded) }] : [])] };
    return { f, words, excluded, matching, all: { AND: scope } as Prisma.TicketWhereInput };
  }
  private async caseRows(where: Prisma.TicketWhereInput, take: number) {
    const rows = await this.prisma.ticket.findMany({ where, take, orderBy: { createdAt: 'asc' }, include: { category: { select: { name: true } }, queue: { select: { name: true } }, assignee: { select: { fullName: true } } } });
    const cals = new Map<string, Awaited<ReturnType<TicketSlaService['calendarFor']>>>();
    const out: CaseRow[] = [];
    for (const t of rows) { if (!cals.has(t.queueId)) cals.set(t.queueId, await this.sla.calendarFor(t.queueId)); out.push(caseRow(t, cals.get(t.queueId)!)); }
    return out;
  }
  /** Tickets que mencionan alguna de las palabras (en el asunto, la descripción o los mensajes), con su cumplimiento de plazos y el contraste con toda la mesa. */
  async cases(u: AuthUser, raw: unknown) {
    const { f, words, excluded, matching, all } = await this.caseFilter(u, raw);
    const [rows, globalRows] = await Promise.all([this.caseRows(matching, 1500), this.caseRows(all, 20_000)]);
    return { filter: { words, excluded, from: f.from ?? null, to: f.to ?? null, status: f.status }, cases: rows, truncated: rows.length >= 1500, summary: { filtered: slaStats(rows), global: slaStats(globalRows) } };
  }
  /** Excel con los casos elegidos y el contraste de plazos. Sin nombres de solicitantes. */
  async casesExport(u: AuthUser, raw: unknown) {
    const { f, words, excluded, all } = await this.caseFilter(u, raw);
    const ids = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(1500) }), raw).ids;
    const [rows, globalRows] = await Promise.all([this.caseRows({ AND: [all, { id: { in: ids } }] }, 1500), this.caseRows(all, 20_000)]);
    if (!rows.length) throw new NotFoundException('Ninguno de los tickets elegidos está a tu alcance');
    const queue = f.queueId ? (await this.prisma.ticketQueue.findUnique({ where: { id: f.queueId }, select: { name: true } }))?.name : undefined;
    await this.audit.record({ actorId: u.id, action: 'ticket.cases.export', entity: 'Ticket', diff: { tickets: rows.length, words } });
    return casesWorkbook({ rows, global: slaStats(globalRows), filter: { words, excluded, from: f.from, to: f.to, queue, status: f.status }, generatedAt: new Date() });
  }
  private async supervisorScope(u: AuthUser, queueId?: string): Promise<Prisma.TicketWhereInput> {
    const c = await this.ctx(u);
    const supervisorOf = c.all ? null : [...c.queues].filter(([, v]) => v.role === 'SUPERVISOR').map(([k]) => k);
    if (supervisorOf && !supervisorOf.length) throw new ForbiddenException();
    const queues: Prisma.TicketWhereInput = queueId && (!supervisorOf || supervisorOf.includes(queueId)) ? { queueId } : supervisorOf ? { queueId: { in: supervisorOf } } : {};
    return { source: { not: 'FRESHDESK' }, mergedIntoId: null, ...queues };
  }
  /** Vencimientos y carga por agente de lo que está abierto ahora. */
  async panel(u: AuthUser, q: { queueId?: string }) {
    const scope = await this.supervisorScope(u, q.queueId);
    const open = await this.prisma.ticket.findMany({ where: { ...scope, status: { in: WORKING } }, include: this.include, orderBy: { slaDueAt: 'asc' }, take: 3000 });
    const rows = open.map((t) => ({ ...this.row(t), assigneeId: t.assigneeId }));
    const overdue = rows.filter((r) => r.slaState === 'VENCIDO');
    const soon = rows.filter((r) => r.slaState === 'POR_VENCER');
    const view = (r: (typeof rows)[number]) => ({ id: r.id, code: r.code, title: r.title, status: r.status, priority: r.priority, queue: r.queue, requester: r.requester, assignee: r.assignee, slaDueAt: r.slaDueAt, firstResponseOverdue: r.firstResponseOverdue });
    const resolved = await this.prisma.ticket.groupBy({ by: ['assigneeId'], where: { ...scope, resolvedAt: { gte: new Date(Date.now() - 30 * 86_400_000) }, assigneeId: { not: null } }, _count: { _all: true } });
    const ids = [...new Set([...rows.map((r) => r.assigneeId), ...resolved.map((r) => r.assigneeId)].filter((x): x is string => !!x))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const byAgent = ids.map((id) => {
      const mine = rows.filter((r) => r.assigneeId === id);
      return { id, name: names.get(id) ?? 'Sin nombre', open: mine.length, overdue: mine.filter((r) => r.slaState === 'VENCIDO').length, soon: mine.filter((r) => r.slaState === 'POR_VENCER').length, waiting: mine.filter((r) => r.status === 'EN_ESPERA').length, resolved30: resolved.find((r) => r.assigneeId === id)?._count._all ?? 0 };
    }).sort((a, b) => b.overdue - a.overdue || b.open - a.open);
    const unassigned = rows.filter((r) => !r.assigneeId);
    return {
      generatedAt: new Date(), totals: { open: rows.length, new: rows.filter((r) => r.status === 'NUEVO').length, overdue: overdue.length, soon: soon.length, unassigned: unassigned.length, waiting: rows.filter((r) => r.status === 'EN_ESPERA').length },
      overdue: overdue.slice(0, 30).map(view), soon: soon.slice(0, 30).map(view), unassigned: unassigned.slice(0, 30).map(view), byAgent,
    };
  }
  /** Libro mensual: solicitudes creadas en el mes (hora de Santiago) con su cumplimiento de plazos. */
  async monthly(u: AuthUser, q: { month?: string; queueId?: string }) {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month ?? '') ? q.month! : null;
    if (!month) throw new BadRequestException('Indique el mes como AAAA-MM');
    const scope = await this.supervisorScope(u, q.queueId);
    const { from, to } = santiagoMonth(month);
    const [rows, merged] = await Promise.all([
      this.prisma.ticket.findMany({ where: { ...scope, createdAt: { gte: from, lt: to } }, include: this.include, orderBy: { createdAt: 'asc' }, take: 10_000 }),
      this.prisma.ticket.count({ where: { source: { not: 'FRESHDESK' }, mergedIntoId: { not: null }, createdAt: { gte: from, lt: to }, ...(scope.queueId ? { queueId: scope.queueId } : {}) } }),
    ]);
    const cals = new Map<string, Awaited<ReturnType<TicketSlaService['calendarFor']>>>();
    const cal = async (qid: string) => { if (!cals.has(qid)) cals.set(qid, await this.sla.calendarFor(qid)); return cals.get(qid)!; };
    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
    let frMeasured = 0, frWithin = 0, frSum = 0, resMeasured = 0, resWithin = 0, rated = 0, ratingSum = 0, overdueNow = 0, resolvedInMonth = 0;
    const cat = new Map<string, { created: number; resolved: number; within: number }>();
    const agent = new Map<string, { assigned: number; resolved: number; within: number }>();
    const school = new Map<string, number>();
    const detail: MonthlyReport['detail'] = [];
    const rbds = [...new Set(rows.map((t) => t.schoolRbd).filter((x): x is string => !!x))];
    const schools = new Map((await this.prisma.school.findMany({ where: { rbd: { in: rbds } }, select: { rbd: true, name: true } })).map((s) => [s.rbd, s.name]));
    const STATUS: Record<string, string> = { NUEVO: 'Nuevo', EN_CURSO: 'En curso', EN_ESPERA: 'Esperando respuesta', RESUELTO: 'Resuelto', CERRADO: 'Cerrado', CANCELADO: 'Cancelado' };
    const PRIO: Record<string, string> = { BAJA: 'Baja', MEDIA: 'Media', ALTA: 'Alta', URGENTE: 'Urgente' };
    for (const t of rows) {
      const done = t.resolvedAt ?? t.closedAt;
      const counted = !!done && t.status !== 'CANCELADO';
      const frOk = t.firstResponseAt && t.firstResponseDueAt ? t.firstResponseAt <= t.firstResponseDueAt : null;
      const resOk = counted ? done! <= t.slaDueAt : null;
      if (t.firstResponseAt && t.firstResponseDueAt) { frMeasured++; if (frOk) frWithin++; frSum += businessMinutesBetween(t.createdAt, t.firstResponseAt, await cal(t.queueId)); }
      if (counted) { resMeasured++; if (resOk) resWithin++; }
      if (done && done >= from && done < to && t.status !== 'CANCELADO') resolvedInMonth++;
      if (t.rating) { rated++; ratingSum += t.rating; }
      if (this.sla.state(t).overdue) overdueNow++;
      const c = cat.get(t.category.name) ?? { created: 0, resolved: 0, within: 0 };
      c.created++; if (counted) { c.resolved++; if (resOk) c.within++; }
      cat.set(t.category.name, c);
      const an = t.assignee?.fullName ?? 'Sin asignar';
      const a = agent.get(an) ?? { assigned: 0, resolved: 0, within: 0 };
      a.assigned++; if (counted) { a.resolved++; if (resOk) a.within++; }
      agent.set(an, a);
      if (t.schoolRbd) school.set(t.schoolRbd, (school.get(t.schoolRbd) ?? 0) + 1);
      detail.push({
        code: t.code, createdAt: t.createdAt, queue: t.queue.name, category: t.category.name, priority: PRIO[t.priority] ?? t.priority, status: STATUS[t.status] ?? t.status, requester: t.requester.fullName,
        school: t.schoolRbd ? `${schools.get(t.schoolRbd) ?? ''} (RBD ${t.schoolRbd})`.trim() : '', assignee: t.assignee?.fullName ?? '', firstResponseAt: t.firstResponseAt, resolvedAt: done ?? null, dueAt: t.slaDueAt,
        firstResponseOk: frOk === null ? '' : frOk ? 'Sí' : 'No', resolutionOk: resOk === null ? '' : resOk ? 'Sí' : 'No', rating: t.rating,
      });
    }
    const queueName = scope.queueId && typeof scope.queueId === 'string' ? (await this.prisma.ticketQueue.findUnique({ where: { id: scope.queueId }, select: { name: true } }))?.name ?? 'Todas' : 'Todas las que supervisa';
    const report: MonthlyReport = {
      month, queueName, generatedAt: new Date(),
      summary: {
        created: rows.length, resolvedInMonth, openNow: rows.filter((t) => WORKING.includes(t.status) || t.status === 'RESUELTO').length, overdueNow, merged, autoClosed: rows.filter((t) => t.autoClosed).length,
        firstResponsePct: pct(frWithin, frMeasured), firstResponseAvgMin: frMeasured ? Math.round(frSum / frMeasured) : null, resolutionPct: pct(resWithin, resMeasured), ratingAvg: rated ? Math.round((ratingSum / rated) * 10) / 10 : null, ratingCount: rated,
      },
      byCategory: [...cat].map(([name, v]) => ({ name, created: v.created, resolved: v.resolved, withinPct: pct(v.within, v.resolved) })).sort((x, y) => y.created - x.created),
      byAgent: [...agent].map(([name, v]) => ({ name, assigned: v.assigned, resolved: v.resolved, withinPct: pct(v.within, v.resolved) })).sort((x, y) => y.assigned - x.assigned),
      bySchool: [...school].map(([rbd, count]) => ({ rbd, name: schools.get(rbd) ?? '', count })).sort((x, y) => y.count - x.count),
      detail,
    };
    await this.audit.record({ actorId: u.id, action: 'ticket.report.export', entity: 'Ticket', diff: { month, queueId: q.queueId ?? null, rows: rows.length } });
    return { month, buffer: await buildMonthlyWorkbook(report) };
  }
  /** Atajo para quien decide si mostrar la sección de informes. */
  async canReport(u: AuthUser) { const c = await this.ctx(u); return c.all || [...c.queues.values()].some((v) => v.role === 'SUPERVISOR'); }
}
/** Primer instante del mes y del siguiente, en hora de Santiago (UTC-3 en verano, UTC-4 en invierno). */
function santiagoMonth(month: string) {
  const [y, m] = month.split('-').map(Number);
  const at = (yy: number, mm: number) => {
    const key = `${yy}-${String(mm).padStart(2, '0')}-01`;
    for (const off of ['-04:00', '-03:00']) {
      const d = new Date(`${key}T00:00:00${off}`);
      if (d.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }) === key && d.toLocaleTimeString('en-GB', { timeZone: 'America/Santiago', hour12: false }).startsWith('00:00')) return d;
    }
    return new Date(`${key}T00:00:00-04:00`);
  };
  return { from: at(y, m), to: m === 12 ? at(y + 1, 1) : at(y, m + 1) };
}
