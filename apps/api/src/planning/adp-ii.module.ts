/**
 * ADP II (segundo nivel jerárquico): entrega de antecedentes por convenio, año de gestión e hito (revisión a 6 meses o anual).
 * El directivo carga numerador, denominador y un archivo por medio de verificación; guarda y envía la entrega a Planificación;
 * Planificación observa, devuelve o cierra la revisión. La entrega original no se pisa: cada archivo conserva sus versiones
 * y cada acto queda en el historial.
 */
import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors,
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
import { loadEnv } from '../config/env';
import { Notice, NotifyService } from '../notifications/notify.service';
import { PrismaService } from '../prisma/prisma.service';
import { DOCUMENT_STORAGE, DocumentStorage, sha256 } from '../storage/storage';
import { computeResult } from './etl/catalogo-etl';
import { PlanningAccess } from './planning-access';
import { PENDIENTES_PLANIFICACION, calificacionDe, ruleOf } from './adp-calificacion';
import { renderCalificacionPdf } from './adp-calificacion.pdf';
import { applyMatriz } from './adp-matriz';
import { MatrizFormatError, parseMatrizXlsx } from './adp-matriz-xlsx';

export const HITOS = ['6M', 'ANUAL'] as const;
export const HITO_LABEL: Record<string, string> = { '6M': 'Revisión a 6 meses', ANUAL: 'Evaluación anual' };
export const STATUS_LABEL: Record<string, string> = { BORRADOR: 'En preparación', ENVIADA: 'Enviada a Planificación', DEVUELTA: 'Devuelta para corregir', REVISADA: 'Revisión finalizada' };
const EDITABLE = ['BORRADOR', 'DEVUELTA'];
/** Simulación de pruebas: solo en el ambiente de QA la administración puede cargar como si fuera el directivo y reabrir entregas. Nunca en producción. */
export const simulation = () => loadEnv().DEPLOYMENT_ENV === 'qa';
const d = (v: Prisma.Decimal | null | undefined) => (v == null ? null : Number(v));
const iso = (x: Date) => x.toISOString().slice(0, 10);
const ymd = (s: string) => new Date(`${s}T00:00:00Z`);
const num = z.union([z.literal(''), z.string().trim().regex(/^-?\d+([.,]\d+)?$/, 'Número inválido')]).optional();
const toNum = (s?: string) => (s == null || s === '' ? null : Number(s.replace(',', '.')));
const target = z.object({ year: z.coerce.number().int().min(1).max(6), hito: z.enum(HITOS) });
const saveBody = target.extend({ numerator: num, denominator: num, assumptionApplies: z.boolean().optional(), assumptionName: z.string().trim().max(200).optional(), reportComment: z.string().trim().max(2000).optional() });
const sendBody = target;
const reviewBody = target.extend({ action: z.enum(['OBSERVAR', 'DEVOLVER', 'FINALIZAR']), indicatorId: z.string().uuid().optional(), note: z.string().trim().max(2000).optional().transform((v) => v || undefined) });
const evalBody = target.extend({ indicatorId: z.string().uuid(), numerator: num, denominator: num, foundation: z.string().trim().max(2000).optional() });
const docBody = z.object({ kind: z.string().trim().min(3).max(60), convYear: z.coerce.number().int().min(1).max(10).optional().nullable(), number: z.string().trim().max(60).optional(), docDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('').transform(() => undefined)), docName: z.string().trim().max(200).optional() });
const fileBody = target.extend({ kind: z.enum(['MEDIO', 'SUPUESTO']), mediumId: z.string().uuid().optional(), name: z.string().trim().min(3, 'Escriba el nombre del medio de verificación cargado').max(200) });
const rexBody = z.object({ number: z.string().trim().min(1).max(60), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha AAAA-MM-DD') });
const mediaBody = z.object({ indicatorId: z.string().uuid(), year: z.coerce.number().int().min(1).max(6), names: z.array(z.string().trim().min(2).max(300)).max(20) });

/** Suma meses a una fecha AAAA-MM-DD, sin desbordar el día. */
export function addMonthsIso(isoDate: string, months: number) {
  const [y, m, day] = isoDate.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  base.setUTCDate(Math.min(day, last));
  return iso(base);
}
const dayBefore = (isoDate: string) => iso(new Date(Date.parse(`${isoDate}T00:00:00Z`) - 86_400_000));
/** Años de gestión del convenio con las fechas de cada uno y de cada hito. */
export function yearsOf(periodFrom: string, periodTo: string) {
  const n = Math.max(1, Math.round((Date.parse(periodTo) - Date.parse(periodFrom)) / (365.25 * 86_400_000)));
  return Array.from({ length: n }, (_, k) => {
    const year = k + 1;
    const from = addMonthsIso(periodFrom, k * 12);
    const to = dayBefore(addMonthsIso(periodFrom, year * 12));
    return { year, from, to, hitos: [{ hito: '6M' as const, label: HITO_LABEL['6M'], from, to: dayBefore(addMonthsIso(from, 6)), due: addMonthsIso(periodFrom, k * 12 + 6) }, { hito: 'ANUAL' as const, label: HITO_LABEL.ANUAL, from, to, due: addMonthsIso(periodFrom, year * 12) }] };
  });
}
/** Medios de verificación por año a partir del texto «Año 1: medio; medio» del catálogo. */
export function parseMediaText(text: string | null | undefined): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const line of (text ?? '').split(/\r?\n/)) {
    const m = line.match(/^\s*Año\s+(\d+)\s*:\s*(.*)$/i);
    if (m) out.set(Number(m[1]), m[2].split(';').map((s) => s.trim()).filter(Boolean));
  }
  return out;
}

@Injectable()
export class AdpIiService {
  constructor(
    private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly access: PlanningAccess, private readonly notify: NotifyService,
    @Inject(DOCUMENT_STORAGE) private readonly storage: DocumentStorage,
  ) {}

  // ---------- Acceso ----------
  private async abilities(u: AuthUser, code: string) {
    const { roles } = await this.access.rolesOn(u, 'ADP_II', code);
    const admin = roles.has('administrador');
    /** Reportar y cargar antecedentes lo hace solo quien tiene el acceso «Reporta» (el directivo titular del convenio): ni la administración lo hace por él. */
    return { view: roles.size > 0, report: roles.has('reporta') || (admin && simulation()), review: admin || roles.has('revisa'), admin };
  }
  private async load(u: AuthUser, planId: string) {
    const plan = await this.prisma.monitoringPlan.findFirst({ where: { id: planId, instrument: 'ADP_II' }, include: { indicators: { orderBy: { position: 'asc' } } } });
    if (!plan) throw new NotFoundException();
    const ab = new Map<string, Awaited<ReturnType<AdpIiService['abilities']>>>();
    for (const i of plan.indicators) ab.set(i.id, await this.abilities(u, i.code));
    const visible = plan.indicators.filter((i) => ab.get(i.id)!.view);
    if (!visible.length) throw new NotFoundException();
    return { plan, visible, ab, isAdmin: await this.access.isAdmin(u) };
  }
  private async names(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    return new Map((await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
  }

  // ---------- Matriz de monitoreo (Excel de Planificación) ----------
  /** Revisa (apply = false) o aplica (apply = true) la matriz sobre los convenios existentes. Solo la administración de Planificación. */
  async importMatriz(u: AuthUser, apply: boolean, file: Express.Multer.File | undefined) {
    await this.access.requireAdmin(u);
    if (!file?.buffer?.length) throw new BadRequestException('Adjunte el Excel de la matriz de monitoreo');
    if (file.size > MAX_EVIDENCE) throw new BadRequestException('El archivo supera 10 MB');
    if (file.buffer.subarray(0, 2).toString('latin1') !== 'PK') throw new BadRequestException('El archivo debe ser un Excel (.xlsx)');
    const parsed = await parseMatrizXlsx(file.buffer).catch((e: unknown) => { throw e instanceof MatrizFormatError ? new BadRequestException(e.message) : e; });
    const lines = await applyMatriz(this.prisma, parsed.matriz, { apply, actorId: u.id });
    const failed = lines.some((l) => l.level === 'error');
    return { applied: apply && !failed, hasErrors: failed, lines, problems: parsed.problems, convenios: parsed.matriz.convenios.map((c) => ({ key: c.clave, position: c.cargo, indicators: c.indicadores.length, media: c.indicadores.reduce((n, i) => n + i.medios.length, 0) })) };
  }
  // ---------- Medios de verificación ----------
  /** Crea los medios de un convenio desde el catálogo la primera vez. Después los edita la administración. */
  private async ensureMedia(plan: { id: string; indicators: { id: string; verification: string | null; extra: Prisma.JsonValue }[] }) {
    const have = new Set((await this.prisma.adpMedium.findMany({ where: { indicator: { planId: plan.id } }, select: { indicatorId: true }, distinct: ['indicatorId'] })).map((m) => m.indicatorId));
    for (const i of plan.indicators) {
      if (have.has(i.id)) continue;
      const structured = ((i.extra ?? {}) as { mediosPorAnio?: unknown }).mediosPorAnio;
      const byYear = Array.isArray(structured)
        ? new Map((structured as unknown[]).map((names, k) => [k + 1, (Array.isArray(names) ? names : []).map(String).filter(Boolean)] as [number, string[]]))
        : parseMediaText(i.verification);
      const rows = [...byYear].flatMap(([year, names]) => names.map((name, position) => ({ indicatorId: i.id, year, position, name })));
      if (rows.length) await this.prisma.adpMedium.createMany({ data: rows, skipDuplicates: true });
    }
  }

  // ---------- Listado y carátula ----------
  async convenios(u: AuthUser) {
    const plans = await this.prisma.monitoringPlan.findMany({ where: { instrument: 'ADP_II' }, include: { indicators: { select: { code: true } }, adpDocuments: { where: { kind: { in: ['REX_CONVENIO', 'REX'] } }, orderBy: { createdAt: 'desc' }, take: 1 } }, orderBy: { code: 'asc' } });
    const out = [];
    for (const p of plans) {
      let visible = false;
      for (const i of p.indicators) if ((await this.abilities(u, i.code)).view) { visible = true; break; }
      if (!visible) continue;
      const rex = p.adpDocuments[0];
      out.push({ id: p.id, code: p.code, title: p.title, owner: p.owner, status: p.status, periodFrom: iso(p.periodFrom), periodTo: iso(p.periodTo), rex: rex ? { number: rex.number, date: iso(rex.docDate ?? new Date()) } : null, resolutionText: ((p.meta ?? {}) as { resolucion?: string }).resolucion ?? null });
    }
    return out;
  }
  private defaultSelection(years: ReturnType<typeof yearsOf>) {
    const today = iso(new Date());
    const all = years.flatMap((y) => y.hitos.map((h) => ({ year: y.year, hito: h.hito, due: h.due })));
    const near = all.find((x) => x.due >= addMonthsIso(today, -1)) ?? all[all.length - 1];
    return { year: near.year, hito: near.hito };
  }
  async cover(u: AuthUser, planId: string, rawYear?: string, rawHito?: string) {
    const { plan, visible, ab, isAdmin } = await this.load(u, planId);
    await this.ensureMedia(plan);
    const years = yearsOf(iso(plan.periodFrom), iso(plan.periodTo));
    const def = this.defaultSelection(years);
    const year = years.some((y) => y.year === Number(rawYear)) ? Number(rawYear) : def.year;
    const hito = (HITOS as readonly string[]).includes(rawHito ?? '') ? (rawHito as (typeof HITOS)[number]) : def.hito;
    const delivery = await this.prisma.adpDelivery.findUnique({ where: { planId_year_hito: { planId, year, hito } }, include: { entries: { include: { files: { where: { current: true } } } } } });
    const media = await this.prisma.adpMedium.findMany({ where: { indicatorId: { in: visible.map((i) => i.id) }, year, active: true }, orderBy: { position: 'asc' } });
    const rex = await this.prisma.adpDocument.findFirst({ where: { planId, kind: { in: ['REX_CONVENIO', 'REX'] } }, orderBy: { createdAt: 'desc' } });
    const meta = (plan.meta ?? {}) as { resolucion?: string; fechaResolucion?: string; cargo?: string };
    const items = visible.map((i) => {
      const x = (i.extra ?? {}) as { metasPorAnio?: unknown[]; criteriosPorAnio?: string[] };
      const entry = delivery?.entries.find((e) => e.indicatorId === i.id);
      const mine = media.filter((m) => m.indicatorId === i.id);
      const loaded = mine.filter((m) => entry?.files.some((f) => f.mediumId === m.id && f.kind === 'MEDIO')).length;
      const goal = x.metasPorAnio?.[year - 1];
      return {
        id: i.id, code: i.code, name: i.name, objective: i.objective, weight: d(i.weight),
        goal: goal != null ? `${goal} %${x.criteriosPorAnio?.[year - 1] ? ` (${x.criteriosPorAnio[year - 1]})` : ''}` : null,
        canReport: ab.get(i.id)!.report && plan.status !== 'CERRADO', canReview: ab.get(i.id)!.review,
        saved: !!entry, hasResult: entry?.result != null, mediaTotal: mine.length, mediaLoaded: loaded, assumption: !!entry?.assumptionApplies,
        observations: 0,
      };
    });
    const events = delivery ? await this.prisma.adpEvent.findMany({ where: { deliveryId: delivery.id }, orderBy: { at: 'asc' }, take: 300 }) : [];
    for (const it of items) it.observations = events.filter((e) => e.kind === 'OBSERVACION' && e.indicatorId === it.id).length;
    return {
      id: plan.id, code: plan.code, title: plan.title, owner: plan.owner, cargo: meta.cargo ?? null, status: plan.status,
      periodFrom: iso(plan.periodFrom), periodTo: iso(plan.periodTo),
      rex: rex ? { number: rex.number, date: iso(rex.docDate ?? new Date()), hasFile: true } : meta.resolucion ? { number: meta.resolucion, date: meta.fechaResolucion ?? null, hasFile: false } : null,
      years, year, hito, hitoLabel: HITO_LABEL[hito], period: years.find((y) => y.year === year)!.hitos.find((h) => h.hito === hito)!,
      delivery: delivery ? { id: delivery.id, status: delivery.status, statusLabel: STATUS_LABEL[delivery.status], sentCount: delivery.sentCount, submittedAt: delivery.submittedAt?.toISOString() ?? null, reviewedAt: delivery.reviewedAt?.toISOString() ?? null } : { id: null, status: 'BORRADOR', statusLabel: STATUS_LABEL.BORRADOR, sentCount: 0, submittedAt: null, reviewedAt: null },
      items, events: events.map((e) => ({ id: e.id, at: e.at.toISOString(), actor: e.actorName, kind: e.kind, note: e.note, indicatorId: e.indicatorId })),
      can: { report: items.some((i) => i.canReport), review: items.some((i) => i.canReview), admin: isAdmin, reopen: isAdmin && simulation() && !!delivery && delivery.status !== 'BORRADOR' }, simulation: simulation(),
      editable: !delivery || EDITABLE.includes(delivery.status),
    };
  }

  /**
   * Propuesta de calificación PROVISORIA, solo en el ambiente de pruebas (QA) y para quien revisa o administra. Calcula con la regla
   * del convenio (o la provisoria) lo que el directivo informó en la entrega, sin guardar nada. En producción no existe: responde 404.
   * Falta la evaluación de la jefatura, la aceptación de supuestos y la firma (ver PENDIENTES_PLANIFICACION).
   */
  /** Cálculo de la evaluación semestral o de la propuesta anual: usa lo evaluado por Planificación y, si falta, lo informado. */
  private async calificacionData(u: AuthUser, planId: string, rawYear?: string, rawHito?: string) {
    if (!simulation()) throw new NotFoundException();
    const { plan, visible, ab, isAdmin } = await this.load(u, planId);
    if (!isAdmin && !visible.some((i) => ab.get(i.id)!.review)) throw new ForbiddenException('No le corresponde revisar este convenio');
    const t = parse(target, { year: rawYear, hito: rawHito });
    if (t.year > yearsOf(iso(plan.periodFrom), iso(plan.periodTo)).length) throw new BadRequestException('Año de gestión inválido');
    const delivery = await this.deliveryFor(planId, t.year, t.hito, false);
    const entries = delivery ? await this.prisma.adpEntry.findMany({ where: { deliveryId: delivery.id } }) : [];
    const { rule, configured } = ruleOf(plan.meta);
    const is6M = t.hito === '6M';
    const evalOf = (e?: (typeof entries)[number]) => (e ? (is6M ? { numerator: d(e.evalNumerator6M), denominator: d(e.evalDenominator6M), result: d(e.evalResult6M), foundation: e.evalFoundation6M ?? '' } : { numerator: d(e.evalNumeratorA), denominator: d(e.evalDenominatorA), result: d(e.evalResultA), foundation: e.evalFoundationA ?? '' }) : null);
    const calc = calificacionDe(visible.map((i) => {
      const x = (i.extra ?? {}) as { metasPorAnio?: unknown[]; criteriosPorAnio?: string[] };
      const e = entries.find((en) => en.indicatorId === i.id);
      const ev = evalOf(e);
      return { id: i.id, code: i.code, name: i.name, weight: d(i.weight), goalRaw: x.metasPorAnio?.[t.year - 1] ?? null, criterion: x.criteriosPorAnio?.[t.year - 1] ?? null, saved: !!e, result: ev?.result ?? d(e?.result), assumptionInformed: !!e?.assumptionApplies };
    }), rule);
    const rows = calc.rows.map((r) => {
      const e = entries.find((en) => en.indicatorId === r.id);
      const ev = evalOf(e);
      return { ...r, informed: { numerator: d(e?.numerator), denominator: d(e?.denominator), result: d(e?.result) }, evaluated: ev && ev.result != null ? { numerator: ev.numerator, denominator: ev.denominator, result: ev.result } : null, foundation: ev?.foundation ?? '', comment: e?.reportComment ?? '' };
    });
    const status = delivery?.status ?? 'BORRADOR';
    return {
      plan, delivery, t,
      view: {
        year: t.year, hito: t.hito, hitoLabel: HITO_LABEL[t.hito], annual: t.hito === 'ANUAL',
        delivery: { status, statusLabel: STATUS_LABEL[status] },
        provisional: true, ruleConfigured: configured, rule: { method: rule.method, cap: rule.cap, decimals: rule.decimals },
        partialAccess: visible.length < plan.indicators.length,
        rows, allEvaluated: rows.length > 0 && rows.every((r) => !!r.evaluated), final: calc.final, complete: calc.complete, missing: calc.missing, weightsOk: calc.weightsOk, totalWeight: calc.totalWeight,
        pendientes: PENDIENTES_PLANIFICACION,
      },
    };
  }
  async calificacion(u: AuthUser, planId: string, rawYear?: string, rawHito?: string) {
    const { view, delivery } = await this.calificacionData(u, planId, rawYear, rawHito);
    const sent = delivery ? await this.prisma.adpEvent.findFirst({ where: { deliveryId: delivery.id, kind: 'PROPUESTA_ENVIADA' }, orderBy: { at: 'desc' } }) : null;
    return { ...view, proposalSent: sent ? { at: sent.at.toISOString(), by: sent.actorName, note: sent.note } : null };
  }
  /** PDF del informe (semestral o anual). Se puede ver y descargar en ambos hitos. */
  async calificacionPdf(u: AuthUser, planId: string, rawYear?: string, rawHito?: string) {
    const { plan, view } = await this.calificacionData(u, planId, rawYear, rawHito);
    const data = await renderCalificacionPdf({
      annual: view.annual, year: view.year, planCode: plan.code, title: plan.title, owner: plan.owner, generatedAt: new Date(), generatedBy: u.fullName, final: view.final, complete: view.complete, provisional: !view.ruleConfigured,
      rows: view.rows.map((r) => ({ code: r.code, name: r.name, weight: r.weight, goalText: r.goalText, informed: r.informed, evaluated: r.evaluated, compliance: r.compliance, assumption: r.assumptionInformed, comment: r.comment, foundation: r.foundation })),
    });
    return { file: { contentType: 'application/pdf', filename: `ADP-II-${plan.code}-${view.annual ? 'propuesta-anual' : 'evaluacion-semestral'}-año-${view.year}.pdf` }, data };
  }
  /** Remite la propuesta anual al Director Ejecutivo. La evaluación semestral es interna y no se remite nunca. */
  async sendProposal(u: AuthUser, planId: string, raw: unknown) {
    const b = parse(target, raw);
    if (b.hito !== 'ANUAL') throw new BadRequestException('La evaluación semestral es interna: no se remite al Director Ejecutivo. El envío es solo en el hito anual.');
    const { plan, view, delivery } = await this.calificacionData(u, planId, String(b.year), b.hito);
    if (!delivery) throw new NotFoundException('No hay entrega para ese año');
    const sinEvaluar = view.rows.filter((r) => !r.evaluated).map((r) => r.code);
    if (!view.complete || sinEvaluar.length) throw new ConflictException({ code: 'PROPUESTA_INCOMPLETA', message: `Falta la evaluación de Planificación en: ${sinEvaluar.join(', ') || 'algunos indicadores'}. Evalúe todos los indicadores antes de remitir la propuesta.` });
    const pdf = await this.calificacionPdf(u, planId, String(b.year), b.hito);
    const filename = safeName(pdf.file.filename);
    const key = `planificacion/adp-ii/${plan.code}/docs/propuesta-${b.year}-${randomUUID()}-${filename.replace(/ /g, '_')}`;
    await this.storage.put(key, pdf.data, 'application/pdf');
    await this.prisma.$transaction(async (tx) => {
      const evidence = await tx.evidenceFile.create({ data: { key, filename, contentType: 'application/pdf', size: pdf.data.length, sha256: sha256(pdf.data), uploadedById: u.id } });
      await tx.adpDocument.create({ data: { planId, kind: 'ACTA_INFORME', convYear: b.year, docName: `Propuesta de calificación año ${b.year} (remitida al Director Ejecutivo)`, docDate: ymd(iso(new Date())), evidenceId: evidence.id, uploadedById: u.id } });
      await tx.adpEvent.create({ data: { deliveryId: delivery.id, actorId: u.id, actorName: u.fullName, kind: 'PROPUESTA_ENVIADA', note: `Propuesta remitida al Director Ejecutivo: ${filename}` } });
      await this.audit.record({ actorId: u.id, action: 'adp2.proposal.send', entity: 'AdpDelivery', entityId: delivery.id, diff: { year: b.year } }, tx);
    });
    return this.calificacion(u, planId, String(b.year), b.hito);
  }  /** Ficha técnica completa del indicador (solo lectura). */
  async sheet(u: AuthUser, planId: string, indicatorId: string, rawYear?: string) {
    const { plan, visible } = await this.load(u, planId);
    await this.ensureMedia(plan);
    const i = visible.find((x) => x.id === indicatorId);
    if (!i) throw new NotFoundException();
    const x = (i.extra ?? {}) as { metasPorAnio?: unknown[]; criteriosPorAnio?: string[]; advertencia?: string; correccion?: { formula?: string; estado?: string; remitida?: string } };
    const media = await this.prisma.adpMedium.findMany({ where: { indicatorId, active: true }, orderBy: [{ year: 'asc' }, { position: 'asc' }] });
    const years = yearsOf(iso(plan.periodFrom), iso(plan.periodTo));
    return {
      code: i.code, name: i.name, objective: i.objective, formula: i.formula, unit: i.unit, weight: d(i.weight), responsibleUnit: i.responsibleUnit, notes: i.notes, warning: x.advertencia ?? null, correction: x.correccion?.formula ? { formula: x.correccion.formula, status: x.correccion.estado ?? null, sent: x.correccion.remitida ?? null } : null,
      selectedYear: years.some((y) => y.year === Number(rawYear)) ? Number(rawYear) : null,
      goals: years.map((y) => ({ year: y.year, goal: x.metasPorAnio?.[y.year - 1] ?? null, criterion: x.criteriosPorAnio?.[y.year - 1] ?? null, media: media.filter((m) => m.year === y.year).map((m) => m.name) })),
    };
  }

  // ---------- Antecedentes de un indicador ----------
  private async deliveryFor(planId: string, year: number, hito: string, create: boolean) {
    const found = await this.prisma.adpDelivery.findUnique({ where: { planId_year_hito: { planId, year, hito } } });
    if (found || !create) return found;
    return this.prisma.adpDelivery.create({ data: { planId, year, hito } });
  }
  private async entryView(entryId: string | null, indicatorId: string, year: number, canReview = false, deliveryId: string | null = null) {
    const media = await this.prisma.adpMedium.findMany({ where: { indicatorId, year, active: true }, orderBy: { position: 'asc' } });
    const entry = entryId ? await this.prisma.adpEntry.findUnique({ where: { id: entryId }, include: { files: { include: { evidence: { select: { filename: true, size: true } } }, orderBy: { version: 'desc' } } } }) : null;
    const names = await this.names(entry?.files.map((f) => f.uploadedById) ?? []);
    const fileView = (f: NonNullable<typeof entry>['files'][number]) => ({ id: f.id, name: f.name, filename: f.evidence.filename, size: f.evidence.size, version: f.version, current: f.current, by: names.get(f.uploadedById) ?? null, at: f.createdAt.toISOString() });
    return {
      numerator: d(entry?.numerator), denominator: d(entry?.denominator), result: d(entry?.result), assumptionApplies: !!entry?.assumptionApplies, assumptionName: entry?.assumptionName ?? '',
      reportComment: entry?.reportComment ?? '',
      // Observaciones y devoluciones de Planificación: siguen visibles durante la corrección y después de reenviar.
      observations: deliveryId ? (await this.prisma.adpEvent.findMany({ where: { deliveryId, kind: { in: ['OBSERVACION', 'DEVUELTA'] }, OR: [{ indicatorId }, { indicatorId: null }] }, orderBy: { at: 'desc' }, take: 30 })).map((e) => ({ id: e.id, at: e.at.toISOString(), actor: e.actorName, kind: e.kind, note: e.note })) : [],
      media: media.map((m) => ({ id: m.id, name: m.name, files: (entry?.files ?? []).filter((f) => f.mediumId === m.id && f.kind === 'MEDIO').map(fileView) })),
      assumptionFiles: (entry?.files ?? []).filter((f) => f.kind === 'SUPUESTO').map(fileView),
      // Evaluación de Planificación, separada por hito. Solo visible para quien tiene permiso de revisar.
      eval6M: canReview && entry ? { numerator: d(entry.evalNumerator6M), denominator: d(entry.evalDenominator6M), result: d(entry.evalResult6M), foundation: entry.evalFoundation6M ?? '', at: entry.evalAt6M?.toISOString() ?? null } : null,
      evalA: canReview && entry ? { numerator: d(entry.evalNumeratorA), denominator: d(entry.evalDenominatorA), result: d(entry.evalResultA), foundation: entry.evalFoundationA ?? '', at: entry.evalAtA?.toISOString() ?? null } : null,
    };
  }
  async entry(u: AuthUser, planId: string, indicatorId: string, rawYear?: string, rawHito?: string) {
    const { p, i, ab } = await this.indicatorOf(u, planId, indicatorId);
    const t = parse(target, { year: rawYear, hito: rawHito });
    const delivery = await this.deliveryFor(planId, t.year, t.hito, false);
    const entry = delivery ? await this.prisma.adpEntry.findUnique({ where: { deliveryId_indicatorId: { deliveryId: delivery.id, indicatorId } } }) : null;
    const x = (i.extra ?? {}) as { metasPorAnio?: unknown[]; criteriosPorAnio?: string[] };
    const goal = x.metasPorAnio?.[t.year - 1];
    return {
      indicator: { id: i.id, code: i.code, name: i.name, formula: i.formula, goal: goal != null ? `${goal} %${x.criteriosPorAnio?.[t.year - 1] ? ` (${x.criteriosPorAnio[t.year - 1]})` : ''}` : null },
      year: t.year, hito: t.hito, status: delivery?.status ?? 'BORRADOR', editable: ab.report && p.status !== 'CERRADO' && (!delivery || EDITABLE.includes(delivery.status)),
      ...(await this.entryView(entry?.id ?? null, indicatorId, t.year, ab.review, delivery?.id ?? null)),
    };
  }
  private async indicatorOf(u: AuthUser, planId: string, indicatorId: string) {
    const { plan, visible, ab } = await this.load(u, planId);
    await this.ensureMedia(plan);
    const i = visible.find((x) => x.id === indicatorId);
    if (!i) throw new NotFoundException();
    return { p: plan, i, ab: ab.get(i.id)! };
  }
  private async requireEditable(u: AuthUser, planId: string, indicatorId: string, year: number, hito: string) {
    const ctx = await this.indicatorOf(u, planId, indicatorId);
    if (!ctx.ab.report) throw new ForbiddenException('No tiene asignada la carga de este indicador');
    if (ctx.p.status === 'CERRADO') throw new ConflictException('El convenio está cerrado');
    if (year > yearsOf(iso(ctx.p.periodFrom), iso(ctx.p.periodTo)).length) throw new BadRequestException('Año de gestión inválido');
    const delivery = await this.deliveryFor(planId, year, hito, true);
    if (!delivery || !EDITABLE.includes(delivery.status)) throw new ConflictException({ code: 'ENTREGA_BLOQUEADA', message: delivery?.status === 'ENVIADA' ? 'La entrega ya fue enviada a Planificación y está en revisión.' : 'La revisión de esta entrega ya finalizó.' });
    return { ...ctx, delivery };
  }
  private async event(deliveryId: string, u: AuthUser, kind: string, note?: string, indicatorId?: string) {
    await this.prisma.adpEvent.create({ data: { deliveryId, indicatorId: indicatorId ?? null, actorId: u.id, actorName: u.fullName, kind, note: note ?? null } });
  }
  async saveEntry(u: AuthUser, planId: string, indicatorId: string, raw: unknown) {
    const b = parse(saveBody, raw);
    const { i, delivery } = await this.requireEditable(u, planId, indicatorId, b.year, b.hito);
    const numerator = toNum(b.numerator);
    const denominator = toNum(b.denominator);
    if ((numerator == null) !== (denominator == null)) throw new BadRequestException('Indique numerador y denominador, o ninguno');
    if (denominator === 0) throw new BadRequestException('El denominador no puede ser 0');
    const applies = b.assumptionApplies ?? false;
    if (applies && !(b.assumptionName ?? '').trim()) throw new BadRequestException('Indique el nombre del medio que respalda el supuesto');
    const data = { numerator, denominator, result: computeResult(i.kind, numerator, denominator), assumptionApplies: applies, assumptionName: applies ? b.assumptionName ?? null : null, reportComment: b.reportComment ?? null, updatedById: u.id };
    await this.prisma.adpEntry.upsert({ where: { deliveryId_indicatorId: { deliveryId: delivery.id, indicatorId } }, create: { deliveryId: delivery.id, indicatorId, ...data }, update: data });
    await this.event(delivery.id, u, 'GUARDADA', undefined, indicatorId);
    await this.audit.record({ actorId: u.id, action: 'adp2.entry.save', entity: 'AdpDelivery', entityId: delivery.id, diff: { indicator: i.code, year: b.year, hito: b.hito } });
    return this.entry(u, planId, indicatorId, String(b.year), b.hito);
  }
  async uploadFile(u: AuthUser, planId: string, indicatorId: string, raw: unknown, file: Express.Multer.File | undefined) {
    const b = parse(fileBody, raw);
    if (!file?.buffer?.length) throw new BadRequestException('Seleccione el archivo');
    if (file.size > MAX_EVIDENCE) throw new BadRequestException('El archivo supera 10 MB');
    const type = sniffEvidence(file.buffer);
    if (!type) throw new BadRequestException('Formato no permitido. Use PDF, Word, Excel, PowerPoint, PNG o JPG');
    const { p, i, delivery } = await this.requireEditable(u, planId, indicatorId, b.year, b.hito);
    if (b.kind === 'MEDIO') {
      if (!b.mediumId) throw new BadRequestException('Indique el medio de verificación');
      if (!(await this.prisma.adpMedium.findFirst({ where: { id: b.mediumId, indicatorId, year: b.year, active: true } }))) throw new BadRequestException('Ese medio no corresponde al indicador y año');
    }
    let entry = await this.prisma.adpEntry.findUnique({ where: { deliveryId_indicatorId: { deliveryId: delivery.id, indicatorId } } });
    if (b.kind === 'SUPUESTO' && !entry?.assumptionApplies) throw new BadRequestException('Marque «¿Aplica supuesto?» y guarde antes de cargar el informe');
    entry ??= await this.prisma.adpEntry.create({ data: { deliveryId: delivery.id, indicatorId, updatedById: u.id } });
    const filename = safeName(file.originalname ?? 'archivo');
    const key = `planificacion/adp-ii/${p.code}/${i.code}/${randomUUID()}-${filename.replace(/ /g, '_')}`;
    await this.storage.put(key, file.buffer, type);
    const slot = { entryId: entry.id, kind: b.kind, mediumId: b.kind === 'MEDIO' ? b.mediumId! : null };
    await this.prisma.$transaction(async (tx) => {
      const evidence = await tx.evidenceFile.create({ data: { key, filename, contentType: type, size: file.size, sha256: sha256(file.buffer), uploadedById: u.id } });
      const last = await tx.adpFile.aggregate({ where: slot, _max: { version: true } });
      await tx.adpFile.updateMany({ where: { ...slot, current: true }, data: { current: false } });
      await tx.adpFile.create({ data: { ...slot, name: b.name, evidenceId: evidence.id, version: (last._max.version ?? 0) + 1, current: true, uploadedById: u.id } });
      await tx.adpEvent.create({ data: { deliveryId: delivery.id, indicatorId, actorId: u.id, actorName: u.fullName, kind: 'ARCHIVO', note: `${b.kind === 'SUPUESTO' ? 'Informe del supuesto' : 'Medio'}: ${b.name}` } });
      await this.audit.record({ actorId: u.id, action: 'adp2.file.upload', entity: 'AdpDelivery', entityId: delivery.id, diff: { indicator: i.code, kind: b.kind } }, tx);
    });
    return this.entry(u, planId, indicatorId, String(b.year), b.hito);
  }
  async download(u: AuthUser, fileId: string) {
    const f = await this.prisma.adpFile.findUnique({ where: { id: fileId }, include: { evidence: true, entry: { include: { delivery: { include: { plan: { select: { id: true } } } }, } } } });
    if (!f) throw new NotFoundException();
    await this.indicatorOf(u, f.entry.delivery.plan.id, f.entry.indicatorId);
    return { file: f.evidence, data: await this.storage.get(f.evidence.key) };
  }

  // ---------- Envío y revisión ----------
  private async reviewers(planCode: string) {
    const grants = await this.prisma.instrumentGrant.findMany({ where: { OR: [{ instrument: 'ADP_II', role: { in: ['revisa', 'administrador'] } }, { instrument: 'PLANIFICACION', role: 'administrador' }] }, select: { userId: true } });
    const roleHolders = await this.prisma.userRole.findMany({ where: { role: 'PLANIFICACION_CONTROL' }, select: { userId: true } });
    void planCode;
    return [...new Set([...grants.map((g) => g.userId), ...roleHolders.map((r) => r.userId)])];
  }
  private notice(title: string, intro: string, planId: string, year: number, hito: string, alert?: string): Notice {
    return { subject: title, title, intro: [intro], alert, button: { label: 'Abrir la entrega', to: `/planificacion/adp_ii?convenio=${planId}&anio=${year}&hito=${hito}` } };
  }
  async send(u: AuthUser, planId: string, raw: unknown) {
    const b = parse(sendBody, raw);
    const { plan, visible, ab } = await this.load(u, planId);
    if (!visible.some((i) => ab.get(i.id)!.report)) throw new ForbiddenException('No tiene asignada la carga de este convenio');
    const delivery = await this.deliveryFor(planId, b.year, b.hito, false);
    if (!delivery || !EDITABLE.includes(delivery.status)) throw new ConflictException(delivery ? 'La entrega ya fue enviada o su revisión finalizó.' : 'Todavía no hay antecedentes guardados.');
    const entries = await this.prisma.adpEntry.findMany({ where: { deliveryId: delivery.id }, include: { files: { where: { current: true } } } });
    if (!entries.length) throw new ConflictException({ code: 'SIN_ANTECEDENTES', message: 'Guarde los antecedentes de al menos un indicador antes de enviar.' });
    const media = await this.prisma.adpMedium.findMany({ where: { indicatorId: { in: visible.map((i) => i.id) }, year: b.year, active: true } });
    const incomplete = visible.map((i) => {
      const e = entries.find((x) => x.indicatorId === i.id);
      const missing = media.filter((m) => m.indicatorId === i.id && !e?.files.some((f) => f.mediumId === m.id && f.kind === 'MEDIO')).length;
      return { code: i.code, missingMedia: missing, noResult: e?.result == null };
    }).filter((x) => x.missingMedia || x.noResult);
    await this.prisma.$transaction(async (tx) => {
      await tx.adpDelivery.update({ where: { id: delivery.id }, data: { status: 'ENVIADA', submittedAt: new Date(), submittedById: u.id, sentCount: { increment: 1 } } });
      await tx.adpEvent.create({ data: { deliveryId: delivery.id, actorId: u.id, actorName: u.fullName, kind: 'ENVIADA', note: incomplete.length ? `Con pendientes en ${incomplete.length} indicador(es)` : null } });
      await this.audit.record({ actorId: u.id, action: 'adp2.delivery.send', entity: 'AdpDelivery', entityId: delivery.id, diff: { year: b.year, hito: b.hito, incomplete: incomplete.length } }, tx);
    });
    for (const id of (await this.reviewers(plan.code)).filter((x) => x !== u.id)) this.notify.toUser(id, 'adp2_entrega_enviada', () => this.notice('Entrega de ADP II por revisar', `${plan.title}: ${HITO_LABEL[b.hito]} del año ${b.year}, enviada por ${u.fullName}.`, planId, b.year, b.hito));
    return { status: 'ENVIADA', incomplete };
  }
  /** Solo en QA: devuelve una entrega enviada o revisada a «En preparación» para poder cargar y probar otra vez. Conserva todo lo cargado y deja el acto en el historial. */
  async reopen(u: AuthUser, planId: string, raw: unknown) {
    await this.access.requireAdmin(u);
    if (!simulation()) throw new ForbiddenException('Reabrir una entrega solo está disponible en el ambiente de pruebas');
    const b = parse(sendBody, raw);
    const delivery = await this.deliveryFor(planId, b.year, b.hito, false);
    if (!delivery || delivery.status === 'BORRADOR') throw new ConflictException('La entrega ya está en preparación');
    await this.prisma.$transaction(async (tx) => {
      await tx.adpDelivery.update({ where: { id: delivery.id }, data: { status: 'BORRADOR', reviewedAt: null, reviewedById: null } });
      await tx.adpEvent.create({ data: { deliveryId: delivery.id, actorId: u.id, actorName: u.fullName, kind: 'REABIERTA', note: `Reabierta para pruebas (estaba «${STATUS_LABEL[delivery.status]}»)` } });
      await this.audit.record({ actorId: u.id, action: 'adp2.delivery.reopen', entity: 'AdpDelivery', entityId: delivery.id, diff: { year: b.year, hito: b.hito, from: delivery.status } }, tx);
    });
    return { status: 'BORRADOR' };
  }  async review(u: AuthUser, planId: string, raw: unknown) {
    const b = parse(reviewBody, raw);
    const { plan, visible, ab, isAdmin } = await this.load(u, planId);
    if (!isAdmin && !visible.some((i) => ab.get(i.id)!.review)) throw new ForbiddenException('No le corresponde revisar este convenio');
    const delivery = await this.deliveryFor(planId, b.year, b.hito, false);
    if (!delivery) throw new NotFoundException('No hay entrega para ese año e hito');
    if (delivery.status !== 'ENVIADA') throw new ConflictException('La entrega no está en revisión');
    if (b.action === 'OBSERVAR') {
      if (!b.indicatorId || !visible.some((i) => i.id === b.indicatorId)) throw new BadRequestException('Indique el indicador observado');
      if ((b.note ?? '').length < 5) throw new BadRequestException('Escriba la observación');
      await this.event(delivery.id, u, 'OBSERVACION', b.note, b.indicatorId);
      return { status: delivery.status };
    }
    if (b.action === 'DEVOLVER') {
      const obs = await this.prisma.adpEvent.count({ where: { deliveryId: delivery.id, kind: 'OBSERVACION', at: { gte: delivery.submittedAt ?? new Date(0) } } });
      if (!obs && (b.note ?? '').length < 10) throw new BadRequestException('Registre observaciones por indicador o explique por qué la devuelve (mínimo 10 caracteres)');
    }
    const status = b.action === 'DEVOLVER' ? 'DEVUELTA' : 'REVISADA';
    await this.prisma.$transaction(async (tx) => {
      await tx.adpDelivery.update({ where: { id: delivery.id }, data: { status, ...(status === 'REVISADA' ? { reviewedAt: new Date(), reviewedById: u.id } : {}) } });
      await tx.adpEvent.create({ data: { deliveryId: delivery.id, actorId: u.id, actorName: u.fullName, kind: status === 'DEVUELTA' ? 'DEVUELTA' : 'REVISADA', note: b.note ?? null } });
      await this.audit.record({ actorId: u.id, action: status === 'DEVUELTA' ? 'adp2.delivery.return' : 'adp2.delivery.close', entity: 'AdpDelivery', entityId: delivery.id }, tx);
    });
    if (delivery.submittedById) this.notify.toUser(delivery.submittedById, status === 'DEVUELTA' ? 'adp2_entrega_devuelta' : 'adp2_entrega_revisada', () => this.notice(status === 'DEVUELTA' ? 'Su entrega de ADP II fue devuelta' : 'Se finalizó la revisión de su entrega de ADP II', `${plan.title}: ${HITO_LABEL[b.hito]} del año ${b.year}.`, planId, b.year, b.hito, b.note));
    return { status };
  }

  // ---------- Administración ----------
  async setRex(u: AuthUser, planId: string, raw: unknown, file: Express.Multer.File | undefined) {
    await this.access.requireAdmin(u);
    const b = parse(rexBody, raw);
    if (!file?.buffer?.length) throw new BadRequestException('Adjunte el PDF de la resolución');
    if (file.size > MAX_EVIDENCE) throw new BadRequestException('El archivo supera 10 MB');
    if (sniffEvidence(file.buffer) !== 'application/pdf') throw new BadRequestException('La resolución debe ser un PDF');
    const plan = await this.prisma.monitoringPlan.findFirst({ where: { id: planId, instrument: 'ADP_II' } });
    if (!plan) throw new NotFoundException();
    const filename = safeName(file.originalname ?? 'rex.pdf');
    const key = `planificacion/adp-ii/${plan.code}/rex-${randomUUID()}-${filename.replace(/ /g, '_')}`;
    await this.storage.put(key, file.buffer, 'application/pdf');
    await this.prisma.$transaction(async (tx) => {
      const evidence = await tx.evidenceFile.create({ data: { key, filename, contentType: 'application/pdf', size: file.size, sha256: sha256(file.buffer), uploadedById: u.id } });
      await tx.adpDocument.create({ data: { planId, kind: 'REX_CONVENIO', number: b.number, docDate: ymd(b.date), evidenceId: evidence.id, uploadedById: u.id, docName: 'Resolución del convenio' } });
      await this.audit.record({ actorId: u.id, action: 'adp2.rex.set', entity: 'MonitoringPlan', entityId: planId, diff: { number: b.number } }, tx);
    });
    return { ok: true };
  }
  async rex(u: AuthUser, planId: string) {
    await this.load(u, planId);
    const doc = await this.prisma.adpDocument.findFirst({ where: { planId, kind: 'REX_CONVENIO' }, orderBy: { createdAt: 'desc' }, include: { evidence: true } })
      ?? await this.prisma.adpDocument.findFirst({ where: { planId, kind: 'REX' }, orderBy: { createdAt: 'desc' }, include: { evidence: true } });
    if (!doc) throw new NotFoundException();
    return { file: doc.evidence, data: await this.storage.get(doc.evidence.key) };
  }
  async media(u: AuthUser, planId: string) {
    await this.access.requireAdmin(u);
    const { plan } = await this.load(u, planId);
    await this.ensureMedia(plan);
    const rows = await this.prisma.adpMedium.findMany({ where: { indicator: { planId }, active: true }, orderBy: [{ year: 'asc' }, { position: 'asc' }] });
    return plan.indicators.map((i) => ({ indicatorId: i.id, code: i.code, name: i.name, years: Array.from(new Set(rows.filter((r) => r.indicatorId === i.id).map((r) => r.year))).sort().map((year) => ({ year, names: rows.filter((r) => r.indicatorId === i.id && r.year === year).map((r) => r.name) })) }));
  }
  // ---------- Evaluación de Planificación por indicador (ADP II ajuste 2) ----------
  async saveEval(u: AuthUser, planId: string, raw: unknown) {
    const b = parse(evalBody, raw);
    const { plan, visible, ab, isAdmin } = await this.load(u, planId);
    if (!isAdmin && !visible.some((i) => ab.get(i.id)!.review)) throw new ForbiddenException('No le corresponde evaluar este convenio');
    const ind = visible.find((i) => i.id === b.indicatorId);
    if (!ind) throw new NotFoundException('Indicador no encontrado');
    const delivery = await this.deliveryFor(planId, b.year, b.hito, false);
    if (!delivery) throw new NotFoundException('No hay entrega para ese año e hito');
    const entry = await this.prisma.adpEntry.findUnique({ where: { deliveryId_indicatorId: { deliveryId: delivery.id, indicatorId: b.indicatorId } } });
    if (!entry) throw new NotFoundException('El directivo no ha guardado antecedentes para este indicador');
    const numerator = b.numerator !== undefined ? (b.numerator === '' ? null : Number(String(b.numerator).replace(',', '.'))) : null;
    const denominator = b.denominator !== undefined ? (b.denominator === '' ? null : Number(String(b.denominator).replace(',', '.'))) : null;
    if ((numerator == null) !== (denominator == null)) throw new BadRequestException('Indique el numerador y el denominador obtenidos, o ninguno');
    if (denominator === 0) throw new BadRequestException('El denominador no puede ser 0');
    const result = computeResult(ind.kind, numerator, denominator);
    const is6M = b.hito === '6M';
    const data = is6M
      ? { evalNumerator6M: numerator !== null ? new Prisma.Decimal(numerator) : null, evalDenominator6M: denominator !== null ? new Prisma.Decimal(denominator) : null, evalResult6M: result !== null ? new Prisma.Decimal(result) : null, evalFoundation6M: b.foundation ?? null, evalBy6MId: u.id, evalAt6M: new Date() }
      : { evalNumeratorA: numerator !== null ? new Prisma.Decimal(numerator) : null, evalDenominatorA: denominator !== null ? new Prisma.Decimal(denominator) : null, evalResultA: result !== null ? new Prisma.Decimal(result) : null, evalFoundationA: b.foundation ?? null, evalByAId: u.id, evalAtA: new Date() };
    await this.prisma.adpEntry.update({ where: { id: entry.id }, data });
    await this.audit.record({ actorId: u.id, action: 'adp2.eval.save', entity: 'AdpDelivery', entityId: delivery.id, diff: { indicator: ind.code, hito: b.hito } });
    return this.entry(u, planId, b.indicatorId, String(b.year), b.hito);
  }

  // ---------- Expediente del directivo (ADP II ajuste 5) ----------
  static readonly DOC_KINDS = ['REX_NOMBRAMIENTO', 'REX_CONVENIO', 'REX_CALIFICACION', 'CONVENIO_FIRMADO', 'REX_MODIFICACION', 'DESIGNACION_COMISION', 'ACTA_INFORME', 'OTRO'] as const;
  static readonly DOC_LABEL: Record<string, string> = {
    REX_NOMBRAMIENTO: 'REX de nombramiento', REX_CONVENIO: 'REX del convenio', REX_CALIFICACION: 'REX de calificación', CONVENIO_FIRMADO: 'Convenio firmado',
    REX_MODIFICACION: 'REX de modificación', DESIGNACION_COMISION: 'Designación de la comisión', ACTA_INFORME: 'Acta e informe de evaluación', OTRO: 'Otro antecedente',
  };
  async documents(u: AuthUser, planId: string) {
    const { plan, isAdmin, ab, visible } = await this.load(u, planId);
    if (!isAdmin && !visible.some((i) => ab.get(i.id)!.review)) throw new ForbiddenException();
    const totalYears = yearsOf(iso(plan.periodFrom), iso(plan.periodTo)).length;
    const docs = await this.prisma.adpDocument.findMany({ where: { planId }, include: { evidence: { select: { id: true, filename: true, size: true, contentType: true } } }, orderBy: { createdAt: 'desc' } });
    const view = (x: (typeof docs)[number]) => ({ id: x.id, number: x.number, docDate: x.docDate ? iso(x.docDate) : null, docName: x.docName, file: x.evidence, at: x.createdAt.toISOString() });
    const slot = (kind: string, year: number | null) => {
      const all = docs.filter((x) => (x.kind === kind || (kind === 'REX_CONVENIO' && x.kind === 'REX')) && (x.convYear ?? null) === year);
      return all.length ? { ...view(all[0]), versions: all.slice(1).map(view) } : null;
    };
    const kind_rows = AdpIiService.DOC_KINDS.map((kind) => {
      const needsYear = ['REX_CALIFICACION', 'ACTA_INFORME'].includes(kind);
      return {
        kind, label: AdpIiService.DOC_LABEL[kind] ?? kind, needsYear,
        years: needsYear ? Array.from({ length: totalYears }, (_, k) => ({ convYear: k + 1, label: `Año ${k + 1}`, doc: slot(kind, k + 1) })) : null,
        doc: needsYear ? null : slot(kind, null),
      };
    });    return { planId, owner: plan.owner, title: plan.title, totalYears, rows: kind_rows };
  }
  async documentFile(u: AuthUser, planId: string, docId: string) {
    const { isAdmin, ab, visible } = await this.load(u, planId);
    if (!isAdmin && !visible.some((i) => ab.get(i.id)!.review)) throw new ForbiddenException();
    const doc = await this.prisma.adpDocument.findFirst({ where: { id: docId, planId }, include: { evidence: true } });
    if (!doc) throw new NotFoundException();
    return { file: doc.evidence, data: await this.storage.get(doc.evidence.key) };
  }  async uploadDocument(u: AuthUser, planId: string, raw: unknown, file: Express.Multer.File | undefined) {
    const { plan, isAdmin, ab, visible } = await this.load(u, planId);
    if (!isAdmin && !visible.some((i) => ab.get(i.id)!.review)) throw new ForbiddenException();
    const b = parse(docBody, raw);
    if (!AdpIiService.DOC_KINDS.includes(b.kind as (typeof AdpIiService.DOC_KINDS)[number])) throw new BadRequestException(`Tipo no válido. Válidos: ${AdpIiService.DOC_KINDS.join(', ')}`);
    if (!file?.buffer?.length) throw new BadRequestException('Adjunte el archivo');
    if (file.size > MAX_EVIDENCE) throw new BadRequestException('El archivo supera 10 MB');
    const type = sniffEvidence(file.buffer);
    if (!type) throw new BadRequestException('Formato no permitido. Use PDF, Word, Excel, imagen.');
    const yearKind = ['REX_CALIFICACION', 'ACTA_INFORME'].includes(b.kind);
    const totalYears = yearsOf(iso(plan.periodFrom), iso(plan.periodTo)).length;
    if (yearKind && (!b.convYear || b.convYear > totalYears)) throw new BadRequestException(`Indique el año de convenio (de 1 a ${totalYears}) de este documento`);
    const convYear = yearKind ? b.convYear ?? null : null;
    const filename = safeName(file.originalname ?? 'doc.pdf');
    const key = `planificacion/adp-ii/${plan.code}/docs/${b.kind}-${b.convYear ?? 'g'}-${randomUUID()}-${filename.replace(/ /g, '_')}`;
    await this.storage.put(key, file.buffer, type);
    await this.prisma.$transaction(async (tx) => {
      const evidence = await tx.evidenceFile.create({ data: { key, filename, contentType: type, size: file.size, sha256: sha256(file.buffer), uploadedById: u.id } });
      await tx.adpDocument.create({ data: { planId, kind: b.kind, convYear, number: b.number || null, docDate: b.docDate ? ymd(b.docDate) : null, docName: b.docName || null, evidenceId: evidence.id, uploadedById: u.id } });
      await this.audit.record({ actorId: u.id, action: 'adp2.doc.upload', entity: 'MonitoringPlan', entityId: planId, diff: { kind: b.kind, convYear: b.convYear } }, tx);
    });
    return this.documents(u, planId);
  }

  /** Reemplaza la lista de medios de un indicador y año. Lo que ya tiene archivos no se borra: se desactiva. */
  async setMedia(u: AuthUser, planId: string, raw: unknown) {
    await this.access.requireAdmin(u);
    const b = parse(mediaBody, raw);
    const ind = await this.prisma.monitoringIndicator.findFirst({ where: { id: b.indicatorId, planId, plan: { instrument: 'ADP_II' } } });
    if (!ind) throw new NotFoundException();
    const current = await this.prisma.adpMedium.findMany({ where: { indicatorId: b.indicatorId, year: b.year } });
    await this.prisma.$transaction(async (tx) => {
      // Se liberan las posiciones actuales para no chocar con la clave única; los medios con archivos nunca se borran.
      for (const [k, m] of current.entries()) await tx.adpMedium.update({ where: { id: m.id }, data: { position: -(k + 1), active: false } });
      const used = new Set<string>();
      const finalIds: string[] = [];
      for (const name of b.names) {
        const found = current.find((m) => m.name === name && !used.has(m.id));
        if (found) { used.add(found.id); finalIds.push(found.id); } else finalIds.push((await tx.adpMedium.create({ data: { indicatorId: b.indicatorId, year: b.year, position: 100_000 + finalIds.length, name, active: false } })).id);
      }
      for (const [k, id] of finalIds.entries()) await tx.adpMedium.update({ where: { id }, data: { position: k, active: true } });
      await this.audit.record({ actorId: u.id, action: 'adp2.media.set', entity: 'MonitoringIndicator', entityId: b.indicatorId, diff: { year: b.year, count: b.names.length } }, tx);
    });
    return { ok: true };
  }
}

@Controller('api/v1/planning/adp-ii')
export class AdpIiController {
  constructor(private readonly svc: AdpIiService) {}
  private static pdf(res: Response, f: { file: { contentType: string; filename: string }; data: Buffer }) {
    res.setHeader('Content-Type', f.file.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${f.file.filename.replace(/"/g, '')}"`);
    res.send(f.data);
  }
  @Get('plans') plans(@CurrentUser() u: AuthUser) { return this.svc.convenios(u); }
  @Get('plans/:id') cover(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Query('year') year?: string, @Query('hito') hito?: string) { return this.svc.cover(u, id, year, hito); }
  @Get('plans/:id/calificacion') calificacion(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Query('year') year?: string, @Query('hito') hito?: string) { return this.svc.calificacion(u, id, year, hito); }
  @Get('plans/:id/calificacion/pdf') async calificacionPdf(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response, @Query('year') year?: string, @Query('hito') hito?: string) { AdpIiController.pdf(res, await this.svc.calificacionPdf(u, id, year, hito)); }
  @Post('plans/:id/calificacion/send') @HttpCode(200) sendProposal(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.sendProposal(u, id, b); }
  @Post('matriz') @HttpCode(200) @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_EVIDENCE } }))
  matriz(@CurrentUser() u: AuthUser, @Body() b: { apply?: string }, @UploadedFile() f: Express.Multer.File | undefined) { return this.svc.importMatriz(u, b?.apply === 'true', f); }  @Get('plans/:id/media') media(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.media(u, id); }
  @Post('plans/:id/media') @HttpCode(200) setMedia(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.setMedia(u, id, b); }
  @Post('plans/:id/indicators/:ind/eval') @HttpCode(200) eval(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.saveEval(u, id, { ...b as object, indicatorId: ind }); }
  @Get('plans/:id/documents') docs(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.documents(u, id); }
  @Get('plans/:id/documents/:docId/file') async docFile(@Param('id', ParseUUIDPipe) id: string, @Param('docId', ParseUUIDPipe) docId: string, @CurrentUser() u: AuthUser, @Res() res: Response) { AdpIiController.pdf(res, await this.svc.documentFile(u, id, docId)); }
  @Post('plans/:id/documents') @HttpCode(201) @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_EVIDENCE } }))
  uploadDoc(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown, @UploadedFile() f: Express.Multer.File | undefined) { return this.svc.uploadDocument(u, id, b, f); }
  @Post('plans/:id/rex') @HttpCode(200) @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_EVIDENCE } }))
  setRex(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown, @UploadedFile() f: Express.Multer.File | undefined) { return this.svc.setRex(u, id, b, f); }
  @Get('plans/:id/rex') async rex(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response) { AdpIiController.pdf(res, await this.svc.rex(u, id)); }
  @Get('plans/:id/indicators/:ind/sheet') sheet(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @CurrentUser() u: AuthUser, @Query('year') year?: string) { return this.svc.sheet(u, id, ind, year); }
  @Get('plans/:id/indicators/:ind/entry') entry(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @CurrentUser() u: AuthUser, @Query('year') year?: string, @Query('hito') hito?: string) { return this.svc.entry(u, id, ind, year, hito); }
  @Post('plans/:id/indicators/:ind/entry') @HttpCode(200) save(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.saveEntry(u, id, ind, b); }
  @Post('plans/:id/indicators/:ind/files') @HttpCode(200) @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_EVIDENCE } }))
  upload(@Param('id', ParseUUIDPipe) id: string, @Param('ind', ParseUUIDPipe) ind: string, @CurrentUser() u: AuthUser, @Body() b: unknown, @UploadedFile() f: Express.Multer.File | undefined) { return this.svc.uploadFile(u, id, ind, b, f); }
  @Get('files/:fileId') async file(@Param('fileId', ParseUUIDPipe) fileId: string, @CurrentUser() u: AuthUser, @Res() res: Response) { AdpIiController.pdf(res, await this.svc.download(u, fileId)); }
  @Post('plans/:id/reopen') @HttpCode(200) reopen(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.reopen(u, id, b); }
  @Post('plans/:id/send') @HttpCode(200) send(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.send(u, id, b); }
  @Post('plans/:id/review') @HttpCode(200) review(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.review(u, id, b); }
}

@Module({ controllers: [AdpIiController], providers: [AdpIiService] })
export class AdpIiModule {}
