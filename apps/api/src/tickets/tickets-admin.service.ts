import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isValidRun, normalizeRun } from '@slep/shared';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth';
import { parse } from '../common/zod';
import { DEFAULT_WINDOWS } from './business-time';
import { fieldsSchema } from './ticket-fields';
import { DEFAULT_CATEGORIES, DEFAULT_HOURS, DEFAULT_REPLIES, DEFAULT_SLA, TI_QUEUE } from './tickets.defaults';
import { PRIORITIES } from './tickets.sla';
import { PrismaService } from '../prisma/prisma.service';
import { replyDef } from './tickets.service';

export const AGENT_ROLES = ['AGENTE', 'SUPERVISOR', 'LECTOR'] as const;
export const AUDIENCES = ['INTERNO', 'ESTABLECIMIENTO', 'AMBOS'] as const;
export const AGENT_SCOPES = ['TODOS', 'GRUPO', 'PROPIOS'] as const;

const queueBody = z.object({ code: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9_]+$/), name: z.string().trim().min(3).max(80), description: z.string().trim().max(300).optional() });
const categoryCore = {
  name: z.string().trim().min(3).max(80), priority: z.enum(PRIORITIES), slaHours: z.number().int().min(1).max(2000), useOwnSla: z.boolean(), description: z.string().trim().max(400).nullable(),
  fields: fieldsSchema, autoReply: z.string().trim().max(3000).nullable(), autoClose: z.boolean(), groupId: z.string().uuid().nullable(), active: z.boolean(), audience: z.enum(AUDIENCES),
};
const categoryCreate = z.object({ queueId: z.string().uuid() }).extend({ ...categoryCore }).partial({ priority: true, slaHours: true, useOwnSla: true, description: true, fields: true, autoReply: true, autoClose: true, groupId: true, active: true, audience: true }).required({ name: true });
const categoryUpdate = z.object(categoryCore).partial();
const agentBody = z.object({ queueId: z.string().uuid(), run: z.string().trim().min(3), role: z.enum(AGENT_ROLES).default('AGENTE'), scope: z.enum(AGENT_SCOPES).default('TODOS') });
const hoursBody = z.object({
  days: z.array(z.object({ weekday: z.number().int().min(1).max(7), startMin: z.number().int().min(0).max(1439), endMin: z.number().int().min(1).max(1440) }).refine((d) => d.endMin > d.startMin, 'La hora de cierre debe ser posterior a la de apertura')).max(7),
});
const slaBody = z.object({
  policies: z.array(z.object({ priority: z.enum(PRIORITIES), firstResponseMin: z.number().int().min(5).max(100_000), resolutionMin: z.number().int().min(5).max(500_000) }).refine((p) => p.resolutionMin >= p.firstResponseMin, 'La solución no puede ser antes que la primera respuesta')).min(1).max(4),
});

@Injectable()
export class TicketAdminService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async adminList() {
    const queues = await this.prisma.ticketQueue.findMany({
      orderBy: { name: 'asc' },
      include: {
        categories: { orderBy: { name: 'asc' } }, agents: { include: { user: { select: { id: true, fullName: true, email: true } } } }, hours: true, sla: true,
        groups: { orderBy: { name: 'asc' }, include: { members: true } }, _count: { select: { tickets: true } },
      },
    });
    const users = await this.prisma.user.findMany({ where: { id: { in: queues.flatMap((q) => q.groups.flatMap((g) => g.members.map((m) => m.userId))) } }, select: { id: true, fullName: true } });
    const nameOf = new Map(users.map((u) => [u.id, u.fullName]));
    return queues.map((q) => ({
      id: q.id, code: q.code, name: q.name, description: q.description, active: q.active, copyTeam: q.copyTeam, tickets: q._count.tickets,
      hoursIsDefault: q.hours.length === 0,
      hours: (q.hours.length ? q.hours.map((h) => ({ weekday: h.weekday, startMin: h.startMin, endMin: h.endMin })) : DEFAULT_WINDOWS.map(([weekday, w]) => ({ weekday, ...w }))).sort((a, b) => a.weekday - b.weekday),
      sla: PRIORITIES.map((priority) => {
        const row = q.sla.find((s) => s.priority === priority);
        const d = DEFAULT_SLA.find((s) => s.priority === priority)!;
        return { priority, firstResponseMin: row?.firstResponseMin ?? d.firstResponseMin, resolutionMin: row?.resolutionMin ?? d.resolutionMin, isDefault: !row };
      }),
      groups: q.groups.map((g) => ({ id: g.id, name: g.name, active: g.active, members: g.members.map((m) => ({ id: m.userId, name: nameOf.get(m.userId) ?? '—' })) })),
      categories: q.categories.map((c) => ({
        id: c.id, name: c.name, priority: c.priority, slaHours: c.slaHours, useOwnSla: c.useOwnSla, active: c.active, description: c.description, fields: fieldsSchema.safeParse(c.fields).data ?? [], autoReply: c.autoReply, autoClose: c.autoClose, groupId: c.groupId, audience: c.audience,
      })),
      agents: q.agents.map((a) => ({
        id: a.id, userId: a.userId, name: a.user.fullName, email: a.user.email, role: a.role, scope: a.scope, hasSignature: !!a.signature,
        groupIds: q.groups.filter((g) => g.members.some((m) => m.userId === a.userId)).map((g) => g.id),
      })),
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
    const b = parse(z.object({ name: z.string().trim().min(3).max(80).optional(), description: z.string().trim().max(300).optional(), active: z.boolean().optional(), copyTeam: z.boolean().optional() }), raw);
    if (!(await this.prisma.ticketQueue.findUnique({ where: { id } }))) throw new NotFoundException();
    await this.prisma.ticketQueue.update({ where: { id }, data: b });
    await this.audit.record({ actorId: u.id, action: 'ticket.queue.update', entity: 'TicketQueue', entityId: id, diff: Object.keys(b) });
    return { id };
  }

  private async checkGroup(queueId: string, groupId: string | null | undefined) {
    if (groupId && !(await this.prisma.ticketGroup.findFirst({ where: { id: groupId, queueId } }))) throw new BadRequestException('El grupo no pertenece a la cola');
  }
  async createCategory(u: AuthUser, raw: unknown) {
    const b = parse(categoryCreate, raw);
    if (!(await this.prisma.ticketQueue.findUnique({ where: { id: b.queueId } }))) throw new BadRequestException('La cola no existe');
    if (await this.prisma.ticketCategory.findUnique({ where: { queueId_name: { queueId: b.queueId, name: b.name } } })) throw new ConflictException('Ya existe esa categoría en la cola');
    if (b.autoClose && !b.autoReply) throw new BadRequestException('Para cerrar automáticamente escriba la respuesta automática');
    await this.checkGroup(b.queueId, b.groupId);
    const c = await this.prisma.ticketCategory.create({ data: { ...b, fields: (b.fields ?? []) as Prisma.InputJsonValue, autoReply: b.autoReply || null } });
    await this.audit.record({ actorId: u.id, action: 'ticket.category.create', entity: 'TicketCategory', entityId: c.id });
    return { id: c.id };
  }
  async updateCategory(u: AuthUser, id: string, raw: unknown) {
    const b = parse(categoryUpdate, raw);
    const cur = await this.prisma.ticketCategory.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException();
    if ((b.autoClose ?? cur.autoClose) && !(b.autoReply === undefined ? cur.autoReply : b.autoReply)) throw new BadRequestException('Para cerrar automáticamente escriba la respuesta automática');
    await this.checkGroup(cur.queueId, b.groupId);
    if (b.name && b.name !== cur.name && (await this.prisma.ticketCategory.findUnique({ where: { queueId_name: { queueId: cur.queueId, name: b.name } } }))) throw new ConflictException('Ya existe esa categoría en la cola');
    await this.prisma.ticketCategory.update({ where: { id }, data: { ...b, fields: b.fields as Prisma.InputJsonValue | undefined, autoReply: b.autoReply === undefined ? undefined : b.autoReply || null } });
    await this.audit.record({ actorId: u.id, action: 'ticket.category.update', entity: 'TicketCategory', entityId: id, diff: Object.keys(b) });
    return { id };
  }

  async addAgent(u: AuthUser, raw: unknown) {
    const b = parse(agentBody, raw);
    if (!isValidRun(b.run)) throw new BadRequestException('RUN inválido');
    const user = await this.prisma.user.findUnique({ where: { run: normalizeRun(b.run) } });
    if (!user || !user.active) throw new NotFoundException('La persona no existe o está inactiva');
    if (!(await this.prisma.ticketQueue.findUnique({ where: { id: b.queueId } }))) throw new BadRequestException('La cola no existe');
    const a = await this.prisma.ticketAgent.upsert({ where: { queueId_userId: { queueId: b.queueId, userId: user.id } }, create: { queueId: b.queueId, userId: user.id, role: b.role, scope: b.scope }, update: { role: b.role, scope: b.scope } });
    await this.audit.record({ actorId: u.id, action: 'ticket.agent.add', entity: 'TicketAgent', entityId: a.id, diff: { role: b.role, scope: b.scope } });
    return { id: a.id };
  }
  /** Rol, alcance y grupos de una persona de la cola. */
  async updateAgent(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({ role: z.enum(AGENT_ROLES), scope: z.enum(AGENT_SCOPES), groupIds: z.array(z.string().uuid()).max(30).default([]) }), raw);
    const a = await this.prisma.ticketAgent.findUnique({ where: { id } });
    if (!a) throw new NotFoundException();
    const groups = await this.prisma.ticketGroup.findMany({ where: { queueId: a.queueId }, select: { id: true } });
    const valid = new Set(groups.map((g) => g.id));
    if (b.groupIds.some((g) => !valid.has(g))) throw new BadRequestException('Un grupo no pertenece a la cola');
    if (b.scope === 'GRUPO' && b.role !== 'SUPERVISOR' && !b.groupIds.length) throw new BadRequestException('Para ver solo los tickets de sus grupos, asígnele al menos un grupo');
    await this.prisma.$transaction(async (tx) => {
      await tx.ticketAgent.update({ where: { id }, data: { role: b.role, scope: b.scope } });
      await tx.ticketGroupMember.deleteMany({ where: { userId: a.userId, groupId: { in: [...valid] } } });
      if (b.groupIds.length) await tx.ticketGroupMember.createMany({ data: b.groupIds.map((groupId) => ({ groupId, userId: a.userId })) });
      await this.audit.record({ actorId: u.id, action: 'ticket.agent.update', entity: 'TicketAgent', entityId: id, diff: { role: b.role, scope: b.scope, groups: b.groupIds.length } }, tx);
    });
    return { id };
  }
  async removeAgent(u: AuthUser, id: string) {
    const a = await this.prisma.ticketAgent.findUnique({ where: { id } });
    if (!a) throw new NotFoundException();
    const open = await this.prisma.ticket.count({ where: { assigneeId: a.userId, queueId: a.queueId, status: { in: ['NUEVO', 'EN_CURSO', 'EN_ESPERA'] } } });
    if (open) throw new ConflictException(`Tiene ${open} ticket(s) abiertos asignados: reasígnelos antes de quitarlo`);
    await this.prisma.$transaction([
      this.prisma.ticketGroupMember.deleteMany({ where: { userId: a.userId, group: { queueId: a.queueId } } }),
      this.prisma.ticketAgent.delete({ where: { id } }),
    ]);
    await this.audit.record({ actorId: u.id, action: 'ticket.agent.remove', entity: 'TicketAgent', entityId: id });
    return { id };
  }

  async createGroup(u: AuthUser, raw: unknown) {
    const b = parse(z.object({ queueId: z.string().uuid(), name: z.string().trim().min(2).max(60) }), raw);
    if (!(await this.prisma.ticketQueue.findUnique({ where: { id: b.queueId } }))) throw new BadRequestException('La cola no existe');
    if (await this.prisma.ticketGroup.findUnique({ where: { queueId_name: { queueId: b.queueId, name: b.name } } })) throw new ConflictException('Ya existe un grupo con ese nombre');
    const g = await this.prisma.ticketGroup.create({ data: b });
    await this.audit.record({ actorId: u.id, action: 'ticket.group.create', entity: 'TicketGroup', entityId: g.id });
    return { id: g.id };
  }
  async updateGroup(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({ name: z.string().trim().min(2).max(60).optional(), active: z.boolean().optional() }), raw);
    if (!(await this.prisma.ticketGroup.findUnique({ where: { id } }))) throw new NotFoundException();
    await this.prisma.ticketGroup.update({ where: { id }, data: b });
    await this.audit.record({ actorId: u.id, action: 'ticket.group.update', entity: 'TicketGroup', entityId: id, diff: Object.keys(b) });
    return { id };
  }

  /** Reemplaza el horario de atención de la cola. Un día que no se incluye queda sin atención. */
  async setHours(u: AuthUser, queueId: string, raw: unknown) {
    const b = parse(hoursBody, raw);
    if (!(await this.prisma.ticketQueue.findUnique({ where: { id: queueId } }))) throw new NotFoundException();
    if (new Set(b.days.map((d) => d.weekday)).size !== b.days.length) throw new BadRequestException('Un día está repetido');
    await this.prisma.$transaction(async (tx) => {
      await tx.ticketHours.deleteMany({ where: { queueId } });
      if (b.days.length) await tx.ticketHours.createMany({ data: b.days.map((d) => ({ queueId, ...d })) });
      await this.audit.record({ actorId: u.id, action: 'ticket.hours', entity: 'TicketQueue', entityId: queueId, diff: { days: b.days.length } }, tx);
    });
    return { id: queueId };
  }
  async setSla(u: AuthUser, queueId: string, raw: unknown) {
    const b = parse(slaBody, raw);
    if (!(await this.prisma.ticketQueue.findUnique({ where: { id: queueId } }))) throw new NotFoundException();
    await this.prisma.$transaction(async (tx) => {
      for (const p of b.policies) await tx.ticketSla.upsert({ where: { queueId_priority: { queueId, priority: p.priority } }, create: { queueId, ...p }, update: { firstResponseMin: p.firstResponseMin, resolutionMin: p.resolutionMin } });
      await this.audit.record({ actorId: u.id, action: 'ticket.sla', entity: 'TicketQueue', entityId: queueId, diff: b.policies as unknown as Prisma.InputJsonValue }, tx);
    });
    return { id: queueId };
  }

  // ---------- respuestas frecuentes de la cola ----------
  async listReplies(queueId: string) {
    const rows = await this.prisma.ticketReply.findMany({ where: { queueId, ownerId: null }, orderBy: [{ folder: 'asc' }, { title: 'asc' }] });
    return rows.map((r) => ({ id: r.id, title: r.title, folder: r.folder, body: r.body, action: r.action, secretHours: r.secretHours, active: r.active, uses: r.uses }));
  }
  async createReply(u: AuthUser, raw: unknown) {
    const b = parse(replyDef.extend({ queueId: z.string().uuid() }), raw);
    if (!(await this.prisma.ticketQueue.findUnique({ where: { id: b.queueId } }))) throw new BadRequestException('La cola no existe');
    const r = await this.prisma.ticketReply.create({ data: { queueId: b.queueId, title: b.title, folder: b.folder || null, body: b.body, action: b.action, secretHours: b.secretHours, active: b.active } });
    await this.audit.record({ actorId: u.id, action: 'ticket.reply.create', entity: 'TicketReply', entityId: r.id });
    return { id: r.id };
  }
  async updateReply(u: AuthUser, id: string, raw: unknown) {
    const b = parse(replyDef.partial(), raw);
    if (!(await this.prisma.ticketReply.findFirst({ where: { id, ownerId: null } }))) throw new NotFoundException();
    await this.prisma.ticketReply.update({ where: { id }, data: { ...b, folder: b.folder === undefined ? undefined : b.folder || null } });
    await this.audit.record({ actorId: u.id, action: 'ticket.reply.update', entity: 'TicketReply', entityId: id, diff: Object.keys(b) });
    return { id };
  }

  /** Crea lo que falte de la mesa de TI: cola, categorías con su formulario, horario, plazos provisorios y respuestas. No pisa lo que ya se editó. */
  async defaults(u: AuthUser) {
    const out = { queue: 0, categories: 0, hours: 0, sla: 0, replies: 0, supervisor: 0 };
    let q = await this.prisma.ticketQueue.findUnique({ where: { code: TI_QUEUE.code } });
    if (!q) { q = await this.prisma.ticketQueue.create({ data: TI_QUEUE }); out.queue = 1; }
    for (const c of DEFAULT_CATEGORIES) {
      if (await this.prisma.ticketCategory.findUnique({ where: { queueId_name: { queueId: q.id, name: c.name } } })) continue;
      await this.prisma.ticketCategory.create({
        data: { queueId: q.id, name: c.name, priority: c.priority, slaHours: c.slaHours, useOwnSla: c.useOwnSla ?? false, description: c.description ?? null, fields: (c.fields ?? []) as unknown as Prisma.InputJsonValue, autoReply: c.autoReply ?? null, autoClose: c.autoClose ?? false, audience: c.audience ?? 'INTERNO' },
      });
      out.categories++;
    }
    if (!(await this.prisma.ticketHours.count({ where: { queueId: q.id } }))) { await this.prisma.ticketHours.createMany({ data: DEFAULT_HOURS.map((h) => ({ queueId: q!.id, ...h })) }); out.hours = DEFAULT_HOURS.length; }
    for (const s of DEFAULT_SLA) {
      if (await this.prisma.ticketSla.findUnique({ where: { queueId_priority: { queueId: q.id, priority: s.priority } } })) continue;
      await this.prisma.ticketSla.create({ data: { queueId: q.id, ...s } });
      out.sla++;
    }
    for (const r of DEFAULT_REPLIES) {
      if (await this.prisma.ticketReply.findFirst({ where: { queueId: q.id, ownerId: null, title: r.title } })) continue;
      await this.prisma.ticketReply.create({ data: { queueId: q.id, title: r.title, folder: r.folder, body: r.body, action: r.action } });
      out.replies++;
    }
    if (!(await this.prisma.ticketAgent.count({ where: { queueId: q.id, role: 'SUPERVISOR' } }))) {
      await this.prisma.ticketAgent.upsert({ where: { queueId_userId: { queueId: q.id, userId: u.id } }, create: { queueId: q.id, userId: u.id, role: 'SUPERVISOR', scope: 'TODOS' }, update: { role: 'SUPERVISOR', scope: 'TODOS' } });
      out.supervisor = 1;
    }
    await this.audit.record({ actorId: u.id, action: 'ticket.defaults', entity: 'TicketQueue', entityId: q.id, diff: out });
    return out;
  }

  /** Aplica los plazos sugeridos (por prioridad y por tipo) sobre lo que ya existe. Pisa los plazos de la cola; las categorías se emparejan por nombre. */
  async applySuggestedSla(u: AuthUser, queueId: string) {
    if (!(await this.prisma.ticketQueue.findUnique({ where: { id: queueId } }))) throw new NotFoundException();
    let categories = 0;
    await this.prisma.$transaction(async (tx) => {
      for (const s of DEFAULT_SLA) {
        await tx.ticketSla.upsert({ where: { queueId_priority: { queueId, priority: s.priority } }, create: { queueId, ...s }, update: { firstResponseMin: s.firstResponseMin, resolutionMin: s.resolutionMin } });
      }
      for (const c of DEFAULT_CATEGORIES) {
        const r = await tx.ticketCategory.updateMany({ where: { queueId, name: c.name }, data: { useOwnSla: c.useOwnSla ?? false, slaHours: c.slaHours } });
        categories += r.count;
      }
      await this.audit.record({ actorId: u.id, action: 'ticket.sla.defaults', entity: 'TicketQueue', entityId: queueId, diff: { priorities: DEFAULT_SLA.length, categories } }, tx);
    });
    return { priorities: DEFAULT_SLA.length, categories };
  }
}
