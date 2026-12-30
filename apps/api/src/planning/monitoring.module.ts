import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query, Res,
  UnprocessableEntityException, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../auth/auth';
import { MAX_EVIDENCE, safeName, sniffEvidence } from '../common/evidence';
import { parse } from '../common/zod';
import { NotifyService } from '../notifications/notify.service';
import { PrismaService } from '../prisma/prisma.service';
import { DOCUMENT_STORAGE, DocumentStorage, sha256 } from '../storage/storage';
import { readWorkbook } from '../assets/etl/xlsx-reader';
import { PlannedMedium, PlannedPlan, computeResult, planCatalog } from './etl/catalogo-etl';
import { buildCatalogWorkbook, planCatalogXlsx, templatePlan } from './etl/catalogo-xlsx';
import { INSTRUMENT_LABEL, Instrument, PlanningAccess } from './planning-access';

export const MONITORED = ['FH', 'PAL', 'PEL', 'CDC', 'ADP_II'] as const;
export const REPORT_STATUS_LABEL: Record<string, string> = { REPORTADO: 'En revisión', VALIDADO: 'Validado', OBSERVADO: 'Observado', HISTORICO: 'Antecedente histórico' };
type Period = { key: string; label: string; due?: string };
const n = (v: Prisma.Decimal | null | undefined) => (v == null ? null : Number(v));
const DATE = (d: Date) => d.toISOString().slice(0, 10);
const numField = z.union([z.literal(''), z.string().trim().regex(/^-?\d+([.,]\d+)?$/, 'Número inválido')]).optional();
const reportBody = z.object({
  periodKey: z.string().trim().min(1).max(20), numerator: numField, denominator: numField,
  resultText: z.string().trim().max(200).optional(), comment: z.string().trim().min(5, 'Escriba el avance o la observación (mínimo 5 caracteres)').max(4000),
});
const reviewBody = z.object({ decision: z.enum(['VALIDADO', 'OBSERVADO']), note: z.string().trim().max(2000).optional() });
const toNum = (s?: string) => (s == null || s === '' ? null : Number(s.replace(',', '.')));

@Injectable()
export class MonitoringService {
  constructor(
    private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly access: PlanningAccess, private readonly notify: NotifyService,
    @Inject(DOCUMENT_STORAGE) private readonly storage: DocumentStorage,
  ) {}

  /** Qué puede hacer la persona sobre un indicador del instrumento. */
  private async abilities(u: AuthUser, instrument: string, code: string) {
    const { roles } = await this.access.rolesOn(u, instrument as Instrument, code);
    const admin = roles.has('administrador');
    return { view: roles.size > 0, report: admin || roles.has('reporta'), review: admin || roles.has('revisa') };
  }

  // ---------- Carga de catálogos ----------
  async importCatalog(buffer: Buffer, actor: AuthUser, dryRun: boolean) {
    await this.access.requireAdmin(actor);
    let plan: ReturnType<typeof planCatalog>;
    if (buffer.subarray(0, 2).toString('latin1') === 'PK') {
      // Libro de Excel (.xlsx): un instrumento por libro. Misma vista previa y mismo aplicado que el JSON del aplicativo anterior.
      let sheets: Awaited<ReturnType<typeof readWorkbook>>;
      try { sheets = await readWorkbook(buffer); } catch { throw new BadRequestException('El archivo no es un Excel (.xlsx) válido'); }
      plan = planCatalogXlsx(sheets);
    } else {
      let json: unknown;
      try { json = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, '')); } catch { throw new BadRequestException('El archivo no es un Excel (.xlsx) ni un JSON válido'); }
      plan = planCatalog(json);
    }
    const findings = [...plan.findings];
    const existing = new Map((await this.prisma.monitoringPlan.findMany({ include: { indicators: { select: { code: true } } } })).map((p) => [p.code, p]));
    const rows = plan.plans.map((p) => {
      const ex = existing.get(p.code);
      const newCodes = p.indicators.filter((i) => !ex?.indicators.some((x) => x.code === i.code)).length;
      return { code: p.code, instrument: p.instrument, title: p.title, indicators: p.indicators.length, history: p.indicators.reduce((k, i) => k + i.history.length, 0), action: !ex ? 'crear' : newCodes ? 'agregar' : 'actualizar', newIndicators: newCodes };
    });
    for (const r of rows) if (r.action !== 'crear') findings.push({ severity: 'info', code: 'PLAN_EXISTENTE', message: `${r.code} ya existe: se actualizan las fichas (fórmula, meta, notas) y se agregan ${r.newIndicators} indicador(es) nuevos. Los reportes registrados no se tocan.`, ref: r.code });
    const summary = { ...plan.summary, crear: rows.filter((r) => r.action === 'crear').length, existentes: rows.filter((r) => r.action !== 'crear').length };
    const result = { dryRun, applied: false, summary, findings, rows };
    if (dryRun) return result;
    if (summary.errors) throw new UnprocessableEntityException({ code: 'ETL_HAS_ERRORS', message: 'Corrija los errores antes de importar', ...result });
    await this.prisma.$transaction(async (tx) => { for (const p of plan.plans) await this.applyPlan(tx, p); }, { timeout: 180_000, maxWait: 10_000 });
    await this.audit.record({ actorId: actor.id, action: 'planning.catalog.import', entity: 'MonitoringPlan', diff: summary as unknown as Prisma.InputJsonValue });
    return { ...result, applied: true };
  }

  private async applyPlan(tx: Prisma.TransactionClient, p: PlannedPlan) {
    // Al volver a cargar el libro se conservan los parámetros, las resoluciones adjuntas (meta.cdc) y los bloqueos de edición del CDC.
    const before = await tx.monitoringPlan.findUnique({ where: { code: p.code }, select: { meta: true } });
    const keptCdc = before?.meta && typeof before.meta === 'object' && !Array.isArray(before.meta) ? (before.meta as Record<string, unknown>).cdc : undefined;
    const data = {
      instrument: p.instrument, title: p.title, periodFrom: new Date(`${p.periodFrom}T00:00:00Z`), periodTo: new Date(`${p.periodTo}T00:00:00Z`), cadence: p.cadence,
      periods: p.periods as unknown as Prisma.InputJsonValue, owner: p.owner, meta: (keptCdc ? { ...p.meta, cdc: keptCdc } : p.meta) as Prisma.InputJsonValue,
    };
    const plan = await tx.monitoringPlan.upsert({ where: { code: p.code }, create: { code: p.code, status: p.status, ...data }, update: data });
    for (const i of p.indicators) {
      const fields = {
        position: i.position, group: i.group, objective: i.objective, name: i.name, shortName: i.shortName, formula: i.formula, unit: i.unit, kind: i.kind, goal: i.goal,
        goalValue: i.goalValue, weight: i.weight, responsibleUnit: i.responsibleUnit, numeratorLabel: i.numeratorLabel, denominatorLabel: i.denominatorLabel,
        verification: i.verification, notes: i.notes, extra: (i.extra ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      };
      const before0 = await tx.monitoringIndicator.findUnique({ where: { planId_code: { planId: plan.id, code: i.code } }, select: { extra: true } });
      const prevLock = before0?.extra && typeof before0.extra === 'object' && !Array.isArray(before0.extra) ? (before0.extra as Record<string, unknown>).lock : undefined;
      // Los medios de verificación viven en la ficha (extra.medios); al cargarlos se conservan las demás claves de la ficha.
      if (i.medios) {
        const prev = await tx.monitoringIndicator.findUnique({ where: { planId_code: { planId: plan.id, code: i.code } }, select: { extra: true } });
        const base = prev?.extra && typeof prev.extra === 'object' && !Array.isArray(prev.extra) ? (prev.extra as Record<string, unknown>) : {};
        fields.extra = { ...base, ...(i.extra ?? {}), medios: i.medios } as unknown as Prisma.InputJsonValue;
      }
      if (prevLock) fields.extra = { ...(fields.extra && typeof fields.extra === 'object' && !Array.isArray(fields.extra) ? (fields.extra as Record<string, unknown>) : {}), lock: prevLock } as unknown as Prisma.InputJsonValue;
      const ind = await tx.monitoringIndicator.upsert({ where: { planId_code: { planId: plan.id, code: i.code } }, create: { planId: plan.id, code: i.code, ...fields }, update: fields });
      // Antecedentes históricos: se cargan una vez; si ya existen para ese corte no se duplican.
      for (const h of i.history) {
        const exists = await tx.monitoringReport.findFirst({ where: { indicatorId: ind.id, periodKey: h.periodKey, source: 'historico' }, select: { id: true } });
        if (!exists) await tx.monitoringReport.create({ data: { indicatorId: ind.id, periodKey: h.periodKey, status: 'HISTORICO', statusText: h.statusText, resultText: h.resultText, comment: h.comment, source: 'historico', sourceRef: h.sourceRef } });
      }
    }
  }

  // ---------- Consulta ----------
  async plans(u: AuthUser, instrument?: string) {
    const visible = await this.access.visibleInstruments(u);
    const allowed = (instrument ? [instrument] : [...MONITORED]).filter((i) => visible.includes(i));
    if (instrument && !allowed.length) throw new ForbiddenException();
    const rows = await this.prisma.monitoringPlan.findMany({ where: { instrument: { in: allowed } }, orderBy: [{ instrument: 'asc' }, { periodFrom: 'desc' }], include: { _count: { select: { indicators: true } } } });
    return rows.map((p) => ({ id: p.id, code: p.code, instrument: p.instrument, instrumentLabel: INSTRUMENT_LABEL[p.instrument as Instrument] ?? p.instrument, title: p.title, owner: p.owner, status: p.status, periodFrom: DATE(p.periodFrom), periodTo: DATE(p.periodTo), cadence: p.cadence, indicators: p._count.indicators }));
  }

  private async loadPlan(u: AuthUser, id: string) {
    const p = await this.prisma.monitoringPlan.findUnique({ where: { id }, include: { indicators: { orderBy: { position: 'asc' } } } });
    if (!p) throw new NotFoundException();
    const abilities = new Map<string, Awaited<ReturnType<MonitoringService['abilities']>>>();
    for (const i of p.indicators) abilities.set(i.id, await this.abilities(u, p.instrument, i.code));
    const visible = p.indicators.filter((i) => abilities.get(i.id)!.view);
    if (!visible.length) throw new NotFoundException();
    return { p, visible, abilities };
  }

  /** Corte por defecto: el del mes actual (o el último vencido); en PEL, el año en curso. */
  private defaultPeriod(periods: Period[]) {
    const today = DATE(new Date());
    const month = today.slice(0, 7);
    const year = today.slice(0, 4);
    return periods.find((x) => x.key === month || x.key === year)?.key
      ?? [...periods].reverse().find((x) => x.due && x.due <= today)?.key ?? periods[0]?.key;
  }

  async plan(u: AuthUser, id: string, periodKey?: string) {
    const { p, visible, abilities } = await this.loadPlan(u, id);
    const periods = (p.periods as unknown as Period[]) ?? [];
    const period = periodKey && periods.some((x) => x.key === periodKey) ? periodKey : this.defaultPeriod(periods);
    const reports = await this.prisma.monitoringReport.findMany({ where: { indicatorId: { in: visible.map((i) => i.id) }, periodKey: period }, orderBy: { createdAt: 'desc' } });
    const latest = new Map<string, (typeof reports)[number]>();
    for (const r of reports) if (!latest.has(r.indicatorId)) latest.set(r.indicatorId, r);
    const names = await this.names([...latest.values()].flatMap((r) => [r.authorId, r.reviewerId]));
    const items = visible.map((i) => {
      const r = latest.get(i.id);
      const ab = abilities.get(i.id)!;
      return {
        id: i.id, code: i.code, position: i.position, group: i.group, name: i.name, shortName: i.shortName, objective: i.objective, responsibleUnit: i.responsibleUnit,
        unit: i.unit, kind: i.kind, goal: i.goal, weight: n(i.weight), numeratorLabel: i.numeratorLabel, denominatorLabel: i.denominatorLabel,
        report: r ? this.reportView(r, names) : null, canReport: ab.report && p.status !== 'CERRADO', canReview: ab.review && !!r && r.status === 'REPORTADO',
      };
    });
    const c = (s: string) => items.filter((i) => i.report?.status === s).length;
    return {
      id: p.id, code: p.code, instrument: p.instrument, title: p.title, owner: p.owner, status: p.status, cadence: p.cadence, meta: p.meta,
      periodFrom: DATE(p.periodFrom), periodTo: DATE(p.periodTo), periods, period,
      summary: { indicators: items.length, reported: items.filter((i) => i.report && i.report.status !== 'HISTORICO').length, validated: c('VALIDADO'), observed: c('OBSERVADO'), inReview: c('REPORTADO'), historic: c('HISTORICO') },
      items,
    };
  }

  private async names(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    return new Map((await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
  }
  private reportView(r: Prisma.MonitoringReportGetPayload<object>, names: Map<string, string>) {
    return {
      id: r.id, periodKey: r.periodKey, numerator: n(r.numerator), denominator: n(r.denominator), result: n(r.result), resultText: r.resultText, status: r.status,
      statusLabel: r.statusText ?? REPORT_STATUS_LABEL[r.status] ?? r.status, comment: r.comment, source: r.source, sourceRef: r.sourceRef, evidenceId: r.evidenceId,
      author: r.authorId ? names.get(r.authorId) ?? null : null, reviewer: r.reviewerId ? names.get(r.reviewerId) ?? null : null, reviewNote: r.reviewNote, reviewedAt: r.reviewedAt, createdAt: r.createdAt,
    };
  }

  async indicator(u: AuthUser, planId: string, indicatorId: string) {
    const { p, visible, abilities } = await this.loadPlan(u, planId);
    const i = visible.find((x) => x.id === indicatorId);
    if (!i) throw new NotFoundException();
    const reports = await this.prisma.monitoringReport.findMany({ where: { indicatorId }, orderBy: { createdAt: 'desc' }, include: { evidence: { select: { id: true, filename: true } } } });
    const names = await this.names(reports.flatMap((r) => [r.authorId, r.reviewerId]));
    const ab = abilities.get(i.id)!;
    return {
      plan: { id: p.id, code: p.code, title: p.title, periods: p.periods },
      indicator: {
        id: i.id, code: i.code, name: i.name, shortName: i.shortName, group: i.group, objective: i.objective, formula: i.formula, unit: i.unit, kind: i.kind, goal: i.goal,
        weight: n(i.weight), responsibleUnit: i.responsibleUnit, numeratorLabel: i.numeratorLabel, denominatorLabel: i.denominatorLabel, verification: i.verification, notes: i.notes, extra: i.extra,
      },
      canReport: ab.report && p.status !== 'CERRADO', canReview: ab.review,
      history: reports.map((r) => ({ ...this.reportView(r, names), evidence: r.evidence })),
    };
  }

  // ---------- Reportar y revisar ----------
  async report(u: AuthUser, planId: string, indicatorId: string, raw: unknown, file: Express.Multer.File | undefined) {
    const b = parse(reportBody, raw);
    const { p, visible, abilities } = await this.loadPlan(u, planId);
    const i = visible.find((x) => x.id === indicatorId);
    if (!i) throw new NotFoundException();
    if (!abilities.get(i.id)!.report) throw new ForbiddenException('No tiene asignado el reporte de este indicador');
    if (p.status === 'CERRADO') throw new ConflictException('El instrumento está cerrado');
    const periods = (p.periods as unknown as Period[]) ?? [];
    if (!periods.some((x) => x.key === b.periodKey)) throw new BadRequestException('Corte de monitoreo inválido');
    const numerator = toNum(b.numerator);
    const denominator = toNum(b.denominator);
    if ((numerator == null) !== (denominator == null)) throw new BadRequestException('Indique numerador y denominador, o ninguno (en ese caso, el resultado en texto)');
    if (denominator === 0) throw new BadRequestException('El denominador no puede ser 0');
    if (numerator == null && !b.resultText) throw new BadRequestException('Indique numerador y denominador, o el resultado en texto');
    let evidenceId: string | null = null;
    if (file?.buffer?.length) {
      if (file.size > MAX_EVIDENCE) throw new BadRequestException('El archivo supera 10 MB');
      const type = sniffEvidence(file.buffer);
      if (!type) throw new BadRequestException('Formato no permitido. Use PDF, Word, Excel, PowerPoint, PNG o JPG');
      const name = safeName(file.originalname ?? 'respaldo');
      const key = `planificacion/${p.code}/${i.code}/${randomUUID()}-${name.replace(/ /g, '_')}`;
      await this.storage.put(key, file.buffer, type);
      evidenceId = (await this.prisma.evidenceFile.create({ data: { key, filename: name, contentType: type, size: file.size, sha256: sha256(file.buffer), uploadedById: u.id } })).id;
    }
    const prev = await this.prisma.monitoringReport.findFirst({ where: { indicatorId, periodKey: b.periodKey, source: 'plataforma' }, orderBy: { createdAt: 'desc' } });
    if (!evidenceId && prev?.evidenceId) evidenceId = prev.evidenceId; // el respaldo anterior se conserva si no se adjunta otro
    const r = await this.prisma.monitoringReport.create({
      data: {
        indicatorId, periodKey: b.periodKey, numerator, denominator, result: computeResult(i.kind, numerator, denominator), resultText: b.resultText || null,
        status: 'REPORTADO', comment: b.comment, evidenceId, authorId: u.id, previousId: prev?.id ?? null,
      },
    });
    await this.audit.record({ actorId: u.id, action: 'planning.monitoring.report', entity: 'MonitoringReport', entityId: r.id, diff: { plan: p.code, indicator: i.code, period: b.periodKey } });
    // Aviso a quienes revisan el instrumento (perfil «revisa», administración del instrumento o de Planificación).
    const reviewers = await this.prisma.instrumentGrant.findMany({
      where: { OR: [
        { instrument: p.instrument, role: { in: ['revisa', 'administrador'] }, OR: [{ resources: { has: '*' } }, { resources: { has: i.code } }] },
        { instrument: 'PLANIFICACION', role: 'administrador' }, // la administración general de Planificación también valida
      ] }, select: { userId: true },
    });
    // También quienes tienen el perfil de plataforma «Planificación y Control de Gestión».
    const planningAdmins = await this.prisma.userRole.findMany({ where: { role: 'PLANIFICACION_CONTROL', user: { active: true } }, select: { userId: true } });
    const label = periods.find((x) => x.key === b.periodKey)?.label ?? b.periodKey;
    this.notify.toUsers([...new Set([...reviewers, ...planningAdmins].map((x) => x.userId))].filter((x) => x !== u.id), 'monitoreo_por_revisar', () => ({
      subject: `${p.code}: ${i.code} reportado para ${label}`,
      title: 'Reporte de indicador por revisar',
      intro: [`${u.fullName} reportó el indicador ${i.code} de ${p.title} para el corte «${label}».`],
      items: [i.shortName ?? i.name, r.result != null ? `Resultado: ${Number(r.result)}${i.unit === '%' ? ' %' : ''}` : `Resultado: ${r.resultText ?? '—'}`, `Avance: ${b.comment}`],
      steps: ['Ingresa a SLEP Digital y abre Planificación y Control de Gestión.', `Abre ${INSTRUMENT_LABEL[p.instrument as Instrument] ?? p.instrument}, elige el corte y el indicador.`, 'Revisa el respaldo y presiona «Validar» u «Observar» (con la observación para quien reporta).'],
      button: { label: 'Revisar el reporte', to: `/planificacion/${p.instrument.toLowerCase()}?plan=${p.id}&corte=${encodeURIComponent(b.periodKey)}` },
    }));
    return { id: r.id };
  }

  async review(u: AuthUser, reportId: string, raw: unknown) {
    const b = parse(reviewBody, raw);
    const r = await this.prisma.monitoringReport.findUnique({ where: { id: reportId }, include: { indicator: { include: { plan: true } } } });
    if (!r) throw new NotFoundException();
    const ab = await this.abilities(u, r.indicator.plan.instrument, r.indicator.code);
    if (!ab.view) throw new NotFoundException();
    if (!ab.review) throw new ForbiddenException('No tiene asignada la revisión de este indicador');
    if (r.status !== 'REPORTADO') throw new ConflictException('Solo se revisan reportes en revisión');
    if (r.authorId === u.id) throw new ForbiddenException('No puede revisar su propio reporte');
    if (b.decision === 'OBSERVADO' && (b.note ?? '').length < 5) throw new BadRequestException('Describa la observación (mínimo 5 caracteres)');
    const latest = await this.prisma.monitoringReport.findFirst({ where: { indicatorId: r.indicatorId, periodKey: r.periodKey, source: 'plataforma' }, orderBy: { createdAt: 'desc' }, select: { id: true } });
    if (latest?.id !== r.id) throw new ConflictException('El reporte cambió: actualice antes de revisar');
    await this.prisma.monitoringReport.update({ where: { id: r.id }, data: { status: b.decision, reviewerId: u.id, reviewedAt: new Date(), reviewNote: b.note || null } });
    await this.audit.record({ actorId: u.id, action: `planning.monitoring.${b.decision === 'VALIDADO' ? 'validate' : 'observe'}`, entity: 'MonitoringReport', entityId: r.id });
    if (r.authorId && b.decision === 'OBSERVADO') {
      const p = r.indicator.plan;
      this.notify.toUser(r.authorId, 'monitoreo_observado', () => ({
        subject: `${p.code}: el reporte de ${r.indicator.code} fue observado`,
        title: 'Reporte de indicador observado',
        intro: [`${u.fullName} observó tu reporte del indicador ${r.indicator.code} (${p.title}).`],
        alert: `Observación: ${b.note}`,
        steps: ['Ingresa a SLEP Digital y abre el instrumento en Planificación y Control de Gestión.', 'Abre el indicador, corrige los datos o el respaldo y vuelve a registrar el reporte.'],
        button: { label: 'Corregir el reporte', to: `/planificacion/${p.instrument.toLowerCase()}?plan=${p.id}&corte=${encodeURIComponent(r.periodKey)}` },
      }));
    }
    return { id: r.id, status: b.decision };
  }

  async evidence(u: AuthUser, reportId: string) {
    const r = await this.prisma.monitoringReport.findUnique({ where: { id: reportId }, include: { indicator: { include: { plan: true } }, evidence: true } });
    if (!r?.evidence) throw new NotFoundException();
    if (!(await this.abilities(u, r.indicator.plan.instrument, r.indicator.code)).view) throw new NotFoundException();
    return { file: r.evidence, data: await this.storage.get(r.evidence.key) };
  }

  /**
   * Pendientes de monitoreo de una persona, para la campana y el correo diario:
   * - por reportar: indicadores asignados («reporta») sin reporte en el corte que corresponde ahora
   *   (mensual: el mes en curso desde el día 20; monitoreos e hitos: desde 15 días antes de la fecha hasta 30 días después; anual: desde noviembre);
   * - observados: reportes propios observados que aún no se corrigen;
   * - por revisar: reportes en revisión de los indicadores que revisa (o de todo, si administra Planificación).
   */
  async pendingFor(u: AuthUser, now = new Date()) {
    const grants = await this.prisma.instrumentGrant.findMany({ where: { userId: u.id, instrument: { in: [...MONITORED, 'PLANIFICACION'] } } });
    const admin = u.roles.includes('PLANIFICACION_CONTROL') || grants.some((g) => g.instrument === 'PLANIFICACION' && g.role === 'administrador');
    const covers = (instrument: string, code: string, roles: string[]) => grants.some((g) => g.instrument === instrument && roles.includes(g.role) && (g.resources.includes('*') || g.resources.includes(code)));
    const out = { toReport: [] as { label: string; to: string }[], observed: [] as { label: string; to: string }[], toReview: [] as { label: string; to: string }[] };
    if (!grants.length && !admin) return out;
    const today = DATE(now);
    // El CDC tiene su propio flujo (reporte mensual, medios y revisión) y sus propios pendientes: ver cdc.module.ts.
    const plans = await this.prisma.monitoringPlan.findMany({ where: { status: 'VIGENTE', instrument: { in: MONITORED.filter((x) => x !== 'CDC') } }, include: { indicators: { select: { id: true, code: true, shortName: true, name: true } } } });
    const link = (p: { id: string; instrument: string }, key: string) => `/planificacion/${p.instrument.toLowerCase()}?plan=${p.id}&corte=${encodeURIComponent(key)}`;
    for (const p of plans) {
      const periods = (p.periods as unknown as Period[]) ?? [];
      const due = periods.filter((x) => {
        if (p.cadence === 'MENSUAL') return x.key === today.slice(0, 7) && Number(today.slice(8, 10)) >= 20;
        if (p.cadence === 'ANUAL') return x.key === today.slice(0, 4) && Number(today.slice(5, 7)) >= 11;
        if (!x.due) return false;
        const days = (Date.parse(`${x.due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
        return days <= 15 && days >= -30;
      });
      const mine = p.indicators.filter((i) => covers(p.instrument, i.code, ['reporta']));
      if (due.length && mine.length) {
        const reported = await this.prisma.monitoringReport.findMany({ where: { indicatorId: { in: mine.map((i) => i.id) }, periodKey: { in: due.map((x) => x.key) }, source: 'plataforma' }, select: { indicatorId: true, periodKey: true } });
        const done = new Set(reported.map((r) => `${r.indicatorId}|${r.periodKey}`));
        for (const x of due) for (const i of mine) if (!done.has(`${i.id}|${x.key}`)) out.toReport.push({ label: `${p.code} · ${i.code} · ${x.label}`, to: link(p, x.key) });
      }
    }
    // Reportes propios observados cuyo último registro sigue observado.
    const own = await this.prisma.monitoringReport.findMany({ where: { authorId: u.id, status: 'OBSERVADO' }, include: { indicator: { include: { plan: true } } } });
    for (const r of own) {
      const latest = await this.prisma.monitoringReport.findFirst({ where: { indicatorId: r.indicatorId, periodKey: r.periodKey, source: 'plataforma' }, orderBy: { createdAt: 'desc' }, select: { id: true } });
      if (latest?.id === r.id) out.observed.push({ label: `${r.indicator.plan.code} · ${r.indicator.code} · ${r.periodKey}`, to: link(r.indicator.plan, r.periodKey) });
    }
    // Reportes en revisión que le toca revisar (no los propios).
    const inReview = await this.prisma.monitoringReport.findMany({ where: { status: 'REPORTADO', authorId: { not: u.id } }, include: { indicator: { include: { plan: true } } } });
    for (const r of inReview) {
      if (!admin && !covers(r.indicator.plan.instrument, r.indicator.code, ['revisa', 'administrador'])) continue;
      const latest = await this.prisma.monitoringReport.findFirst({ where: { indicatorId: r.indicatorId, periodKey: r.periodKey, source: 'plataforma' }, orderBy: { createdAt: 'desc' }, select: { id: true } });
      if (latest?.id === r.id) out.toReview.push({ label: `${r.indicator.plan.code} · ${r.indicator.code} · ${r.periodKey}`, to: link(r.indicator.plan, r.periodKey) });
    }
    return out;
  }

  /** Libro de catálogo en blanco, con un ejemplo mínimo (no se puede importar sin reemplazar el título de ejemplo). */
  async catalogTemplate(u: AuthUser) {
    await this.access.requireAdmin(u);
    return { name: 'plantilla-catalogo-planificacion.xlsx', buffer: await buildCatalogWorkbook(templatePlan()) };
  }
  /** El catálogo vigente de un instrumento como libro de Excel: se edita y se vuelve a importar (migrar o corregir sin código). */
  async catalogWorkbook(u: AuthUser, planId: string) {
    await this.access.requireAdmin(u);
    const p = await this.prisma.monitoringPlan.findUnique({ where: { id: planId }, include: { indicators: { orderBy: { position: 'asc' } } } });
    if (!p) throw new NotFoundException();
    const meta = (p.meta && typeof p.meta === 'object' ? p.meta : {}) as Record<string, unknown>;
    const buffer = await buildCatalogWorkbook({
      instrument: p.instrument, code: p.code, title: p.title, periodFrom: DATE(p.periodFrom), periodTo: DATE(p.periodTo), cadence: p.cadence, status: p.status, owner: p.owner,
      resolution: typeof meta.resolucion === 'string' ? meta.resolucion : null, periods: (p.periods as unknown as Period[]) ?? [],
      indicators: p.indicators.map((i) => ({
        code: i.code, position: i.position, group: i.group, objective: i.objective, name: i.name, shortName: i.shortName, formula: i.formula, unit: i.unit,
        kind: (['percent', 'variation', 'ratio', 'literal'].includes(i.kind) ? i.kind : 'percent') as 'percent', goal: i.goal, goalValue: n(i.goalValue), weight: n(i.weight),
        responsibleUnit: i.responsibleUnit, numeratorLabel: i.numeratorLabel, denominatorLabel: i.denominatorLabel, verification: i.verification, notes: i.notes,
        medios: i.extra && typeof i.extra === 'object' && Array.isArray((i.extra as Record<string, unknown>).medios) ? ((i.extra as Record<string, unknown>).medios as PlannedMedium[]) : [],
      })),
    });
    await this.audit.record({ actorId: u.id, action: 'planning.catalog.export', entity: 'MonitoringPlan', entityId: p.id });
    return { name: `catalogo-${p.code}.xlsx`, buffer };
  }
  /** Matriz del plan en CSV (para Excel): indicador, corte, estado y resultado vigente de cada corte. */
  async exportCsv(u: AuthUser, planId: string) {
    const { p, visible } = await this.loadPlan(u, planId);
    const periods = (p.periods as unknown as Period[]) ?? [];
    const reports = await this.prisma.monitoringReport.findMany({ where: { indicatorId: { in: visible.map((i) => i.id) } }, orderBy: { createdAt: 'desc' } });
    const latest = new Map<string, (typeof reports)[number]>();
    for (const r of reports) { const k = `${r.indicatorId}|${r.periodKey}`; if (!latest.has(k) || (latest.get(k)!.source === 'historico' && r.source === 'plataforma')) latest.set(k, r); }
    const cell = (v: unknown) => { const s = String(v ?? '').replace(/\r?\n/g, ' '); return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
    const head = ['Código', 'Indicador', 'Unidad responsable', 'Meta', ...periods.flatMap((x) => [`${x.label} · estado`, `${x.label} · resultado`])];
    const lines = visible.map((i) => [i.code, i.shortName ?? i.name, i.responsibleUnit ?? '', i.goal ?? '', ...periods.flatMap((x) => {
      const r = latest.get(`${i.id}|${x.key}`);
      return r ? [r.statusText ?? REPORT_STATUS_LABEL[r.status] ?? r.status, r.result != null ? Number(r.result) : r.resultText ?? ''] : ['', ''];
    })].map(cell).join(';'));
    await this.audit.record({ actorId: u.id, action: 'planning.monitoring.export', entity: 'MonitoringPlan', entityId: p.id });
    return { name: `matriz-${p.code}.csv`, text: `\uFEFF${[head.map(cell).join(';'), ...lines].join('\r\n')}\r\n` };
  }
}

@Controller('api/v1/planning/monitoring')
export class MonitoringController {
  constructor(private readonly svc: MonitoringService) {}

  /** Catálogos del aplicativo anterior (Recursos_Monitoreo_*.json, campo "file"). ?dryRun=true (por defecto) solo simula. */
  @Post('import') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 12 * 1024 * 1024 } }))
  import(@UploadedFile() f: Express.Multer.File | undefined, @Query('dryRun') dryRun: string | undefined, @CurrentUser() u: AuthUser) {
    if (!f?.buffer?.length) throw new BadRequestException('Adjunte el libro de catálogo (.xlsx) o el archivo de recursos (.json)');
    return this.svc.importCatalog(f.buffer, u, dryRun !== 'false');
  }
  private static xlsx(res: Response, f: { name: string; buffer: Buffer }) {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.send(f.buffer);
  }
  /** Plantilla de Excel para armar el catálogo de un instrumento (se importa con POST import). */
  @Get('catalog-template')
  async catalogTemplate(@CurrentUser() u: AuthUser, @Res() res: Response) { MonitoringController.xlsx(res, await this.svc.catalogTemplate(u)); }
  @Get('plans/:id/catalog')
  async catalogWorkbook(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response) { MonitoringController.xlsx(res, await this.svc.catalogWorkbook(u, id)); }
  @Get('plans') plans(@CurrentUser() u: AuthUser, @Query('instrument') instrument?: string) { return this.svc.plans(u, instrument?.toUpperCase()); }
  @Get('plans/:id') plan(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Query('period') period?: string) { return this.svc.plan(u, id, period); }
  @Get('plans/:id/export')
  async export(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.exportCsv(u, id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.send(f.text);
  }
  @Get('plans/:id/indicators/:indicatorId') indicator(@Param('id', ParseUUIDPipe) id: string, @Param('indicatorId', ParseUUIDPipe) ind: string, @CurrentUser() u: AuthUser) { return this.svc.indicator(u, id, ind); }
  @Post('plans/:id/indicators/:indicatorId/reports') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_EVIDENCE } }))
  report(@Param('id', ParseUUIDPipe) id: string, @Param('indicatorId', ParseUUIDPipe) ind: string, @Body() b: unknown, @UploadedFile() f: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.report(u, id, ind, b, f);
  }
  @Post('reports/:id/review') @HttpCode(200) review(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentUser() u: AuthUser) { return this.svc.review(u, id, b); }
  @Get('reports/:id/evidence')
  async evidence(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const { file, data } = await this.svc.evidence(u, id);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename.replace(/"/g, '')}"`);
    res.send(data);
  }
}

@Module({ controllers: [MonitoringController], providers: [MonitoringService], exports: [MonitoringService] })
export class MonitoringModule {}
