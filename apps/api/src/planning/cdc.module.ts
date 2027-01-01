/**
 * Convenio de Desempeño Colectivo (CDC): antecedentes mensuales, medios de verificación, monitoreo y revisión de Planificación.
 *
 * - El catálogo (indicadores y medios con sus plazos) viene del libro de Excel de Planificación (ver etl/catalogo-xlsx.ts); aquí no hay indicadores fijos.
 * - Cada indicador tiene UN reporte por mes (numerador y denominador). Corregir una entrega devuelta crea una versión nueva; la original queda.
 * - Los medios de verificación se cargan por medio y plazo, con una o varias archivos y versiones.
 * - Planificación revisa por medio y por reporte (validar o devolver con observaciones y plazo), y registra su monitoreo sin tocar el reporte original.
 * - Quién puede qué: administración de Planificación (todo), «reporta» y «revisa» por indicador (InstrumentGrant). El servidor decide siempre.
 */
import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Res,
  UnprocessableEntityException, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { readWorkbook } from '../assets/etl/xlsx-reader';
import type { Finding } from '../assets/etl/inventario-etl';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../auth/auth';
import { safeName, sniffEvidence } from '../common/evidence';
import { parse } from '../common/zod';
import { NotifyService } from '../notifications/notify.service';
import { PrismaService } from '../prisma/prisma.service';
import { DOCUMENT_STORAGE, DocumentStorage, sha256 } from '../storage/storage';
import { PlannedMedium, computeResult } from './etl/catalogo-etl';
import { PlanningAccess } from './planning-access';

const TZ = 'America/Santiago';
export const MAX_FILES_PER_MEDIUM = 10;
const MAX_ROWS_IMPORT = 2000;
type Period = { key: string; label: string; due?: string };
type Ab = { view: boolean; report: boolean; review: boolean; admin: boolean };
const n = (v: Prisma.Decimal | null | undefined) => (v == null ? null : Number(v));
const DATE = (d: Date) => d.toISOString().slice(0, 10);
const todayOf = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: TZ });
const toNum = (s?: string | null) => { const t = (s ?? '').trim().replace(/\s/g, ''); return t ? Number(t.replace(',', '.')) : null; };
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** Tamaño máximo de un archivo de medio de verificación: hay informes de 100 a 300 páginas. Nginx lo admite en /api/v1/planning/cdc; Cloudflare corta las cargas de más de 100 MB. */
export const MAX_CDC_FILE = 80 * 1024 * 1024;
export type CdcSettings = { reportDeadlineDay: number; closingDate: string; reminderDay: number };
const prevMonth = (today: string) => { const [y, m] = today.slice(0, 7).split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
const nextMonth = (key: string) => { const [y, m] = key.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
/** A mes vencido: un mes se reporta desde el día 1 del mes siguiente. */
export const reportable = (period: string, today: string) => period < today.slice(0, 7);
/** Fecha límite (parametrizable por Planificación) para reportar un mes: el día indicado del mes siguiente. Pasada esa fecha el mes figura como atrasado, pero se puede seguir ingresando. */
export const monthDeadline = (period: string, day: number) => `${nextMonth(period)}-${String(day).padStart(2, '0')}`;
const asRecord = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const intIn = (v: unknown, lo: number, hi: number, d: number) => (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? (v as number) : d);
/** Parámetros del convenio fijados por Planificación (meta.cdc.settings). Por defecto: plazo mensual el día 15, entrega de antecedentes hasta el 15 de enero del año siguiente, recordatorio el día 1. */
export function settingsOf(p: { periodFrom: Date; meta: unknown }): CdcSettings {
  const s = asRecord(asRecord(asRecord(p.meta).cdc).settings);
  const closing = typeof s.closingDate === 'string' && isDate(s.closingDate) ? s.closingDate : `${p.periodFrom.getUTCFullYear() + 1}-01-15`;
  return { reportDeadlineDay: intIn(s.reportDeadlineDay, 1, 28, 15), closingDate: closing, reminderDay: intIn(s.reminderDay, 1, 28, 1) };
}
type Lock = { at: string; by: string; note: string | null };
/** Bloqueo temporal de la edición de un indicador mientras Planificación revisa (extra.lock). */
export function lockOf(extra: unknown): Lock | null {
  const l = asRecord(asRecord(extra).lock);
  return typeof l.at === 'string' ? { at: l.at, by: typeof l.by === 'string' ? l.by : '', note: typeof l.note === 'string' ? l.note : null } : null;
}
const LOCK_MSG = 'Planificación bloqueó temporalmente la edición de este indicador mientras lo revisa. Se habilitará cuando haya observaciones por corregir.';
/** Pasada la fecha de cierre de antecedentes solo se corrige lo devuelto u observado que tenga plazo de subsanación vigente. */
const closedFor = (today: string, s: CdcSettings, cure: Date | null | undefined, returned: boolean) => today > s.closingDate && !(returned && cure && DATE(cure) >= today);
const closedMsg = (s: CdcSettings) => `El plazo para completar los antecedentes terminó el ${s.closingDate.split('-').reverse().join('-')}. Planificación puede ampliarlo en los parámetros del convenio.`;

/** Estado de una entrega de medio. «NO_EXIGIBLE» hasta el mes del plazo; «VENCIDO» si el plazo pasó sin carga. */
export function mediaState(status: string | undefined, due: string, today: string) {
  if (status === 'VALIDADO' || status === 'OBSERVADO' || status === 'CARGADO') return status;
  if (today < `${due.slice(0, 7)}-01`) return 'NO_EXIGIBLE';
  return today > due ? 'VENCIDO' : 'PENDIENTE';
}
export function mediaOf(extra: unknown): PlannedMedium[] {
  const m = extra && typeof extra === 'object' && !Array.isArray(extra) ? (extra as Record<string, unknown>).medios : null;
  return Array.isArray(m) ? (m as PlannedMedium[]) : [];
}

const numField = z.union([z.literal(''), z.string().trim().regex(/^-?\d+([.,]\d+)?$/, 'Número inválido')]).nullish();
const monthRow = z.object({ period: z.string().regex(/^\d{4}-\d{2}$/), numerator: numField, denominator: numField, comment: z.string().trim().max(1000).nullish() });
const saveBody = z.object({ rows: z.array(monthRow).min(1).max(12) });
const monitoringBody = saveBody;
const reviewBody = z.object({
  kind: z.enum(['REPORTE', 'MEDIO']), indicatorId: z.string().uuid(), periodKey: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  mediumCode: z.string().trim().max(40).optional(), dueDate: z.string().optional(),
  action: z.enum(['GUARDAR', 'DEVOLVER', 'FINALIZAR', 'REABRIR']), decision: z.enum(['VALIDADO', 'OBSERVADO']).optional(),
  note: z.string().trim().max(2000).optional(), cureDeadline: z.string().optional(),
});
const sendBody = z.object({ period: z.string().regex(/^\d{4}-\d{2}$/) });

@Injectable()
export class CdcService {
  constructor(
    private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly access: PlanningAccess, private readonly notify: NotifyService,
    @Inject(DOCUMENT_STORAGE) private readonly storage: DocumentStorage,
  ) {}

  // ---------- Acceso ----------
  private async abilityOf(u: AuthUser) {
    const admin = await this.access.isAdmin(u);
    const grants = admin ? [] : await this.access.grants(u, 'CDC');
    return (code: string): Ab => {
      if (admin) return { view: true, report: true, review: true, admin: true };
      const g = grants.filter((x) => x.role === 'administrador' || x.resources.includes('*') || x.resources.includes(code));
      const roles = new Set(g.map((x) => x.role));
      const adm = roles.has('administrador');
      return { view: roles.size > 0, report: adm || roles.has('reporta'), review: adm || roles.has('revisa'), admin: adm };
    };
  }
  private async load(u: AuthUser, planId: string) {
    const p = await this.prisma.monitoringPlan.findUnique({ where: { id: planId }, include: { indicators: { orderBy: { position: 'asc' } } } });
    if (!p || p.instrument !== 'CDC') throw new NotFoundException();
    const ab = await this.abilityOf(u);
    const visible = p.indicators.filter((i) => ab(i.code).view);
    if (!visible.length) throw new NotFoundException();
    return { p, visible, ab, periods: (p.periods as unknown as Period[]) ?? [] };
  }
  private async indicator(u: AuthUser, planId: string, indId: string) {
    const c = await this.load(u, planId);
    const i = c.visible.find((x) => x.id === indId);
    if (!i) throw new NotFoundException();
    return { ...c, i, a: c.ab(i.code) };
  }
  private profile(abs: Ab[]) { return abs.some((a) => a.review) ? 'PLANIFICACION' : 'RESPONSABLE'; }
  private async event(planId: string, u: AuthUser | null, type: string, o: { indicatorId?: string; periodKey?: string; mediumCode?: string; note?: string; data?: Prisma.InputJsonValue } = {}) {
    await this.prisma.cdcEvent.create({ data: { planId, indicatorId: o.indicatorId, periodKey: o.periodKey, mediumCode: o.mediumCode, type, actorId: u?.id ?? null, note: o.note, data: o.data } });
  }
  private async reviewersOf(instrumentCode: string) {
    const grants = await this.prisma.instrumentGrant.findMany({
      where: { OR: [
        { instrument: 'CDC', role: { in: ['revisa', 'administrador'] }, OR: [{ resources: { has: '*' } }, { resources: { has: instrumentCode } }] },
        { instrument: 'PLANIFICACION', role: 'administrador' },
      ] }, select: { userId: true },
    });
    const roleAdmins = await this.prisma.userRole.findMany({ where: { role: 'PLANIFICACION_CONTROL', user: { active: true } }, select: { userId: true } });
    return [...new Set([...grants, ...roleAdmins].map((x) => x.userId))];
  }
  private async reportersOf(code: string) {
    const grants = await this.prisma.instrumentGrant.findMany({ where: { instrument: 'CDC', role: 'reporta', OR: [{ resources: { has: '*' } }, { resources: { has: code } }] }, select: { userId: true } });
    return [...new Set(grants.map((g) => g.userId))];
  }
  private latestByPeriod<T extends { periodKey: string; version: number }>(rows: T[]) {
    const m = new Map<string, T>();
    for (const r of rows) { const k = r.periodKey; if (!m.has(k) || m.get(k)!.version < r.version) m.set(k, r); }
    return m;
  }

  // ---------- Portada ----------
  async plans(u: AuthUser) {
    if (!(await this.access.visibleInstruments(u)).includes('CDC')) throw new ForbiddenException();
    const ab = await this.abilityOf(u);
    const plans = await this.prisma.monitoringPlan.findMany({ where: { instrument: 'CDC' }, orderBy: { periodFrom: 'desc' }, include: { indicators: { select: { code: true, group: true } } } });
    return plans.map((p) => {
      const mine = p.indicators.filter((i) => ab(i.code).view);
      const meta = (p.meta && typeof p.meta === 'object' ? p.meta : {}) as Record<string, unknown>;
      return {
        id: p.id, code: p.code, title: p.title, year: p.periodFrom.getUTCFullYear(), status: p.status, resolution: typeof meta.resolucion === 'string' ? meta.resolucion : null,
        teams: [...new Set(mine.map((i) => i.group).filter((g): g is string => !!g))].sort(), indicators: mine.length, profile: this.profile(mine.map((i) => ab(i.code))),
      };
    }).filter((p) => p.indicators > 0);
  }

  async cover(u: AuthUser, planId: string, now = new Date()) {
    const { p, visible, ab, periods } = await this.load(u, planId);
    const today = todayOf(now);
    const ids = visible.map((i) => i.id);
    const [reports, deliveries] = await Promise.all([
      this.prisma.cdcReport.findMany({ where: { indicatorId: { in: ids } }, orderBy: { version: 'desc' } }),
      this.prisma.cdcMediaDelivery.findMany({ where: { indicatorId: { in: ids } } }),
    ]);
    const cfg = settingsOf(p);
    const dueMonths = periods.filter((x) => reportable(x.key, today)).length;
    const items = visible.map((i) => {
      const a = ab(i.code);
      const latest = this.latestByPeriod(reports.filter((r) => r.indicatorId === i.id));
      const sent = [...latest.values()].filter((r) => r.status === 'ENVIADO' || r.status === 'VALIDADO').length;
      const returned = [...latest.values()].filter((r) => r.status === 'DEVUELTO').length;
      const late = periods.filter((x) => reportable(x.key, today) && today > monthDeadline(x.key, cfg.reportDeadlineDay) && !(['ENVIADO', 'VALIDADO', 'DEVUELTO'].includes(latest.get(x.key)?.status ?? ''))).length;
      const lock = lockOf(i.extra);
      const rows = this.mediaRows(i, deliveries.filter((d) => d.indicatorId === i.id), today);
      return {
        id: i.id, code: i.code, position: i.position, name: i.name, shortName: i.shortName, group: i.group, goal: i.goal, weight: n(i.weight), unit: i.unit,
        monthsSent: sent, monthsDue: dueMonths, monthsReturned: returned, monthsLate: late, locked: !!lock, lockNote: lock?.note ?? null,
        media: { total: rows.length, pending: rows.filter((r) => r.state === 'PENDIENTE' || r.state === 'VENCIDO').length, observed: rows.filter((r) => r.state === 'OBSERVADO').length, validated: rows.filter((r) => r.state === 'VALIDADO').length },
        canReport: a.report, canReview: a.review,
      };
    });
    const meta = (p.meta && typeof p.meta === 'object' ? p.meta : {}) as Record<string, unknown>;
    return {
      id: p.id, code: p.code, title: p.title, year: p.periodFrom.getUTCFullYear(), status: p.status, resolution: typeof meta.resolucion === 'string' ? meta.resolucion : null,
      profile: this.profile(visible.map((i) => ab(i.code))), today, currentPeriod: today.slice(0, 7), periods, items, settings: cfg, closed: today > cfg.closingDate, canAdmin: visible.some((i) => ab(i.code).review),
      teams: [...new Set(items.map((i) => i.group).filter((g): g is string => !!g))].sort(),
    };
  }

  private mediaRows(i: { id: string; extra: unknown }, deliveries: { indicatorId: string; mediumCode: string; dueDate: Date; status: string }[], today: string) {
    const out: { mediumCode: string; name: string; periodicity: string; due: string; state: string }[] = [];
    for (const m of mediaOf(i.extra)) for (const due of m.due) {
      const d = deliveries.find((x) => x.indicatorId === i.id && x.mediumCode === m.code && DATE(x.dueDate) === due);
      out.push({ mediumCode: m.code, name: m.name, periodicity: m.periodicity, due, state: mediaState(d?.status, due, today) });
    }
    return out;
  }

  // ---------- 2. Ficha del indicador (solo lectura, completa) ----------
  async ficha(u: AuthUser, planId: string, indId: string) {
    const { p, i } = await this.indicator(u, planId, indId);
    const extra = (i.extra && typeof i.extra === 'object' && !Array.isArray(i.extra) ? i.extra : {}) as Record<string, unknown>;
    const { medios: _m, ...otros } = extra;
    return {
      plan: { id: p.id, code: p.code, title: p.title },
      indicator: {
        id: i.id, code: i.code, name: i.name, shortName: i.shortName, group: i.group, objective: i.objective, formula: i.formula, unit: i.unit, kind: i.kind, goal: i.goal, weight: n(i.weight),
        responsibleUnit: i.responsibleUnit, numeratorLabel: i.numeratorLabel, denominatorLabel: i.denominatorLabel, verification: i.verification, notes: i.notes, extra: otros,
      },
      medios: mediaOf(i.extra),
    };
  }

  // ---------- 3A. Reporte mensual ----------
  private monthState(now: string, period: string, latest?: { status: string }) {
    if (!reportable(period, now)) return 'FUTURO';
    return latest?.status ?? 'SIN_DATOS';
  }
  async report(u: AuthUser, planId: string, indId: string, now = new Date()) {
    const { p, i, a, periods } = await this.indicator(u, planId, indId);
    const today = todayOf(now);
    const cfg = settingsOf(p);
    const lock = lockOf(i.extra);
    const rows = await this.prisma.cdcReport.findMany({ where: { indicatorId: i.id }, orderBy: { version: 'desc' } });
    const latest = this.latestByPeriod(rows);
    const cure = new Set(rows.filter((r) => r.status === 'DEVUELTO' && r.cureDeadline && DATE(r.cureDeadline) >= today).map((r) => r.periodKey));
    const months = periods.map((x) => {
      const r = latest.get(x.key);
      const state = this.monthState(today, x.key, r);
      const deadline = monthDeadline(x.key, cfg.reportDeadlineDay);
      return {
        key: x.key, label: x.label, state, version: r?.version ?? 0, deadline, late: state !== 'FUTURO' && today > deadline && !r?.submittedAt,
        editable: a.report && p.status !== 'CERRADO' && !lock && state !== 'FUTURO' && (!r || r.status === 'BORRADOR' || r.status === 'DEVUELTO') && (today <= cfg.closingDate || cure.has(x.key)),
        numerator: n(r?.numerator), denominator: n(r?.denominator), result: n(r?.result), comment: r?.comment ?? '',
        submittedAt: r?.submittedAt?.toISOString() ?? null, reviewNote: r?.status === 'DEVUELTO' ? r.reviewNote : null, cureDeadline: r?.status === 'DEVUELTO' && r.cureDeadline ? DATE(r.cureDeadline) : null,
      };
    });
    return {
      plan: { id: p.id, code: p.code, title: p.title, status: p.status }, indicator: { id: i.id, code: i.code, name: i.name, goal: i.goal, kind: i.kind, unit: i.unit, numeratorLabel: i.numeratorLabel, denominatorLabel: i.denominatorLabel },
      canReport: a.report, months, today, settings: cfg, locked: !!lock, lockNote: lock?.note ?? null, lockedBy: lock?.by ?? null,
    };
  }

  /** ¿El mes tiene una devolución con plazo de subsanación vigente? Permite corregirlo aunque haya pasado el cierre de antecedentes. */
  private async cureOpen(indicatorId: string, period: string, today: string) {
    return !!(await this.prisma.cdcReport.findFirst({ where: { indicatorId, periodKey: period, status: 'DEVUELTO', cureDeadline: { gte: new Date(`${today}T00:00:00Z`) } }, select: { id: true } }));
  }
  private async saveMonth(p: { id: string; status: string; periodFrom: Date; meta: unknown }, i: { id: string; code: string; kind: string; extra: unknown }, period: string, v: { numerator?: string | null; denominator?: string | null; comment?: string | null }, u: AuthUser, today: string, source = 'plataforma') {
    if (p.status === 'CERRADO') throw new ConflictException('El instrumento está cerrado');
    if (!reportable(period, today)) throw new ConflictException(`El mes ${period} se reporta a mes vencido: se habilita el día 1 de ${nextMonth(period)}`);
    if (lockOf(i.extra)) throw new ConflictException(LOCK_MSG);
    const numerator = toNum(v.numerator);
    const denominator = toNum(v.denominator);
    if ((numerator == null) !== (denominator == null)) throw new BadRequestException('Indique numerador y denominador, o ninguno');
    if (numerator != null && (!Number.isFinite(numerator) || numerator < 0)) throw new BadRequestException('El numerador debe ser un número igual o mayor que 0');
    if (denominator != null && (!Number.isFinite(denominator) || denominator <= 0)) throw new BadRequestException('El denominador debe ser mayor que 0');
    const comment = v.comment?.trim() || null;
    const latest = await this.prisma.cdcReport.findFirst({ where: { indicatorId: i.id, periodKey: period }, orderBy: { version: 'desc' } });
    if (latest && (latest.status === 'ENVIADO' || latest.status === 'VALIDADO')) throw new ConflictException(`El mes ${period} ya fue enviado y está en solo lectura`);
    const cfg = settingsOf(p);
    if (today > cfg.closingDate && !(await this.cureOpen(i.id, period, today))) throw new ConflictException(closedMsg(cfg));
    if (!latest && numerator == null && !comment) return false;
    const result = computeResult(i.kind, numerator, denominator);
    const same = latest && latest.status === 'BORRADOR' && n(latest.numerator) === numerator && n(latest.denominator) === denominator && (latest.comment ?? null) === comment;
    if (same) return false;
    if (latest?.status === 'BORRADOR') await this.prisma.cdcReport.update({ where: { id: latest.id }, data: { numerator, denominator, result, comment, source, authorId: u.id } });
    else await this.prisma.cdcReport.create({ data: { indicatorId: i.id, periodKey: period, version: (latest?.version ?? 0) + 1, numerator, denominator, result, comment, status: 'BORRADOR', source, authorId: u.id } });
    return true;
  }
  async saveReport(u: AuthUser, planId: string, indId: string, raw: unknown, now = new Date()) {
    const b = parse(saveBody, raw);
    const { p, i, a } = await this.indicator(u, planId, indId);
    if (!a.report) throw new ForbiddenException('No tiene asignado el reporte de este indicador');
    let saved = 0;
    for (const r of b.rows) if (await this.saveMonth(p, i, r.period, r, u, todayOf(now))) saved++;
    return { saved };
  }
  async sendReport(u: AuthUser, planId: string, indId: string, raw: unknown, now = new Date()) {
    const { period } = parse(sendBody, raw);
    const { p, i, a, periods } = await this.indicator(u, planId, indId);
    if (!a.report) throw new ForbiddenException('No tiene asignado el reporte de este indicador');
    if (p.status === 'CERRADO') throw new ConflictException('El instrumento está cerrado');
    const today = todayOf(now);
    const label = periods.find((x) => x.key === period)?.label;
    if (!label) throw new BadRequestException('Mes inválido');
    if (!reportable(period, today)) throw new ConflictException(`El mes ${period} se reporta a mes vencido: se habilita el día 1 de ${nextMonth(period)}`);
    if (lockOf(i.extra)) throw new ConflictException(LOCK_MSG);
    const cfg = settingsOf(p);
    const r = await this.prisma.cdcReport.findFirst({ where: { indicatorId: i.id, periodKey: period }, orderBy: { version: 'desc' } });
    if (!r || r.status !== 'BORRADOR') throw new ConflictException('Guarde el mes antes de enviarlo (o ya fue enviado)');
    if (today > cfg.closingDate && !(await this.cureOpen(i.id, period, today))) throw new ConflictException(closedMsg(cfg));
    if (r.numerator == null || r.denominator == null) throw new UnprocessableEntityException('El numerador y el denominador son obligatorios para enviar el mes');
    const sent = await this.prisma.cdcReport.update({ where: { id: r.id }, data: { status: 'ENVIADO', submittedAt: now, authorId: u.id, reviewNote: null, cureDeadline: null, reviewDraft: Prisma.JsonNull } });
    await this.event(p.id, u, 'REPORTE_ENVIADO', { indicatorId: i.id, periodKey: period, data: { version: sent.version, numerator: n(sent.numerator), denominator: n(sent.denominator), result: n(sent.result) } });
    await this.audit.record({ actorId: u.id, action: 'planning.cdc.report.send', entity: 'CdcReport', entityId: sent.id, diff: { plan: p.code, indicator: i.code, period, version: sent.version } });
    // Los medios exigibles sin archivo no bloquean el envío; se avisan para que no se olviden.
    const deliveries = await this.prisma.cdcMediaDelivery.findMany({ where: { indicatorId: i.id } });
    const missing = this.mediaRows(i, deliveries, today).filter((m) => m.state === 'PENDIENTE' || m.state === 'VENCIDO').map((m) => `${m.mediumCode} · ${m.name}`);
    const reviewers = (await this.reviewersOf(i.code)).filter((x) => x !== u.id);
    this.notify.toUsers(reviewers, 'monitoreo_por_revisar', () => ({
      subject: `${p.code}: ${i.code} enviado para ${label}`, title: 'Reporte de indicador por revisar',
      intro: [`${u.fullName} envió el reporte del indicador ${i.code} de ${p.title} para ${label}.`],
      items: [i.shortName ?? i.name, `Resultado: ${sent.result != null ? `${Number(sent.result)}${i.unit === '%' ? ' %' : ''}` : '—'}`],
      steps: ['Ingresa a SLEP Digital y abre Planificación y Control de Gestión → CDC.', 'Abre «Revisión de Planificación» y revisa el reporte y los medios del mes.'],
      button: { label: 'Revisar el reporte', to: `/planificacion/cdc?plan=${p.id}&tab=revision&mes=${period}` },
    }));
    return { sent: true, version: sent.version, mediaMissing: missing };
  }

  // ---------- 3B. Medios de verificación ----------
  async media(u: AuthUser, planId: string, indId: string, now = new Date()) {
    const { p, i, a } = await this.indicator(u, planId, indId);
    const today = todayOf(now);
    const cfg = settingsOf(p);
    const lock = lockOf(i.extra);
    const deliveries = await this.prisma.cdcMediaDelivery.findMany({ where: { indicatorId: i.id }, include: { files: { orderBy: [{ slot: 'asc' }, { version: 'desc' }], include: { evidence: { select: { size: true, contentType: true } } } } } });
    const medios = mediaOf(i.extra).map((m) => ({
      code: m.code, name: m.name, periodicity: m.periodicity, notes: m.notes,
      deliveries: m.due.map((due) => {
        const d = deliveries.find((x) => x.mediumCode === m.code && DATE(x.dueDate) === due);
        const state = mediaState(d?.status, due, today);
        const files = (d?.files ?? []).map((f) => ({ id: f.id, slot: f.slot, name: f.name, version: f.version, current: f.current, size: f.evidence.size, createdAt: f.createdAt.toISOString() }));
        return {
          due, state, status: d?.status ?? 'PENDIENTE', files, reviewNote: d?.status === 'OBSERVADO' || d?.status === 'CARGADO' ? d?.reviewNote ?? null : null,
          cureDeadline: d?.cureDeadline && (d.status === 'OBSERVADO' || d.status === 'CARGADO') ? DATE(d.cureDeadline) : null,
          canUpload: a.report && p.status !== 'CERRADO' && !lock && state !== 'VALIDADO' && !closedFor(today, cfg, d?.cureDeadline, d?.status === 'OBSERVADO'),
        };
      }),
    }));
    return { plan: { id: p.id, code: p.code, title: p.title }, indicator: { id: i.id, code: i.code, name: i.name }, canReport: a.report, medios, maxFiles: MAX_FILES_PER_MEDIUM, maxFileMb: MAX_CDC_FILE / 1024 / 1024, locked: !!lock, lockNote: lock?.note ?? null, closingDate: cfg.closingDate };
  }

  async uploadFile(u: AuthUser, planId: string, indId: string, b: { mediumCode?: string; due?: string; replaceSlot?: string }, file: Express.Multer.File | undefined, now = new Date()) {
    const { p, i, a } = await this.indicator(u, planId, indId);
    if (!a.report) throw new ForbiddenException('No tiene asignada la carga de este indicador');
    if (p.status === 'CERRADO') throw new ConflictException('El instrumento está cerrado');
    const medium = mediaOf(i.extra).find((m) => m.code === b.mediumCode);
    if (!medium || !b.due || !medium.due.includes(b.due)) throw new BadRequestException('Medio o plazo inválido');
    if (lockOf(i.extra)) throw new ConflictException(LOCK_MSG);
    // Se admite la carga anticipada (por ejemplo un borrador de un informe que Planificación quiere revisar antes del plazo).
    if (!file?.buffer?.length) throw new BadRequestException('Adjunte un archivo');
    if (file.size > MAX_CDC_FILE) throw new BadRequestException(`El archivo supera ${MAX_CDC_FILE / 1024 / 1024} MB`);
    const type = sniffEvidence(file.buffer);
    if (!type) throw new BadRequestException('Formato no permitido. Use PDF, Word, Excel, PowerPoint, PNG o JPG');
    const dueDate = new Date(`${b.due}T00:00:00Z`);
    let d = await this.prisma.cdcMediaDelivery.findUnique({ where: { indicatorId_mediumCode_dueDate: { indicatorId: i.id, mediumCode: medium.code, dueDate } }, include: { files: true } });
    if (d?.status === 'VALIDADO') throw new ConflictException('Este medio ya fue validado; Planificación debe reabrirlo para cambiarlo');
    const cfg = settingsOf(p);
    if (closedFor(todayOf(now), cfg, d?.cureDeadline, d?.status === 'OBSERVADO')) throw new ConflictException(closedMsg(cfg));
    if (!d) d = await this.prisma.cdcMediaDelivery.create({ data: { indicatorId: i.id, mediumCode: medium.code, dueDate }, include: { files: true } });
    const slots = new Set(d.files.filter((f) => f.current).map((f) => f.slot));
    if (!b.replaceSlot && slots.size >= MAX_FILES_PER_MEDIUM) throw new ConflictException(`Un medio admite hasta ${MAX_FILES_PER_MEDIUM} archivos`);
    if (b.replaceSlot && !slots.has(b.replaceSlot)) throw new BadRequestException('El archivo a reemplazar no existe');
    const name = safeName(file.originalname ?? 'archivo');
    const key = `planificacion/${p.code}/${i.code}/${medium.code}/${randomUUID()}-${name.replace(/ /g, '_')}`;
    await this.storage.put(key, file.buffer, type);
    const ev = await this.prisma.evidenceFile.create({ data: { key, filename: name, contentType: type, size: file.size, sha256: sha256(file.buffer), uploadedById: u.id } });
    const slot = b.replaceSlot ?? randomUUID();
    const version = Math.max(0, ...d.files.filter((f) => f.slot === slot).map((f) => f.version)) + 1;
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.cdcMediaFile.updateMany({ where: { deliveryId: d!.id, slot }, data: { current: false } });
      const f = await tx.cdcMediaFile.create({ data: { deliveryId: d!.id, slot, version, current: true, name, evidenceId: ev.id, uploadedById: u.id } });
      await tx.cdcMediaDelivery.update({ where: { id: d!.id }, data: { status: 'CARGADO', reviewDraft: Prisma.JsonNull } });
      return f;
    });
    await this.event(p.id, u, b.replaceSlot ? 'MEDIO_REEMPLAZADO' : 'MEDIO_CARGADO', {
      indicatorId: i.id, periodKey: b.due.slice(0, 7), mediumCode: medium.code, data: { fileId: created.id, name, version, due: b.due },
    });
    await this.audit.record({ actorId: u.id, action: 'planning.cdc.media.upload', entity: 'CdcMediaFile', entityId: created.id, diff: { plan: p.code, indicator: i.code, medium: medium.code, due: b.due, version } });
    return { id: created.id, version };
  }

  async fileData(u: AuthUser, fileId: string) {
    const f = await this.prisma.cdcMediaFile.findUnique({ where: { id: fileId }, include: { evidence: true, delivery: { include: { indicator: { select: { code: true, planId: true, plan: { select: { instrument: true } } } } } } } });
    if (!f || f.delivery.indicator.plan.instrument !== 'CDC') throw new NotFoundException();
    if (!(await this.abilityOf(u))(f.delivery.indicator.code).view) throw new NotFoundException();
    return { file: f.evidence, name: f.name, data: await this.storage.get(f.evidence.key) };
  }

  // ---------- 3C. Monitoreo de Planificación ----------
  async monitoring(u: AuthUser, planId: string, indId: string, now = new Date()) {
    const { p, i, a, periods } = await this.indicator(u, planId, indId);
    if (!a.review) throw new ForbiddenException();
    const today = todayOf(now);
    const [reports, mon] = await Promise.all([
      this.prisma.cdcReport.findMany({ where: { indicatorId: i.id, status: { not: 'BORRADOR' } }, orderBy: { version: 'desc' } }),
      this.prisma.cdcMonitoring.findMany({ where: { indicatorId: i.id }, orderBy: { version: 'desc' } }),
    ]);
    const lr = this.latestByPeriod(reports);
    const lm = this.latestByPeriod(mon);
    return {
      plan: { id: p.id, code: p.code, title: p.title, status: p.status }, indicator: { id: i.id, code: i.code, name: i.name, goal: i.goal, kind: i.kind, unit: i.unit },
      months: periods.map((x) => {
        const r = lr.get(x.key); const m = lm.get(x.key);
        return {
          key: x.key, label: x.label, future: !reportable(x.key, today),
          reported: r ? { status: r.status, version: r.version, numerator: n(r.numerator), denominator: n(r.denominator), result: n(r.result), comment: r.comment } : null,
          monitoring: m ? { version: m.version, numerator: n(m.numerator), denominator: n(m.denominator), result: n(m.result), comment: m.comment ?? '' } : null,
        };
      }),
    };
  }
  async saveMonitoring(u: AuthUser, planId: string, indId: string, raw: unknown, now = new Date()) {
    const b = parse(monitoringBody, raw);
    const { p, i, a } = await this.indicator(u, planId, indId);
    if (!a.review) throw new ForbiddenException();
    if (p.status === 'CERRADO') throw new ConflictException('El instrumento está cerrado');
    const today = todayOf(now);
    let saved = 0;
    for (const r of b.rows) {
      if (!reportable(r.period, today)) throw new ConflictException(`El mes ${r.period} todavía no se habilita (se reporta a mes vencido)`);
      const numerator = toNum(r.numerator); const denominator = toNum(r.denominator);
      if ((numerator == null) !== (denominator == null)) throw new BadRequestException(`Indique numerador y denominador efectivos de ${r.period}, o ninguno`);
      if (denominator != null && denominator <= 0) throw new BadRequestException('El denominador debe ser mayor que 0');
      const comment = r.comment?.trim() || null;
      const last = await this.prisma.cdcMonitoring.findFirst({ where: { indicatorId: i.id, periodKey: r.period }, orderBy: { version: 'desc' } });
      if (!last && numerator == null && !comment) continue;
      if (last && n(last.numerator) === numerator && n(last.denominator) === denominator && (last.comment ?? null) === comment) continue;
      const created = await this.prisma.cdcMonitoring.create({ data: { indicatorId: i.id, periodKey: r.period, version: (last?.version ?? 0) + 1, numerator, denominator, result: computeResult(i.kind, numerator, denominator), comment, authorId: u.id } });
      await this.event(p.id, u, 'MONITOREO_GUARDADO', { indicatorId: i.id, periodKey: r.period, data: { version: created.version, numerator, denominator, result: n(created.result) } });
      saved++;
    }
    if (saved) await this.audit.record({ actorId: u.id, action: 'planning.cdc.monitoring.save', entity: 'CdcMonitoring', diff: { plan: p.code, indicator: i.code, months: saved } });
    return { saved };
  }

  // ---------- 4. Revisión de Planificación ----------
  async reviewList(u: AuthUser, planId: string, q: { estado?: string; mes?: string; equipo?: string }, now = new Date()) {
    const { p, visible, ab } = await this.load(u, planId);
    const mine = visible.filter((i) => ab(i.code).review && (!q.equipo || i.group === q.equipo));
    if (!mine.length) throw new ForbiddenException();
    const ids = mine.map((i) => i.id);
    const estado = ['por_revisar', 'observados', 'validados', 'todos'].includes(q.estado ?? '') ? q.estado! : 'por_revisar';
    const [deliveries, reports] = await Promise.all([
      this.prisma.cdcMediaDelivery.findMany({ where: { indicatorId: { in: ids }, status: { not: 'PENDIENTE' } }, include: { files: { where: { current: true }, orderBy: { createdAt: 'asc' } } } }),
      this.prisma.cdcReport.findMany({ where: { indicatorId: { in: ids }, status: { not: 'BORRADOR' } }, orderBy: { version: 'desc' } }),
    ]);
    const latestReport = (id: string, key: string) => reports.find((r) => r.indicatorId === id && r.periodKey === key);
    const wanted = (s: string) => estado === 'todos' || (estado === 'por_revisar' && (s === 'CARGADO' || s === 'ENVIADO')) || (estado === 'observados' && (s === 'OBSERVADO' || s === 'DEVUELTO')) || (estado === 'validados' && s === 'VALIDADO');
    const byId = new Map(mine.map((i) => [i.id, i]));
    const inMonth = (key: string) => !q.mes || key === q.mes;
    const media = deliveries.filter((d) => byId.has(d.indicatorId));
    const counters = {
      mediaToReview: media.filter((d) => d.status === 'CARGADO').length, mediaObserved: media.filter((d) => d.status === 'OBSERVADO').length, mediaValidated: media.filter((d) => d.status === 'VALIDADO').length,
      reportsToReview: [...new Set(reports.map((r) => `${r.indicatorId}|${r.periodKey}`))].filter((k) => { const [id, key] = k.split('|'); return latestReport(id, key)?.status === 'ENVIADO'; }).length,
    };
    const items: unknown[] = [];
    const seen = new Set<string>();
    for (const r of reports) {
      const k = `${r.indicatorId}|${r.periodKey}`;
      if (seen.has(k)) continue; seen.add(k);
      if (!byId.has(r.indicatorId) || !wanted(r.status) || !inMonth(r.periodKey)) continue;
      const i = byId.get(r.indicatorId)!;
      items.push({
        kind: 'REPORTE', key: `R|${k}`, indicator: { id: i.id, code: i.code, name: i.name, group: i.group, position: i.position }, periodKey: r.periodKey, status: r.status, version: r.version,
        numerator: n(r.numerator), denominator: n(r.denominator), result: n(r.result), comment: r.comment, reviewNote: r.reviewNote, cureDeadline: r.cureDeadline ? DATE(r.cureDeadline) : null, draft: r.reviewDraft, ownReport: r.authorId === u.id,
      });
    }
    for (const d of media) {
      const key = d.dueDate.toISOString().slice(0, 7);
      if (!wanted(d.status) || !inMonth(key)) continue;
      const i = byId.get(d.indicatorId)!;
      const m = mediaOf(i.extra).find((x) => x.code === d.mediumCode);
      const rep = latestReport(d.indicatorId, key);
      items.push({
        kind: 'MEDIO', key: `M|${d.id}`, indicator: { id: i.id, code: i.code, name: i.name, group: i.group, position: i.position }, periodKey: key, mediumCode: d.mediumCode, mediumName: m?.name ?? d.mediumCode,
        dueDate: DATE(d.dueDate), status: d.status, files: d.files.map((f) => ({ id: f.id, name: f.name, version: f.version })), reviewNote: d.reviewNote, cureDeadline: d.cureDeadline ? DATE(d.cureDeadline) : null, draft: d.reviewDraft,
        report: rep ? { numerator: n(rep.numerator), denominator: n(rep.denominator), result: n(rep.result), status: rep.status } : null,
      });
    }
    (items as { indicator: { position: number }; periodKey: string; kind: string }[]).sort((a, b) => a.periodKey.localeCompare(b.periodKey) || a.indicator.position - b.indicator.position || (a.kind < b.kind ? 1 : -1));
    return { plan: { id: p.id, code: p.code, title: p.title }, counters, estado, items: items.slice(0, 300), truncated: items.length > 300, today: todayOf(now) };
  }

  async review(u: AuthUser, planId: string, raw: unknown, now = new Date()) {
    const b = parse(reviewBody, raw);
    const { p, i, a } = await this.indicator(u, planId, b.indicatorId);
    if (!a.review) throw new ForbiddenException('No tiene asignada la revisión de este indicador');
    const today = todayOf(now);
    const note = b.note?.trim() || undefined;
    const cure = b.cureDeadline?.trim() || undefined;
    if (cure && (!isDate(cure))) throw new BadRequestException('El plazo de subsanación no es una fecha válida (aaaa-mm-dd)');
    const draft = { decision: b.decision ?? null, note: note ?? null, cureDeadline: cure ?? null };

    if (b.kind === 'REPORTE') {
      if (!b.periodKey) throw new BadRequestException('Indique el mes');
      const r = await this.prisma.cdcReport.findFirst({ where: { indicatorId: i.id, periodKey: b.periodKey }, orderBy: { version: 'desc' } });
      if (!r || r.status === 'BORRADOR') throw new NotFoundException();
      if (b.action === 'REABRIR') {
        if (r.status !== 'VALIDADO') throw new ConflictException('Solo se reabre un reporte validado');
        this.reopenRules(note, cure, today);
        // Solo Planificación reabre un mes validado (la información se reporta a la DEP): vuelve al equipo como devuelto, con el motivo y, si corresponde, un plazo para subsanar.
        await this.prisma.cdcReport.update({ where: { id: r.id }, data: { status: 'DEVUELTO', reviewNote: note, cureDeadline: cure ? new Date(`${cure}T00:00:00Z`) : null, reviewDraft: Prisma.JsonNull, reviewerId: u.id, reviewedAt: now } });
        await this.event(p.id, u, 'REPORTE_REABIERTO', { indicatorId: i.id, periodKey: b.periodKey, note, data: { version: r.version, cureDeadline: cure ?? null } });
        await this.notifyReturn(u, p, i, `el reporte de ${b.periodKey} (reabierto)`, note!, cure ?? null, `/planificacion/cdc?plan=${p.id}&ind=${i.id}&vista=reporte`, 'reabrió');
        return { ok: true, reopened: true };
      }
      if (r.status !== 'ENVIADO') throw new ConflictException('Solo se revisan reportes enviados');
      if (r.authorId === u.id && !a.admin) throw new ForbiddenException('No puede revisar su propio reporte');
      return this.decide({
        action: b.action, draft, note, cure, today, apply: async (data) => { await this.prisma.cdcReport.update({ where: { id: r.id }, data: { ...data, status: data.status === 'OBSERVADO' ? 'DEVUELTO' : data.status ?? r.status } }); },
        done: async (type, extra) => { await this.event(p.id, u, `REPORTE_${type}`, { indicatorId: i.id, periodKey: b.periodKey, note, data: { version: r.version, ...extra } }); },
        returned: async () => this.notifyReturn(u, p, i, `el reporte de ${b.periodKey}`, note!, cure!, `/planificacion/cdc?plan=${p.id}&ind=${i.id}&vista=reporte`),
        reviewerId: u.id, now,
      });
    }

    if (!b.mediumCode || !b.dueDate || !isDate(b.dueDate)) throw new BadRequestException('Indique el medio y su plazo');
    const d = await this.prisma.cdcMediaDelivery.findUnique({ where: { indicatorId_mediumCode_dueDate: { indicatorId: i.id, mediumCode: b.mediumCode, dueDate: new Date(`${b.dueDate}T00:00:00Z`) } }, include: { files: { where: { current: true } } } });
    if (!d) throw new NotFoundException();
    if (b.action === 'REABRIR') {
      if (d.status !== 'VALIDADO') throw new ConflictException('Solo se reabre un medio validado');
      this.reopenRules(note, cure, today);
      await this.prisma.cdcMediaDelivery.update({ where: { id: d.id }, data: { status: 'OBSERVADO', reviewNote: note, cureDeadline: cure ? new Date(`${cure}T00:00:00Z`) : null, reviewDraft: Prisma.JsonNull, reviewerId: u.id, reviewedAt: now } });
      await this.event(p.id, u, 'MEDIO_REABIERTO', { indicatorId: i.id, periodKey: b.dueDate.slice(0, 7), mediumCode: b.mediumCode, note, data: { due: b.dueDate, cureDeadline: cure ?? null } });
      await this.notifyReturn(u, p, i, `el medio ${b.mediumCode} (reabierto)`, note!, cure ?? null, `/planificacion/cdc?plan=${p.id}&ind=${i.id}&vista=medios`, 'reabrió');
      return { ok: true, reopened: true };
    }
    if (d.status !== 'CARGADO') throw new ConflictException('Solo se revisan medios con archivos cargados y pendientes de revisión');
    if (!d.files.length) throw new ConflictException('El medio no tiene archivos');
    const files = d.files.map((f) => ({ fileId: f.id, name: f.name, version: f.version }));
    return this.decide({
      action: b.action, draft, note, cure, today, apply: async (data) => { await this.prisma.cdcMediaDelivery.update({ where: { id: d.id }, data }); },
      done: async (type, extra) => { await this.event(p.id, u, `MEDIO_${type}`, { indicatorId: i.id, periodKey: b.dueDate!.slice(0, 7), mediumCode: b.mediumCode, note, data: { due: b.dueDate, files, ...extra } }); },
      returned: async () => this.notifyReturn(u, p, i, `el medio ${b.mediumCode}`, note!, cure!, `/planificacion/cdc?plan=${p.id}&ind=${i.id}&vista=medios`),
      reviewerId: u.id, now,
    });
  }

  /** Reglas comunes de la revisión: guardar sin notificar, devolver con observación y plazo, finalizar solo si no quedan observaciones. */
  private async decide(o: {
    action: 'GUARDAR' | 'DEVOLVER' | 'FINALIZAR' | 'REABRIR'; draft: Prisma.InputJsonValue; note?: string; cure?: string; today: string; reviewerId: string; now: Date;
    apply: (d: { status?: string; reviewDraft?: Prisma.InputJsonValue | typeof Prisma.JsonNull; reviewNote?: string | null; cureDeadline?: Date | null; reviewerId?: string; reviewedAt?: Date }) => Promise<void>;
    done: (type: 'DEVUELTO' | 'VALIDADO' | 'REVISION_GUARDADA', extra: Record<string, Prisma.InputJsonValue | null>) => Promise<void>; returned: () => Promise<void>;
  }) {
    if (o.action === 'GUARDAR') {
      await o.apply({ reviewDraft: o.draft });
      return { ok: true, saved: true };
    }
    if (o.action === 'DEVOLVER') {
      if (!o.note || o.note.length < 5) throw new BadRequestException('Escriba la observación (mínimo 5 caracteres)');
      if (!o.cure) throw new BadRequestException('Indique el plazo de subsanación');
      if (o.cure < o.today) throw new BadRequestException('El plazo de subsanación no puede estar en el pasado');
      await o.apply({ status: 'OBSERVADO', reviewNote: o.note, cureDeadline: new Date(`${o.cure}T00:00:00Z`), reviewDraft: Prisma.JsonNull, reviewerId: o.reviewerId, reviewedAt: o.now });
      await o.done('DEVUELTO', { cureDeadline: o.cure });
      await o.returned();
      return { ok: true, returned: true };
    }
    // FINALIZAR
    const dec = (o.draft as { decision: string | null }).decision;
    if (dec !== 'VALIDADO' || o.note) throw new UnprocessableEntityException('No se puede finalizar como validada una entrega con observaciones pendientes. Devuélvala con observaciones o límpielas.');
    await o.apply({ status: 'VALIDADO', reviewNote: null, cureDeadline: null, reviewDraft: Prisma.JsonNull, reviewerId: o.reviewerId, reviewedAt: o.now });
    await o.done('VALIDADO', {});
    return { ok: true, validated: true };
  }

  private reopenRules(note: string | undefined, cure: string | undefined, today: string) {
    if (!note || note.length < 5) throw new BadRequestException('Escriba el motivo de la reapertura (mínimo 5 caracteres)');
    if (cure && cure < today) throw new BadRequestException('El plazo de subsanación no puede estar en el pasado');
  }
  private async notifyReturn(u: AuthUser, p: { id: string; code: string; title: string }, i: { code: string; name: string; shortName: string | null }, what: string, note: string, cure: string | null, to: string, verb = 'devolvió') {
    const ids = (await this.reportersOf(i.code)).filter((x) => x !== u.id);
    this.notify.toUsers(ids, 'monitoreo_observado', () => ({
      subject: `${p.code}: ${i.code} ${verb === 'devolvió' ? 'devuelto con observaciones' : 'reabierto por Planificación'}`, title: `Planificación ${verb} un antecedente del CDC`,
      intro: [`Planificación ${verb} ${what} del indicador ${i.code} de ${p.title}.`],
      items: [i.shortName ?? i.name, `${verb === 'devolvió' ? 'Observación' : 'Motivo'}: ${note}`, ...(cure ? [`Plazo de subsanación: ${cure.split('-').reverse().join('-')}`] : [])],
      steps: ['Ingresa a SLEP Digital y abre Planificación y Control de Gestión → CDC.', 'Abre el indicador, corrige o complementa lo observado y vuelve a enviarlo.'],
      button: { label: 'Corregir', to },
    }));
  }

  // ---------- 5. Historial ----------
  async history(u: AuthUser, planId: string, indId: string) {
    const { p, i, a } = await this.indicator(u, planId, indId);
    const [reports, mon, deliveries, events] = await Promise.all([
      this.prisma.cdcReport.findMany({ where: { indicatorId: i.id, status: { not: 'BORRADOR' } }, orderBy: [{ periodKey: 'desc' }, { version: 'desc' }] }),
      a.review ? this.prisma.cdcMonitoring.findMany({ where: { indicatorId: i.id }, orderBy: [{ periodKey: 'desc' }, { version: 'desc' }] }) : Promise.resolve([]),
      this.prisma.cdcMediaDelivery.findMany({ where: { indicatorId: i.id, status: { not: 'PENDIENTE' } }, include: { files: { orderBy: [{ slot: 'asc' }, { version: 'desc' }] } }, orderBy: { dueDate: 'desc' } }),
      this.prisma.cdcEvent.findMany({ where: { planId: p.id, indicatorId: i.id }, orderBy: { createdAt: 'desc' }, take: 300 }),
    ]);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(events.map((e) => e.actorId).filter((x): x is string => !!x))] } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const mediums = mediaOf(i.extra);
    return {
      plan: { id: p.id, code: p.code, title: p.title }, indicator: { id: i.id, code: i.code, name: i.name, unit: i.unit },
      reports: reports.map((r) => ({ id: r.id, periodKey: r.periodKey, version: r.version, status: r.status, result: n(r.result), numerator: n(r.numerator), denominator: n(r.denominator), comment: r.comment, submittedAt: r.submittedAt?.toISOString() ?? null, reviewNote: r.reviewNote, cureDeadline: r.cureDeadline ? DATE(r.cureDeadline) : null })),
      monitoring: mon.map((m) => ({ id: m.id, periodKey: m.periodKey, version: m.version, numerator: n(m.numerator), denominator: n(m.denominator), result: n(m.result), comment: m.comment, createdAt: m.createdAt.toISOString() })),
      media: deliveries.map((d) => ({
        id: d.id, mediumCode: d.mediumCode, mediumName: mediums.find((m) => m.code === d.mediumCode)?.name ?? d.mediumCode, dueDate: DATE(d.dueDate), status: d.status, reviewNote: d.reviewNote,
        files: d.files.map((f) => ({ id: f.id, slot: f.slot, name: f.name, version: f.version, current: f.current, createdAt: f.createdAt.toISOString() })),
      })),
      events: events.map((e) => ({ id: e.id, type: e.type, periodKey: e.periodKey, mediumCode: e.mediumCode, note: e.note, data: e.data, actor: e.actorId ? names.get(e.actorId) ?? null : null, createdAt: e.createdAt.toISOString() })),
    };
  }

  // ---------- Excel: matriz, plantilla y carga de reportes mensuales ----------
  async matrix(u: AuthUser, planId: string) {
    const { p, visible, periods, ab } = await this.load(u, planId);
    const ids = visible.map((i) => i.id);
    const [reports, mon] = await Promise.all([
      this.prisma.cdcReport.findMany({ where: { indicatorId: { in: ids }, status: { not: 'BORRADOR' } }, orderBy: { version: 'desc' } }),
      this.prisma.cdcMonitoring.findMany({ where: { indicatorId: { in: ids.filter((id) => ab(visible.find((v) => v.id === id)!.code).review) } }, orderBy: { version: 'desc' } }),
    ]);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Resumen', { views: [{ state: 'frozen', xSplit: 3, ySplit: 1 }] });
    ws.addRow(['Código', 'Equipo', 'Indicador', ...periods.flatMap((x) => [`${x.label} · estado`, `${x.label} · resultado`, `${x.label} · monitoreo`])]).font = { bold: true };
    for (const i of visible) {
      const lr = this.latestByPeriod(reports.filter((r) => r.indicatorId === i.id));
      const lm = this.latestByPeriod(mon.filter((r) => r.indicatorId === i.id));
      ws.addRow([i.code, i.group ?? '', i.name, ...periods.flatMap((x) => {
        const r = lr.get(x.key); const m = lm.get(x.key);
        return [r ? ({ ENVIADO: 'En revisión', DEVUELTO: 'Devuelto', VALIDADO: 'Validado' } as Record<string, string>)[r.status] ?? r.status : '', r?.result != null ? Number(r.result) : '', m?.result != null ? Number(m.result) : ''];
      })]);
    }
    ws.getColumn(3).width = 50;
    await this.audit.record({ actorId: u.id, action: 'planning.cdc.export', entity: 'MonitoringPlan', entityId: p.id });
    return { name: `cdc-matriz-${p.code}.xlsx`, buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
  }
  async reportTemplate(u: AuthUser, planId: string, now = new Date()) {
    const { p, visible, periods, ab } = await this.load(u, planId);
    const today = todayOf(now);
    const wb = new ExcelJS.Workbook();
    const help = wb.addWorksheet('Instrucciones');
    help.getColumn(1).width = 110;
    ['Carga de reportes mensuales del CDC', '', 'Complete numerador y denominador (y un comentario opcional) en la hoja «Reportes». No cambie las columnas Indicador y Mes.',
      'La carga deja los meses como borrador: usted los revisa en la plataforma y los envía a revisión. Los meses ya enviados o futuros no se modifican.'].forEach((t, k) => { help.getCell(k + 1, 1).value = t; });
    const ws = wb.addWorksheet('Reportes', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.addRow(['Indicador', 'Mes', 'Nombre del indicador', 'Numerador', 'Denominador', 'Comentario']).font = { bold: true };
    for (const i of visible.filter((x) => ab(x.code).report)) for (const x of periods.filter((y) => reportable(y.key, today))) ws.addRow([i.code, x.key, i.name, '', '', '']);
    [16, 10, 50, 14, 14, 50].forEach((w, k) => { ws.getColumn(k + 1).width = w; });
    return { name: `cdc-carga-reportes-${p.code}.xlsx`, buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
  }
  /**
   * Carga de reportes mensuales desde Excel. `estado` debe confirmarse al cargar: «BORRADOR» (el equipo los revisa y envía) o «VALIDADO» (meses ya validados por Planificación, p. ej. al migrar
   * reportes anteriores; solo con la revisión del indicador).
   */
  async importReports(u: AuthUser, planId: string, buffer: Buffer, dryRun: boolean, now = new Date(), estado: 'BORRADOR' | 'VALIDADO' = 'BORRADOR') {
    const { p, visible, ab, periods } = await this.load(u, planId);
    let sheets: Awaited<ReturnType<typeof readWorkbook>>;
    try { sheets = await readWorkbook(buffer); } catch { throw new BadRequestException('El archivo no es un Excel (.xlsx) válido'); }
    const sheet = sheets.find((s) => /^reportes$/i.test(s.name.trim())) ?? sheets[0];
    if (!sheet) throw new BadRequestException('El libro no tiene hojas');
    const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const head = (sheet.rows[0] ?? []).map(norm);
    const col = (names: string[]) => head.findIndex((h) => names.includes(h));
    const ci = { ind: col(['indicador', 'codigo']), mes: col(['mes', 'periodo']), num: col(['numerador']), den: col(['denominador']), com: col(['comentario', 'comentario breve']) };
    if (ci.ind < 0 || ci.mes < 0 || ci.num < 0 || ci.den < 0) throw new BadRequestException('Faltan columnas: Indicador, Mes, Numerador y Denominador');
    const findings: Finding[] = [];
    const add = (severity: Finding['severity'], code: string, message: string, ref?: string) => findings.push({ severity, code, message, ref });
    const today = todayOf(now);
    const lines = sheet.rows.slice(1).map((r, k) => ({ row: k + 2, r })).filter((x) => x.r?.some((c) => String(c ?? '').trim()));
    if (lines.length > MAX_ROWS_IMPORT) throw new BadRequestException(`El libro supera las ${MAX_ROWS_IMPORT} filas`);
    const rows: { indicator: string; period: string; action: string; numerator: number | null; denominator: number | null }[] = [];
    const seen = new Set<string>();
    const todo: { i: (typeof visible)[number]; period: string; numerator: string; denominator: string; comment: string }[] = [];
    for (const { row, r } of lines) {
      const ref = `Fila ${row}`;
      const code = String(r[ci.ind] ?? '').trim(); const period = String(r[ci.mes] ?? '').trim().slice(0, 7);
      const num = String(r[ci.num] ?? '').trim(); const den = String(r[ci.den] ?? '').trim(); const comment = ci.com >= 0 ? String(r[ci.com] ?? '').trim() : '';
      if (!num && !den && !comment) continue;
      const i = visible.find((x) => x.code === code);
      if (!i) { add('error', 'INDICADOR', `El indicador «${code}» no existe en este CDC o no tiene acceso.`, ref); continue; }
      if (estado === 'VALIDADO' ? !ab(i.code).review : !ab(i.code).report) { add('error', 'SIN_PERMISO', estado === 'VALIDADO' ? `Para cargar meses ya validados necesita la revisión de ${i.code}.` : `No tiene asignado el reporte de ${i.code}.`, ref); continue; }
      if (!periods.some((x) => x.key === period)) { add('error', 'MES', `El mes «${period}» no es válido (use aaaa-mm).`, ref); continue; }
      if (!reportable(period, today)) { add('warning', 'MES_FUTURO', `${i.code} ${period}: el mes todavía no se habilita (se reporta a mes vencido); se omite.`, ref); continue; }
      if (estado === 'BORRADOR' && lockOf(i.extra)) { add('warning', 'BLOQUEADO', `${i.code}: Planificación bloqueó temporalmente la edición; se omite.`, ref); continue; }
      const key = `${i.code}|${period}`;
      if (seen.has(key)) { add('error', 'REPETIDO', `${i.code} ${period} aparece más de una vez.`, ref); continue; }
      seen.add(key);
      if (!/^-?\d+([.,]\d+)?$/.test(num.replace(/\s/g, '')) && num) { add('error', 'NUMERADOR', `${i.code} ${period}: numerador «${num}» no es un número.`, ref); continue; }
      if (!/^-?\d+([.,]\d+)?$/.test(den.replace(/\s/g, '')) && den) { add('error', 'DENOMINADOR', `${i.code} ${period}: denominador «${den}» no es un número.`, ref); continue; }
      if (!num !== !den) { add('error', 'PAR', `${i.code} ${period}: indique numerador y denominador, o ninguno.`, ref); continue; }
      if (estado === 'VALIDADO' && !num) { add('error', 'SIN_DATOS', `${i.code} ${period}: un mes validado necesita numerador y denominador.`, ref); continue; }
      if (den && Number(den.replace(',', '.')) <= 0) { add('error', 'DENOMINADOR_CERO', `${i.code} ${period}: el denominador debe ser mayor que 0.`, ref); continue; }
      const latest = await this.prisma.cdcReport.findFirst({ where: { indicatorId: i.id, periodKey: period }, orderBy: { version: 'desc' } });
      if (latest && (latest.status === 'ENVIADO' || latest.status === 'VALIDADO')) { add('warning', 'YA_ENVIADO', `${i.code} ${period}: ya fue enviado y está en solo lectura; se omite.`, ref); continue; }
      todo.push({ i, period, numerator: num, denominator: den, comment });
      rows.push({ indicator: i.code, period, action: latest ? 'actualizar' : 'crear', numerator: toNum(num), denominator: toNum(den) });
    }
    const errors = findings.filter((f) => f.severity === 'error').length;
    const summary = { estado, rows: rows.length, crear: rows.filter((x) => x.action === 'crear').length, actualizar: rows.filter((x) => x.action === 'actualizar').length, errors, warnings: findings.filter((f) => f.severity === 'warning').length };
    const result = { dryRun, applied: false, summary, findings, rows };
    if (dryRun) return result;
    if (errors) throw new UnprocessableEntityException({ code: 'ETL_HAS_ERRORS', message: 'Corrija los errores antes de importar', ...result });
    for (const t of todo) {
      if (estado === 'BORRADOR') { await this.saveMonth(p, t.i, t.period, { numerator: t.numerator, denominator: t.denominator, comment: t.comment }, u, today, 'excel'); continue; }
      const numerator = toNum(t.numerator); const denominator = toNum(t.denominator);
      const last = await this.prisma.cdcReport.findFirst({ where: { indicatorId: t.i.id, periodKey: t.period }, orderBy: { version: 'desc' } });
      const data = { numerator, denominator, result: computeResult(t.i.kind, numerator, denominator), comment: t.comment || null, status: 'VALIDADO', source: 'excel', authorId: u.id, submittedAt: now, reviewerId: u.id, reviewedAt: now, reviewNote: null, cureDeadline: null };
      if (last?.status === 'BORRADOR') await this.prisma.cdcReport.update({ where: { id: last.id }, data });
      else await this.prisma.cdcReport.create({ data: { indicatorId: t.i.id, periodKey: t.period, version: (last?.version ?? 0) + 1, ...data } });
      await this.event(p.id, u, 'REPORTE_VALIDADO_POR_CARGA', { indicatorId: t.i.id, periodKey: t.period, data: { numerator, denominator } });
    }
    await this.event(p.id, u, 'CARGA_EXCEL', { data: { rows: rows.length, estado } });
    await this.audit.record({ actorId: u.id, action: 'planning.cdc.report.import', entity: 'MonitoringPlan', entityId: p.id, diff: summary as unknown as Prisma.InputJsonValue });
    return { ...result, applied: true };
  }

  // ---------- Parámetros, bloqueo de edición y resolución (administra Planificación) ----------
  private async planAdmin(u: AuthUser, planId: string) {
    const c = await this.load(u, planId);
    const mine = c.visible.filter((i) => c.ab(i.code).review);
    if (!mine.length) throw new ForbiddenException('Solo Planificación administra los parámetros del convenio');
    return { ...c, mine };
  }
  private async saveCdcMeta(planId: string, patch: (cdc: Record<string, unknown>) => Record<string, unknown>) {
    const p = await this.prisma.monitoringPlan.findUniqueOrThrow({ where: { id: planId }, select: { meta: true } });
    const meta = asRecord(p.meta);
    await this.prisma.monitoringPlan.update({ where: { id: planId }, data: { meta: { ...meta, cdc: patch(asRecord(meta.cdc)) } as Prisma.InputJsonValue } });
  }
  async settings(u: AuthUser, planId: string) {
    const { p } = await this.load(u, planId);
    return settingsOf(p);
  }
  async saveSettings(u: AuthUser, planId: string, raw: unknown) {
    const b = parse(z.object({ reportDeadlineDay: z.number().int().min(1).max(28), closingDate: z.string().refine(isDate, 'Fecha inválida (aaaa-mm-dd)'), reminderDay: z.number().int().min(1).max(28) }), raw);
    const { p } = await this.planAdmin(u, planId);
    const before = settingsOf(p);
    await this.saveCdcMeta(p.id, (cdc) => ({ ...cdc, settings: b }));
    await this.event(p.id, u, 'PARAMETROS', { data: { before, after: b } as unknown as Prisma.InputJsonValue });
    await this.audit.record({ actorId: u.id, action: 'planning.cdc.settings', entity: 'MonitoringPlan', entityId: p.id, diff: { before, after: b } as unknown as Prisma.InputJsonValue });
    return b;
  }
  /** Bloquea o habilita la edición de los antecedentes (reporte mensual y medios) de un indicador, un equipo o todo el convenio, mientras Planificación revisa. */
  async setLock(u: AuthUser, planId: string, raw: unknown) {
    const b = parse(z.object({
      locked: z.boolean(), scope: z.enum(['PLAN', 'EQUIPO', 'INDICADOR']), equipo: z.string().trim().max(200).optional(), indicatorId: z.string().uuid().optional(), note: z.string().trim().max(300).optional(),
    }), raw);
    const { p, mine } = await this.planAdmin(u, planId);
    const targets = mine.filter((i) => b.scope === 'PLAN' || (b.scope === 'EQUIPO' && i.group === b.equipo) || (b.scope === 'INDICADOR' && i.id === b.indicatorId));
    if (!targets.length) throw new NotFoundException('No hay indicadores para ese alcance');
    const now = new Date();
    let changed = 0;
    for (const i of targets) {
      if (!!lockOf(i.extra) === b.locked) continue;
      const extra = { ...asRecord(i.extra) };
      if (b.locked) extra.lock = { at: now.toISOString(), by: u.fullName, note: b.note ?? null }; else delete extra.lock;
      await this.prisma.monitoringIndicator.update({ where: { id: i.id }, data: { extra: extra as Prisma.InputJsonValue } });
      await this.event(p.id, u, b.locked ? 'EDICION_BLOQUEADA' : 'EDICION_HABILITADA', { indicatorId: i.id, note: b.note });
      if (!b.locked) {
        this.notify.toUsers((await this.reportersOf(i.code)).filter((x) => x !== u.id), 'cdc_edicion_habilitada', () => ({
          subject: `${p.code}: ${i.code} habilitado para corregir`, title: 'Planificación habilitó la edición de un indicador del CDC',
          intro: [`Planificación terminó su revisión de ${i.code} de ${p.title} y habilitó nuevamente la edición.`, ...(b.note ? [`Nota: ${b.note}`] : [])],
          items: [i.shortName ?? i.name], steps: ['Ingresa a SLEP Digital y abre Planificación y Control de Gestión → CDC.', 'Revisa las observaciones y corrige lo que corresponda.'],
          button: { label: 'Abrir el indicador', to: `/planificacion/cdc?plan=${p.id}&ind=${i.id}&vista=reporte` },
        }));
      }
      changed++;
    }
    if (changed) await this.audit.record({ actorId: u.id, action: b.locked ? 'planning.cdc.lock' : 'planning.cdc.unlock', entity: 'MonitoringPlan', entityId: p.id, diff: { scope: b.scope, equipo: b.equipo ?? null, indicators: changed } });
    return { changed };
  }

  async resolutions(u: AuthUser, planId: string) {
    const { p } = await this.load(u, planId);
    const list = asRecord(asRecord(p.meta).cdc).resolutions;
    return (Array.isArray(list) ? list : []).map((r) => { const { evidenceId: _e, ...rest } = asRecord(r); return rest; });
  }
  /** Adjunta la resolución del año (o una modificación) y deja el registro de lo que cambió. */
  async addResolution(u: AuthUser, planId: string, b: { kind?: string; number?: string; date?: string; note?: string }, file: Express.Multer.File | undefined) {
    const { p } = await this.planAdmin(u, planId);
    const f = parse(z.object({ kind: z.enum(['RESOLUCION', 'MODIFICACION']), number: z.string().trim().max(40).optional(), date: z.string().refine((d) => !d || isDate(d), 'Fecha inválida').optional(), note: z.string().trim().max(500).optional() }), b);
    if (!file?.buffer?.length) throw new BadRequestException('Adjunte el archivo de la resolución (PDF)');
    if (file.size > MAX_CDC_FILE) throw new BadRequestException(`El archivo supera ${MAX_CDC_FILE / 1024 / 1024} MB`);
    const type = sniffEvidence(file.buffer);
    if (!type) throw new BadRequestException('Formato no permitido. Use PDF, Word, Excel, PowerPoint, PNG o JPG');
    const name = safeName(file.originalname ?? 'resolucion');
    const key = `planificacion/${p.code}/resoluciones/${randomUUID()}-${name.replace(/ /g, '_')}`;
    await this.storage.put(key, file.buffer, type);
    const ev = await this.prisma.evidenceFile.create({ data: { key, filename: name, contentType: type, size: file.size, sha256: sha256(file.buffer), uploadedById: u.id } });
    const entry = { id: randomUUID(), evidenceId: ev.id, name, kind: f.kind, number: f.number ?? null, date: f.date || null, note: f.note ?? null, by: u.fullName, at: new Date().toISOString() };
    await this.saveCdcMeta(p.id, (cdc) => ({ ...cdc, resolutions: [...(Array.isArray(cdc.resolutions) ? cdc.resolutions : []), entry] }));
    await this.event(p.id, u, 'RESOLUCION_ADJUNTA', { note: f.note, data: { kind: f.kind, number: f.number ?? null, name } });
    await this.audit.record({ actorId: u.id, action: 'planning.cdc.resolution', entity: 'MonitoringPlan', entityId: p.id, diff: { kind: f.kind, number: f.number ?? null } });
    const { evidenceId: _e, ...rest } = entry;
    return rest;
  }
  /** Quita una resolución adjuntada por error. El archivo se conserva en el almacenamiento y el retiro queda en el historial y en la auditoría. */
  async removeResolution(u: AuthUser, planId: string, rid: string) {
    const { p } = await this.planAdmin(u, planId);
    const list = asRecord(asRecord(p.meta).cdc).resolutions;
    const found = (Array.isArray(list) ? list : []).map(asRecord).find((x) => x.id === rid);
    if (!found) throw new NotFoundException();
    await this.saveCdcMeta(p.id, (cdc) => ({ ...cdc, resolutions: (Array.isArray(cdc.resolutions) ? cdc.resolutions : []).filter((x) => asRecord(x).id !== rid) }));
    await this.event(p.id, u, 'RESOLUCION_RETIRADA', { data: { kind: found.kind ?? null, number: found.number ?? null, name: found.name ?? null } });
    await this.audit.record({ actorId: u.id, action: 'planning.cdc.resolution.remove', entity: 'MonitoringPlan', entityId: p.id, diff: { kind: found.kind ?? null, number: found.number ?? null } });
    return { ok: true };
  }  async resolutionFile(u: AuthUser, planId: string, rid: string) {
    const { p } = await this.load(u, planId);
    const list = asRecord(asRecord(p.meta).cdc).resolutions;
    const r = (Array.isArray(list) ? list : []).map(asRecord).find((x) => x.id === rid);
    if (!r || typeof r.evidenceId !== 'string') throw new NotFoundException();
    const ev = await this.prisma.evidenceFile.findUnique({ where: { id: r.evidenceId } });
    if (!ev) throw new NotFoundException();
    return { file: ev, name: String(r.name ?? 'resolucion'), data: await this.storage.get(ev.key) };
  }

  // ---------- Resultados y cumplimiento ----------
  /**
   * Resultado oficial: el último validado por Planificación (los meses reportados o devueltos no cuentan).
   * Acumulado anual: «ULTIMO» (por defecto) toma el último mes validado, porque el numerador de cada reporte ya acumula lo cumplido en el año; «SUMA» (extra.acumulado en el catálogo)
   * suma los meses validados. Cumplimiento = resultado / meta (tope 100 %); ponderado = cumplimiento × ponderación; el del equipo es la suma de sus indicadores.
   * Es una referencia para el monitoreo: la evaluación final de cumplimiento corresponde a Auditoría.
   */
  private async computeResults(visible: { id: string; code: string; name: string; shortName: string | null; group: string | null; position: number; kind: string; unit: string | null; goal: string | null; goalValue: Prisma.Decimal | null; weight: Prisma.Decimal | null; extra: unknown }[], periods: Period[], today: string) {
    const rows = await this.prisma.cdcReport.findMany({ where: { indicatorId: { in: visible.map((i) => i.id) }, status: 'VALIDADO' }, orderBy: { version: 'desc' } });
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const due = periods.filter((x) => reportable(x.key, today)).length;
    const indicators = visible.map((i) => {
      const byMonth = this.latestByPeriod(rows.filter((r) => r.indicatorId === i.id));
      const months = periods.filter((x) => byMonth.has(x.key)).map((x) => { const r = byMonth.get(x.key)!; return { key: x.key, label: x.label, numerator: n(r.numerator), denominator: n(r.denominator), result: n(r.result) }; });
      const mode = asRecord(i.extra).acumulado === 'SUMA' ? 'SUMA' : 'ULTIMO';
      const last = months[months.length - 1];
      const sum = (f: 'numerator' | 'denominator') => months.reduce((a, m) => a + (m[f] ?? 0), 0);
      const numerator = !last ? null : mode === 'SUMA' ? sum('numerator') : last.numerator;
      const denominator = !last ? null : mode === 'SUMA' ? sum('denominator') : last.denominator;
      const result = computeResult(i.kind, numerator, denominator);
      const goal = n(i.goalValue); const weight = n(i.weight);
      const compliance = result != null && goal != null && goal > 0 ? Math.min(100, r2((result / goal) * 100)) : null;
      const weighted = compliance != null && weight != null ? r2((compliance * weight) / 100) : null;
      return {
        id: i.id, code: i.code, name: i.name, shortName: i.shortName, group: i.group, position: i.position, unit: i.unit, goal: i.goal, goalValue: goal, weight, mode,
        monthsDue: due, monthsValidated: months.length, lastPeriod: last?.key ?? null, numerator, denominator, result, compliance, weighted, months,
      };
    });
    const teams = [...new Set(indicators.map((i) => i.group ?? 'Sin equipo'))].sort().map((team) => {
      const list = indicators.filter((i) => (i.group ?? 'Sin equipo') === team);
      const weightSum = r2(list.reduce((a, i) => a + (i.weight ?? 0), 0));
      const score = r2(list.reduce((a, i) => a + (i.weighted ?? 0), 0));
      const withResult = list.filter((i) => i.weighted != null).length;
      const complete = withResult === list.length;
      return { team, indicators: list.length, withResult, weightSum, score, complete, increment: complete ? (score >= 90 ? '8 %' : score >= 75 ? '4 %' : '0 %') : null };
    });
    return { indicators, teams };
  }
  async results(u: AuthUser, planId: string, now = new Date()) {
    const { p, visible, periods } = await this.load(u, planId);
    const today = todayOf(now);
    return {
      plan: { id: p.id, code: p.code, title: p.title }, asOf: today, official: false,
      note: 'Considera solo lo validado por Planificación. La evaluación final del cumplimiento corresponde a Auditoría.',
      ...(await this.computeResults(visible, periods, today)),
    };
  }
  /** Reporte consolidado para la DEP: numerador y denominador validados de cada indicador mes a mes, con el acumulado y el cumplimiento. */
  async depReport(u: AuthUser, planId: string, now = new Date()) {
    const { p, visible, periods, ab } = await this.load(u, planId);
    const mine = visible.filter((i) => ab(i.code).review);
    if (!mine.length) throw new ForbiddenException();
    const today = todayOf(now);
    const res = await this.computeResults(mine, periods, today);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Numerador y denominador', { views: [{ state: 'frozen', xSplit: 3, ySplit: 1 }] });
    const months = periods.filter((x) => reportable(x.key, today));
    ws.addRow(['Código', 'Equipo', 'Indicador', 'Meta', 'Ponderación', ...months.flatMap((x) => [`${x.label} · numerador`, `${x.label} · denominador`]), 'Numerador acumulado', 'Denominador acumulado', 'Resultado', 'Cumplimiento de la meta (%)', 'Cumplimiento ponderado']).font = { bold: true };
    for (const i of res.indicators) {
      ws.addRow([i.code, i.group ?? '', i.name, i.goal ?? '', i.weight ?? '', ...months.flatMap((x) => { const m = i.months.find((y) => y.key === x.key); return [m?.numerator ?? '', m?.denominator ?? '']; }),
        i.numerator ?? '', i.denominator ?? '', i.result ?? '', i.compliance ?? '', i.weighted ?? '']);
    }
    ws.getColumn(3).width = 50;
    const wt = wb.addWorksheet('Cumplimiento por equipo');
    wt.addRow(['Equipo', 'Indicadores', 'Con resultado validado', 'Suma de ponderaciones', 'Cumplimiento global (%)', 'Incremento referencial']).font = { bold: true };
    for (const t of res.teams) wt.addRow([t.team, t.indicators, t.withResult, t.weightSum, t.score, t.increment ?? 'Incompleto']);
    const wn = wb.addWorksheet('Notas');
    wn.getColumn(1).width = 120;
    ['Solo considera lo validado por Planificación al ' + today.split('-').reverse().join('-') + '.', 'Acumulado: «ULTIMO» toma el último mes validado; «SUMA» suma los meses validados (según el catálogo).',
      'Cumplimiento de la meta = resultado / meta (tope 100 %). Cumplimiento ponderado = cumplimiento × ponderación. El del equipo suma sus indicadores.', 'La evaluación final del cumplimiento corresponde a Auditoría.'].forEach((t, k) => { wn.getCell(k + 1, 1).value = t; });
    await this.event(p.id, u, 'REPORTE_DEP', {});
    await this.audit.record({ actorId: u.id, action: 'planning.cdc.dep-report', entity: 'MonitoringPlan', entityId: p.id });
    return { name: `cdc-reporte-dep-${p.code}.xlsx`, buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
  }

  // ---------- Recordatorio mensual ----------
  /** Un correo al mes a quienes reportan cada indicador (a mes vencido). Se repite sin duplicar: queda registrado por convenio y mes. */
  async remind(now = new Date(), opts: { dryRun?: boolean; force?: boolean; planId?: string; actor?: AuthUser | null } = {}) {
    const today = todayOf(now);
    const day = Number(today.slice(8, 10));
    const period = prevMonth(today);
    const out = { plans: 0, people: 0, sent: 0, skipped: [] as string[] };
    const plans = await this.prisma.monitoringPlan.findMany({ where: { instrument: 'CDC', status: 'VIGENTE', ...(opts.planId ? { id: opts.planId } : {}) }, include: { indicators: { orderBy: { position: 'asc' } } } });
    for (const p of plans) {
      const cfg = settingsOf(p);
      out.plans++;
      if (today > cfg.closingDate) { out.skipped.push(`${p.code}: terminó el plazo de entrega de antecedentes`); continue; }
      if (!opts.force && day < cfg.reminderDay) { out.skipped.push(`${p.code}: el recordatorio se envía desde el día ${cfg.reminderDay}`); continue; }
      const already = await this.prisma.cdcEvent.findFirst({ where: { planId: p.id, type: 'RECORDATORIO_MENSUAL', periodKey: today.slice(0, 7) }, select: { id: true } });
      if (already && !opts.force) { out.skipped.push(`${p.code}: ya se envió en ${today.slice(0, 7)}`); continue; }
      const grants = await this.prisma.instrumentGrant.findMany({ where: { instrument: 'CDC', role: 'reporta', user: { active: true } }, select: { userId: true, resources: true } });
      const ids = p.indicators.map((i) => i.id);
      const [reports, deliveries] = await Promise.all([
        this.prisma.cdcReport.findMany({ where: { indicatorId: { in: ids } }, orderBy: { version: 'desc' } }),
        this.prisma.cdcMediaDelivery.findMany({ where: { indicatorId: { in: ids } } }),
      ]);
      const periods = ((p.periods as unknown as Period[]) ?? []).filter((x) => reportable(x.key, today));
      const perUser = new Map<string, string[]>();
      for (const g of grants) {
        const lines: string[] = [];
        for (const i of p.indicators.filter((x) => g.resources.includes('*') || g.resources.includes(x.code))) {
          const latest = this.latestByPeriod(reports.filter((r) => r.indicatorId === i.id));
          const pend = periods.filter((x) => !['ENVIADO', 'VALIDADO', 'DEVUELTO'].includes(latest.get(x.key)?.status ?? ''));
          const back = [...latest.values()].filter((r) => r.status === 'DEVUELTO').length;
          const lack = this.mediaRows(i, deliveries.filter((d) => d.indicatorId === i.id), today).filter((m) => m.state === 'PENDIENTE' || m.state === 'VENCIDO').length;
          if (!pend.length && !back && !lack) continue;
          const parts = [pend.length ? `por reportar: ${pend.map((x) => x.label).slice(-3).join(', ')}${pend.length > 3 ? ` y ${pend.length - 3} más` : ''}` : '', back ? `${back} devuelto(s) por corregir` : '', lack ? `${lack} medio(s) por cargar` : ''].filter(Boolean);
          lines.push(`${i.code} · ${i.shortName ?? i.name}: ${parts.join('; ')}`);
        }
        if (lines.length) perUser.set(g.userId, [...(perUser.get(g.userId) ?? []), ...lines]);
      }
      out.people += perUser.size;
      if (opts.dryRun) continue;
      const label = ((p.periods as unknown as Period[]) ?? []).find((x) => x.key === period)?.label ?? period;
      const deadline = monthDeadline(period, cfg.reportDeadlineDay).split('-').reverse().join('-');
      for (const [userId, lines] of perUser) {
        this.notify.toUser(userId, 'cdc_recordatorio_mensual', () => ({
          subject: `${p.code}: recordatorio mensual de reportes`, title: 'Recordatorio mensual del CDC',
          intro: [`Corresponde ingresar en la plataforma el reporte de ${label} de ${p.title}. El plazo fijado por Planificación es el ${deadline}; pasada esa fecha el reporte figura como atrasado, pero se puede seguir ingresando.`, 'Los medios de verificación se pueden cargar antes de su plazo; su falta no impide enviar el reporte del mes.'],
          items: lines, steps: ['Ingresa a SLEP Digital y abre Planificación y Control de Gestión → CDC.', 'Completa el numerador y el denominador del mes y envíalo a revisión.', 'Carga o actualiza los medios de verificación que correspondan.'],
          button: { label: 'Abrir el CDC', to: `/planificacion/cdc?plan=${p.id}` },
        }));
        out.sent++;
      }
      await this.event(p.id, opts.actor ?? null, 'RECORDATORIO_MENSUAL', { periodKey: today.slice(0, 7), data: { reported: period, people: perUser.size } });
    }
    return out;
  }
  async remindNow(u: AuthUser, planId: string, now = new Date()) {
    const { p } = await this.planAdmin(u, planId);
    return this.remind(now, { planId: p.id, force: true, actor: u });
  }
  // ---------- Pendientes (campana y resumen diario) ----------
  async pendingFor(u: AuthUser, now = new Date()) {
    const out = { toReport: [] as { label: string; to: string }[], observed: [] as { label: string; to: string }[], toReview: [] as { label: string; to: string }[] };
    const ab = await this.abilityOf(u);
    const plans = await this.prisma.monitoringPlan.findMany({ where: { instrument: 'CDC', status: 'VIGENTE' }, include: { indicators: true } });
    if (!plans.length) return out;
    const today = todayOf(now);
    for (const p of plans) {
      const cfg = settingsOf(p);
      const mine = p.indicators.filter((i) => ab(i.code).view);
      if (!mine.length) continue;
      const ids = mine.map((i) => i.id);
      const [reports, deliveries] = await Promise.all([
        this.prisma.cdcReport.findMany({ where: { indicatorId: { in: ids } }, orderBy: { version: 'desc' } }),
        this.prisma.cdcMediaDelivery.findMany({ where: { indicatorId: { in: ids } } }),
      ]);
      const link = (i: { id: string }, vista: string) => `/planificacion/cdc?plan=${p.id}&ind=${i.id}&vista=${vista}`;
      for (const i of mine) {
        const a = ab(i.code);
        const latest = this.latestByPeriod(reports.filter((r) => r.indicatorId === i.id));
        if (a.report) {
          // A mes vencido: se reporta desde el día 1 del mes siguiente; pasada la fecha límite figura como atrasado.
          const due = ((p.periods as unknown as Period[]) ?? []).filter((x) => reportable(x.key, today));
          const pend = due.filter((x) => { const s = latest.get(x.key)?.status; return s !== 'ENVIADO' && s !== 'VALIDADO' && s !== 'DEVUELTO'; });
          const lateN = pend.filter((x) => today > monthDeadline(x.key, cfg.reportDeadlineDay)).length;
          if (pend.length) out.toReport.push({ label: `${p.code} · ${i.code} · ${pend.length === 1 ? pend[0].label : `${pend.length} meses sin enviar`}${lateN ? ` (${lateN === pend.length ? 'atrasado' : `${lateN} atrasados`})` : ''}`, to: link(i, 'reporte') });
          for (const x of due.filter((y) => latest.get(y.key)?.status === 'DEVUELTO')) out.observed.push({ label: `${p.code} · ${i.code} · ${x.label} (devuelto)`, to: link(i, 'reporte') });
          const rows = this.mediaRows(i, deliveries.filter((d) => d.indicatorId === i.id), today);
          const lack = rows.filter((m) => m.state === 'PENDIENTE' || m.state === 'VENCIDO');
          if (lack.length) out.toReport.push({ label: `${p.code} · ${i.code} · ${lack.length === 1 ? `${lack[0].mediumCode} por cargar` : `${lack.length} medios por cargar`}`, to: link(i, 'medios') });
          for (const m of rows.filter((x) => x.state === 'OBSERVADO')) out.observed.push({ label: `${p.code} · ${i.code} · ${m.mediumCode} observado`, to: link(i, 'medios') });
        }
        if (a.review) {
          const sent = [...latest.values()].filter((r) => r.status === 'ENVIADO' && (r.authorId !== u.id || a.admin));
          for (const r of sent) out.toReview.push({ label: `${p.code} · ${i.code} · ${r.periodKey}`, to: `/planificacion/cdc?plan=${p.id}&tab=revision&mes=${r.periodKey}` });
          const loaded = deliveries.filter((d) => d.indicatorId === i.id && d.status === 'CARGADO');
          if (loaded.length) out.toReview.push({ label: `${p.code} · ${i.code} · ${loaded.length} medio(s) por revisar`, to: `/planificacion/cdc?plan=${p.id}&tab=revision` });
        }
      }
    }
    return out;
  }
}

@Controller('api/v1/planning/cdc')
export class CdcController {
  constructor(private readonly svc: CdcService) {}
  private static xlsx(res: Response, f: { name: string; buffer: Buffer }) {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.send(f.buffer);
  }
  @Get('plans') plans(@CurrentUser() u: AuthUser) { return this.svc.plans(u); }
  @Get('plans/:id') cover(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.cover(u, id); }
  @Get('plans/:id/matrix') async matrix(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response) { CdcController.xlsx(res, await this.svc.matrix(u, id)); }
  @Get('plans/:id/report-template') async template(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response) { CdcController.xlsx(res, await this.svc.reportTemplate(u, id)); }
  @Post('plans/:id/report-import') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 6 * 1024 * 1024 } }))
  importReports(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() f: Express.Multer.File | undefined, @Query('dryRun') dryRun: string | undefined, @Query('estado') estado: string | undefined, @CurrentUser() u: AuthUser) {
    if (!f?.buffer?.length) throw new BadRequestException('Adjunte el libro de Excel (.xlsx)');
    if (estado && estado !== 'BORRADOR' && estado !== 'VALIDADO') throw new BadRequestException('El estado de carga debe ser BORRADOR o VALIDADO');
    return this.svc.importReports(u, id, f.buffer, dryRun !== 'false', new Date(), estado === 'VALIDADO' ? 'VALIDADO' : 'BORRADOR');
  }
  @Get('plans/:id/results') results(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.results(u, id); }
  @Get('plans/:id/dep-report') async dep(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response) { CdcController.xlsx(res, await this.svc.depReport(u, id)); }
  @Get('plans/:id/settings') settings(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.settings(u, id); }
  @Put('plans/:id/settings') @HttpCode(200) saveSettings(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentUser() u: AuthUser) { return this.svc.saveSettings(u, id, b); }
  @Post('plans/:id/lock') @HttpCode(200) lock(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentUser() u: AuthUser) { return this.svc.setLock(u, id, b); }
  @Post('plans/:id/reminders') @HttpCode(200) remind(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.remindNow(u, id); }
  @Get('plans/:id/resolutions') resolutions(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.resolutions(u, id); }
  @Post('plans/:id/resolutions') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_CDC_FILE } }))
  addResolution(@Param('id', ParseUUIDPipe) id: string, @Body() b: { kind?: string; number?: string; date?: string; note?: string }, @UploadedFile() f: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) { return this.svc.addResolution(u, id, b, f); }
  @Get('plans/:id/resolutions/:rid')
  async resolutionFile(@Param('id', ParseUUIDPipe) id: string, @Param('rid', ParseUUIDPipe) rid: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const { file, name, data } = await this.svc.resolutionFile(u, id, rid);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/"/g, '')}"`);
    res.send(data);
  }
  @Delete('plans/:id/resolutions/:rid') removeResolution(@Param('id', ParseUUIDPipe) id: string, @Param('rid', ParseUUIDPipe) rid: string, @CurrentUser() u: AuthUser) { return this.svc.removeResolution(u, id, rid); }
  @Get('plans/:id/review') reviewList(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Query('estado') estado?: string, @Query('mes') mes?: string, @Query('equipo') equipo?: string) { return this.svc.reviewList(u, id, { estado, mes, equipo }); }
  @Post('plans/:id/review') @HttpCode(200) review(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentUser() u: AuthUser) { return this.svc.review(u, id, b); }
  @Get('plans/:id/indicators/:ind') ficha(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @CurrentUser() u: AuthUser) { return this.svc.ficha(u, id, ind); }
  @Get('plans/:id/indicators/:ind/report') report(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @CurrentUser() u: AuthUser) { return this.svc.report(u, id, ind); }
  @Put('plans/:id/indicators/:ind/report') @HttpCode(200) saveReport(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @Body() b: unknown, @CurrentUser() u: AuthUser) { return this.svc.saveReport(u, id, ind, b); }
  @Post('plans/:id/indicators/:ind/report/send') @HttpCode(200) send(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @Body() b: unknown, @CurrentUser() u: AuthUser) { return this.svc.sendReport(u, id, ind, b); }
  @Get('plans/:id/indicators/:ind/media') media(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @CurrentUser() u: AuthUser) { return this.svc.media(u, id, ind); }
  @Post('plans/:id/indicators/:ind/media/files') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_CDC_FILE } }))
  upload(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @Body() b: { mediumCode?: string; due?: string; replaceSlot?: string }, @UploadedFile() f: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.uploadFile(u, id, ind, b, f);
  }
  @Get('files/:fileId')
  async file(@Param('fileId', ParseUUIDPipe) fileId: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const { file, name, data } = await this.svc.fileData(u, fileId);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/"/g, '')}"`);
    res.send(data);
  }
  @Get('plans/:id/indicators/:ind/monitoring') monitoring(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @CurrentUser() u: AuthUser) { return this.svc.monitoring(u, id, ind); }
  @Put('plans/:id/indicators/:ind/monitoring') @HttpCode(200) saveMonitoring(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @Body() b: unknown, @CurrentUser() u: AuthUser) { return this.svc.saveMonitoring(u, id, ind, b); }
  @Get('plans/:id/indicators/:ind/history') history(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @CurrentUser() u: AuthUser) { return this.svc.history(u, id, ind); }
}

@Module({ controllers: [CdcController], providers: [CdcService], exports: [CdcService] })
export class CdcModule {}
