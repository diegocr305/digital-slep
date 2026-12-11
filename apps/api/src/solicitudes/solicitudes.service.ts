import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { addBusinessDays, isSchoolOnly } from '@slep/shared';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth';
import { parse } from '../common/zod';
import { SigningContext, assertFesAllowed } from '../documents/signature-common';
import { Notice, NotifyService } from '../notifications/notify.service';
import { SubrogationLookup, actIds, mineIds, santiagoToday } from '../org/subrogation';
import { PrismaService } from '../prisma/prisma.service';
import { FieldDef, answerVars, fieldsSchema, validateAnswers } from '../tickets/ticket-fields';
import { SUGGESTED_TYPES } from './solicitudes.defaults';

export const AUDIENCES = ['INTERNO', 'ESTABLECIMIENTO', 'AMBOS'] as const;
export interface Step { label: string; userIds: string[] }
export interface Window { from: string; to: string }
type Db = Prisma.TransactionClient;

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida').refine((s) => !Number.isNaN(Date.parse(s)), 'Fecha inválida');
const stepsSchema = z.array(z.object({ label: z.string().trim().min(2).max(80), userIds: z.array(z.string().uuid()).min(1).max(10) })).max(5);
const windowsSchema = z.array(z.object({ from: ymd, to: ymd }).refine((w) => w.from <= w.to, 'El período termina antes de empezar')).max(12);
const typeCore = z.object({
  name: z.string().trim().min(3).max(120), description: z.string().trim().max(600).nullable(), procedureCode: z.string().trim().max(60).nullable(),
  audience: z.enum(AUDIENCES), fields: fieldsSchema, steps: stepsSchema, windows: windowsSchema, responseDays: z.number().int().min(1).max(60),
  letterTo: z.string().trim().max(200).nullable(), letterBody: z.string().trim().max(6000).nullable(), active: z.boolean(),
});
const typeCreate = typeCore.partial({ description: true, procedureCode: true, fields: true, steps: true, windows: true, responseDays: true, letterTo: true, letterBody: true, active: true, audience: true })
  .extend({ code: z.string().regex(/^[A-Z][A-Z0-9_]{2,40}$/, 'El código usa mayúsculas, números y guion bajo'), prefix: z.string().regex(/^[A-Z]{2,5}$/, 'El prefijo son 2 a 5 letras mayúsculas') });
const typeUpdate = typeCore.partial();
const createBody = z.object({ typeId: z.string().uuid(), data: z.record(z.string(), z.unknown()) });
const reviewBody = z.object({ decision: z.enum(['APROBAR', 'OBSERVAR', 'RECHAZAR']), note: z.string().trim().max(1500).optional().transform((v) => v || undefined) });
const respondBody = z.object({ data: z.record(z.string(), z.unknown()), note: z.string().trim().max(1500).optional().transform((v) => v || undefined) });
const docBody = z.object({ ref: z.string().trim().min(3).max(80) });

const fmt = (iso: string) => iso.split('-').reverse().join('-');
const iso = (d: Date) => d.toISOString().slice(0, 10);
const sha = (o: unknown) => createHash('sha256').update(JSON.stringify(o)).digest('hex');
export const STATUS_LABEL: Record<string, string> = { EN_REVISION: 'En revisión', OBSERVADA: 'Con observaciones', APROBADA: 'Aprobada', RECHAZADA: 'Rechazada', CERRADA: 'Cerrada', ANULADA: 'Anulada' };
const OPEN = ['EN_REVISION', 'OBSERVADA'];

/** Reemplaza {{variables}} por sus valores; una variable sin valor queda como «—». */
export function fillTemplate(text: string, vars: Record<string, string>) {
  return text.replace(/\{\{\s*([a-z0-9_.]+)\s*\}\}/gi, (_m, k: string) => vars[k] ?? '—');
}
/** ¿Se puede pedir hoy? Sin períodos, siempre. Devuelve también el próximo período. */
export function windowState(windows: Window[], today: string) {
  if (!windows.length) return { open: true, nextFrom: null as string | null };
  const open = windows.some((w) => w.from <= today && today <= w.to);
  const next = windows.filter((w) => w.from > today).map((w) => w.from).sort()[0] ?? null;
  return { open, nextFrom: next };
}
const stepsOf = (t: { steps: unknown }) => (stepsSchema.safeParse(t.steps).data ?? []) as Step[];
const windowsOf = (t: { windows: unknown }) => (windowsSchema.safeParse(t.windows).data ?? []) as Window[];
const fieldsOf = (t: { fields: unknown }) => (fieldsSchema.safeParse(t.fields).data ?? []) as FieldDef[];

@Injectable()
export class SolicitudesService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly notify: NotifyService, private readonly lookup: SubrogationLookup) {}
  private isAdmin(u: AuthUser) { return u.roles.includes('ADMIN_PLATAFORMA'); }
  private staffOf(u: AuthUser) { return this.prisma.schoolStaff.findUnique({ where: { userId: u.id }, include: { school: true } }); }
  private async holidays(from: string) {
    const to = iso(new Date(Date.parse(`${from}T00:00:00Z`) + 120 * 86_400_000));
    return new Set((await this.prisma.holiday.findMany({ where: { date: { gte: new Date(from), lte: new Date(to) } } })).map((h) => iso(h.date)));
  }
  /** Quién recibe hoy lo que llega a un paso: cada persona del paso o, si está ausente, quien la reemplaza. */
  private async receivers(userIds: string[]) {
    const holders = await this.lookup.holders(userIds);
    return [...new Set(userIds.map((id) => (holders.has(id) ? holders.get(id)?.id ?? null : id)).filter((x): x is string => !!x))];
  }
  private notice(title: string, intro: string, id?: string, alert?: string): Notice {
    return { subject: title, title, intro: [intro], alert, button: { label: 'Ver la solicitud', to: id ? `/solicitudes/${id}` : '/solicitudes' } };
  }
  private async event(db: Db, requestId: string, a: { id: string; name: string } | null, kind: string, extra: { note?: string; stepLabel?: string; authMethod?: string; digest?: string } = {}) {
    await db.serviceRequestEvent.create({ data: { requestId, actorId: a?.id ?? null, actorName: a?.name ?? 'Sistema', kind, ...extra } });
  }

  // ---------- Quien solicita ----------
  /** Tipos que la persona puede pedir hoy, con sus campos y si el período está abierto. */
  async catalog(u: AuthUser) {
    const schoolOnly = isSchoolOnly(u.roles);
    const today = santiagoToday();
    const types = await this.prisma.serviceType.findMany({ where: { active: true, audience: { in: schoolOnly ? ['ESTABLECIMIENTO', 'AMBOS'] : ['INTERNO', 'AMBOS'] } }, orderBy: { name: 'asc' } });
    return types.map((t) => {
      const w = windowState(windowsOf(t), today);
      return { id: t.id, name: t.name, description: t.description, fields: fieldsOf(t), responseDays: t.responseDays, open: w.open, nextOpenFrom: w.nextFrom, windows: windowsOf(t) };
    });
  }

  private async summaries(rows: Prisma.ServiceRequestGetPayload<{ include: { type: true; requester: { select: { fullName: true } }; school: { select: { name: true; rbd: true } } } }>[]) {
    const today = santiagoToday();
    return rows.map((r) => ({
      id: r.id, code: r.code, type: r.type.name, status: r.status, statusLabel: STATUS_LABEL[r.status] ?? r.status, requester: r.requester.fullName,
      school: r.school ? `${r.school.name} (RBD ${r.school.rbd})` : null, createdAt: r.createdAt.toISOString(), dueAt: r.dueAt ? iso(r.dueAt) : null,
      overdue: !!r.dueAt && OPEN.includes(r.status) && iso(r.dueAt) < today, step: stepsOf(r.type)[r.step]?.label ?? null,
    }));
  }
  private readonly include = { type: true, requester: { select: { fullName: true } }, school: { select: { name: true, rbd: true } } } as const;

  async listMine(u: AuthUser) {
    const staff = await this.staffOf(u);
    const rows = await this.prisma.serviceRequest.findMany({ where: { OR: [{ requesterId: u.id }, ...(staff ? [{ schoolId: staff.schoolId }] : [])] }, include: this.include, orderBy: { createdAt: 'desc' }, take: 200 });
    return this.summaries(rows);
  }
  /** Solicitudes que esperan una decisión de esta persona (o de quienes reemplaza). */
  async listToReview(u: AuthUser) {
    const mine = new Set(actIds(u));
    const rows = await this.prisma.serviceRequest.findMany({ where: { status: 'EN_REVISION' }, include: this.include, orderBy: { createdAt: 'asc' }, take: 500 });
    return this.summaries(rows.filter((r) => stepsOf(r.type)[r.step]?.userIds.some((id) => mine.has(id))));
  }
  async listAll(u: AuthUser, status?: string) {
    if (!this.isAdmin(u)) throw new ForbiddenException();
    const rows = await this.prisma.serviceRequest.findMany({ where: status ? { status } : {}, include: this.include, orderBy: { createdAt: 'desc' }, take: 300 });
    return this.summaries(rows);
  }

  async create(u: AuthUser, raw: unknown) {
    const b = parse(createBody, raw);
    const type = await this.prisma.serviceType.findUnique({ where: { id: b.typeId } });
    const schoolOnly = isSchoolOnly(u.roles);
    if (!type || !type.active || (type.audience !== 'AMBOS' && type.audience !== (schoolOnly ? 'ESTABLECIMIENTO' : 'INTERNO'))) throw new NotFoundException('Ese trámite no está disponible');
    const today = santiagoToday();
    const w = windowState(windowsOf(type), today);
    if (!w.open) throw new ConflictException({ code: 'FUERA_DE_PERIODO', message: `Este trámite solo se puede pedir en ciertos períodos${w.nextFrom ? `. El próximo comienza el ${fmt(w.nextFrom)}` : ''}.` });
    const staff = schoolOnly ? await this.staffOf(u) : null;
    if (schoolOnly && !staff?.confirmedAt) throw new ConflictException({ code: 'CONTACTO_NO_CONFIRMADO', message: 'Confirme sus datos de contacto en el portal antes de hacer solicitudes.' });
    const steps = stepsOf(type);
    if (!steps.length) throw new ConflictException('Este trámite aún no tiene quién lo revise');
    const ans = await validateAnswers(fieldsOf(type), b.data as Record<string, unknown>, (rbd) => this.prisma.school.findUnique({ where: { rbd }, select: { rbd: true, name: true } }));
    if (ans.errors.length) throw new BadRequestException({ code: 'FORMULARIO_INVALIDO', message: ans.errors[0].message, issues: ans.errors });
    const schoolId = staff?.schoolId ?? (ans.schoolRbd ? (await this.prisma.school.findUnique({ where: { rbd: ans.schoolRbd } }))?.id ?? null : null);
    const dueAt = addBusinessDays(today, type.responseDays, await this.holidays(today));
    const year = Number(today.slice(0, 4));
    const row = await this.prisma.$transaction(async (tx) => {
      const last = await tx.serviceRequest.aggregate({ where: { typeId: type.id, year }, _max: { seq: true } });
      const seq = (last._max.seq ?? 0) + 1;
      const r = await tx.serviceRequest.create({
        data: { code: `${type.prefix}-${year}-${String(seq).padStart(4, '0')}`, typeId: type.id, year, seq, requesterId: u.id, schoolId, data: ans.data as Prisma.InputJsonValue, dueAt: new Date(`${dueAt}T00:00:00Z`) },
      });
      await this.event(tx, r.id, { id: u.id, name: u.fullName }, 'CREADA', { stepLabel: steps[0].label });
      await this.audit.record({ actorId: u.id, action: 'solicitud.create', entity: 'ServiceRequest', entityId: r.id, diff: { type: type.code, code: r.code } }, tx);
      return r;
    });
    for (const id of await this.receivers(steps[0].userIds)) this.notify.toUser(id, 'solicitud_por_revisar', () => this.notice('Solicitud por revisar', `${type.name} ${row.code}, de ${u.fullName}. Plazo de respuesta: ${fmt(dueAt)}.`, row.id));
    return { id: row.id, code: row.code, dueAt };
  }

  // ---------- Detalle ----------
  private async access(u: AuthUser, r: { requesterId: string; schoolId: string | null; type: { steps: unknown } }) {
    if (r.requesterId === u.id || this.isAdmin(u)) return true;
    const mine = new Set(mineIds(u));
    if (stepsOf(r.type).some((s) => s.userIds.some((id) => mine.has(id)))) return true;
    if (r.schoolId) { const staff = await this.staffOf(u); if (staff?.schoolId === r.schoolId) return true; }
    return false;
  }
  async detail(u: AuthUser, id: string) {
    const r = await this.prisma.serviceRequest.findUnique({ where: { id }, include: { type: true, requester: { select: { fullName: true } }, school: { select: { name: true, rbd: true } }, events: { orderBy: { at: 'asc' } } } });
    if (!r || !(await this.access(u, r))) throw new NotFoundException();
    const steps = stepsOf(r.type);
    const current = OPEN.includes(r.status) || r.status === 'APROBADA' ? steps[r.step] : undefined;
    const data = (r.data ?? {}) as Record<string, unknown>;
    const fields = fieldsOf(r.type).map((f) => {
      const v = data[f.key];
      return { key: f.key, label: f.label, type: f.type, required: f.required, options: f.options, help: f.help, value: v && typeof v === 'object' ? `${(v as { name: string; rbd: string }).name} (RBD ${(v as { name: string; rbd: string }).rbd})` : ((v as string | undefined) ?? '') };
    });
    const mine = new Set(actIds(u));
    const canReview = r.status === 'EN_REVISION' && !!current && current.userIds.some((x) => mine.has(x)) && r.requesterId !== u.id;
    const reviewerIds = current ? current.userIds : [];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: reviewerIds } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const holders = await this.lookup.holders(reviewerIds);
    const lastStep = steps[steps.length - 1];
    const isLastReviewer = !!lastStep && lastStep.userIds.some((x) => mine.has(x));
    return {
      id: r.id, code: r.code, type: r.type.name, status: r.status, statusLabel: STATUS_LABEL[r.status] ?? r.status, requester: r.requester.fullName, requesterId: r.requesterId,
      school: r.school ? `${r.school.name} (RBD ${r.school.rbd})` : null, createdAt: r.createdAt.toISOString(), dueAt: r.dueAt ? iso(r.dueAt) : null, closedAt: r.closedAt?.toISOString() ?? null,
      step: current?.label ?? null, stepIndex: r.step, steps: steps.map((s) => s.label),
      reviewers: reviewerIds.map((x) => { const h = holders.get(x); return h ? `${h.fullName} (S)` : holders.has(x) ? `${names.get(x) ?? ''} (sin subrogante)` : names.get(x) ?? ''; }),
      fields, hasLetter: !!r.type.letterBody, letterNumber: r.letterNumber, letterAt: r.letterAt?.toISOString() ?? null, docDigitalRef: r.docDigitalRef,
      events: r.events.map((e) => ({ id: e.id, at: e.at.toISOString(), actor: e.actorName, kind: e.kind, note: e.note, stepLabel: e.stepLabel, authMethod: e.authMethod, digest: e.digest })),
      canReview, canRespond: r.status === 'OBSERVADA' && r.requesterId === u.id, canCancel: OPEN.includes(r.status) && r.requesterId === u.id,
      canIssueLetter: r.status === 'APROBADA' && !r.letterNumber && !!r.type.letterBody && (isLastReviewer || this.isAdmin(u)),
      canRegisterSend: r.status === 'APROBADA' && !!r.letterNumber && (isLastReviewer || this.isAdmin(u)),
    };
  }

  // ---------- Revisión ----------
  async review(u: AuthUser, ctx: SigningContext, id: string, raw: unknown) {
    const b = parse(reviewBody, raw);
    const r = await this.prisma.serviceRequest.findUnique({ where: { id }, include: { type: true, requester: { select: { fullName: true } } } });
    if (!r) throw new NotFoundException();
    const steps = stepsOf(r.type);
    const step = steps[r.step];
    if (r.status !== 'EN_REVISION' || !step) throw new ConflictException('La solicitud no está en revisión');
    if (!step.userIds.some((x) => actIds(u).includes(x))) throw new ForbiddenException('No le corresponde revisar esta solicitud');
    if (r.requesterId === u.id) throw new ForbiddenException('No puede revisar su propia solicitud');
    if (b.decision !== 'APROBAR' && (b.note ?? '').length < 10) throw new BadRequestException('Explique el motivo (al menos 10 caracteres)');
    const actor = { id: u.id, name: u.fullName };
    if (b.decision === 'OBSERVAR') {
      await this.prisma.$transaction(async (tx) => {
        await tx.serviceRequest.update({ where: { id }, data: { status: 'OBSERVADA' } });
        await this.event(tx, id, actor, 'OBSERVADA', { note: b.note, stepLabel: step.label });
        await this.audit.record({ actorId: u.id, action: 'solicitud.observe', entity: 'ServiceRequest', entityId: id }, tx);
      });
      this.notify.toUser(r.requesterId, 'solicitud_observada', () => this.notice('Su solicitud tiene observaciones', `${r.type.name} ${r.code}: corrija lo indicado y vuelva a enviarla.`, id, b.note));
      return { id, status: 'OBSERVADA' };
    }
    // Aprobar o rechazar: decisiones con firma electrónica simple.
    assertFesAllowed(ctx);
    const at = new Date();
    const digest = sha({ code: r.code, data: r.data, decision: b.decision, step: step.label, by: u.run, at: at.toISOString() });
    const last = r.step >= steps.length - 1;
    const final = b.decision === 'RECHAZAR' ? 'RECHAZADA' : last ? (r.type.letterBody ? 'APROBADA' : 'CERRADA') : 'EN_REVISION';
    await this.prisma.$transaction(async (tx) => {
      await tx.serviceRequest.update({ where: { id }, data: { status: final, step: b.decision === 'APROBAR' && !last ? r.step + 1 : r.step, closedAt: final === 'RECHAZADA' || final === 'CERRADA' ? at : null } });
      await this.event(tx, id, actor, b.decision === 'RECHAZAR' ? 'RECHAZADA' : last ? 'APROBADA' : 'APROBADA_PASO', { note: b.note, stepLabel: step.label, authMethod: ctx.authMethod, digest });
      await this.audit.record({ actorId: u.id, action: `solicitud.${b.decision === 'RECHAZAR' ? 'reject' : 'approve'}`, entity: 'ServiceRequest', entityId: id, diff: { step: step.label, authMethod: ctx.authMethod } }, tx);
    });
    if (b.decision === 'RECHAZAR') this.notify.toUser(r.requesterId, 'solicitud_rechazada', () => this.notice('Su solicitud fue rechazada', `${r.type.name} ${r.code}.`, id, b.note));
    else if (!last) for (const x of await this.receivers(steps[r.step + 1].userIds)) this.notify.toUser(x, 'solicitud_por_revisar', () => this.notice('Solicitud por revisar', `${r.type.name} ${r.code}, de ${r.requester.fullName}.`, id));
    else this.notify.toUser(r.requesterId, 'solicitud_aprobada', () => this.notice('Su solicitud fue aprobada', `${r.type.name} ${r.code}.${r.type.letterBody ? ' Se comunicará a la institución que corresponde.' : ''}`, id));
    return { id, status: final };
  }

  /** Quien solicitó responde las observaciones: reemplaza lo respondido y la solicitud vuelve a revisión en el mismo paso. */
  async respond(u: AuthUser, id: string, raw: unknown) {
    const b = parse(respondBody, raw);
    const r = await this.prisma.serviceRequest.findUnique({ where: { id }, include: { type: true } });
    if (!r || r.requesterId !== u.id) throw new NotFoundException();
    if (r.status !== 'OBSERVADA') throw new ConflictException('La solicitud no tiene observaciones pendientes');
    const ans = await validateAnswers(fieldsOf(r.type), b.data as Record<string, unknown>, (rbd) => this.prisma.school.findUnique({ where: { rbd }, select: { rbd: true, name: true } }));
    if (ans.errors.length) throw new BadRequestException({ code: 'FORMULARIO_INVALIDO', message: ans.errors[0].message, issues: ans.errors });
    await this.prisma.$transaction(async (tx) => {
      await tx.serviceRequest.update({ where: { id }, data: { data: ans.data as Prisma.InputJsonValue, status: 'EN_REVISION' } });
      await this.event(tx, id, { id: u.id, name: u.fullName }, 'RESPONDIDA', { note: b.note, stepLabel: stepsOf(r.type)[r.step]?.label });
      await this.audit.record({ actorId: u.id, action: 'solicitud.respond', entity: 'ServiceRequest', entityId: id }, tx);
    });
    const step = stepsOf(r.type)[r.step];
    if (step) for (const x of await this.receivers(step.userIds)) this.notify.toUser(x, 'solicitud_por_revisar', () => this.notice('Solicitud por revisar', `${r.type.name} ${r.code}: ${u.fullName} respondió las observaciones.`, id));
    return { id };
  }
  async cancel(u: AuthUser, id: string) {
    const r = await this.prisma.serviceRequest.findUnique({ where: { id } });
    if (!r || r.requesterId !== u.id) throw new NotFoundException();
    if (!OPEN.includes(r.status)) throw new ConflictException('La solicitud ya no se puede anular');
    await this.prisma.$transaction(async (tx) => {
      await tx.serviceRequest.update({ where: { id }, data: { status: 'ANULADA', closedAt: new Date() } });
      await this.event(tx, id, { id: u.id, name: u.fullName }, 'ANULADA');
      await this.audit.record({ actorId: u.id, action: 'solicitud.cancel', entity: 'ServiceRequest', entityId: id }, tx);
    });
    return { id };
  }

  // ---------- Carta de término ----------
  private async canClose(u: AuthUser, r: { type: { steps: unknown } }) {
    const last = stepsOf(r.type).at(-1);
    return this.isAdmin(u) || !!last?.userIds.some((x) => actIds(u).includes(x));
  }
  /** Asigna el folio de la carta. El folio es correlativo por tipo y año. */
  async issueLetter(u: AuthUser, id: string) {
    const r = await this.prisma.serviceRequest.findUnique({ where: { id }, include: { type: true } });
    if (!r) throw new NotFoundException();
    if (!(await this.canClose(u, r))) throw new ForbiddenException();
    if (r.status !== 'APROBADA' || !r.type.letterBody) throw new ConflictException('La solicitud no está lista para su carta');
    if (r.letterNumber) return { id, letterNumber: r.letterNumber };
    const n = await this.prisma.$transaction(async (tx) => {
      const last = await tx.serviceRequest.aggregate({ where: { typeId: r.typeId, year: r.year }, _max: { letterNumber: true } });
      const number = (last._max.letterNumber ?? 0) + 1;
      await tx.serviceRequest.update({ where: { id }, data: { letterNumber: number, letterAt: new Date() } });
      await this.event(tx, id, { id: u.id, name: u.fullName }, 'CARTA', { note: `Carta N° ${number}/${r.year}` });
      await this.audit.record({ actorId: u.id, action: 'solicitud.letter', entity: 'ServiceRequest', entityId: id, diff: { number } }, tx);
      return number;
    });
    return { id, letterNumber: n };
  }
  /** Registra el envío de la carta por DocDigital y cierra la solicitud. */
  async registerSend(u: AuthUser, id: string, raw: unknown) {
    const b = parse(docBody, raw);
    const r = await this.prisma.serviceRequest.findUnique({ where: { id }, include: { type: true } });
    if (!r) throw new NotFoundException();
    if (!(await this.canClose(u, r))) throw new ForbiddenException();
    if (r.status !== 'APROBADA' || !r.letterNumber) throw new ConflictException('Primero hay que emitir la carta');
    await this.prisma.$transaction(async (tx) => {
      await tx.serviceRequest.update({ where: { id }, data: { status: 'CERRADA', docDigitalRef: b.ref, closedAt: new Date() } });
      await this.event(tx, id, { id: u.id, name: u.fullName }, 'ENVIADA_DOCDIGITAL', { note: `Envío en DocDigital: ${b.ref}` });
      await this.audit.record({ actorId: u.id, action: 'solicitud.docdigital', entity: 'ServiceRequest', entityId: id, diff: { ref: b.ref } }, tx);
    });
    this.notify.toUser(r.requesterId, 'solicitud_cerrada', () => this.notice('Su solicitud fue comunicada', `${r.type.name} ${r.code}: la carta se envió a ${r.type.letterTo ?? 'la institución correspondiente'}.`, id));
    return { id };
  }
  /** Datos para el PDF de la carta. */
  async letterData(u: AuthUser, id: string) {
    const r = await this.prisma.serviceRequest.findUnique({ where: { id }, include: { type: true, school: true, events: { where: { kind: { in: ['APROBADA', 'APROBADA_PASO'] } }, orderBy: { at: 'asc' } } } });
    if (!r || !(await this.access(u, r))) throw new NotFoundException();
    if (!r.type.letterBody || !r.letterNumber || !r.letterAt) throw new ConflictException('La carta todavía no se emitió');
    const vars: Record<string, string> = { ...answerVars(r.data as Record<string, unknown>), solicitud: r.code, fecha: fmt(santiagoToday(r.letterAt)) };
    for (const f of fieldsOf(r.type)) if (f.type === 'date' && vars[`datos.${f.key}`]) vars[`datos.${f.key}`] = fmt(vars[`datos.${f.key}`]);
    if (r.school) { vars.establecimiento = r.school.name; vars.rbd = r.school.rbd; }
    return {
      number: r.letterNumber, year: r.year, date: santiagoToday(r.letterAt), to: r.type.letterTo ?? '', reference: `${r.type.name} ${r.code}`,
      paragraphs: fillTemplate(r.type.letterBody, vars).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean),
      approvals: r.events.map((e) => ({ name: e.actorName, step: e.stepLabel ?? '', at: e.at.toISOString(), authMethod: e.authMethod ?? '', digest: e.digest ?? '' })),
    };
  }

  // ---------- Administración ----------
  async adminList() {
    const types = await this.prisma.serviceType.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { requests: true } } } });
    const ids = [...new Set(types.flatMap((t) => stepsOf(t).flatMap((s) => s.userIds)))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, active: true } })).map((x) => [x.id, x]));
    return types.map((t) => ({
      id: t.id, code: t.code, prefix: t.prefix, name: t.name, description: t.description, procedureCode: t.procedureCode, audience: t.audience, fields: fieldsOf(t), windows: windowsOf(t),
      responseDays: t.responseDays, letterTo: t.letterTo, letterBody: t.letterBody, active: t.active, requests: t._count.requests,
      steps: stepsOf(t).map((s) => ({ label: s.label, users: s.userIds.map((id) => ({ id, name: names.get(id)?.fullName ?? '(no existe)', active: names.get(id)?.active ?? false })) })),
    }));
  }
  async people(query?: string) {
    const q = query?.trim();
    if (!q || q.length < 2) return [];
    return this.prisma.user.findMany({
      where: { active: true, source: { notIn: ['establecimiento', 'cargo'] }, roles: { none: { role: 'ESTABLECIMIENTO' } }, OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { run: { contains: q.replace(/\./g, '').toUpperCase() } }] },
      select: { id: true, fullName: true, position: true }, orderBy: { fullName: 'asc' }, take: 20,
    });
  }
  private async checkReady(t: { active: boolean; steps: Step[]; audience: string }) {
    if (!t.active) return;
    if (!t.steps.length) throw new BadRequestException('Para encender el trámite indique quién lo revisa');
    const ids = [...new Set(t.steps.flatMap((s) => s.userIds))];
    const ok = await this.prisma.user.count({ where: { id: { in: ids }, active: true } });
    if (ok !== ids.length) throw new BadRequestException('Alguien de los pasos de revisión no existe o está inactivo');
  }
  async createType(u: AuthUser, raw: unknown) {
    const b = parse(typeCreate, raw);
    if (await this.prisma.serviceType.findUnique({ where: { code: b.code } })) throw new ConflictException('Ya existe un trámite con ese código');
    await this.checkReady({ active: b.active ?? false, steps: b.steps ?? [], audience: b.audience ?? 'ESTABLECIMIENTO' });
    const t = await this.prisma.serviceType.create({
      data: {
        code: b.code, prefix: b.prefix, name: b.name, description: b.description ?? null, procedureCode: b.procedureCode ?? null, audience: b.audience ?? 'ESTABLECIMIENTO', fields: (b.fields ?? []) as unknown as Prisma.InputJsonValue,
        steps: (b.steps ?? []) as Prisma.InputJsonValue, windows: (b.windows ?? []) as Prisma.InputJsonValue, responseDays: b.responseDays ?? 5, letterTo: b.letterTo ?? null, letterBody: b.letterBody ?? null, active: b.active ?? false,
      },
    });
    await this.audit.record({ actorId: u.id, action: 'solicitud.type.create', entity: 'ServiceType', entityId: t.id, diff: { code: t.code } });
    return { id: t.id };
  }
  async updateType(u: AuthUser, id: string, raw: unknown) {
    const b = parse(typeUpdate, raw);
    const cur = await this.prisma.serviceType.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException();
    await this.checkReady({ active: b.active ?? cur.active, steps: b.steps ?? stepsOf(cur), audience: b.audience ?? cur.audience });
    await this.prisma.serviceType.update({
      where: { id },
      data: { ...b, fields: b.fields as unknown as Prisma.InputJsonValue | undefined, steps: b.steps as Prisma.InputJsonValue | undefined, windows: b.windows as Prisma.InputJsonValue | undefined },
    });
    await this.audit.record({ actorId: u.id, action: 'solicitud.type.update', entity: 'ServiceType', entityId: id, diff: Object.keys(b) });
    return { id };
  }
  /** Crea los tipos sugeridos que falten (apagados y sin revisores). No pisa lo editado. */
  async defaults(u: AuthUser) {
    let created = 0;
    for (const s of SUGGESTED_TYPES) {
      if (await this.prisma.serviceType.findUnique({ where: { code: s.code } })) continue;
      await this.prisma.serviceType.create({
        data: { code: s.code, prefix: s.prefix, name: s.name, description: s.description, procedureCode: s.procedureCode, audience: s.audience, fields: s.fields as unknown as Prisma.InputJsonValue, responseDays: s.responseDays, letterTo: s.letterTo, letterBody: s.letterBody },
      });
      created++;
    }
    await this.audit.record({ actorId: u.id, action: 'solicitud.defaults', entity: 'ServiceType', entityId: 'catalogo', diff: { created } });
    return { created };
  }
}
