import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query, Res,
  UnprocessableEntityException, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Finding } from '../assets/etl/inventario-etl';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../auth/auth';
import { ModuleAccessService, RequireModule } from '../catalog/modules.module';
import { parse } from '../common/zod';
import { maskRun } from '../documents/signature-common';
import { NotifyService } from '../notifications/notify.service';
import { PrismaService } from '../prisma/prisma.service';
import { INCIDENCE_LABEL, IncidenceType, decodeBook, detectIncidences, parseAttendanceBook } from './libro-asistencia';
import { memoText, renderAnnex, renderMemo } from './memo.pdf';

export const REASONS: Record<string, string> = {
  OLVIDO_MARCA: 'Olvido de marcar', FALLA_RELOJ: 'Falla del reloj control o de la tarjeta', COMETIDO: 'Cometido o comisión de servicio',
  CAPACITACION: 'Capacitación o reunión fuera de la oficina', TELETRABAJO: 'Teletrabajo autorizado', PERMISO_PENDIENTE: 'Permiso o licencia aún no registrado',
  ATENCION_SALUD: 'Atención de salud', OTRO: 'Otro motivo (explicar)',
};
export const STATUS_LABEL: Record<string, string> = { PENDIENTE: 'Pendiente de justificar', JUSTIFICADA: 'Esperando a la jefatura', APROBADA: 'Aprobada', RECHAZADA: 'Rechazada', ANULADA: 'Anulada' };
const DATE = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const time = z.string().trim().regex(HHMM, 'Hora inválida (use HH:MM)').optional().or(z.literal(''));
/** Cada día con su motivo, su explicación y, si falta una marca, la hora que declara la persona. */
const justifyBody = z.object({
  items: z.array(z.object({
    id: z.string().uuid(), reason: z.enum(Object.keys(REASONS) as [string, ...string[]]),
    comment: z.string().trim().min(10, 'Explique lo ocurrido en cada día (mínimo 10 caracteres)').max(1000), entry: time, exit: time,
  })).min(1).max(100),
});
/** Motivos en que la persona sí trabajó en la oficina: si faltan ambas marcas, debe declarar las dos horas. */
const WORKED_REASONS = ['OLVIDO_MARCA', 'FALLA_RELOJ', 'TELETRABAJO'];
const ddmm = (d: Date) => DATE(d).slice(5).split('-').reverse().join('-');
const mins = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const reviewBody = z.object({ ids: z.array(z.string().uuid()).min(1).max(200), decision: z.enum(['APROBADA', 'RECHAZADA']), note: z.string().trim().max(1000).optional() });

/** Celda de CSV segura: comillas dobles escapadas y sin que una fórmula se ejecute al abrir en Excel. */
const cell = (v: unknown) => {
  const s = String(v ?? '').replace(/\r?\n/g, ' ');
  return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** Personas por las que quien actúa puede resolver: ella misma y a quienes reemplaza hoy por una subrogancia. */
const mineIds = (u: AuthUser) => [u.id, ...(u.acting ?? []).map((a) => a.userId)];
@Injectable()
export class AttendanceService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly modules: ModuleAccessService, private readonly notify: NotifyService) {}

  private isGdp(u: AuthUser) { return this.modules.canUse(u, 'asistencia_gdp'); }

  // ---------- Carga de GDP ----------
  /** Vista previa o carga del libro de asistencia. Cruza con la plataforma para avisar quién no tiene ficha ni jefatura. */
  async importBook(buffer: Buffer, actor: AuthUser, dryRun: boolean) {
    let book: ReturnType<typeof parseAttendanceBook>;
    try { book = parseAttendanceBook(decodeBook(buffer)); } catch (e) { throw new BadRequestException(`No se pudo leer el libro de asistencia: ${(e as Error).message}`); }
    if (!book.employees.length) throw new BadRequestException('El archivo no trae funcionarios');
    const findings: Finding[] = book.warnings.map((w) => ({ severity: 'warning' as const, code: 'LIBRO', message: w }));
    const runs = book.employees.map((e) => e.run).filter((r): r is string => !!r);
    const users = new Map((await this.prisma.user.findMany({ where: { run: { in: runs }, active: true }, include: { manager: { select: { id: true, active: true } }, memberships: { include: { orgUnit: true }, take: 1 } } })).map((u) => [u.run, u]));
    const planned = book.employees.map((e) => ({ e, user: e.run ? users.get(e.run) : undefined, incidences: detectIncidences(e) })).filter((p) => p.incidences.length);
    const rows = planned.map((p) => ({
      name: p.e.name, unit: p.user?.memberships[0]?.orgUnit.name ?? p.e.department, incidences: p.incidences.length, minutes: p.incidences.reduce((n, i) => n + i.owedMinutes, 0),
      state: !p.user ? 'sin_ficha' : p.user.manager?.active ? 'ok' : 'sin_jefatura',
    }));
    for (const p of planned) {
      if (!p.e.run) findings.push({ severity: 'warning', code: 'RUN_INVALIDO', message: `${p.e.name}: el RUT del libro no es válido; sus días no se cargan.`, ref: `línea ${p.e.line}` });
      else if (!p.user) findings.push({ severity: 'warning', code: 'SIN_FICHA', message: `${p.e.name} (${maskRun(p.e.run)}) no está activo en la plataforma: sus ${p.incidences.length} días no se cargan. Cárguelo en el organigrama.`, ref: `línea ${p.e.line}` });
      else if (!p.user.manager?.active) findings.push({ severity: 'warning', code: 'SIN_JEFATURA', message: `${p.e.name} no tiene jefatura directa activa: nadie podrá autorizar sus justificaciones, solo GDP.`, ref: `línea ${p.e.line}` });
    }
    const existing = await this.prisma.attendancePeriod.findUnique({ where: { periodFrom_periodTo: { periodFrom: day(book.periodFrom), periodTo: day(book.periodTo) } } });
    if (existing?.status === 'CERRADO') findings.push({ severity: 'error', code: 'PERIODO_CERRADO', message: 'Ese período ya está cerrado: no admite nuevas cargas.' });
    if (existing && existing.status === 'ABIERTO') findings.push({ severity: 'info', code: 'PERIODO_EXISTENTE', message: 'Ese período ya estaba cargado: se actualizan los días nuevos y se conservan las justificaciones hechas.' });
    const loadable = planned.filter((p) => p.user);
    const summary = {
      periodFrom: book.periodFrom, periodTo: book.periodTo, employees: book.employees.length, withIncidences: planned.length, incidences: planned.reduce((n, p) => n + p.incidences.length, 0),
      loadable: loadable.length, loadableIncidences: loadable.reduce((n, p) => n + p.incidences.length, 0), noUser: planned.filter((p) => !p.user).length,
      noManager: planned.filter((p) => p.user && !p.user.manager?.active).length,
      errors: findings.filter((f) => f.severity === 'error').length, warnings: findings.filter((f) => f.severity === 'warning').length,
    };
    const result = { dryRun, applied: false, summary, findings, rows };
    if (dryRun) return result;
    if (summary.errors) throw new UnprocessableEntityException({ code: 'ETL_HAS_ERRORS', message: 'Corrija los errores antes de importar', ...result });
    const sha = createHash('sha256').update(buffer).digest('hex');
    const created = new Map<string, number>();
    await this.prisma.$transaction(async (tx) => {
      const period = await tx.attendancePeriod.upsert({
        where: { periodFrom_periodTo: { periodFrom: day(book.periodFrom), periodTo: day(book.periodTo) } },
        create: { periodFrom: day(book.periodFrom), periodTo: day(book.periodTo), uploadedById: actor.id, sourceSha256: sha }, update: { sourceSha256: sha },
      });
      const seen = new Set<string>();
      for (const p of loadable) {
        for (const i of p.incidences) {
          seen.add(`${p.user!.id}|${i.date}`);
          const data = { type: i.type, entry: i.entry, exit: i.exit, owedMinutes: i.owedMinutes };
          const cur = await tx.attendanceIncidence.findUnique({ where: { periodId_userId_date: { periodId: period.id, userId: p.user!.id, date: day(i.date) } } });
          if (!cur) {
            await tx.attendanceIncidence.create({ data: { periodId: period.id, userId: p.user!.id, date: day(i.date), ...data } });
            created.set(p.user!.id, (created.get(p.user!.id) ?? 0) + 1);
          }
          else if (cur.status === 'PENDIENTE' || cur.status === 'ANULADA') await tx.attendanceIncidence.update({ where: { id: cur.id }, data: { ...data, status: 'PENDIENTE' } });
        }
      }
      // Días que ya no figuran en el libro (GDP registró un permiso, por ejemplo) y nadie ha justificado: se anulan.
      const open = await tx.attendanceIncidence.findMany({ where: { periodId: period.id, status: 'PENDIENTE' }, select: { id: true, userId: true, date: true } });
      const stale = open.filter((o) => !seen.has(`${o.userId}|${DATE(o.date)}`)).map((o) => o.id);
      if (stale.length) await tx.attendanceIncidence.updateMany({ where: { id: { in: stale } }, data: { status: 'ANULADA' } });
      await this.audit.record({ actorId: actor.id, action: 'attendance.import', entity: 'AttendancePeriod', entityId: period.id, diff: { incidences: summary.loadableIncidences, anuladas: stale.length } }, tx);
    }, { timeout: 120_000 });
    // Aviso a cada persona con días nuevos por justificar (al recargar el libro no se repite a quien no tiene días nuevos).
    const range = `${book.periodFrom.split('-').reverse().join('-')} al ${book.periodTo.split('-').reverse().join('-')}`;
    for (const [userId, count] of created) {
      this.notify.toUser(userId, 'asistencia_por_justificar', () => ({
        subject: `Tienes ${count} día(s) de asistencia por justificar`,
        title: 'Días de asistencia por justificar',
        intro: [`Gestión de Personas cargó el libro de asistencia del período ${range}. Tienes ${count} día(s) con diferencias entre tu jornada y tus marcas del reloj control.`],
        steps: [
          'Ingresa a SLEP Digital con tu cuenta institucional @slepvalparaiso.cl o con tu ClaveÚnica.',
          'Abre «Asistencia: justificar horas» (o la campana, arriba a la derecha).',
          'En cada día elige el motivo y explica lo ocurrido. Si te falta la marca de entrada o de salida, indica la hora en que llegaste o te fuiste.',
          'Marca los días y presiona «Enviar a mi jefatura». Te avisaremos cuando tu jefatura los revise.',
        ],
        button: { label: 'Justificar mis días', to: '/asistencia' },
      }));
    }
    return { ...result, applied: true };
  }

  private item(i: Prisma.AttendanceIncidenceGetPayload<object>) {
    return {
      id: i.id, date: DATE(i.date), type: i.type, typeLabel: INCIDENCE_LABEL[i.type as IncidenceType] ?? i.type, entry: i.entry, exit: i.exit, owedMinutes: i.owedMinutes,
      status: i.status, statusLabel: STATUS_LABEL[i.status] ?? i.status, reason: i.reason, reasonLabel: i.reason ? REASONS[i.reason] ?? i.reason : null,
      justification: i.justification, justifiedAt: i.justifiedAt, reviewedAt: i.reviewedAt, reviewNote: i.reviewNote,
      declaredEntry: i.declaredEntry, declaredExit: i.declaredExit,
    };
  }
  private period(p: { id: string; periodFrom: Date; periodTo: Date; status: string }) { return { id: p.id, from: DATE(p.periodFrom), to: DATE(p.periodTo), status: p.status }; }

  // ---------- Funcionario ----------
  async mine(u: AuthUser) {
    const rows = await this.prisma.attendanceIncidence.findMany({ where: { userId: u.id, status: { not: 'ANULADA' } }, include: { period: true }, orderBy: [{ date: 'asc' }] });
    const byPeriod = new Map<string, { period: ReturnType<AttendanceService['period']>; items: ReturnType<AttendanceService['item']>[] }>();
    for (const r of rows) {
      const g = byPeriod.get(r.periodId) ?? { period: this.period(r.period), items: [] };
      g.items.push(this.item(r));
      byPeriod.set(r.periodId, g);
    }
    return { reasons: Object.entries(REASONS).map(([code, label]) => ({ code, label })), periods: [...byPeriod.values()].sort((a, b) => b.period.from.localeCompare(a.period.from)) };
  }

  async justify(u: AuthUser, raw: unknown) {
    const b = parse(justifyBody, raw);
    const ids = b.items.map((i) => i.id);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Un día viene repetido');
    const rows = await this.prisma.attendanceIncidence.findMany({ where: { id: { in: ids } }, include: { period: true } });
    if (rows.length !== ids.length || rows.some((r) => r.userId !== u.id)) throw new NotFoundException();
    if (rows.some((r) => r.period.status !== 'ABIERTO')) throw new ConflictException('El período está cerrado');
    if (rows.some((r) => !['PENDIENTE', 'RECHAZADA'].includes(r.status))) throw new ConflictException('Solo se justifican los días pendientes o rechazados');
    const byId = new Map(rows.map((r) => [r.id, r]));
    // Horas declaradas según lo que falta en el reloj control.
    const plan = b.items.map((it) => {
      const r = byId.get(it.id)!;
      const d = ddmm(r.date);
      const entry = it.entry || null;
      const exit = it.exit || null;
      let declaredEntry: string | null = null;
      let declaredExit: string | null = null;
      if (r.type === 'SIN_MARCA_ENTRADA') {
        if (!entry) throw new BadRequestException(`${d}: indique la hora en que llegó`);
        if (r.exit && mins(entry) >= mins(r.exit)) throw new BadRequestException(`${d}: la hora de llegada debe ser anterior a la salida marcada (${r.exit})`);
        declaredEntry = entry;
      } else if (r.type === 'SIN_MARCA_SALIDA') {
        if (!exit) throw new BadRequestException(`${d}: indique la hora en que se fue`);
        if (r.entry && mins(exit) <= mins(r.entry)) throw new BadRequestException(`${d}: la hora de salida debe ser posterior a la entrada marcada (${r.entry})`);
        declaredExit = exit;
      } else if (r.type === 'SIN_MARCAS') {
        if (WORKED_REASONS.includes(it.reason) && (!entry || !exit)) throw new BadRequestException(`${d}: indique la hora en que llegó y en que se fue`);
        if ((entry && !exit) || (!entry && exit)) throw new BadRequestException(`${d}: indique ambas horas, o ninguna`);
        if (entry && exit && mins(entry) >= mins(exit)) throw new BadRequestException(`${d}: la hora de llegada debe ser anterior a la de salida`);
        declaredEntry = entry;
        declaredExit = exit;
      }
      return { r, it, declaredEntry, declaredExit };
    });
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      for (const p of plan) {
        await tx.attendanceIncidence.update({
          where: { id: p.r.id },
          data: { status: 'JUSTIFICADA', reason: p.it.reason, justification: p.it.comment, declaredEntry: p.declaredEntry, declaredExit: p.declaredExit, justifiedAt: now, reviewerId: null, reviewedAt: null, reviewNote: null },
        });
      }
      await this.audit.record({ actorId: u.id, action: 'attendance.justify', entity: 'AttendanceIncidence', diff: { days: plan.length } }, tx);
    });
    // Aviso a la jefatura directa; si no tiene, a Gestión de Personas.
    const me = await this.prisma.user.findUnique({ where: { id: u.id }, select: { manager: { select: { id: true, active: true } } } });
    const to = me?.manager?.active ? [me.manager.id] : (await this.prisma.user.findMany({ where: { active: true, roles: { some: { role: 'GESTION_PERSONAS' } } }, select: { id: true } })).map((x) => x.id);
    const lines = plan.map((p) => {
      const decl = [p.declaredEntry ? `llegó ${p.declaredEntry}` : null, p.declaredExit ? `se fue ${p.declaredExit}` : null].filter(Boolean).join(', ');
      return `${ddmm(p.r.date)} · ${INCIDENCE_LABEL[p.r.type as IncidenceType] ?? p.r.type} · ${REASONS[p.it.reason]}${decl ? ` (declara: ${decl})` : ''}: ${p.it.comment}`;
    });
    this.notify.toUsers(to, 'asistencia_por_autorizar', () => ({
      subject: `${u.fullName} envió ${plan.length} justificación(es) de asistencia`,
      title: 'Justificaciones de asistencia por autorizar',
      intro: [`${u.fullName} justificó ${plan.length} día(s) de asistencia y espera tu autorización${me?.manager?.active ? ' como su jefatura directa' : ' (no tiene jefatura directa registrada: la autoriza Gestión de Personas)'}.`],
      items: lines,
      steps: [
        'Ingresa a SLEP Digital con tu cuenta institucional @slepvalparaiso.cl o con tu ClaveÚnica.',
        'Abre «Asistencia: justificar horas» y elige la pestaña «Mi equipo».',
        'Revisa cada día: el motivo, la explicación y la hora que declara la persona.',
        'Marca los días y presiona «Aprobar». Si no corresponde, escribe una observación y presiona «Rechazar»: la persona podrá corregir.',
      ],
      button: { label: 'Revisar justificaciones', to: '/asistencia' },
    }));
    return { updated: plan.length };
  }
  // ---------- Jefatura ----------
  async team(u: AuthUser) {
    const reports = await this.prisma.user.findMany({ where: { managerId: { in: mineIds(u) }, active: true }, select: { id: true, fullName: true, position: true }, orderBy: { fullName: 'asc' } });
    if (!reports.length) return { isBoss: false, people: [] };
    const rows = await this.prisma.attendanceIncidence.findMany({ where: { userId: { in: reports.map((r) => r.id) }, status: { not: 'ANULADA' } }, include: { period: true }, orderBy: { date: 'asc' } });
    return {
      isBoss: true,
      people: reports.map((r) => {
        const mine = rows.filter((x) => x.userId === r.id);
        return { id: r.id, name: r.fullName, position: r.position, toReview: mine.filter((x) => x.status === 'JUSTIFICADA').length, pending: mine.filter((x) => x.status === 'PENDIENTE').length, items: mine.map((x) => ({ ...this.item(x), period: this.period(x.period) })) };
      }).filter((p) => p.items.length),
    };
  }

  async review(u: AuthUser, raw: unknown) {
    const b = parse(reviewBody, raw);
    if (b.decision === 'RECHAZADA' && (b.note ?? '').length < 5) throw new BadRequestException('Escriba el motivo del rechazo para la persona (mínimo 5 caracteres)');
    const rows = await this.prisma.attendanceIncidence.findMany({ where: { id: { in: b.ids } }, include: { period: true, user: { select: { managerId: true } } } });
    if (rows.length !== b.ids.length) throw new NotFoundException();
    const gdp = await this.isGdp(u);
    if (rows.some((r) => !mineIds(u).includes(r.user.managerId ?? '') && !gdp)) throw new ForbiddenException('Solo la jefatura directa autoriza estas justificaciones');
    if (rows.some((r) => r.userId === u.id)) throw new ForbiddenException('No puede autorizar sus propias justificaciones');
    if (rows.some((r) => r.period.status !== 'ABIERTO')) throw new ConflictException('El período está cerrado');
    if (rows.some((r) => r.status !== 'JUSTIFICADA')) throw new ConflictException('Solo se autorizan los días justificados por la persona');
    await this.prisma.$transaction(async (tx) => {
      await tx.attendanceIncidence.updateMany({ where: { id: { in: b.ids } }, data: { status: b.decision, reviewerId: u.id, reviewedAt: new Date(), reviewNote: b.note || null } });
      await this.audit.record({ actorId: u.id, action: `attendance.${b.decision === 'APROBADA' ? 'approve' : 'reject'}`, entity: 'AttendanceIncidence', diff: { days: b.ids.length } }, tx);
    });
    // Aviso a cada persona con el resultado de sus días.
    const byUser = new Map<string, typeof rows>();
    for (const r of rows) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
    const ok = b.decision === 'APROBADA';
    for (const [userId, list] of byUser) {
      this.notify.toUser(userId, ok ? 'asistencia_aprobada' : 'asistencia_rechazada', () => ({
        subject: ok ? `Tu jefatura aprobó ${list.length} día(s) de asistencia` : `Tu jefatura rechazó ${list.length} justificación(es) de asistencia`,
        title: ok ? 'Justificación de asistencia aprobada' : 'Justificación de asistencia rechazada',
        intro: [ok ? `${u.fullName} aprobó la justificación de estos días. Quedan informados a Gestión de Personas.` : `${u.fullName} rechazó la justificación de estos días.`],
        items: list.map((r) => `${ddmm(r.date)} · ${INCIDENCE_LABEL[r.type as IncidenceType] ?? r.type}`),
        alert: !ok && b.note ? `Observación de tu jefatura: ${b.note}` : undefined,
        steps: ok ? undefined : [
          'Ingresa a SLEP Digital y abre «Asistencia: justificar horas».',
          'Lee la observación de tu jefatura en cada día rechazado.',
          'Corrige el motivo, la explicación o la hora y vuelve a enviar los días a tu jefatura.',
        ],
        button: { label: ok ? 'Ver mis días' : 'Corregir mis días', to: '/asistencia' },
      }));
    }
    return { updated: b.ids.length };
  }

  async summary(u: AuthUser) {
    const [mine, review] = await Promise.all([
      this.prisma.attendanceIncidence.count({ where: { userId: u.id, status: { in: ['PENDIENTE', 'RECHAZADA'] }, period: { status: 'ABIERTO' } } }),
      this.prisma.attendanceIncidence.count({ where: { status: 'JUSTIFICADA', user: { managerId: { in: mineIds(u) } }, period: { status: 'ABIERTO' } } }),
    ]);
    return { mine, toReview: review };
  }

  // ---------- Gestión de Personas ----------
  async periods() {
    const ps = await this.prisma.attendancePeriod.findMany({ orderBy: { periodFrom: 'desc' }, include: { incidences: { where: { status: { not: 'ANULADA' } }, select: { status: true } } } });
    return ps.map((p) => ({ ...this.period(p), total: p.incidences.length, ...this.counts(p.incidences) }));
  }
  private counts(items: { status: string }[]) {
    const c = (s: string) => items.filter((i) => i.status === s).length;
    return { pending: c('PENDIENTE'), awaiting: c('JUSTIFICADA'), approved: c('APROBADA'), rejected: c('RECHAZADA') };
  }

  private async load(id: string) {
    const p = await this.prisma.attendancePeriod.findUnique({ where: { id } });
    if (!p) throw new NotFoundException();
    const rows = await this.prisma.attendanceIncidence.findMany({
      where: { periodId: id, status: { not: 'ANULADA' } }, orderBy: [{ date: 'asc' }],
      include: { user: { select: { id: true, run: true, fullName: true, position: true, manager: { select: { fullName: true } }, memberships: { include: { orgUnit: true }, take: 1 } } } },
    });
    return { p, rows };
  }

  /** Consolidado para GDP: por unidad y por persona, con el estado de cada justificación. */
  async consolidated(id: string) {
    const { p, rows } = await this.load(id);
    const reviewers = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.reviewerId).filter((x): x is string => !!x))] } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const units = new Map<string, Map<string, { name: string; position: string | null; manager: string | null; items: ReturnType<AttendanceService['item']>[] }>>();
    for (const r of rows) {
      const unit = r.user.memberships[0]?.orgUnit.name ?? 'Sin unidad';
      const people = units.get(unit) ?? new Map();
      const person = people.get(r.userId) ?? { name: r.user.fullName, position: r.user.position, manager: r.user.manager?.fullName ?? null, items: [] };
      person.items.push({ ...this.item(r), reviewer: r.reviewerId ? reviewers.get(r.reviewerId) ?? null : null });
      people.set(r.userId, person);
      units.set(unit, people);
    }
    return {
      period: this.period(p), totals: { total: rows.length, ...this.counts(rows) },
      units: [...units.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, people]) => ({
        name, ...this.counts([...people.values()].flatMap((x) => x.items)), total: [...people.values()].reduce((n, x) => n + x.items.length, 0),
        people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name)).map((x) => ({ ...x, ...this.counts(x.items) })),
      })),
    };
  }

  async exportCsv(id: string, actor: AuthUser) {
    const { p, rows } = await this.load(id);
    const reviewers = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.reviewerId).filter((x): x is string => !!x))] } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const head = ['Unidad', 'RUN', 'Funcionario/a', 'Cargo', 'Jefatura directa', 'Fecha', 'Incidencia', 'Entrada', 'Salida', 'Llegada declarada', 'Salida declarada', 'Minutos a justificar', 'Estado', 'Motivo', 'Justificación', 'Revisó', 'Fecha revisión', 'Observación de la jefatura'];
    const lines = rows
      .sort((a, b) => (a.user.memberships[0]?.orgUnit.name ?? '').localeCompare(b.user.memberships[0]?.orgUnit.name ?? '') || a.user.fullName.localeCompare(b.user.fullName) || a.date.getTime() - b.date.getTime())
      .map((r) => [
        r.user.memberships[0]?.orgUnit.name ?? 'Sin unidad', r.user.run, r.user.fullName, r.user.position ?? '', r.user.manager?.fullName ?? '', DATE(r.date), INCIDENCE_LABEL[r.type as IncidenceType] ?? r.type,
        r.entry ?? '', r.exit ?? '', r.declaredEntry ?? '', r.declaredExit ?? '', r.owedMinutes, STATUS_LABEL[r.status] ?? r.status, r.reason ? REASONS[r.reason] ?? r.reason : '', r.justification ?? '',
        r.reviewerId ? reviewers.get(r.reviewerId) ?? '' : '', r.reviewedAt ? DATE(r.reviewedAt) : '', r.reviewNote ?? '',
      ].map(cell).join(';'));
    await this.audit.record({ actorId: actor.id, action: 'attendance.export', entity: 'AttendancePeriod', entityId: id, diff: { rows: rows.length } });
    return { name: `consolidado-asistencia-${DATE(p.periodFrom)}-${DATE(p.periodTo)}.csv`, text: `\uFEFF${[head.map(cell).join(';'), ...lines].join('\r\n')}\r\n` };
  }

  // ---------- Memorándum para el gestor documental ----------
  /** Unidades para las que la persona puede preparar el memorándum: GDP todas; cada responsable, la suya. */
  async memoOptions(u: AuthUser) {
    const gdp = await this.isGdp(u);
    const units = await this.prisma.orgUnit.findMany({ where: gdp ? {} : { responsibleId: u.id }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
    const periods = (await this.prisma.attendancePeriod.findMany({ orderBy: { periodFrom: 'desc' }, take: 12 })).map((p) => this.period(p));
    return { units, periods };
  }

  private async memoContext(u: AuthUser, periodId: string, unitId: string) {
    const [period, unit] = await Promise.all([
      this.prisma.attendancePeriod.findUnique({ where: { id: periodId } }),
      this.prisma.orgUnit.findUnique({ where: { id: unitId }, include: { responsible: { select: { fullName: true, position: true } } } }),
    ]);
    if (!period || !unit) throw new NotFoundException();
    if (!(await this.isGdp(u)) && unit.responsibleId !== u.id) throw new ForbiddenException('Solo Gestión de Personas o el responsable de la unidad preparan este memorándum');
    const members = await this.prisma.user.findMany({
      where: { active: true, memberships: { some: { orgUnitId: unitId } } }, orderBy: { fullName: 'asc' },
      select: { id: true, fullName: true, position: true, manager: { select: { fullName: true } } },
    });
    const gdpUnit = (await this.prisma.orgUnit.findFirst({ where: { code: 'subdireccion_gestion_desarrollo_personas' }, include: { responsible: { select: { fullName: true, position: true } } } }))
      ?? (await this.prisma.orgUnit.findFirst({ where: { name: { contains: 'Personas', mode: 'insensitive' } }, include: { responsible: { select: { fullName: true, position: true } } } }));
    return { period, unit, members, gdpUnit };
  }

  async memo(u: AuthUser, periodId: string, unitId: string, programs?: string) {
    const { period, unit, members, gdpUnit } = await this.memoContext(u, periodId, unitId);
    const rows = await this.prisma.attendanceIncidence.findMany({ where: { periodId, userId: { in: members.map((m) => m.id) }, status: { not: 'ANULADA' } }, select: { status: true } });
    const initials = u.fullName.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').toLowerCase().slice(0, 4);
    const data = {
      periodFrom: DATE(period.periodFrom), programs: (programs ?? '').trim().slice(0, 60) || 'P 01 y T39', unit: unit.name, initials,
      to: { name: gdpUnit?.responsible?.fullName ?? null, position: gdpUnit?.responsible?.position ?? null, unit: gdpUnit?.name ?? null },
      from: { name: unit.responsible?.fullName ?? null, position: unit.responsible?.position ?? null, unit: unit.name },
      people: members.map((m) => ({ name: m.fullName, position: m.position })),
    };
    return {
      data, text: memoText(data), people: members.map((m) => ({ id: m.id, name: m.fullName })),
      unresolved: rows.filter((r) => ['PENDIENTE', 'JUSTIFICADA'].includes(r.status)).length, total: rows.length,
      missing: [...(!data.from.name ? ['responsable de la unidad'] : []), ...(!data.to.name ? ['responsable de Gestión de Personas'] : [])],
    };
  }

  async memoPdf(u: AuthUser, periodId: string, unitId: string, programs?: string) {
    const m = await this.memo(u, periodId, unitId, programs);
    await this.audit.record({ actorId: u.id, action: 'attendance.memo', entity: 'AttendancePeriod', entityId: periodId, diff: { unitId } });
    return { name: `memo-asistencia-${m.data.periodFrom.slice(0, 7)}.pdf`, pdf: await renderMemo(m.data) };
  }

  async annexPdf(u: AuthUser, periodId: string, unitId: string, userId: string) {
    const { period, unit, members } = await this.memoContext(u, periodId, unitId);
    const person = members.find((m) => m.id === userId);
    if (!person) throw new NotFoundException();
    const rows = await this.prisma.attendanceIncidence.findMany({ where: { periodId, userId, status: { not: 'ANULADA' } }, orderBy: { date: 'asc' } });
    const reviewers = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.reviewerId).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const pdf = await renderAnnex({
      periodFrom: DATE(period.periodFrom), periodTo: DATE(period.periodTo), name: person.fullName, position: person.position, unit: unit.name, manager: person.manager?.fullName ?? null,
      days: rows.map((r) => ({
        date: DATE(r.date), type: INCIDENCE_LABEL[r.type as IncidenceType] ?? r.type, entry: r.entry ?? (r.declaredEntry ? `declara ${r.declaredEntry}` : null), exit: r.exit ?? (r.declaredExit ? `declara ${r.declaredExit}` : null), minutes: r.owedMinutes, status: STATUS_LABEL[r.status] ?? r.status,
        reason: r.reason ? REASONS[r.reason] ?? r.reason : null, justification: r.justification, reviewer: r.reviewerId ? reviewers.get(r.reviewerId) ?? null : null, reviewNote: r.reviewNote,
      })),
    });
    return { name: `Asistencia ${person.fullName}.pdf`.replace(/[^\w .-]+/g, ''), pdf };
  }

  async close(id: string, actor: AuthUser) {
    const p = await this.prisma.attendancePeriod.findUnique({ where: { id } });
    if (!p) throw new NotFoundException();
    if (p.status === 'CERRADO') throw new ConflictException('El período ya está cerrado');
    await this.prisma.attendancePeriod.update({ where: { id }, data: { status: 'CERRADO', closedAt: new Date() } });
    await this.audit.record({ actorId: actor.id, action: 'attendance.close', entity: 'AttendancePeriod', entityId: id });
    return { id };
  }
}

function sendPdf(res: Response, name: string, pdf: Buffer) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/"/g, '')}"`);
  res.send(pdf);
}

@Controller('api/v1/attendance')
@RequireModule('asistencia')
export class AttendanceController {
  constructor(private readonly svc: AttendanceService) {}
  @Get('mine') mine(@CurrentUser() u: AuthUser) { return this.svc.mine(u); }
  @Get('team') team(@CurrentUser() u: AuthUser) { return this.svc.team(u); }
  @Get('summary') summary(@CurrentUser() u: AuthUser) { return this.svc.summary(u); }
  @Post('justify') @HttpCode(200) justify(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.justify(u, b); }
  @Post('review') @HttpCode(200) review(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.review(u, b); }

  /** Memorándum para el gestor documental: GDP o el responsable de la unidad. */
  @Get('memo/options') memoOptions(@CurrentUser() u: AuthUser) { return this.svc.memoOptions(u); }
  @Get('memo/:periodId/:unitId') memo(@Param('periodId', ParseUUIDPipe) p: string, @Param('unitId', ParseUUIDPipe) un: string, @CurrentUser() u: AuthUser, @Query('programas') prog?: string) { return this.svc.memo(u, p, un, prog); }
  @Get('memo/:periodId/:unitId/pdf')
  async memoPdf(@Param('periodId', ParseUUIDPipe) p: string, @Param('unitId', ParseUUIDPipe) un: string, @CurrentUser() u: AuthUser, @Res() res: Response, @Query('programas') prog?: string) {
    const f = await this.svc.memoPdf(u, p, un, prog);
    sendPdf(res, f.name, f.pdf);
  }
  @Get('memo/:periodId/:unitId/anexo/:userId')
  async annex(@Param('periodId', ParseUUIDPipe) p: string, @Param('unitId', ParseUUIDPipe) un: string, @Param('userId', ParseUUIDPipe) user: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.annexPdf(u, p, un, user);
    sendPdf(res, f.name, f.pdf);
  }
}

@Controller('api/v1/attendance/gdp')
@RequireModule('asistencia_gdp')
export class AttendanceGdpController {
  constructor(private readonly svc: AttendanceService) {}

  /** Libro de asistencia C-AUSEN (campo "file"). ?dryRun=true (por defecto) solo simula. */
  @Post('import') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  import(@UploadedFile() f: Express.Multer.File | undefined, @Query('dryRun') dryRun: string | undefined, @CurrentUser() u: AuthUser) {
    if (!f?.buffer?.length) throw new BadRequestException('Adjunte el libro de asistencia');
    return this.svc.importBook(f.buffer, u, dryRun !== 'false');
  }
  @Get('periods') periods() { return this.svc.periods(); }
  @Get('periods/:id') consolidated(@Param('id', ParseUUIDPipe) id: string) { return this.svc.consolidated(id); }
  @Get('periods/:id/export')
  async export(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.exportCsv(id, u);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.send(f.text);
  }
  @Post('periods/:id/close') @HttpCode(200) close(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.close(id, u); }
}

@Module({ controllers: [AttendanceController, AttendanceGdpController], providers: [AttendanceService], exports: [AttendanceService] })
export class AttendanceModule {}
