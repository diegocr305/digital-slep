import {
  BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query, Res,
  UnprocessableEntityException, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { z } from 'zod';
import { readWorkbook } from '../assets/etl/xlsx-reader';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../auth/auth';
import { MAX_EVIDENCE, safeName, sniffEvidence } from '../common/evidence';
import { parse } from '../common/zod';
import { PrismaService } from '../prisma/prisma.service';
import { DOCUMENT_STORAGE, DocumentStorage, sha256 } from '../storage/storage';
import { planAdpEe } from './etl/adp-ee-etl';
import { renderAdpFicha } from './adp-ficha.pdf';
import { PlanningAccess } from './planning-access';

const slugName = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const day = (s: string) => new Date(`${s}T00:00:00Z`);
export const COMMISSION_RESULTS = ['Cumple', 'Cumple parcialmente', 'No cumple'] as const;

const baseRecord = z.object({ year: z.coerce.number().int().min(2000).max(2200) });
const medioBody = baseRecord.extend({ type: z.literal('MEDIO'), verifierId: z.string().uuid(), loaded: z.enum(['true', 'false']), comment: z.string().trim().max(2000).optional() });
const acompBody = baseRecord.extend({
  type: z.literal('ACOMPANAMIENTO'), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), comment: z.string().trim().min(5).max(4000),
  commitment: z.string().trim().max(2000).optional(), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
});
const comisionBody = baseRecord.extend({ type: z.literal('COMISION'), result: z.enum(COMMISSION_RESULTS), observations: z.string().trim().max(4000).optional() });
const recordBody = z.discriminatedUnion('type', [medioBody, acompBody, comisionBody]);

@Injectable()
export class AdpEeService {
  constructor(
    private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly access: PlanningAccess,
    @Inject(DOCUMENT_STORAGE) private readonly storage: DocumentStorage,
  ) {}

  /** Vista previa o carga de convenios desde la base de la unidad (xlsx). Los convenios ya cargados no se tocan. */
  async importAgreements(buffer: Buffer, actor: AuthUser, dryRun: boolean) {
    const plan = planAdpEe(await readWorkbook(buffer));
    const findings = [...plan.findings];
    const existing = new Set((await this.prisma.adpAgreement.findMany({ select: { sourceKey: true } })).map((a) => a.sourceKey));
    const schools = new Map((await this.prisma.school.findMany({ include: { directors: { where: { endedAt: null }, include: { user: { select: { fullName: true } } } } } })).map((s) => [s.rbd, s]));
    const rows = plan.agreements.map((a) => {
      const s = schools.get(a.rbd);
      if (!s) findings.push({ severity: 'warning', code: 'ESTABLECIMIENTO_NUEVO', message: `${a.school}: el RBD ${a.rbd} no está en el directorio; se crea sin director. Cargue el directorio primero.`, ref: a.sourceKey });
      else if (s.directors[0] && a.status === 'EN_SEGUIMIENTO' && slugName(s.directors[0].user.fullName) !== slugName(a.director))
        findings.push({ severity: 'warning', code: 'DIRECTOR_DISTINTO_AL_VIGENTE', message: `${a.school}: el convenio es de ${a.director} y el director vigente del directorio es otra persona.`, ref: a.sourceKey });
      return {
        key: a.sourceKey, school: a.school, director: a.director, startYear: a.startYear, status: a.status, indicators: a.indicators.length,
        verifiers: a.indicators.reduce((n, i) => n + i.verifiers.length, 0), action: existing.has(a.sourceKey) ? 'existente' : 'crear',
      };
    });
    const summary = { ...plan.summary, errors: findings.filter((f) => f.severity === 'error').length, warnings: findings.filter((f) => f.severity === 'warning').length, crear: rows.filter((r) => r.action === 'crear').length, existentes: rows.filter((r) => r.action === 'existente').length };
    const result = { dryRun, applied: false, summary, findings, rows };
    if (dryRun) return result;
    if (summary.errors) throw new UnprocessableEntityException({ code: 'ETL_HAS_ERRORS', message: 'Corrija los errores antes de importar', ...result });
    await this.prisma.$transaction(async (tx) => {
      for (const a of plan.agreements) {
        if (existing.has(a.sourceKey)) continue;
        const school = await tx.school.upsert({ where: { rbd: a.rbd }, create: { rbd: a.rbd, name: a.school }, update: {} });
        await tx.adpAgreement.create({
          data: {
            schoolId: school.id, sourceKey: a.sourceKey, directorName: a.director, startYear: a.startYear, startDate: day(a.startDate), endDate: day(a.endDate), status: a.status, statusNote: a.statusNote,
            indicators: {
              create: a.indicators.map((i) => ({
                position: i.position, area: i.area, objective: i.objective, name: i.name, formula: i.formula, goals: i.goals, weight: i.weight, weightRaw: i.weightRaw, assumptions: i.assumptions,
                verifiers: { create: i.verifiers.map((v) => ({ number: v.number, medium: v.medium, technicalNote: v.technicalNote, provisions: v.provisions })) },
              })),
            },
          },
        });
      }
      await this.audit.record({ actorId: actor.id, action: 'planning.adp-ee.import', entity: 'AdpAgreement', diff: summary as unknown as Prisma.InputJsonValue }, tx);
    }, { timeout: 120_000, maxWait: 10_000 });
    return { ...result, applied: true };
  }

  async list(user: AuthUser) {
    const rbds = await this.access.visibleRbds(user, 'ADP_EE');
    if (rbds && !rbds.length) throw new ForbiddenException();
    const rows = await this.prisma.adpAgreement.findMany({
      where: rbds ? { school: { rbd: { in: rbds } } } : {}, orderBy: [{ school: { name: 'asc' } }, { startYear: 'desc' }],
      include: { school: { select: { rbd: true, name: true } }, _count: { select: { indicators: true } } },
    });
    return rows.map((a) => ({
      id: a.id, rbd: a.school.rbd, school: a.school.name, director: a.directorName, startDate: a.startDate, endDate: a.endDate, startYear: a.startYear,
      status: a.status, statusNote: a.statusNote, indicators: a._count.indicators,
    }));
  }

  private async load(user: AuthUser, id: string) {
    const a = await this.prisma.adpAgreement.findUnique({
      where: { id },
      include: {
        school: { include: { directors: { where: { endedAt: null }, include: { user: { select: { fullName: true } } }, take: 1 } } },
        indicators: { orderBy: { position: 'asc' }, include: { verifiers: { orderBy: { number: 'asc' } } } },
      },
    });
    if (!a) throw new NotFoundException();
    const { roles, grants } = await this.access.rolesOn(user, 'ADP_EE', a.school.rbd);
    if (!roles.size) throw new NotFoundException(); // no revela que existe
    return { a, roles, grants };
  }

  async get(user: AuthUser, id: string, yearParam?: number) {
    const { a, roles, grants } = await this.load(user, id);
    const lastYear = a.endDate.getUTCFullYear();
    const years: number[] = [];
    for (let y = a.startYear; y <= lastYear; y++) years.push(y);
    const year = yearParam && years.includes(yearParam) ? yearParam : years.includes(new Date().getUTCFullYear()) ? new Date().getUTCFullYear() : years[0];
    const records = await this.prisma.adpRecord.findMany({
      where: { agreementId: id, year }, orderBy: { createdAt: 'asc' },
      include: { author: { select: { fullName: true } }, evidence: { select: { id: true, filename: true, size: true } }, },
    });
    const view = (r: (typeof records)[number]) => ({ id: r.id, type: r.type, verifierId: r.verifierId, data: r.data, author: r.author.fullName, at: r.createdAt, evidence: r.evidence, previousId: r.previousId });
    const current = new Map<string, (typeof records)[number]>();
    for (const r of records) current.set(r.type === 'ACOMPANAMIENTO' ? r.id : `${r.type}:${r.verifierId ?? ''}`, r);
    const cur = [...current.values()];
    const idx = year - a.startYear;
    const canWrite = roles.has('administrador') || roles.has('coordinacion');
    const canEvaluate = roles.has('administrador') || grants.some((g) => g.role === 'comision' && g.canEvaluate && (g.reference as { year?: number } | null)?.year === year);
    return {
      id: a.id, rbd: a.school.rbd, school: a.school.name, director: a.directorName, currentDirector: a.school.directors[0]?.user.fullName ?? null,
      startDate: a.startDate, endDate: a.endDate, status: a.status, statusNote: a.statusNote, years, year, managementYear: idx + 1,
      abilities: { writeMedia: canWrite, writeAccompaniment: canWrite, evaluate: canEvaluate },
      indicators: a.indicators.map((i) => ({
        id: i.id, position: i.position, area: i.area, objective: i.objective, name: i.name, formula: i.formula, goals: i.goals, goal: i.goals[idx] ?? null,
        weight: i.weight ? Number(i.weight) : null, weightRaw: i.weightRaw, assumptions: i.assumptions,
        verifiers: i.verifiers.map((v) => ({ id: v.id, number: v.number, medium: v.medium, technicalNote: v.technicalNote, provisions: v.provisions, current: cur.filter((r) => r.type === 'MEDIO' && r.verifierId === v.id).map(view)[0] ?? null })),
      })),
      accompaniment: cur.filter((r) => r.type === 'ACOMPANAMIENTO').map(view).reverse(),
      commission: cur.filter((r) => r.type === 'COMISION').map(view)[0] ?? null,
      history: records.map(view).reverse(),
      canEditIndicators: roles.has('administrador'),
      quality: this.quality(a.indicators),
    };
  }

  /** Observaciones de calidad del convenio tal como vino de la base: metas vacías y ponderaciones que no suman 100 %. */
  private quality(indicators: { position: number; goals: string[]; weight: Prisma.Decimal | null }[]) {
    const weights = indicators.map((i) => (i.weight == null ? null : Number(i.weight)));
    const sum = Math.round(weights.reduce<number>((n, w) => n + (w ?? 0), 0) * 10000) / 100;
    const out: string[] = [];
    const noGoals = indicators.filter((i) => !i.goals.some((g) => g.trim())).map((i) => i.position);
    if (noGoals.length) out.push(`Indicador(es) sin metas: ${noGoals.join(', ')}.`);
    if (weights.every((w) => w == null)) out.push('El convenio no tiene ponderaciones informadas.');
    else if (Math.abs(sum - 100) > 0.1) out.push(`Las ponderaciones suman ${sum} %, no 100 %.`);
    return { issues: out, weightSum: weights.some((w) => w != null) ? sum : null };
  }

  /** Corrige metas por año o ponderación de un indicador (solo administración). Queda en la auditoría con el valor anterior. */
  async updateIndicator(user: AuthUser, agreementId: string, indicatorId: string, raw: unknown) {
    const { roles } = await this.load(user, agreementId);
    if (!roles.has('administrador')) throw new ForbiddenException('Solo la administración corrige metas y ponderaciones');
    const b = parse(z.object({
      goals: z.array(z.string().trim().max(500)).max(5).optional(),
      weight: z.number().min(0).max(100).nullable().optional(),
      reason: z.string().trim().min(10, 'Indique el respaldo de la corrección (mínimo 10 caracteres, p. ej. «convenio firmado, página 4»)').max(500),
    }), raw);
    const ind = await this.prisma.adpIndicator.findFirst({ where: { id: indicatorId, agreementId } });
    if (!ind) throw new NotFoundException();
    const data: Prisma.AdpIndicatorUpdateInput = {};
    if (b.goals) data.goals = [...b.goals, '', '', '', '', ''].slice(0, 5);
    if (b.weight !== undefined) { data.weight = b.weight == null ? null : Math.round(b.weight * 100) / 10000; data.weightRaw = b.weight == null ? null : `${b.weight}%`; }
    await this.prisma.adpIndicator.update({ where: { id: indicatorId }, data });
    await this.audit.record({
      actorId: user.id, action: 'planning.adp-ee.indicator.update', entity: 'AdpIndicator', entityId: indicatorId,
      diff: { reason: b.reason, before: { goals: ind.goals, weight: ind.weight == null ? null : Number(ind.weight) }, after: { goals: b.goals ?? null, weight: b.weight ?? null } } as Prisma.InputJsonValue,
    });
    return { id: indicatorId };
  }

  /** Historial completo del convenio (todos los años) en CSV para Excel. */
  async exportCsv(user: AuthUser, id: string) {
    const { a } = await this.load(user, id);
    const records = await this.prisma.adpRecord.findMany({ where: { agreementId: id }, orderBy: [{ year: 'asc' }, { createdAt: 'asc' }], include: { author: { select: { fullName: true } }, evidence: { select: { filename: true } } } });
    const verifiers = new Map(a.indicators.flatMap((i) => i.verifiers.map((v) => [v.id, `${i.position}.${v.number} ${v.medium}`] as [string, string])));
    const TYPE: Record<string, string> = { MEDIO: 'Medio de verificación', ACOMPANAMIENTO: 'Acompañamiento UATP', COMISION: 'Evaluación de comisión' };
    const cell = (v: unknown) => { const s = String(v ?? '').replace(/\r?\n/g, ' '); return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
    const head = ['Establecimiento', 'RBD', 'Director/a', 'Año', 'Fecha de registro', 'Tipo', 'Medio de verificación', 'Detalle', 'Quién registra', 'Respaldo'];
    const lines = records.map((r) => {
      const d = (r.data ?? {}) as Record<string, unknown>;
      const detail = r.type === 'MEDIO' ? `${d.loaded ? 'Con carga' : 'Sin carga'}${d.comment ? ` · ${d.comment}` : ''}`
        : r.type === 'ACOMPANAMIENTO' ? `${d.date ?? ''} · ${d.comment ?? ''}${d.commitment ? ` · Compromiso: ${d.commitment}${d.dueDate ? ` (${d.dueDate})` : ''}` : ''}`
          : `${d.result ?? ''}${d.observations ? ` · ${d.observations}` : ''}${d.resolution ? ` · ${d.resolution}` : ''}`;
      return [a.school.name, a.school.rbd, a.directorName, r.year, r.createdAt.toISOString().slice(0, 16).replace('T', ' '), TYPE[r.type] ?? r.type, r.verifierId ? verifiers.get(r.verifierId) ?? '' : '', detail, r.author.fullName, r.evidence?.filename ?? ''].map(cell).join(';');
    });
    await this.audit.record({ actorId: user.id, action: 'planning.adp-ee.export', entity: 'AdpAgreement', entityId: id });
    return { name: `historial-adp-${a.school.rbd}-${a.startYear}.csv`, text: `\uFEFF${[head.map(cell).join(';'), ...lines].join('\r\n')}\r\n` };
  }

  /** Ficha de revisión del convenio para un año de gestión (PDF): metas del año, estado de cada medio, bitácora y evaluación. */
  async fichaPdf(user: AuthUser, id: string, year?: number) {
    const d = await this.get(user, id, year);
    const pdf = await renderAdpFicha(d);
    await this.audit.record({ actorId: user.id, action: 'planning.adp-ee.ficha', entity: 'AdpAgreement', entityId: id, diff: { year: d.year } });
    return { name: `ficha-adp-${d.rbd}-${d.year}.pdf`, pdf };
  }

  async createRecord(user: AuthUser, id: string, body: unknown, file: Express.Multer.File | undefined) {
    const input = parse(recordBody, body);
    const { a, roles, grants } = await this.load(user, id);
    const years = a.endDate.getUTCFullYear();
    if (input.year < a.startYear || input.year > years) throw new BadRequestException('El año está fuera de la vigencia del convenio');
    if (a.status === 'CERRADO') throw new BadRequestException('El convenio está cerrado');
    const canWrite = roles.has('administrador') || roles.has('coordinacion');
    let data: Prisma.InputJsonValue;
    let verifierId: string | null = null;
    if (input.type === 'COMISION') {
      const ok = roles.has('administrador') || grants.some((g) => g.role === 'comision' && g.canEvaluate && (g.reference as { year?: number } | null)?.year === input.year);
      if (!ok) throw new ForbiddenException('No tiene habilitada la evaluación de comisión para ese año');
      const ref = grants.find((g) => g.role === 'comision')?.reference as { number?: string } | null;
      data = { result: input.result, observations: input.observations ?? null, resolution: ref?.number ?? null };
    } else {
      if (!canWrite) throw new ForbiddenException();
      if (input.type === 'MEDIO') {
        const v = await this.prisma.adpVerifier.findFirst({ where: { id: input.verifierId, indicator: { agreementId: id } }, select: { id: true } });
        if (!v) throw new BadRequestException('El medio de verificación no pertenece al convenio');
        verifierId = v.id;
        data = { loaded: input.loaded === 'true', comment: input.comment ?? null };
      } else data = { date: input.date, comment: input.comment, commitment: input.commitment || null, dueDate: input.dueDate || null };
    }
    if (file && input.type === 'COMISION') throw new BadRequestException('La evaluación de comisión no lleva archivo');
    let evidenceId: string | null = null;
    if (file?.buffer?.length) {
      if (file.size > MAX_EVIDENCE) throw new BadRequestException('El archivo supera 10 MB');
      const type = sniffEvidence(file.buffer);
      if (!type) throw new BadRequestException('Formato no permitido. Use PDF, Word, Excel, PowerPoint, PNG o JPG');
      const name = safeName(file.originalname ?? 'archivo');
      const key = `planificacion/adp-ee/${id}/${randomUUID()}-${name.replace(/ /g, '_')}`;
      await this.storage.put(key, file.buffer, type);
      evidenceId = (await this.prisma.evidenceFile.create({ data: { key, filename: name, contentType: type, size: file.size, sha256: sha256(file.buffer), uploadedById: user.id } })).id;
    }
    const prev = input.type === 'ACOMPANAMIENTO' ? null : await this.prisma.adpRecord.findFirst({ where: { agreementId: id, year: input.year, type: input.type, verifierId }, orderBy: { createdAt: 'desc' }, select: { id: true, evidenceId: true } });
    // Un nuevo registro del mismo medio conserva el respaldo anterior si no se adjunta otro.
    if (!evidenceId && input.type === 'MEDIO' && prev?.evidenceId) evidenceId = prev.evidenceId;
    const rec = await this.prisma.adpRecord.create({ data: { agreementId: id, year: input.year, type: input.type, verifierId, previousId: prev?.id ?? null, authorId: user.id, data, evidenceId } });
    await this.audit.record({ actorId: user.id, action: `planning.adp-ee.${input.type.toLowerCase()}`, entity: 'AdpRecord', entityId: rec.id, diff: { agreement: a.sourceKey, year: input.year } });
    return { id: rec.id };
  }

  async download(user: AuthUser, agreementId: string, evidenceId: string) {
    await this.load(user, agreementId);
    const e = await this.prisma.evidenceFile.findFirst({ where: { id: evidenceId, records: { some: { agreementId } } } });
    if (!e) throw new NotFoundException();
    return { file: e, data: await this.storage.get(e.key) };
  }
}

@Controller('api/v1/planning/adp-ee')
export class AdpEeController {
  constructor(private readonly svc: AdpEeService, private readonly access: PlanningAccess) {}

  /** Base de convenios (.xlsx, campo "file"). ?dryRun=true (por defecto) solo simula. */
  @Post('import') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async import(@UploadedFile() f: Express.Multer.File | undefined, @Query('dryRun') dryRun: string | undefined, @CurrentUser() u: AuthUser) {
    await this.access.requireAdmin(u);
    if (!f?.buffer?.length) throw new BadRequestException('Adjunte la base de convenios (.xlsx)');
    if (f.buffer.subarray(0, 2).toString('latin1') !== 'PK') throw new BadRequestException('El archivo debe ser un Excel .xlsx');
    return this.svc.importAgreements(f.buffer, u, dryRun !== 'false');
  }

  @Get('agreements') list(@CurrentUser() u: AuthUser) { return this.svc.list(u); }
  @Post('agreements/:id/indicators/:indicatorId') @HttpCode(200)
  updateIndicator(@Param('id', ParseUUIDPipe) id: string, @Param('indicatorId', ParseUUIDPipe) ind: string, @Body() b: unknown, @CurrentUser() u: AuthUser) {
    return this.svc.updateIndicator(u, id, ind, b);
  }
  @Get('agreements/:id/export')
  async export(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.exportCsv(u, id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.send(f.text);
  }
  @Get('agreements/:id/ficha')
  async ficha(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response, @Query('year') year?: string) {
    const f = await this.svc.fichaPdf(u, id, year ? Number(year) : undefined);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.send(f.pdf);
  }
  @Get('agreements/:id') get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Query('year') year?: string) { return this.svc.get(u, id, year ? Number(year) : undefined); }

  /** Registro nuevo (inmutable). Multipart: campos del registro y, opcionalmente, "file" como respaldo. */
  @Post('agreements/:id/records') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_EVIDENCE } }))
  record(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @UploadedFile() f: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.createRecord(u, id, body, f);
  }

  @Get('agreements/:id/evidence/:evidenceId')
  async evidence(@Param('id', ParseUUIDPipe) id: string, @Param('evidenceId', ParseUUIDPipe) evidenceId: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const { file, data } = await this.svc.download(u, id, evidenceId);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename.replace(/"/g, '')}"`);
    res.send(data);
  }
}

@Module({ controllers: [AdpEeController], providers: [AdpEeService] })
export class AdpEeModule {}
