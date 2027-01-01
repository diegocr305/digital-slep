/**
 * Calendario de actividades del equipo de Planificación.
 * - Actividades propias (reuniones, compromisos, plazos internos): las crea y edita la administración de Planificación.
 * - Plazos de los instrumentos: se calculan a partir de lo ya cargado (CDC: plazo mensual y cierre; demás planes: los cortes con plazo). No se guardan, no se editan.
 * - Feriados: de la tabla de feriados de la plataforma.
 */
import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../auth/auth';
import { parse } from '../common/zod';
import { PrismaService } from '../prisma/prisma.service';
import { monthDeadline, settingsOf } from './cdc.module';
import { PlanningAccess } from './planning-access';
export const CATEGORIES = ['PMG', 'CDC', 'PAL', 'PEL', 'ADP_EE', 'ADP_II', 'FH', 'INTERNA', 'OTROS'] as const;
export const KINDS = ['ACTIVIDAD', 'REUNION', 'PLAZO', 'HITO'] as const;
export const STATUSES = ['PENDIENTE', 'EN_CURSO', 'COMPLETADA', 'CANCELADA'] as const;
const MAX_RANGE_DAYS = 400;
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const day = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
const time = z.union([z.literal(''), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida (hh:mm)')]).optional();
const activityBody = z.object({
  title: z.string().trim().min(1, 'Escriba el nombre de la actividad').max(200),
  startDate: z.string().refine(isDate, 'Fecha de inicio inválida'),
  endDate: z.string().refine(isDate, 'Fecha de término inválida'),
  startTime: time, endTime: time,
  category: z.enum(CATEGORIES).default('INTERNA'), kind: z.enum(KINDS).default('ACTIVIDAD'), status: z.enum(STATUSES).default('PENDIENTE'),
  responsible: z.string().trim().max(200).optional(), place: z.string().trim().max(300).optional(), notes: z.string().trim().max(2000).optional(),
}).refine((b) => b.endDate >= b.startDate, { message: 'La fecha de término no puede ser anterior a la de inicio', path: ['endDate'] })
  .refine((b) => !b.startTime || !b.endTime || b.startDate !== b.endDate || b.endTime >= b.startTime, { message: 'La hora de término no puede ser anterior a la de inicio', path: ['endTime'] });
type ActivityBody = z.infer<typeof activityBody>;
export type AutoItem = { id: string; title: string; date: string; category: string; kind: 'PLAZO'; source: string; to: string };
const ROUTE: Record<string, string> = { ADP_EE: 'adp-ee', ADP_II: 'adp-ii' };
const view = (a: { id: string; title: string; startDate: Date; endDate: Date; startTime: string | null; endTime: string | null; category: string; kind: string; status: string; responsible: string | null; place: string | null; notes: string | null; createdByName: string | null }) => ({
  id: a.id, title: a.title, startDate: day(a.startDate), endDate: day(a.endDate), startTime: a.startTime, endTime: a.endTime, category: a.category, kind: a.kind, status: a.status,
  responsible: a.responsible, place: a.place, notes: a.notes, createdBy: a.createdByName,
});
const data = (b: ActivityBody) => ({
  title: b.title, startDate: asDate(b.startDate), endDate: asDate(b.endDate), startTime: b.startTime || null, endTime: b.endTime || null, category: b.category, kind: b.kind, status: b.status,
  responsible: b.responsible || null, place: b.place || null, notes: b.notes || null,
});
@Injectable()
export class CalendarService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly access: PlanningAccess) {}
  private range(from?: string, to?: string) {
    if (!from || !to || !isDate(from) || !isDate(to) || to < from) throw new BadRequestException('Indique el rango de fechas (desde y hasta, aaaa-mm-dd)');
    if ((asDate(to).getTime() - asDate(from).getTime()) / 86400000 > MAX_RANGE_DAYS) throw new BadRequestException('El rango es demasiado largo');
    return { from, to };
  }
  /** Plazos de los instrumentos, calculados de lo que ya está cargado. */
  private async automatic(from: string, to: string): Promise<AutoItem[]> {
    const plans = await this.prisma.monitoringPlan.findMany({ where: { status: 'VIGENTE' }, select: { id: true, code: true, instrument: true, periods: true, periodFrom: true, meta: true } });
    const out: AutoItem[] = [];
    const push = (i: AutoItem) => { if (i.date >= from && i.date <= to) out.push(i); };
    for (const p of plans) {
      const periods = (Array.isArray(p.periods) ? p.periods : []) as { key: string; label: string; due?: string }[];
      const category = (CATEGORIES as readonly string[]).includes(p.instrument) ? p.instrument : 'OTROS';
      if (p.instrument === 'CDC') {
        const cfg = settingsOf(p);
        const to0 = `/planificacion/cdc?plan=${p.id}`;
        for (const x of periods) push({ id: `${p.id}:${x.key}`, title: `CDC: plazo del reporte de ${x.label}`, date: monthDeadline(x.key, cfg.reportDeadlineDay), category, kind: 'PLAZO', source: p.code, to: to0 });
        push({ id: `${p.id}:cierre`, title: `CDC: cierre de antecedentes ${p.code}`, date: cfg.closingDate, category, kind: 'PLAZO', source: p.code, to: `${to0}&tab=convenio` });
      } else {
        for (const x of periods) if (x.due) push({ id: `${p.id}:${x.key}`, title: `${p.code}: ${x.label}`, date: x.due, category, kind: 'PLAZO', source: p.code, to: `/planificacion/${ROUTE[p.instrument] ?? p.instrument.toLowerCase()}` });
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  }
  async list(u: AuthUser, from?: string, to?: string) {
    await this.access.requireAdmin(u);
    const r = this.range(from, to);
    const [acts, holidays, automatic] = await Promise.all([
      this.prisma.planningActivity.findMany({ where: { startDate: { lte: asDate(r.to) }, endDate: { gte: asDate(r.from) } }, orderBy: [{ startDate: 'asc' }, { startTime: 'asc' }, { title: 'asc' }] }),
      this.prisma.holiday.findMany({ where: { date: { gte: asDate(r.from), lte: asDate(r.to) } }, orderBy: { date: 'asc' } }),
      this.automatic(r.from, r.to),
    ]);
    return { activities: acts.map(view), automatic, holidays: holidays.map((h) => ({ date: day(h.date), name: h.name })) };
  }
  async create(u: AuthUser, raw: unknown) {
    await this.access.requireAdmin(u);
    const b = parse(activityBody, raw);
    const a = await this.prisma.planningActivity.create({ data: { ...data(b), createdById: u.id, createdByName: u.fullName } });
    await this.audit.record({ actorId: u.id, action: 'planning.calendar.create', entity: 'PlanningActivity', entityId: a.id, diff: { title: a.title, startDate: b.startDate } });
    return view(a);
  }
  async update(u: AuthUser, id: string, raw: unknown) {
    await this.access.requireAdmin(u);
    const b = parse(activityBody, raw);
    if (!(await this.prisma.planningActivity.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException();
    const a = await this.prisma.planningActivity.update({ where: { id }, data: data(b) });
    await this.audit.record({ actorId: u.id, action: 'planning.calendar.update', entity: 'PlanningActivity', entityId: id, diff: { title: a.title, status: a.status } });
    return view(a);
  }
  async remove(u: AuthUser, id: string) {
    await this.access.requireAdmin(u);
    const a = await this.prisma.planningActivity.findUnique({ where: { id } });
    if (!a) throw new NotFoundException();
    await this.prisma.planningActivity.delete({ where: { id } });
    await this.audit.record({ actorId: u.id, action: 'planning.calendar.delete', entity: 'PlanningActivity', entityId: id, diff: { title: a.title } });
    return { ok: true };
  }
}
@Controller('api/v1/planning/calendar')
export class CalendarController {
  constructor(private readonly svc: CalendarService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string) { return this.svc.list(u, from, to); }
  @Post('activities') @HttpCode(200) create(@Body() body: unknown, @CurrentUser() u: AuthUser) { return this.svc.create(u, body); }
  @Put('activities/:id') update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) { return this.svc.update(u, id, body); }
  @Delete('activities/:id') remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.remove(u, id); }
}
@Module({ controllers: [CalendarController], providers: [CalendarService], exports: [CalendarService] })
export class CalendarModule {}