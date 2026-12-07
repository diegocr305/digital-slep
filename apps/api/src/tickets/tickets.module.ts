import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query, Res,
  UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { isValidRun, normalizeRun } from '@slep/shared';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../auth/auth';
import { ModuleAccessService, RequireModule } from '../catalog/modules.module';
import { MAX_EVIDENCE, safeName, sniffEvidence } from '../common/evidence';
import { parse } from '../common/zod';
import { PrismaService } from '../prisma/prisma.service';
import { DOCUMENT_STORAGE, DocumentStorage, sha256 } from '../storage/storage';

export const PRIORITIES = ['BAJA', 'MEDIA', 'ALTA', 'URGENTE'] as const;
export const OPEN_STATUSES = ['NUEVO', 'EN_CURSO', 'EN_ESPERA', 'RESUELTO'] as const;
const PAGE = 25;
const PRIORITY_RANK: Record<string, number> = { URGENTE: 0, ALTA: 1, MEDIA: 2, BAJA: 3 };

/** Colas y categorías iniciales, para partir sin configurar todo a mano. Se pueden editar o desactivar. */
export const DEFAULT_QUEUES = [
  { code: 'TI', name: 'Soporte tecnológico (TI)', description: 'Equipos, red, cuentas y sistemas', categories: [
    { name: 'Equipo con falla', priority: 'ALTA', slaHours: 24 }, { name: 'Cuenta, clave o acceso', priority: 'ALTA', slaHours: 8 },
    { name: 'Internet o red', priority: 'ALTA', slaHours: 24 }, { name: 'Instalación de software', priority: 'MEDIA', slaHours: 72 }, { name: 'Solicitud de equipo o accesorio', priority: 'MEDIA', slaHours: 120 } ] },
  { code: 'INFRA', name: 'Infraestructura', description: 'Mantención y reparaciones en oficinas y establecimientos', categories: [
    { name: 'Reparación o mantención', priority: 'MEDIA', slaHours: 120 }, { name: 'Emergencia (riesgo para las personas)', priority: 'URGENTE', slaHours: 8 } ] },
  { code: 'SSGG', name: 'Servicios Generales', description: 'Traslados, vehículos, aseo, insumos', categories: [
    { name: 'Insumos y materiales', priority: 'BAJA', slaHours: 120 }, { name: 'Traslados y vehículos', priority: 'MEDIA', slaHours: 72 } ] },
];

const createBody = z.object({
  categoryId: z.string().uuid(), title: z.string().trim().min(5).max(150), description: z.string().trim().min(10).max(5000), assetId: z.string().uuid().optional().or(z.literal('')),
});
const commentBody = z.object({ body: z.string().trim().min(1).max(5000), internal: z.enum(['true', 'false']).optional() });
const actionBody = z.discriminatedUnion('action', [
  z.object({ action: z.literal('take') }),
  z.object({ action: z.literal('assign'), userId: z.string().uuid() }),
  z.object({ action: z.literal('status'), status: z.enum(['EN_CURSO', 'EN_ESPERA', 'RESUELTO', 'CERRADO']), note: z.string().trim().max(2000).optional() }),
  z.object({ action: z.literal('priority'), priority: z.enum(PRIORITIES) }),
  z.object({ action: z.literal('transfer'), categoryId: z.string().uuid(), note: z.string().trim().max(2000).optional() }),
  z.object({ action: z.literal('cancel'), note: z.string().trim().max(2000).optional() }),
  z.object({ action: z.literal('confirm'), rating: z.number().int().min(1).max(5).optional(), comment: z.string().trim().max(1000).optional() }),
  z.object({ action: z.literal('reopen'), note: z.string().trim().min(5).max(2000) }),
]);
const queueBody = z.object({ code: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9_]+$/), name: z.string().trim().min(3).max(80), description: z.string().trim().max(300).optional() });
const categoryBody = z.object({ queueId: z.string().uuid(), name: z.string().trim().min(3).max(80), priority: z.enum(PRIORITIES).default('MEDIA'), slaHours: z.number().int().min(1).max(2000).default(72) });
const agentBody = z.object({ queueId: z.string().uuid(), run: z.string().trim().min(3) });

@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly modules: ModuleAccessService,
    @Inject(DOCUMENT_STORAGE) private readonly storage: DocumentStorage,
  ) {}

  private isAdmin(u: AuthUser) { return this.modules.canUse(u, 'mesa_ayuda_admin'); }
  /** Colas que la persona atiende; null significa todas (administración de la mesa). */
  private async agentQueues(u: AuthUser): Promise<string[] | null> {
    if (await this.isAdmin(u)) return null;
    return (await this.prisma.ticketAgent.findMany({ where: { userId: u.id }, select: { queueId: true } })).map((a) => a.queueId);
  }

  private async nextCode(tx: Prisma.TransactionClient) {
    const year = new Date().getFullYear();
    const c = await tx.ticketCounter.upsert({ where: { year }, create: { year, last: 1 }, update: { last: { increment: 1 } } });
    return `MA-${year}-${String(c.last).padStart(4, '0')}`;
  }

  private async saveFile(u: AuthUser, ticketId: string, file: Express.Multer.File | undefined) {
    if (!file?.buffer?.length) return null;
    if (file.size > MAX_EVIDENCE) throw new BadRequestException('El archivo supera 10 MB');
    const type = sniffEvidence(file.buffer);
    if (!type) throw new BadRequestException('Formato no permitido. Use PDF, Word, Excel, PowerPoint, PNG o JPG');
    const name = safeName(file.originalname ?? 'archivo');
    const key = `mesa-ayuda/${ticketId}/${randomUUID()}-${name.replace(/ /g, '_')}`;
    await this.storage.put(key, file.buffer, type);
    return (await this.prisma.evidenceFile.create({ data: { key, filename: name, contentType: type, size: file.size, sha256: sha256(file.buffer), uploadedById: u.id } })).id;
  }

  /** Lo que la persona puede elegir al solicitar: colas activas con sus categorías. */
  async catalog() {
    const queues = await this.prisma.ticketQueue.findMany({ where: { active: true }, orderBy: { name: 'asc' }, include: { categories: { where: { active: true }, orderBy: { name: 'asc' } } } });
    return queues.filter((q) => q.categories.length).map((q) => ({ id: q.id, code: q.code, name: q.name, description: q.description, categories: q.categories.map((c) => ({ id: c.id, name: c.name, priority: c.priority, slaHours: c.slaHours })) }));
  }

  async create(u: AuthUser, body: unknown, file: Express.Multer.File | undefined) {
    const input = parse(createBody, body);
    const cat = await this.prisma.ticketCategory.findFirst({ where: { id: input.categoryId, active: true, queue: { active: true } } });
    if (!cat) throw new BadRequestException('La categoría no existe o está inactiva');
    if (input.assetId && !(await this.prisma.asset.findUnique({ where: { id: input.assetId }, select: { id: true } }))) throw new BadRequestException('El equipo no existe');
    const ticket = await this.prisma.$transaction(async (tx) => {
      const t = await tx.ticket.create({
        data: {
          code: await this.nextCode(tx), queueId: cat.queueId, categoryId: cat.id, title: input.title, description: input.description, priority: cat.priority,
          requesterId: u.id, assetId: input.assetId || null, slaDueAt: new Date(Date.now() + cat.slaHours * 3_600_000),
        },
      });
      await tx.ticketEntry.create({ data: { ticketId: t.id, kind: 'EVENT', body: 'Solicitud creada', authorId: u.id } });
      await this.audit.record({ actorId: u.id, action: 'ticket.create', entity: 'Ticket', entityId: t.id, diff: { code: t.code, queueId: t.queueId } }, tx);
      return t;
    });
    const evidenceId = await this.saveFile(u, ticket.id, file);
    if (evidenceId) await this.prisma.ticketEntry.create({ data: { ticketId: ticket.id, kind: 'PUBLIC', body: 'Archivo adjunto', authorId: u.id, evidenceId } });
    return { id: ticket.id, code: ticket.code };
  }

  private row(t: Prisma.TicketGetPayload<{ include: { queue: true; category: true; requester: { select: { fullName: true } }; assignee: { select: { fullName: true } } } }>) {
    const open = (OPEN_STATUSES as readonly string[]).includes(t.status) && t.status !== 'RESUELTO';
    return {
      id: t.id, code: t.code, title: t.title, status: t.status, priority: t.priority, queue: t.queue.name, category: t.category.name, requester: t.requester.fullName,
      assignee: t.assignee?.fullName ?? null, createdAt: t.createdAt, updatedAt: t.updatedAt, slaDueAt: t.slaDueAt, overdue: open && t.slaDueAt.getTime() < Date.now(),
    };
  }
  private readonly include = { queue: true, category: true, requester: { select: { fullName: true } }, assignee: { select: { fullName: true } } } as const;

  async mine(u: AuthUser, scope: string | undefined, page: number) {
    const where: Prisma.TicketWhereInput = { requesterId: u.id, ...(scope === 'cerradas' ? { status: { in: ['CERRADO', 'CANCELADO'] } } : { status: { in: [...OPEN_STATUSES] } }) };
    const [total, rows] = await Promise.all([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({ where, orderBy: { updatedAt: 'desc' }, skip: (page - 1) * PAGE, take: PAGE, include: this.include }),
    ]);
    return { total, page, pageSize: PAGE, data: rows.map((t) => this.row(t)) };
  }

  async queue(u: AuthUser, q: { queueId?: string; status?: string; who?: string; query?: string; page?: number }) {
    const queues = await this.agentQueues(u);
    if (queues && !queues.length) throw new ForbiddenException();
    const where: Prisma.TicketWhereInput = {};
    where.queueId = q.queueId && (!queues || queues.includes(q.queueId)) ? q.queueId : queues ? { in: queues } : undefined;
    where.status = q.status === 'cerradas' ? { in: ['CERRADO', 'CANCELADO'] } : q.status && (OPEN_STATUSES as readonly string[]).includes(q.status) ? q.status : { in: [...OPEN_STATUSES] };
    if (q.who === 'yo') where.assigneeId = u.id;
    else if (q.who === 'sin_asignar') where.assigneeId = null;
    if (q.query?.trim()) {
      const s = q.query.trim();
      where.OR = [{ code: { contains: s, mode: 'insensitive' } }, { title: { contains: s, mode: 'insensitive' } }, { requester: { fullName: { contains: s, mode: 'insensitive' } } }];
    }
    const page = Math.max(1, Number(q.page) || 1);
    const [total, rows] = await Promise.all([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({ where, orderBy: [{ slaDueAt: 'asc' }], skip: (page - 1) * PAGE, take: PAGE, include: this.include }),
    ]);
    const data = rows.map((t) => this.row(t)).sort((a, b) => Number(b.overdue) - Number(a.overdue) || (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9));
    return { total, page, pageSize: PAGE, data };
  }

  async summary(u: AuthUser) {
    const queues = await this.agentQueues(u);
    const mine = await this.prisma.ticket.findMany({ where: { requesterId: u.id, status: { in: [...OPEN_STATUSES] } }, select: { status: true } });
    const out: Record<string, number | boolean> = {
      agent: !queues || queues.length > 0, mineOpen: mine.length, waitingOnMe: mine.filter((t) => t.status === 'EN_ESPERA' || t.status === 'RESUELTO').length,
      queueNew: 0, assignedToMe: 0, overdue: 0,
    };
    if (out.agent) {
      const scope: Prisma.TicketWhereInput = queues ? { queueId: { in: queues } } : {};
      const open = { in: ['NUEVO', 'EN_CURSO', 'EN_ESPERA'] };
      [out.queueNew, out.assignedToMe, out.overdue] = await Promise.all([
        this.prisma.ticket.count({ where: { ...scope, status: 'NUEVO' } }),
        this.prisma.ticket.count({ where: { ...scope, assigneeId: u.id, status: open } }),
        this.prisma.ticket.count({ where: { ...scope, status: open, slaDueAt: { lt: new Date() } } }),
      ]);
    }
    return out;
  }

  /** Carga el ticket y decide qué puede hacer la persona: solicitante, agente de la cola o administración. */
  private async load(u: AuthUser, id: string) {
    const t = await this.prisma.ticket.findUnique({ where: { id }, include: { ...this.include, requester: { select: { id: true, fullName: true, email: true, position: true } } } });
    if (!t) throw new NotFoundException();
    const queues = await this.agentQueues(u);
    const isRequester = t.requesterId === u.id;
    const isAgent = !queues || queues.includes(t.queueId);
    if (!isRequester && !isAgent) throw new NotFoundException(); // no revela que existe
    return { t, isRequester, isAgent };
  }

  async get(u: AuthUser, id: string) {
    const { t, isRequester, isAgent } = await this.load(u, id);
    const entries = await this.prisma.ticketEntry.findMany({
      where: { ticketId: id, ...(isAgent ? {} : { kind: { not: 'INTERNAL' } }) }, orderBy: { createdAt: 'asc' },
      include: { author: { select: { fullName: true } } },
    });
    const evidence = await this.prisma.evidenceFile.findMany({ where: { id: { in: entries.map((e) => e.evidenceId).filter((x): x is string => !!x) } }, select: { id: true, filename: true, size: true } });
    const open = ['NUEVO', 'EN_CURSO', 'EN_ESPERA'].includes(t.status);
    const base = this.row(t);
    return {
      ...base, description: t.description, assetId: t.assetId, firstResponseAt: t.firstResponseAt, resolvedAt: t.resolvedAt, closedAt: t.closedAt, rating: t.rating,
      requesterInfo: isAgent ? { name: t.requester.fullName, email: t.requester.email, position: t.requester.position } : null, isRequester, isAgent,
      abilities: {
        comment: !['CERRADO', 'CANCELADO'].includes(t.status), internal: isAgent && !['CERRADO', 'CANCELADO'].includes(t.status),
        take: isAgent && open && t.assigneeId !== u.id, assign: isAgent && open, status: isAgent && open, resolve: isAgent && open, close: isAgent && t.status === 'RESUELTO',
        transfer: isAgent && open, priority: isAgent && open, cancel: isRequester && open, confirm: isRequester && t.status === 'RESUELTO', reopen: isRequester && t.status === 'RESUELTO',
      },
      entries: entries.map((e) => ({ id: e.id, kind: e.kind, body: e.body, author: e.author.fullName, at: e.createdAt, evidence: evidence.find((x) => x.id === e.evidenceId) ?? null })),
      agents: isAgent ? (await this.prisma.ticketAgent.findMany({ where: { queueId: t.queueId }, include: { user: { select: { id: true, fullName: true } } } })).map((a) => ({ id: a.user.id, name: a.user.fullName })) : [],
    };
  }

  async comment(u: AuthUser, id: string, body: unknown, file: Express.Multer.File | undefined) {
    const input = parse(commentBody, body);
    const { t, isRequester, isAgent } = await this.load(u, id);
    if (['CERRADO', 'CANCELADO'].includes(t.status)) throw new BadRequestException('El ticket está cerrado: reábralo para escribir');
    const internal = input.internal === 'true';
    if (internal && !isAgent) throw new ForbiddenException('Solo quienes atienden la cola escriben notas internas');
    const evidenceId = await this.saveFile(u, id, file);
    await this.prisma.$transaction(async (tx) => {
      await tx.ticketEntry.create({ data: { ticketId: id, kind: internal ? 'INTERNAL' : 'PUBLIC', body: input.body, authorId: u.id, evidenceId } });
      const data: Prisma.TicketUpdateInput = {};
      if (!internal && isAgent && !isRequester && !t.firstResponseAt) data.firstResponseAt = new Date();
      if (!internal && isRequester && t.status === 'EN_ESPERA') data.status = 'EN_CURSO'; // respondió lo que se le pedía
      if (Object.keys(data).length) await tx.ticket.update({ where: { id }, data });
    });
    return { id };
  }

  private async event(tx: Prisma.TransactionClient, ticketId: string, authorId: string, body: string, data?: Prisma.InputJsonValue) {
    await tx.ticketEntry.create({ data: { ticketId, kind: 'EVENT', body, authorId, data } });
  }

  async act(u: AuthUser, id: string, raw: unknown) {
    const a = parse(actionBody, raw);
    const { t, isRequester, isAgent } = await this.load(u, id);
    const open = ['NUEVO', 'EN_CURSO', 'EN_ESPERA'].includes(t.status);
    const needAgent = () => { if (!isAgent) throw new ForbiddenException(); };
    const needOpen = () => { if (!open) throw new ConflictException('El ticket no está abierto'); };
    await this.prisma.$transaction(async (tx) => {
      const log = (action: string, diff?: Prisma.InputJsonValue) => this.audit.record({ actorId: u.id, action: `ticket.${action}`, entity: 'Ticket', entityId: id, diff }, tx);
      switch (a.action) {
        case 'take': {
          needAgent(); needOpen();
          await tx.ticket.update({ where: { id }, data: { assigneeId: u.id, status: t.status === 'NUEVO' ? 'EN_CURSO' : t.status, firstResponseAt: t.firstResponseAt ?? new Date() } });
          await this.event(tx, id, u.id, 'Tomó la solicitud');
          await log('take');
          break;
        }
        case 'assign': {
          needAgent(); needOpen();
          const target = await tx.ticketAgent.findFirst({ where: { queueId: t.queueId, userId: a.userId }, include: { user: { select: { fullName: true } } } });
          if (!target) throw new BadRequestException('Esa persona no atiende esta cola');
          await tx.ticket.update({ where: { id }, data: { assigneeId: a.userId, status: t.status === 'NUEVO' ? 'EN_CURSO' : t.status } });
          await this.event(tx, id, u.id, `Asignó la solicitud a ${target.user.fullName}`);
          await log('assign', { to: a.userId });
          break;
        }
        case 'status': {
          needAgent();
          const from = t.status;
          const allowed = (open && ['EN_CURSO', 'EN_ESPERA', 'RESUELTO', 'CERRADO'].includes(a.status)) || (from === 'RESUELTO' && ['EN_CURSO', 'CERRADO'].includes(a.status));
          if (!allowed || from === a.status) throw new ConflictException('Ese cambio de estado no es posible');
          if (['RESUELTO', 'CERRADO', 'EN_ESPERA'].includes(a.status) && (a.note ?? '').length < 5) throw new BadRequestException('Escriba una nota para el solicitante (mínimo 5 caracteres)');
          const now = new Date();
          await tx.ticket.update({
            where: { id },
            data: {
              status: a.status, firstResponseAt: t.firstResponseAt ?? now, assigneeId: t.assigneeId ?? u.id,
              ...(a.status === 'RESUELTO' ? { resolvedAt: now } : {}), ...(a.status === 'CERRADO' ? { closedAt: now, resolvedAt: t.resolvedAt ?? now } : {}), ...(a.status === 'EN_CURSO' ? { resolvedAt: null } : {}),
            },
          });
          if (a.note) await tx.ticketEntry.create({ data: { ticketId: id, kind: 'PUBLIC', body: a.note, authorId: u.id } });
          await this.event(tx, id, u.id, `Cambió el estado de ${from} a ${a.status}`, { from, to: a.status });
          await log('status', { from, to: a.status });
          break;
        }
        case 'priority': {
          needAgent(); needOpen();
          await tx.ticket.update({ where: { id }, data: { priority: a.priority } });
          await this.event(tx, id, u.id, `Cambió la prioridad de ${t.priority} a ${a.priority}`);
          await log('priority', { to: a.priority });
          break;
        }
        case 'transfer': {
          needAgent(); needOpen();
          const cat = await tx.ticketCategory.findFirst({ where: { id: a.categoryId, active: true, queue: { active: true } }, include: { queue: true } });
          if (!cat) throw new BadRequestException('La categoría no existe o está inactiva');
          await tx.ticket.update({ where: { id }, data: { queueId: cat.queueId, categoryId: cat.id, assigneeId: null, status: 'NUEVO', priority: cat.priority, slaDueAt: new Date(Date.now() + cat.slaHours * 3_600_000) } });
          await this.event(tx, id, u.id, `Derivó la solicitud a ${cat.queue.name} (${cat.name})${a.note ? `: ${a.note}` : ''}`);
          await log('transfer', { to: cat.queueId });
          break;
        }
        case 'cancel': {
          if (!isRequester) throw new ForbiddenException();
          needOpen();
          await tx.ticket.update({ where: { id }, data: { status: 'CANCELADO', closedAt: new Date() } });
          await this.event(tx, id, u.id, `Canceló la solicitud${a.note ? `: ${a.note}` : ''}`);
          await log('cancel');
          break;
        }
        case 'confirm': {
          if (!isRequester) throw new ForbiddenException();
          if (t.status !== 'RESUELTO') throw new ConflictException('El ticket no está resuelto');
          await tx.ticket.update({ where: { id }, data: { status: 'CERRADO', closedAt: new Date(), rating: a.rating ?? null, ratingComment: a.comment || null } });
          await this.event(tx, id, u.id, `Confirmó la solución${a.rating ? ` (calificación ${a.rating}/5)` : ''}`);
          await log('confirm', { rating: a.rating ?? null });
          break;
        }
        case 'reopen': {
          if (!isRequester) throw new ForbiddenException();
          if (t.status !== 'RESUELTO') throw new ConflictException('Solo se reabre una solicitud resuelta');
          await tx.ticket.update({ where: { id }, data: { status: 'EN_CURSO', resolvedAt: null } });
          await tx.ticketEntry.create({ data: { ticketId: id, kind: 'PUBLIC', body: a.note, authorId: u.id } });
          await this.event(tx, id, u.id, 'Reabrió la solicitud: la solución no resolvió el problema');
          await log('reopen');
          break;
        }
      }
    });
    if (a.action === 'transfer') { // la persona puede dejar de atender la cola de destino: se devuelve solo el resumen
      return { ...this.row(await this.prisma.ticket.findUniqueOrThrow({ where: { id }, include: this.include })), transferred: true };
    }
    return this.get(u, id);
  }

  async download(u: AuthUser, ticketId: string, evidenceId: string) {
    const { isAgent } = await this.load(u, ticketId);
    const e = await this.prisma.evidenceFile.findFirst({ where: { id: evidenceId } });
    const entry = e ? await this.prisma.ticketEntry.findFirst({ where: { ticketId, evidenceId, ...(isAgent ? {} : { kind: { not: 'INTERNAL' } }) } }) : null;
    if (!e || !entry) throw new NotFoundException();
    return { file: e, data: await this.storage.get(e.key) };
  }

  // ---------- Administración de la mesa ----------
  async adminList() {
    const queues = await this.prisma.ticketQueue.findMany({
      orderBy: { name: 'asc' },
      include: { categories: { orderBy: { name: 'asc' } }, agents: { include: { user: { select: { fullName: true, email: true } } } }, _count: { select: { tickets: true } } },
    });
    return queues.map((q) => ({
      id: q.id, code: q.code, name: q.name, description: q.description, active: q.active, tickets: q._count.tickets,
      categories: q.categories.map((c) => ({ id: c.id, name: c.name, priority: c.priority, slaHours: c.slaHours, active: c.active })),
      agents: q.agents.map((a) => ({ id: a.id, name: a.user.fullName, email: a.user.email })),
    }));
  }

  async createQueue(u: AuthUser, raw: unknown) {
    const b = parse(queueBody, raw);
    const code = b.code.toUpperCase();
    if (await this.prisma.ticketQueue.findUnique({ where: { code } })) throw new ConflictException('Ya existe una cola con ese código');
    const q = await this.prisma.ticketQueue.create({ data: { code, name: b.name, description: b.description || null } });
    await this.audit.record({ actorId: u.id, action: 'ticket.queue.create', entity: 'TicketQueue', entityId: q.id });
    return { id: q.id };
  }

  async updateQueue(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({ name: z.string().trim().min(3).max(80).optional(), description: z.string().trim().max(300).optional(), active: z.boolean().optional() }), raw);
    if (!(await this.prisma.ticketQueue.findUnique({ where: { id } }))) throw new NotFoundException();
    await this.prisma.ticketQueue.update({ where: { id }, data: b });
    await this.audit.record({ actorId: u.id, action: 'ticket.queue.update', entity: 'TicketQueue', entityId: id, diff: Object.keys(b) });
    return { id };
  }

  async createCategory(u: AuthUser, raw: unknown) {
    const b = parse(categoryBody, raw);
    if (!(await this.prisma.ticketQueue.findUnique({ where: { id: b.queueId } }))) throw new BadRequestException('La cola no existe');
    if (await this.prisma.ticketCategory.findUnique({ where: { queueId_name: { queueId: b.queueId, name: b.name } } })) throw new ConflictException('Ya existe esa categoría en la cola');
    const c = await this.prisma.ticketCategory.create({ data: b });
    await this.audit.record({ actorId: u.id, action: 'ticket.category.create', entity: 'TicketCategory', entityId: c.id });
    return { id: c.id };
  }

  async updateCategory(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({ name: z.string().trim().min(3).max(80).optional(), priority: z.enum(PRIORITIES).optional(), slaHours: z.number().int().min(1).max(2000).optional(), active: z.boolean().optional() }), raw);
    if (!(await this.prisma.ticketCategory.findUnique({ where: { id } }))) throw new NotFoundException();
    await this.prisma.ticketCategory.update({ where: { id }, data: b });
    await this.audit.record({ actorId: u.id, action: 'ticket.category.update', entity: 'TicketCategory', entityId: id, diff: Object.keys(b) });
    return { id };
  }

  async addAgent(u: AuthUser, raw: unknown) {
    const b = parse(agentBody, raw);
    if (!isValidRun(b.run)) throw new BadRequestException('RUN inválido');
    const user = await this.prisma.user.findUnique({ where: { run: normalizeRun(b.run) } });
    if (!user || !user.active) throw new NotFoundException('La persona no existe o está inactiva');
    if (!(await this.prisma.ticketQueue.findUnique({ where: { id: b.queueId } }))) throw new BadRequestException('La cola no existe');
    const a = await this.prisma.ticketAgent.upsert({ where: { queueId_userId: { queueId: b.queueId, userId: user.id } }, create: { queueId: b.queueId, userId: user.id }, update: {} });
    await this.audit.record({ actorId: u.id, action: 'ticket.agent.add', entity: 'TicketAgent', entityId: a.id });
    return { id: a.id };
  }

  async removeAgent(u: AuthUser, id: string) {
    const a = await this.prisma.ticketAgent.findUnique({ where: { id } });
    if (!a) throw new NotFoundException();
    const open = await this.prisma.ticket.count({ where: { assigneeId: a.userId, queueId: a.queueId, status: { in: ['NUEVO', 'EN_CURSO', 'EN_ESPERA'] } } });
    if (open) throw new ConflictException(`Tiene ${open} ticket(s) abiertos asignados: reasígnelos antes de quitarlo`);
    await this.prisma.ticketAgent.delete({ where: { id } });
    await this.audit.record({ actorId: u.id, action: 'ticket.agent.remove', entity: 'TicketAgent', entityId: id });
    return { id };
  }

  /** Crea las colas y categorías iniciales que falten. No toca las existentes. */
  async defaults(u: AuthUser) {
    let created = 0;
    for (const d of DEFAULT_QUEUES) {
      const q = (await this.prisma.ticketQueue.findUnique({ where: { code: d.code } })) ?? (created++, await this.prisma.ticketQueue.create({ data: { code: d.code, name: d.name, description: d.description } }));
      for (const c of d.categories) await this.prisma.ticketCategory.upsert({ where: { queueId_name: { queueId: q.id, name: c.name } }, create: { queueId: q.id, ...c }, update: {} });
    }
    await this.audit.record({ actorId: u.id, action: 'ticket.defaults', entity: 'TicketQueue', diff: { created } });
    return { created };
  }
}

@Controller('api/v1/tickets')
@RequireModule('mesa_ayuda')
export class TicketsController {
  constructor(private readonly svc: TicketsService) {}
  @Get('catalog') catalog() { return this.svc.catalog(); }
  @Get('summary') summary(@CurrentUser() u: AuthUser) { return this.svc.summary(u); }
  @Get('mine') mine(@CurrentUser() u: AuthUser, @Query('scope') scope?: string, @Query('page') page?: string) { return this.svc.mine(u, scope, Number(page) || 1); }
  @Get('queue') queue(@CurrentUser() u: AuthUser, @Query() q: { queueId?: string; status?: string; who?: string; query?: string; page?: number }) { return this.svc.queue(u, q); }

  @Post() @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_EVIDENCE } }))
  create(@CurrentUser() u: AuthUser, @Body() body: unknown, @UploadedFile() f?: Express.Multer.File) { return this.svc.create(u, body, f); }

  @Get(':id') get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.get(u, id); }

  @Post(':id/comments') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_EVIDENCE } }))
  comment(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() body: unknown, @UploadedFile() f?: Express.Multer.File) { return this.svc.comment(u, id, body, f); }

  @Post(':id/actions') @HttpCode(200) act(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() body: unknown) { return this.svc.act(u, id, body); }

  @Get(':id/evidence/:evidenceId')
  async evidence(@Param('id', ParseUUIDPipe) id: string, @Param('evidenceId', ParseUUIDPipe) evidenceId: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const { file, data } = await this.svc.download(u, id, evidenceId);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename.replace(/"/g, '')}"`);
    res.send(data);
  }
}

@Controller('api/v1/ticket-admin')
@RequireModule('mesa_ayuda_admin')
export class TicketAdminController {
  constructor(private readonly svc: TicketsService) {}
  @Get('queues') list() { return this.svc.adminList(); }
  @Post('defaults') @HttpCode(200) defaults(@CurrentUser() u: AuthUser) { return this.svc.defaults(u); }
  @Post('queues') @HttpCode(200) createQueue(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.createQueue(u, b); }
  @Post('queues/:id') @HttpCode(200) updateQueue(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.updateQueue(u, id, b); }
  @Post('categories') @HttpCode(200) createCategory(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.createCategory(u, b); }
  @Post('categories/:id') @HttpCode(200) updateCategory(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.updateCategory(u, id, b); }
  @Post('agents') @HttpCode(200) addAgent(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.addAgent(u, b); }
  @Post('agents/:id/remove') @HttpCode(200) removeAgent(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.removeAgent(u, id); }
}

@Module({ controllers: [TicketsController, TicketAdminController], providers: [TicketsService], exports: [TicketsService] })
export class TicketsModule {}
