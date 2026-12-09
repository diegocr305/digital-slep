import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  FIRST_STAGE, LEGAL_ACCESS_LABEL, LEGAL_ACCESS_ROLES, LEGAL_LEADS, LEGAL_MODULE_OF_TYPE, LEGAL_HEARING_KINDS, LEGAL_MODALITIES, LEGAL_NOTICE_VIAS,
  LEGAL_PARTY_KINDS, LEGAL_REGIMES, LEGAL_STAGES, LEGAL_TYPES, LEGAL_TYPE_LABEL, LEGAL_TYPE_PREFIX, LEGAL_WRITERS, LegalAccessRole, LegalType, MILESTONES, OPENING_DEADLINES,
  addBusinessDays, businessDaysLeft, deadlineDays, deadlineRule, escapeHtml, isIsoDate, isValidRun, milestoneOf, normalizeRun, richToText, stageLabel, toRichHtml,
} from '@slep/shared';
import { PDFDocument } from 'pdf-lib';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth';
import { ModuleAccessService } from '../catalog/modules.module';
import { MAX_EVIDENCE, safeName, sniffEvidence } from '../common/evidence';
import { parse } from '../common/zod';
import { loadEnv } from '../config/env';
import { NotifyService } from '../notifications/notify.service';
import { longDate } from '../permits/permit.pdf';
import { PrismaService } from '../prisma/prisma.service';
import { DOCUMENT_STORAGE, DocumentStorage, sha256 } from '../storage/storage';
import { zonedToUtc } from '../tickets/business-time';
import { renderVariables } from '../tickets/reply-text';
import { LEGAL_PDF_TEMPLATE, renderLegalDocument } from './legal.pdf';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dateOnly = (s: string) => new Date(`${s}T00:00:00.000Z`);
const todaySantiago = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const ymd = z.string().refine((s) => isIsoDate(s), 'Fecha inválida (AAAA-MM-DD)');
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const opt = (max: number) => z.string().trim().max(max).optional().transform((v) => v || undefined);

const createBody = z.object({
  type: z.enum(LEGAL_TYPES), regime: z.enum(LEGAL_REGIMES).optional(), title: text(5, 200), subject: opt(4000), rexNumber: opt(40), rexDate: ymd.optional(), externalRef: opt(80),
  openedAt: ymd.optional(), fiscalId: z.string().uuid().optional(), actuarioId: z.string().uuid().optional(), abogadoId: z.string().uuid().optional(),
});
const partyBody = z.object({
  kind: z.enum(LEGAL_PARTY_KINDS), fullName: text(3, 200), run: z.string().trim().optional().refine((v) => !v || isValidRun(v), 'RUN inválido').transform((v) => (v ? normalizeRun(v) : undefined)),
  position: opt(150), email: z.string().trim().email().max(200).optional().or(z.literal('').transform(() => undefined)), phone: opt(40), note: opt(500),
});
const hearingBody = z.object({
  partyId: z.string().uuid().optional(), kind: z.enum(LEGAL_HEARING_KINDS), modality: z.enum(LEGAL_MODALITIES), date: ymd, time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida (HH:MM)'),
  place: opt(300), note: opt(500),
});
const accessBody = z.object({ userId: z.string().uuid(), role: z.enum(LEGAL_ACCESS_ROLES), note: opt(300) });
const SINGLE: readonly LegalAccessRole[] = ['FISCAL', 'INVESTIGADOR', 'ACTUARIO', 'ABOGADO'];

interface Ctx { admin: boolean; roles: LegalAccessRole[]; read: boolean; lead: boolean; write: boolean; manage: boolean }

/** Expedientes jurídicos: sumarios, descargos, recursos y procesos judiciales. */
@Injectable()
export class LegalService {
  constructor(
    private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly modules: ModuleAccessService, private readonly notify: NotifyService,
    @Inject(DOCUMENT_STORAGE) private readonly storage: DocumentStorage,
  ) {}

  // ---------- quién puede qué ----------
  static isAdmin(u: AuthUser) { return u.roles.includes('JURIDICA_ADMIN') || u.roles.includes('ADMIN_PLATAFORMA'); }
  private canCreate(u: AuthUser) { return LegalService.isAdmin(u) || u.roles.includes('JURIDICA'); }
  private async moduleOk(u: AuthUser, type: string) { return this.modules.canUse(u, LEGAL_MODULE_OF_TYPE[type as LegalType]); }
  private async ctx(u: AuthUser, caseId: string): Promise<Ctx> {
    const admin = LegalService.isAdmin(u);
    const rows = await this.prisma.legalAccess.findMany({ where: { caseId, userId: u.id, toAt: null }, select: { role: true } });
    const roles = rows.map((r) => r.role as LegalAccessRole);
    return { admin, roles, read: admin || roles.length > 0, lead: admin || roles.some((r) => LEGAL_LEADS.includes(r)), write: admin || roles.some((r) => LEGAL_WRITERS.includes(r)), manage: admin || roles.includes('ABOGADO') };
  }
  /** Carga el expediente si la persona puede leerlo. Si no, responde como si no existiera: es reservado. */
  private async load(u: AuthUser, id: string, need: 'read' | 'write' | 'lead' | 'manage' = 'read') {
    const c = await this.prisma.legalCase.findUnique({ where: { id } });
    if (!c || !(await this.moduleOk(u, c.type))) throw new NotFoundException();
    const x = await this.ctx(u, id);
    if (!x.read) throw new NotFoundException();
    if (need !== 'read' && !x[need]) throw new ForbiddenException(need === 'manage' ? 'Solo quien administra Jurídica o la abogada responsable puede hacerlo' : need === 'lead' ? 'Solo quien conduce el expediente puede hacerlo' : 'Su calidad en este expediente es solo de lectura');
    return { c, x };
  }
  private open(c: { closedAt: Date | null }) { if (c.closedAt) throw new ConflictException('El expediente está cerrado'); }
  private async holidays(from: string, to: string) {
    const rows = await this.prisma.holiday.findMany({ where: { date: { gte: dateOnly(from), lte: dateOnly(to) } }, select: { date: true } });
    return new Set(rows.map((r) => iso(r.date)));
  }
  private async event(tx: Prisma.TransactionClient | PrismaService, caseId: string, u: { id: string; fullName: string } | null, kind: string, body: string, data?: object) {
    await tx.legalEvent.create({ data: { caseId, actorId: u?.id ?? null, actorName: u?.fullName ?? 'Sistema', kind, body, data: (data ?? undefined) as Prisma.InputJsonValue | undefined } });
  }
  private async nextCode(tx: Prisma.TransactionClient, type: LegalType, year: number) {
    const key = `${type}-${year}`;
    const row = await tx.legalCounter.upsert({ where: { key }, create: { key, last: 1 }, update: { last: { increment: 1 } } });
    return `${LEGAL_TYPE_PREFIX[type]}-${year}-${String(row.last).padStart(3, '0')}`;
  }
  /** Da a la persona el submódulo del tipo, si aún no lo tiene (así lo ve en el menú; el servidor igual exige su calidad en el expediente). */
  private async ensureModule(userId: string, type: LegalType, actorId: string) {
    const code = LEGAL_MODULE_OF_TYPE[type];
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { roles: true } });
    if (!user) return;
    if (user.roles.some((r) => ['JURIDICA_ADMIN', 'ADMIN_PLATAFORMA'].includes(r.role))) return;
    await this.prisma.moduleGrant.upsert({ where: { moduleCode_kind_ref: { moduleCode: code, kind: 'USER', ref: userId } }, create: { moduleCode: code, kind: 'USER', ref: userId, createdById: actorId }, update: {} });
  }
  private async releaseModule(userId: string, type: LegalType) {
    const code = LEGAL_MODULE_OF_TYPE[type];
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { roles: true } });
    if (!user || user.roles.some((r) => ['JURIDICA', 'JURIDICA_ADMIN', 'ADMIN_PLATAFORMA'].includes(r.role))) return; // el equipo de Jurídica conserva lo que se le habilitó
    const types = LEGAL_TYPES.filter((t) => LEGAL_MODULE_OF_TYPE[t] === code);
    if (await this.prisma.legalAccess.count({ where: { userId, toAt: null, case: { type: { in: [...types] } } } })) return;
    await this.prisma.moduleGrant.deleteMany({ where: { moduleCode: code, kind: 'USER', ref: userId } });
  }

  // ---------- lista y alta ----------
  async people(u: AuthUser, query?: string) {
    const q = query?.trim();
    if (!q || q.length < 2) return [];
    return this.prisma.user.findMany({
      where: { active: true, roles: { none: { role: 'ESTABLECIMIENTO' } }, OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { run: { contains: q.replace(/\./g, '').toUpperCase() } }] },
      select: { id: true, run: true, fullName: true, position: true }, orderBy: { fullName: 'asc' }, take: 20,
    });
  }

  async list(u: AuthUser, q: { module?: string; status?: string; query?: string; stage?: string }) {
    const allowed: LegalType[] = [];
    for (const t of LEGAL_TYPES) if ((!q.module || LEGAL_MODULE_OF_TYPE[t] === q.module) && (await this.moduleOk(u, t))) allowed.push(t);
    if (!allowed.length) return { canCreate: false, items: [] };
    const admin = LegalService.isAdmin(u);
    const s = q.query?.trim();
    const where: Prisma.LegalCaseWhereInput = {
      type: { in: allowed }, ...(admin ? {} : { access: { some: { userId: u.id, toAt: null } } }),
      ...(q.status === 'cerrados' ? { closedAt: { not: null } } : q.status === 'todos' ? {} : { closedAt: null }), ...(q.stage ? { stage: q.stage } : {}),
      ...(s ? { OR: [{ code: { contains: s, mode: 'insensitive' } }, { title: { contains: s, mode: 'insensitive' } }, { rexNumber: { contains: s, mode: 'insensitive' } }, { parties: { some: { fullName: { contains: s, mode: 'insensitive' } } } }] } : {}),
    };
    const rows = await this.prisma.legalCase.findMany({
      where, orderBy: [{ closedAt: { sort: 'asc', nulls: 'first' } }, { openedAt: 'desc' }], take: 300,
      include: { deadlines: { where: { status: 'VIGENTE' }, orderBy: { dueDate: 'asc' } }, access: { where: { toAt: null }, include: { user: { select: { fullName: true } } } } },
    });
    const today = todaySantiago();
    const hol = await this.holidays(addYear(today, -1), addYear(today, 2));
    return {
      canCreate: this.canCreate(u) && (await Promise.all(allowed.map((t) => this.moduleOk(u, t)))).some(Boolean),
      types: allowed,
      items: rows.map((c) => {
        const next = c.deadlines[0];
        return {
          id: c.id, code: c.code, type: c.type, typeLabel: LEGAL_TYPE_LABEL[c.type as LegalType], regime: c.regime, title: c.title, stage: c.stage, stageLabel: stageLabel(c.type as LegalType, c.stage), rexNumber: c.rexNumber,
          openedAt: iso(c.openedAt), closedAt: c.closedAt, reserved: c.reserved,
          team: c.access.map((a) => ({ role: a.role, roleLabel: LEGAL_ACCESS_LABEL[a.role as LegalAccessRole] ?? a.role, name: a.user.fullName })),
          next: next ? { label: next.label, dueDate: iso(next.dueDate), ...deadlineState(today, iso(next.dueDate), hol) } : null,
        };
      }),
    };
  }

  async create(u: AuthUser, raw: unknown) {
    const b = parse(createBody, raw);
    if (!this.canCreate(u)) throw new ForbiddenException('Solo el equipo de Jurídica crea expedientes');
    if (!(await this.moduleOk(u, b.type))) throw new ForbiddenException('No tiene habilitado este submódulo de Jurídica');
    if ((b.type === 'SUMARIO' || b.type === 'INVESTIGACION_SUMARIA') && !b.regime) throw new BadRequestException('Indique el régimen (Programa 01 o 02): define las reglas y plazos aplicables');
    const today = todaySantiago();
    const openedAt = b.openedAt ?? b.rexDate ?? today;
    if (openedAt > today) throw new BadRequestException('La fecha de inicio no puede ser futura');
    const ids = [b.fiscalId, b.actuarioId, b.abogadoId].filter((x): x is string => !!x);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Una misma persona no puede tener dos calidades al abrir el expediente');
    const found = await this.prisma.user.findMany({ where: { id: { in: ids }, active: true }, include: { roles: true } });
    if (found.length !== ids.length || found.some((f) => f.roles.some((r) => r.role === 'ESTABLECIMIENTO'))) throw new BadRequestException('Alguna de las personas designadas no existe o no puede intervenir');
    const hol = await this.holidays(openedAt, addYear(openedAt, 1));
    const me = { id: u.id, fullName: u.fullName };
    const out = await this.prisma.$transaction(async (tx) => {
      const code = await this.nextCode(tx, b.type, Number(openedAt.slice(0, 4)));
      const c = await tx.legalCase.create({
        data: { code, type: b.type, regime: b.regime, title: b.title, subject: b.subject, stage: FIRST_STAGE[b.type], rexNumber: b.rexNumber, rexDate: b.rexDate ? dateOnly(b.rexDate) : null, externalRef: b.externalRef, openedAt: dateOnly(openedAt), reserved: true, createdById: u.id },
      });
      await this.event(tx, c.id, me, 'APERTURA', `Expediente abierto${b.rexNumber ? ` por la Resolución N.º ${b.rexNumber}` : ''}`, { type: b.type, regime: b.regime });
      for (const code of OPENING_DEADLINES[b.type]) await this.startDeadline(tx, c.id, b.type, code, openedAt, hol);
      const grants: [string | undefined, LegalAccessRole][] = [[b.fiscalId, b.type === 'INVESTIGACION_SUMARIA' ? 'INVESTIGADOR' : 'FISCAL'], [b.actuarioId, 'ACTUARIO'], [b.abogadoId, 'ABOGADO']];
      for (const [uid, role] of grants) if (uid) await this.grant(tx, c.id, uid, role, u.id, 'Designación al abrir el expediente');
      // Quien abre sin ser administrador queda con acceso: de lo contrario no vería su propio expediente.
      if (!LegalService.isAdmin(u) && !ids.includes(u.id)) await this.grant(tx, c.id, u.id, 'ABOGADO', u.id, 'Quien abrió el expediente');
      await this.audit.record({ actorId: u.id, action: 'legal.case.create', entity: 'LegalCase', entityId: c.id, diff: { code, type: b.type } }, tx);
      return c;
    });
    for (const uid of new Set([...ids, u.id])) await this.ensureModule(uid, b.type, u.id);
    for (const uid of ids) if (uid !== u.id) this.notify.toUser(uid, 'legal_designacion', () => this.notice(out, `Designación en ${out.code}`, 'Fue designado/a en un expediente reservado', [`Se le asignó una calidad en el expediente ${out.code}.`, 'La información es reservada: no la comparta fuera del procedimiento.']));
    return { id: out.id, code: out.code };
  }
  private async grant(tx: Prisma.TransactionClient, caseId: string, userId: string, role: LegalAccessRole, by: string, note?: string) {
    await tx.legalAccess.create({ data: { caseId, userId, role, grantedById: by, note } });
  }
  private notice(c: { id: string; code: string }, subject: string, title: string, intro: string[]) {
    return { subject: `${c.code}: ${subject}`, title, intro, button: { label: 'Abrir el expediente', to: `/juridica/expedientes/${c.id}` } };
  }

  // ---------- plazos ----------
  private async startDeadline(tx: Prisma.TransactionClient, caseId: string, type: LegalType, code: string, start: string, hol: Set<string>, daysOverride?: number) {
    const rule = deadlineRule(code);
    const days = daysOverride ?? deadlineDays(type, code);
    if (!rule || days === null) return null;
    await tx.legalDeadline.updateMany({ where: { caseId, code, status: 'VIGENTE' }, data: { status: 'CANCELADO' } });
    const due = addBusinessDays(start, days, hol);
    return tx.legalDeadline.create({ data: { caseId, code, label: rule.label, startDate: dateOnly(start), days, dueDate: dateOnly(due), originalDueDate: dateOnly(due), provisional: !!rule.provisional } });
  }
  async addDeadline(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({ label: text(3, 120), startDate: ymd, days: z.number().int().min(1).max(365).optional(), dueDate: ymd.optional(), note: opt(300) }).refine((x) => !!x.days !== !!x.dueDate, 'Indique los días hábiles o la fecha de vencimiento, no ambos'), raw);
    const { c } = await this.load(u, id, 'lead');
    this.open(c);
    const hol = await this.holidays(b.startDate, addYear(b.startDate, 2));
    const due = b.dueDate ?? addBusinessDays(b.startDate, b.days!, hol);
    if (due < b.startDate) throw new BadRequestException('El vencimiento no puede ser anterior al inicio');
    const d = await this.prisma.legalDeadline.create({ data: { caseId: id, code: 'MANUAL', label: b.label, startDate: dateOnly(b.startDate), days: b.days ?? null, dueDate: dateOnly(due), originalDueDate: dateOnly(due), note: b.note } });
    await this.event(this.prisma, id, u, 'PLAZO', `Plazo agregado: ${b.label}, vence el ${due}`, { deadlineId: d.id });
    await this.audit.record({ actorId: u.id, action: 'legal.deadline.add', entity: 'LegalDeadline', entityId: d.id });
    return { id: d.id, dueDate: due };
  }
  async extendDeadline(u: AuthUser, id: string, deadlineId: string, raw: unknown) {
    const b = parse(z.object({ dueDate: ymd, reason: text(5, 500), document: opt(120) }), raw);
    const { c } = await this.load(u, id, 'lead');
    this.open(c);
    const d = await this.prisma.legalDeadline.findFirst({ where: { id: deadlineId, caseId: id } });
    if (!d) throw new NotFoundException();
    if (d.status !== 'VIGENTE') throw new ConflictException('El plazo ya no está vigente');
    if (b.dueDate <= iso(d.dueDate)) throw new BadRequestException('La nueva fecha debe ser posterior a la actual');
    const rule = deadlineRule(d.code);
    const max = rule?.maxDays?.[c.type as LegalType];
    const hol = await this.holidays(iso(d.startDate), addYear(b.dueDate, 1));
    let warning: string | null = null;
    if (max) {
      const limit = addBusinessDays(iso(d.startDate), max, hol);
      if (b.dueDate > limit) throw new ConflictException(`La ampliación no puede pasar de ${max} días hábiles desde el inicio (hasta el ${limit}).`);
    }
    if (d.code === 'INVESTIGACION' && daysBetween(iso(c.openedAt), b.dueDate) > 60) warning = 'La investigación supera los 60 días desde la apertura: el artículo 135 del Estatuto Administrativo limita la prórroga. Valide con Jurídica.';
    await this.prisma.$transaction(async (tx) => {
      await tx.legalDeadline.update({ where: { id: d.id }, data: { dueDate: dateOnly(b.dueDate) } });
      await this.event(tx, id, u, 'PLAZO', `Plazo «${d.label}» ampliado del ${iso(d.dueDate)} al ${b.dueDate}: ${b.reason}${b.document ? ` (${b.document})` : ''}`, { deadlineId: d.id, from: iso(d.dueDate), to: b.dueDate });
      await this.audit.record({ actorId: u.id, action: 'legal.deadline.extend', entity: 'LegalDeadline', entityId: d.id, diff: { to: b.dueDate } }, tx);
    });
    return { id: d.id, warning };
  }
  async closeDeadline(u: AuthUser, id: string, deadlineId: string, raw: unknown) {
    const b = parse(z.object({ status: z.enum(['CUMPLIDO', 'CANCELADO']), date: ymd.optional(), reason: opt(300) }), raw);
    const { c } = await this.load(u, id, 'lead');
    this.open(c);
    const d = await this.prisma.legalDeadline.findFirst({ where: { id: deadlineId, caseId: id } });
    if (!d) throw new NotFoundException();
    if (d.status !== 'VIGENTE') throw new ConflictException('El plazo ya no está vigente');
    if (b.status === 'CANCELADO' && !b.reason) throw new BadRequestException('Indique por qué se cancela el plazo');
    await this.prisma.legalDeadline.update({ where: { id: d.id }, data: { status: b.status, doneAt: dateOnly(b.date ?? todaySantiago()), note: b.reason ?? d.note } });
    await this.event(this.prisma, id, u, 'PLAZO', `Plazo «${d.label}» ${b.status === 'CUMPLIDO' ? 'cumplido' : 'cancelado'}${b.reason ? `: ${b.reason}` : ''}`, { deadlineId: d.id });
    return { id: d.id };
  }

  // ---------- hitos y etapa ----------
  async milestone(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({ code: text(2, 60), date: ymd, note: opt(500), document: opt(120) }), raw);
    const { c } = await this.load(u, id, 'lead');
    this.open(c);
    const type = c.type as LegalType;
    const m = milestoneOf(type, b.code);
    if (!m) throw new BadRequestException('Ese hito no existe para este tipo de expediente');
    const today = todaySantiago();
    if (b.date > today) throw new BadRequestException('La fecha del hito no puede ser futura');
    if (b.date < iso(c.openedAt)) throw new BadRequestException('La fecha del hito no puede ser anterior a la apertura del expediente');
    const hol = await this.holidays(b.date, addYear(b.date, 1));
    await this.prisma.$transaction(async (tx) => {
      for (const code of m.completes ?? []) await tx.legalDeadline.updateMany({ where: { caseId: id, code, status: 'VIGENTE' }, data: { status: 'CUMPLIDO', doneAt: dateOnly(b.date) } });
      const started: string[] = [];
      for (const code of m.starts ?? []) { const d = await this.startDeadline(tx, id, type, code, b.date, hol); if (d) started.push(`${d.label} (vence el ${iso(d.dueDate)})`); }
      if (m.closes) await tx.legalDeadline.updateMany({ where: { caseId: id, status: 'VIGENTE' }, data: { status: 'CANCELADO', note: 'Cierre del expediente' } });
      await tx.legalCase.update({ where: { id }, data: { ...(m.toStage ? { stage: m.toStage } : {}), ...(m.closes ? { closedAt: dateOnly(b.date), closeNote: b.note } : {}) } });
      await this.event(tx, id, u, 'HITO', `${m.label} (${b.date})${b.note ? `: ${b.note}` : ''}${started.length ? `. Corre: ${started.join('; ')}` : ''}`, { code: b.code, date: b.date, document: b.document });
      await this.audit.record({ actorId: u.id, action: 'legal.milestone', entity: 'LegalCase', entityId: id, diff: { code: b.code, date: b.date } }, tx);
    });
    return this.get(u, id);
  }
  /** Mover a otra etapa sin hito (por ejemplo, volver a Investigación si el Director ordena nuevas diligencias). */
  async setStage(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({ stage: text(2, 40), reason: text(5, 500) }), raw);
    const { c } = await this.load(u, id, 'lead');
    this.open(c);
    const stages = LEGAL_STAGES[c.type as LegalType];
    if (!stages.some((s) => s.code === b.stage) || b.stage === 'CERRADO') throw new BadRequestException('Etapa inválida. Para cerrar use el hito de término');
    if (b.stage === c.stage) throw new ConflictException('El expediente ya está en esa etapa');
    await this.prisma.legalCase.update({ where: { id }, data: { stage: b.stage } });
    await this.event(this.prisma, id, u, 'ETAPA', `Cambio de etapa: ${stageLabel(c.type as LegalType, c.stage)} → ${stageLabel(c.type as LegalType, b.stage)}. ${b.reason}`, { from: c.stage, to: b.stage });
    await this.audit.record({ actorId: u.id, action: 'legal.stage', entity: 'LegalCase', entityId: id, diff: { from: c.stage, to: b.stage } });
    return this.get(u, id);
  }
  async update(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({ title: text(5, 200).optional(), subject: opt(4000), rexNumber: opt(40), rexDate: ymd.optional(), externalRef: opt(80), regime: z.enum(LEGAL_REGIMES).optional() }), raw);
    const { c } = await this.load(u, id, 'lead');
    this.open(c);
    await this.prisma.legalCase.update({ where: { id }, data: { ...b, rexDate: b.rexDate ? dateOnly(b.rexDate) : undefined } });
    await this.event(this.prisma, id, u, 'DATOS', `Datos del expediente modificados: ${Object.keys(b).join(', ')}`);
    await this.audit.record({ actorId: u.id, action: 'legal.case.update', entity: 'LegalCase', entityId: id, diff: Object.keys(b) });
    return this.get(u, id);
  }

  // ---------- detalle ----------
  async get(u: AuthUser, id: string) {
    const { c, x } = await this.load(u, id);
    const type = c.type as LegalType;
    const [deadlines, parties, hearings, access, documents, files, events, templates] = await Promise.all([
      this.prisma.legalDeadline.findMany({ where: { caseId: id }, orderBy: [{ status: 'asc' }, { dueDate: 'asc' }] }),
      this.prisma.legalParty.findMany({ where: { caseId: id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.legalHearing.findMany({ where: { caseId: id }, orderBy: { scheduledAt: 'asc' } }),
      this.prisma.legalAccess.findMany({ where: { caseId: id }, orderBy: { fromAt: 'asc' }, include: { user: { select: { fullName: true, position: true } } } }),
      this.prisma.legalDocument.findMany({ where: { caseId: id }, orderBy: { createdAt: 'asc' }, include: { versions: { orderBy: { version: 'desc' } } } }),
      this.prisma.legalFile.findMany({ where: { caseId: id }, orderBy: { createdAt: 'asc' }, include: { evidence: { select: { filename: true, size: true, contentType: true } } } }),
      this.prisma.legalEvent.findMany({ where: { caseId: id }, orderBy: { at: 'desc' }, take: 400 }),
      this.prisma.legalTemplate.findMany({ where: { active: true, types: { has: c.type } }, orderBy: [{ folder: 'asc' }, { name: 'asc' }], select: { code: true, name: true, folder: true } }),
    ]);
    const today = todaySantiago();
    const hol = await this.holidays(addYear(today, -1), addYear(today, 2));
    const active = deadlines.filter((d) => d.status === 'VIGENTE');
    const failed = new Map<string, number>();
    for (const e of events) { const d = e.data as { partyId?: string; subject?: string; outcome?: string } | null; if (e.kind === 'NOTIFICACION' && d?.outcome === 'INFRUCTUOSA') failed.set(`${d.partyId ?? ''}|${d.subject ?? ''}`, (failed.get(`${d.partyId ?? ''}|${d.subject ?? ''}`) ?? 0) + 1); }
    const folioIndex = [
      ...documents.flatMap((d) => d.versions.filter((v) => v.status === 'FINAL' && v.folioFrom).map((v) => ({ kind: 'DOCUMENTO', title: `${d.title} (versión ${v.version})`, folioFrom: v.folioFrom!, folioTo: v.folioTo!, at: v.createdAt }))),
      ...files.filter((f) => f.folioFrom).map((f) => ({ kind: 'ARCHIVO', title: f.title, folioFrom: f.folioFrom!, folioTo: f.folioTo!, at: f.createdAt })),
    ].sort((a, b) => a.folioFrom - b.folioFrom);
    return {
      id: c.id, code: c.code, type, typeLabel: LEGAL_TYPE_LABEL[type], regime: c.regime, title: c.title, subject: c.subject, stage: c.stage, stageLabel: stageLabel(type, c.stage), stages: LEGAL_STAGES[type],
      rexNumber: c.rexNumber, rexDate: c.rexDate ? iso(c.rexDate) : null, externalRef: c.externalRef, reserved: c.reserved, openedAt: iso(c.openedAt), closedAt: c.closedAt, closeNote: c.closeNote, folioNext: c.folioNext,
      me: { admin: x.admin, roles: x.roles, lead: x.lead, write: x.write, manage: x.manage },
      milestones: c.closedAt ? [] : MILESTONES[type].map((m) => ({ code: m.code, label: m.label, help: m.help, toStage: m.toStage ? stageLabel(type, m.toStage) : null, closes: !!m.closes })),
      deadlines: deadlines.map((d) => ({
        id: d.id, code: d.code, label: d.label, startDate: iso(d.startDate), days: d.days, dueDate: iso(d.dueDate), originalDueDate: iso(d.originalDueDate), extended: iso(d.dueDate) !== iso(d.originalDueDate),
        status: d.status, provisional: d.provisional, note: d.note, doneAt: d.doneAt ? iso(d.doneAt) : null, canExtend: d.status === 'VIGENTE' && !!deadlineRule(d.code),
        ...(d.status === 'VIGENTE' ? deadlineState(today, iso(d.dueDate), hol) : { state: d.status, daysLeft: null }),
      })),
      nextDeadline: active[0] ? { label: active[0].label, dueDate: iso(active[0].dueDate), ...deadlineState(today, iso(active[0].dueDate), hol) } : null,
      parties, hearings: hearings.map((h) => ({ ...h, scheduledAt: h.scheduledAt, partyName: parties.find((p) => p.id === h.partyId)?.fullName ?? null })),
      access: access.map((a) => ({ id: a.id, userId: a.userId, name: a.user.fullName, position: a.user.position, role: a.role, roleLabel: LEGAL_ACCESS_LABEL[a.role as LegalAccessRole] ?? a.role, fromAt: a.fromAt, toAt: a.toAt, note: a.note })),
      documents: documents.map((d) => ({ id: d.id, title: d.title, templateCode: d.templateCode, status: d.status, currentVersion: d.currentVersion, createdAt: d.createdAt, versions: d.versions.map((v) => ({ version: v.version, status: v.status, reason: v.reason, createdAt: v.createdAt, folioFrom: v.folioFrom, folioTo: v.folioTo, hasPdf: !!v.pdfKey })) })),
      files: files.map((f) => ({ id: f.id, title: f.title, kind: f.kind, folioFrom: f.folioFrom, folioTo: f.folioTo, createdAt: f.createdAt, filename: f.evidence.filename, size: f.evidence.size })),
      index: folioIndex, templates, failedNotices: Object.fromEntries(failed),
      events: events.map((e) => ({ id: e.id, at: e.at, actor: e.actorName, kind: e.kind, body: e.body })),
    };
  }

  // ---------- participantes ----------
  async addParty(u: AuthUser, id: string, raw: unknown) {
    const b = parse(partyBody, raw);
    const { c } = await this.load(u, id, 'write');
    this.open(c);
    const linked = b.run ? await this.prisma.user.findUnique({ where: { run: b.run }, select: { id: true } }) : null;
    const p = await this.prisma.legalParty.create({ data: { caseId: id, ...b, userId: linked?.id } });
    await this.event(this.prisma, id, u, 'PARTICIPANTE', `Participante agregado: ${b.fullName} (${b.kind})`, { partyId: p.id });
    await this.audit.record({ actorId: u.id, action: 'legal.party.add', entity: 'LegalParty', entityId: p.id });
    return { id: p.id };
  }
  async updateParty(u: AuthUser, id: string, partyId: string, raw: unknown) {
    const b = parse(partyBody.partial(), raw);
    const { c } = await this.load(u, id, 'write');
    this.open(c);
    const p = await this.prisma.legalParty.findFirst({ where: { id: partyId, caseId: id } });
    if (!p) throw new NotFoundException();
    await this.prisma.legalParty.update({ where: { id: partyId }, data: b });
    await this.event(this.prisma, id, u, 'PARTICIPANTE', `Datos de ${p.fullName} modificados: ${Object.keys(b).join(', ')}`, { partyId });
    return { id: partyId };
  }

  // ---------- equipo del expediente ----------
  async addAccess(u: AuthUser, id: string, raw: unknown) {
    const b = parse(accessBody, raw);
    const { c } = await this.load(u, id, 'manage');
    this.open(c);
    const target = await this.prisma.user.findUnique({ where: { id: b.userId }, include: { roles: true } });
    if (!target || !target.active || target.roles.some((r) => r.role === 'ESTABLECIMIENTO')) throw new BadRequestException('La persona no existe o no puede intervenir en un expediente');
    // Quien es inculpado/a no puede conducir ni conocer el expediente.
    const conflict = await this.prisma.legalParty.findFirst({ where: { caseId: id, kind: { in: ['INCULPADO', 'DEMANDADO', 'RECURRENTE'] }, OR: [{ userId: target.id }, { run: target.run }] } });
    if (conflict) throw new ConflictException(`${target.fullName} figura como ${conflict.kind.toLowerCase()} en este expediente y no puede intervenir en él.`);
    const dup = await this.prisma.legalAccess.findFirst({ where: { caseId: id, userId: b.userId, role: b.role, toAt: null } });
    if (dup) throw new ConflictException('La persona ya tiene esa calidad en el expediente');
    const replaced: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      // Fiscal, investigador, actuario y abogado responsable son una sola persona a la vez: el traspaso deja el historial.
      if (SINGLE.includes(b.role)) {
        const prev = await tx.legalAccess.findMany({ where: { caseId: id, role: b.role, toAt: null }, include: { user: { select: { fullName: true } } } });
        for (const p of prev) {
          await tx.legalAccess.update({ where: { id: p.id }, data: { toAt: new Date(), note: `${p.note ? `${p.note}. ` : ''}Reemplazado/a por ${target.fullName}` } });
          await this.event(tx, id, u, 'ACCESO', `Termina la calidad de ${LEGAL_ACCESS_LABEL[b.role]} de ${p.user.fullName}: reemplazado/a por ${target.fullName}`, { userId: p.userId, role: b.role });
          replaced.push(p.userId);
        }
      }
      await this.grant(tx, id, b.userId, b.role, u.id, b.note);
      await this.event(tx, id, u, 'ACCESO', `${target.fullName} queda como ${LEGAL_ACCESS_LABEL[b.role]}${b.note ? `: ${b.note}` : ''}`, { userId: b.userId, role: b.role });
      await this.audit.record({ actorId: u.id, action: 'legal.access.grant', entity: 'LegalCase', entityId: id, diff: { userId: b.userId, role: b.role } }, tx);
    });
    for (const prevUser of replaced) if (prevUser !== b.userId) await this.releaseModule(prevUser, c.type as LegalType);
    await this.ensureModule(b.userId, c.type as LegalType, u.id);
    this.notify.toUser(b.userId, 'legal_designacion', () => this.notice(c, `Designación en ${c.code}`, 'Fue designado/a en un expediente reservado', [`Se le asignó la calidad de ${LEGAL_ACCESS_LABEL[b.role]} en el expediente ${c.code}.`, 'La información es reservada: no la comparta fuera del procedimiento.']));
    return this.get(u, id);
  }
  async endAccess(u: AuthUser, id: string, accessId: string, raw: unknown) {
    const b = parse(z.object({ note: text(5, 300) }), raw);
    const { c } = await this.load(u, id, 'manage');
    const a = await this.prisma.legalAccess.findFirst({ where: { id: accessId, caseId: id, toAt: null }, include: { user: { select: { fullName: true } } } });
    if (!a) throw new NotFoundException();
    await this.prisma.$transaction(async (tx) => {
      await tx.legalAccess.update({ where: { id: a.id }, data: { toAt: new Date(), note: `${a.note ? `${a.note}. ` : ''}${b.note}` } });
      await this.event(tx, id, u, 'ACCESO', `Termina la calidad de ${LEGAL_ACCESS_LABEL[a.role as LegalAccessRole]} de ${a.user.fullName}: ${b.note}`, { userId: a.userId, role: a.role });
      await this.audit.record({ actorId: u.id, action: 'legal.access.revoke', entity: 'LegalCase', entityId: id, diff: { userId: a.userId, role: a.role } }, tx);
    });
    await this.releaseModule(a.userId, c.type as LegalType);
    return this.get(u, id);
  }

  // ---------- diligencias y notificaciones ----------
  private when(date: string, time: string) { const [h, m] = time.split(':').map(Number); return zonedToUtc(date, h * 60 + m); }
  async addHearing(u: AuthUser, id: string, raw: unknown) {
    const b = parse(hearingBody, raw);
    const { c } = await this.load(u, id, 'write');
    this.open(c);
    if (b.partyId && !(await this.prisma.legalParty.findFirst({ where: { id: b.partyId, caseId: id } }))) throw new BadRequestException('El participante no pertenece al expediente');
    const at = this.when(b.date, b.time);
    const h = await this.prisma.legalHearing.create({ data: { caseId: id, partyId: b.partyId, kind: b.kind, modality: b.modality, scheduledAt: at, place: b.place, note: b.note, createdById: u.id } });
    await this.event(this.prisma, id, u, 'DILIGENCIA', `Diligencia programada: ${b.kind} el ${b.date} a las ${b.time}${b.place ? ` en ${b.place}` : ''}`, { hearingId: h.id });
    await this.audit.record({ actorId: u.id, action: 'legal.hearing.add', entity: 'LegalHearing', entityId: h.id });
    return { id: h.id };
  }
  async rescheduleHearing(u: AuthUser, id: string, hearingId: string, raw: unknown) {
    const b = parse(z.object({ date: ymd, time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), place: opt(300), modality: z.enum(LEGAL_MODALITIES).optional(), reason: text(5, 500) }), raw);
    const { c } = await this.load(u, id, 'write');
    this.open(c);
    const h = await this.prisma.legalHearing.findFirst({ where: { id: hearingId, caseId: id } });
    if (!h) throw new NotFoundException();
    if (h.status === 'REALIZADA') throw new ConflictException('La diligencia ya se realizó');
    const at = this.when(b.date, b.time);
    await this.prisma.legalHearing.update({ where: { id: hearingId }, data: { scheduledAt: at, status: 'REPROGRAMADA', place: b.place ?? h.place, modality: b.modality ?? h.modality } });
    await this.event(this.prisma, id, u, 'DILIGENCIA', `Diligencia reprogramada del ${h.scheduledAt.toISOString()} al ${b.date} ${b.time}: ${b.reason}`, { hearingId, from: h.scheduledAt.toISOString(), to: at.toISOString() });
    await this.audit.record({ actorId: u.id, action: 'legal.hearing.reschedule', entity: 'LegalHearing', entityId: hearingId });
    return { id: hearingId };
  }
  async hearingResult(u: AuthUser, id: string, hearingId: string, raw: unknown) {
    const b = parse(z.object({ status: z.enum(['REALIZADA', 'NO_COMPARECE', 'SUSPENDIDA']), note: opt(500) }), raw);
    const { c } = await this.load(u, id, 'write');
    this.open(c);
    const h = await this.prisma.legalHearing.findFirst({ where: { id: hearingId, caseId: id } });
    if (!h) throw new NotFoundException();
    if (b.status !== 'REALIZADA' && !b.note) throw new BadRequestException('Indique qué ocurrió (motivo o constancia)');
    await this.prisma.legalHearing.update({ where: { id: hearingId }, data: { status: b.status, note: b.note ?? h.note } });
    await this.event(this.prisma, id, u, 'DILIGENCIA', `Diligencia ${b.status === 'REALIZADA' ? 'realizada' : b.status === 'NO_COMPARECE' ? 'sin comparecencia' : 'suspendida'}${b.note ? `: ${b.note}` : ''}`, { hearingId, status: b.status });
    return { id: hearingId };
  }
  /** Constancia de un intento de notificación. Una notificación formal es distinta de confirmar la agenda por correo. */
  async addNotice(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({ partyId: z.string().uuid(), subject: text(3, 200), via: z.enum(LEGAL_NOTICE_VIAS), outcome: z.enum(['EXITOSA', 'INFRUCTUOSA']), date: ymd.optional(), note: opt(500) }), raw);
    const { c } = await this.load(u, id, 'write');
    this.open(c);
    const p = await this.prisma.legalParty.findFirst({ where: { id: b.partyId, caseId: id } });
    if (!p) throw new BadRequestException('El participante no pertenece al expediente');
    const before = (await this.prisma.legalEvent.findMany({ where: { caseId: id, kind: 'NOTIFICACION' }, select: { data: true } })).filter((e) => { const d = e.data as { partyId?: string; subject?: string; outcome?: string }; return d?.partyId === b.partyId && d.subject === b.subject && d.outcome === 'INFRUCTUOSA'; }).length;
    const failed = before + (b.outcome === 'INFRUCTUOSA' ? 1 : 0);
    await this.event(this.prisma, id, u, 'NOTIFICACION', `Notificación a ${p.fullName} («${b.subject}»), vía ${b.via}: ${b.outcome === 'EXITOSA' ? 'efectuada' : 'infructuosa'}${b.date ? ` el ${b.date}` : ''}${b.note ? `. ${b.note}` : ''}`, { partyId: b.partyId, subject: b.subject, via: b.via, outcome: b.outcome, date: b.date });
    await this.audit.record({ actorId: u.id, action: 'legal.notice', entity: 'LegalCase', entityId: id, diff: { outcome: b.outcome, via: b.via } });
    return { failed, hint: b.outcome === 'INFRUCTUOSA' && failed >= 2 ? 'Hay dos o más intentos infructuosos. Jurídica indicó que, tras dos intentos, corresponde carta certificada cuando proceda: valide por acto y régimen.' : null };
  }

  // ---------- documentos ----------
  private async vars(c: { id: string; code: string; type: string; title: string; rexNumber: string | null; rexDate: Date | null }, partyId?: string) {
    const [access, parties] = await Promise.all([
      this.prisma.legalAccess.findMany({ where: { caseId: c.id, toAt: null }, include: { user: { select: { fullName: true } } } }),
      this.prisma.legalParty.findMany({ where: { caseId: c.id }, orderBy: { createdAt: 'asc' } }),
    ]);
    const who = (...roles: string[]) => access.find((a) => roles.includes(a.role))?.user.fullName;
    const main = parties.find((p) => ['INCULPADO', 'RECURRENTE', 'DEMANDADO'].includes(p.kind)) ?? parties[0];
    const sel = partyId ? parties.find((p) => p.id === partyId) : undefined;
    return {
      expediente: c.code, tipo: LEGAL_TYPE_LABEL[c.type as LegalType], titulo: c.title, rex_numero: c.rexNumber, rex_fecha: c.rexDate ? longDate(iso(c.rexDate)) : null, fecha: longDate(todaySantiago()),
      fiscal: who('FISCAL', 'INVESTIGADOR'), actuario: who('ACTUARIO'), abogado: who('ABOGADO'), inculpado: main?.fullName, inculpado_run: main?.run, participante: sel?.fullName, participante_run: sel?.run, participante_cargo: sel?.position,
    } as Record<string, string | null | undefined>;
  }
  async createDocument(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({ templateCode: z.string().trim().optional(), title: text(3, 200).optional(), partyId: z.string().uuid().optional() }), raw);
    const { c } = await this.load(u, id, 'write');
    this.open(c);
    const tpl = b.templateCode ? await this.prisma.legalTemplate.findFirst({ where: { code: b.templateCode, active: true, types: { has: c.type } } }) : null;
    if (b.templateCode && !tpl) throw new BadRequestException('La plantilla no existe o no corresponde a este tipo de expediente');
    if (!tpl && !b.title) throw new BadRequestException('Indique el título del documento');
    if (b.partyId && !(await this.prisma.legalParty.findFirst({ where: { id: b.partyId, caseId: id } }))) throw new BadRequestException('El participante no pertenece al expediente');
    // El texto de la plantilla pasa a HTML y los datos se insertan escapados.
    const vars = Object.fromEntries(Object.entries(await this.vars(c, b.partyId)).map(([k, v]) => [k, v ? escapeHtml(v) : v]));
    const content = tpl ? renderVariables(toRichHtml(tpl.body), vars).text : '<p></p>';
    const d = await this.prisma.$transaction(async (tx) => {
      const doc = await tx.legalDocument.create({ data: { caseId: id, templateCode: tpl?.code, templateVersion: tpl?.version, title: b.title ?? tpl!.name, createdById: u.id, versions: { create: { version: 1, content, createdById: u.id } } } });
      await this.event(tx, id, u, 'DOCUMENTO', `Documento creado: ${doc.title}`, { documentId: doc.id });
      await this.audit.record({ actorId: u.id, action: 'legal.document.create', entity: 'LegalDocument', entityId: doc.id, diff: { template: tpl?.code } }, tx);
      return doc;
    });
    return { id: d.id };
  }
  async documentDetail(u: AuthUser, id: string, documentId: string, version?: number) {
    const { c } = await this.load(u, id);
    const doc = await this.prisma.legalDocument.findFirst({ where: { id: documentId, caseId: id }, include: { versions: { orderBy: { version: 'desc' } } } });
    if (!doc) throw new NotFoundException();
    const v = doc.versions.find((x) => x.version === (version ?? doc.currentVersion)) ?? doc.versions[0];
    const html = toRichHtml(v.content);
    const missing = [...html.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/gi)].map((m) => m[1]);
    return { id: doc.id, title: doc.title, status: doc.status, currentVersion: doc.currentVersion, version: v.version, content: html, versionStatus: v.status, reason: v.reason, missing: [...new Set(missing)], caseCode: c.code, versions: doc.versions.map((x) => ({ version: x.version, status: x.status, reason: x.reason, createdAt: x.createdAt })) };
  }
  async saveDocument(u: AuthUser, id: string, documentId: string, raw: unknown) {
    const b = parse(z.object({ content: z.string().max(200_000), title: text(3, 200).optional(), reason: opt(300) }), raw);
    const content = toRichHtml(b.content);
    const { c } = await this.load(u, id, 'write');
    this.open(c);
    const doc = await this.prisma.legalDocument.findFirst({ where: { id: documentId, caseId: id }, include: { versions: { where: { }, orderBy: { version: 'desc' }, take: 1 } } });
    if (!doc) throw new NotFoundException();
    const last = doc.versions[0];
    if (last.status === 'BORRADOR') {
      await this.prisma.$transaction([
        this.prisma.legalDocumentVersion.update({ where: { id: last.id }, data: { content } }),
        ...(b.title ? [this.prisma.legalDocument.update({ where: { id: documentId }, data: { title: b.title } })] : []),
      ]);
      return { version: last.version, created: false };
    }
    // La versión final no se toca: una corrección es una versión nueva, con su razón.
    if (!b.reason) throw new BadRequestException('Indique por qué se corrige un documento ya finalizado: queda una versión nueva');
    if (content === toRichHtml(last.content)) throw new BadRequestException('No hay cambios respecto de la versión final');
    const n = last.version + 1;
    await this.prisma.$transaction(async (tx) => {
      await tx.legalDocumentVersion.create({ data: { documentId, version: n, content, reason: b.reason, createdById: u.id } });
      await tx.legalDocument.update({ where: { id: documentId }, data: { currentVersion: n, status: 'BORRADOR', ...(b.title ? { title: b.title } : {}) } });
      await this.event(tx, id, u, 'DOCUMENTO', `Nueva versión ${n} de «${doc.title}»: ${b.reason}`, { documentId, version: n });
    });
    return { version: n, created: true };
  }
  async finalizeDocument(u: AuthUser, id: string, documentId: string) {
    const { c } = await this.load(u, id, 'write');
    this.open(c);
    const doc = await this.prisma.legalDocument.findFirst({ where: { id: documentId, caseId: id }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } });
    if (!doc) throw new NotFoundException();
    const v = doc.versions[0];
    if (v.status === 'FINAL') throw new ConflictException('La versión ya está finalizada');
    const html = toRichHtml(v.content);
    const left = [...new Set([...html.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/gi)].map((m) => m[1]))];
    if (left.length) throw new ConflictException({ code: 'VARIABLES_PENDIENTES', message: `Faltan datos por completar: ${left.map((x) => `{{${x}}}`).join(', ')}. Complételos en el expediente o escríbalos en el texto.` });
    if (richToText(html).length < 20) throw new BadRequestException('El documento está vacío');
    const hash = sha256(Buffer.from(html, 'utf8'));
    const env = loadEnv();
    const now = new Date();
    // Foliación provisoria: una foja por página, correlativa en el expediente. La regla definitiva la define Jurídica.
    const folioFrom = (await this.prisma.legalCase.findUniqueOrThrow({ where: { id } })).folioNext;
    const { pdf, pages } = await renderLegalDocument({
      title: doc.title, content: html, caseCode: c.code, version: v.version, reserved: c.reserved, folioFrom, contentHash: hash, createdAt: now, author: u.fullName,
      watermark: env.DEPLOYMENT_ENV === 'production' ? null : `AMBIENTE ${env.DEPLOYMENT_ENV.toUpperCase()} - SIN VALIDEZ`,
    });
    const key = `documentos/juridica/${c.code}/${doc.id}/v${v.version}-${LEGAL_PDF_TEMPLATE.version}.pdf`;
    const obj = await this.storage.put(key, pdf, 'application/pdf');
    await this.prisma.$transaction(async (tx) => {
      const claim = await tx.legalDocumentVersion.updateMany({ where: { id: v.id, status: 'BORRADOR' }, data: { status: 'FINAL', content: html, sha256: obj.sha256, pdfKey: obj.key, folioFrom, folioTo: folioFrom + pages - 1 } });
      if (claim.count !== 1) throw new ConflictException('La versión ya fue finalizada');
      await tx.legalDocument.update({ where: { id: doc.id }, data: { status: 'FINAL' } });
      await tx.legalCase.update({ where: { id }, data: { folioNext: folioFrom + pages } });
      await this.event(tx, id, u, 'DOCUMENTO', `Documento finalizado: ${doc.title} (versión ${v.version}), fojas ${folioFrom} a ${folioFrom + pages - 1}`, { documentId: doc.id, version: v.version, sha256: obj.sha256 });
      await this.audit.record({ actorId: u.id, action: 'legal.document.finalize', entity: 'LegalDocument', entityId: doc.id, diff: { version: v.version, sha256: obj.sha256 } }, tx);
    });
    return { version: v.version, folioFrom, folioTo: folioFrom + pages - 1 };
  }
  async downloadDocument(u: AuthUser, id: string, documentId: string, version?: number) {
    const { c } = await this.load(u, id);
    const doc = await this.prisma.legalDocument.findFirst({ where: { id: documentId, caseId: id }, include: { versions: { orderBy: { version: 'desc' } } } });
    if (!doc) throw new NotFoundException();
    const v = doc.versions.find((x) => x.version === (version ?? doc.currentVersion)) ?? doc.versions.find((x) => x.status === 'FINAL');
    if (!v?.pdfKey) throw new NotFoundException('El documento aún no tiene una versión finalizada');
    const data = await this.storage.get(v.pdfKey);
    if (v.sha256 && sha256(data) !== v.sha256) throw new ConflictException('La integridad del documento no se pudo verificar');
    await this.audit.record({ actorId: u.id, action: 'legal.document.download', entity: 'LegalDocument', entityId: doc.id, diff: { version: v.version } });
    return { data, filename: `${c.code}-${safeName(doc.title).replace(/ /g, '_')}-v${v.version}.pdf` };
  }

  // ---------- archivos ----------
  async upload(u: AuthUser, id: string, raw: unknown, file: Express.Multer.File | undefined) {
    const b = parse(z.object({ title: text(3, 200), kind: z.enum(['ANTECEDENTE', 'ESCRITO', 'DESCARGOS', 'RESOLUCION', 'OTRO']).default('ANTECEDENTE') }), raw);
    const { c } = await this.load(u, id, 'write');
    this.open(c);
    if (!file?.buffer?.length) throw new BadRequestException('Adjunte un archivo');
    if (file.size > MAX_EVIDENCE) throw new BadRequestException('El archivo supera 10 MB');
    const type = sniffEvidence(file.buffer);
    if (!type) throw new BadRequestException('Formato no permitido. Use PDF, Word, Excel, PowerPoint, PNG o JPG');
    const name = safeName(file.originalname ?? 'archivo');
    const key = `juridica/${c.code}/${randomUUID()}-${name.replace(/ /g, '_')}`;
    let pages = 0;
    if (type === 'application/pdf') { try { pages = (await PDFDocument.load(file.buffer, { ignoreEncryption: true })).getPageCount(); } catch { pages = 0; } }
    await this.storage.put(key, file.buffer, type);
    const ev = await this.prisma.evidenceFile.create({ data: { key, filename: name, contentType: type, size: file.size, sha256: sha256(file.buffer), uploadedById: u.id } });
    const out = await this.prisma.$transaction(async (tx) => {
      const cur = await tx.legalCase.findUniqueOrThrow({ where: { id } });
      const folioFrom = pages ? cur.folioNext : null;
      const f = await tx.legalFile.create({ data: { caseId: id, evidenceId: ev.id, title: b.title, kind: b.kind, folioFrom, folioTo: pages ? cur.folioNext + pages - 1 : null, uploadedById: u.id } });
      if (pages) await tx.legalCase.update({ where: { id }, data: { folioNext: cur.folioNext + pages } });
      await this.event(tx, id, u, 'ARCHIVO', `Archivo agregado: ${b.title}${pages ? `, fojas ${folioFrom} a ${cur.folioNext + pages - 1}` : ' (sin foliar: no es PDF)'}`, { fileId: f.id, sha256: ev.sha256 });
      await this.audit.record({ actorId: u.id, action: 'legal.file.add', entity: 'LegalFile', entityId: f.id, diff: { sha256: ev.sha256 } }, tx);
      return f;
    });
    return { id: out.id };
  }
  async downloadFile(u: AuthUser, id: string, fileId: string) {
    await this.load(u, id);
    const f = await this.prisma.legalFile.findFirst({ where: { id: fileId, caseId: id }, include: { evidence: true } });
    if (!f) throw new NotFoundException();
    const data = await this.storage.get(f.evidence.key);
    if (sha256(data) !== f.evidence.sha256) throw new ConflictException('La integridad del archivo no se pudo verificar');
    await this.audit.record({ actorId: u.id, action: 'legal.file.download', entity: 'LegalFile', entityId: f.id });
    return { data, contentType: f.evidence.contentType, filename: f.evidence.filename };
  }

  // ---------- pendientes ----------
  /** Plazos por vencer o vencidos y diligencias de hoy y mañana en los expedientes de la persona. */
  async pendingFor(u: AuthUser) {
    const admin = LegalService.isAdmin(u);
    const types = (await Promise.all(LEGAL_TYPES.map(async (t) => ((await this.moduleOk(u, t)) ? t : null)))).filter((t): t is LegalType => !!t);
    if (!types.length) return { deadlines: [] as { label: string; to: string }[], hearings: [] as { label: string; to: string }[] };
    const today = todaySantiago();
    const hol = await this.holidays(today, addYear(today, 1));
    const caseWhere: Prisma.LegalCaseWhereInput = { type: { in: types }, closedAt: null, ...(admin ? {} : { access: { some: { userId: u.id, toAt: null } } }) };
    const ds = await this.prisma.legalDeadline.findMany({ where: { status: 'VIGENTE', case: caseWhere }, include: { case: { select: { id: true, code: true } } }, orderBy: { dueDate: 'asc' }, take: 100 });
    const deadlines = ds.filter((d) => businessDaysLeft(today, iso(d.dueDate), hol) <= 2).map((d) => ({ label: `${d.case.code}: ${d.label} (${deadlineState(today, iso(d.dueDate), hol).stateLabel})`, to: `/juridica/expedientes/${d.case.id}` }));
    const from = zonedToUtc(today, 0);
    const to = new Date(from.getTime() + 2 * 86_400_000);
    const hs = await this.prisma.legalHearing.findMany({ where: { scheduledAt: { gte: from, lt: to }, status: { in: ['PROGRAMADA', 'REPROGRAMADA'] }, case: caseWhere }, include: { case: { select: { id: true, code: true } } }, orderBy: { scheduledAt: 'asc' }, take: 50 });
    const hearings = hs.map((h) => ({ label: `${h.case.code}: diligencia ${h.scheduledAt.toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' })}`, to: `/juridica/expedientes/${h.case.id}` }));
    return { deadlines, hearings };
  }
}

const addYear = (date: string, n: number) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
/** Estado de un plazo vigente según los días hábiles que faltan. */
export function deadlineState(today: string, due: string, hol: Set<string>) {
  const daysLeft = businessDaysLeft(today, due, hol);
  const state = daysLeft < 0 ? 'VENCIDO' : daysLeft === 0 ? 'HOY' : daysLeft <= 2 ? 'PROXIMO' : 'EN_PLAZO';
  const stateLabel = state === 'VENCIDO' ? `vencido hace ${-daysLeft} día(s) hábil(es)` : state === 'HOY' ? 'vence hoy' : `faltan ${daysLeft} día(s) hábil(es)`;
  return { daysLeft, state, stateLabel };
}
