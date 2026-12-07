import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Calendar, DEFAULT_WINDOWS, addBusinessMinutes, businessMinutesBetween } from './business-time';
import { DEFAULT_SLA } from './tickets.defaults';

export const PRIORITIES = ['BAJA', 'MEDIA', 'ALTA', 'URGENTE'] as const;
export type Priority = (typeof PRIORITIES)[number];
/** «Por vencer»: faltan menos de 2 horas de reloj para el plazo. */
export const SOON_MS = 2 * 3_600_000;

export interface SlaPolicy { firstResponseMin: number; resolutionMin: number }
type CatLike = { useOwnSla: boolean; slaHours: number };
type TicketLike = { id?: string; createdAt: Date; queueId: string; priority: string; slaPausedAt: Date | null; slaPausedMin: number; firstResponseAt: Date | null };

/**
 * Plazos de la mesa de ayuda: horario de atención por cola, feriados (los mismos de Gestión de Personas) y política por prioridad.
 * Los plazos corren solo en horario hábil y se detienen mientras se espera la respuesta de quien solicita.
 */
@Injectable()
export class TicketSlaService {
  constructor(private readonly prisma: PrismaService) {}

  async calendarFor(queueId: string, now = new Date()): Promise<Calendar> {
    const [hours, holidays] = await Promise.all([
      this.prisma.ticketHours.findMany({ where: { queueId } }),
      this.prisma.holiday.findMany({ where: { date: { gte: new Date(now.getTime() - 400 * 86_400_000), lte: new Date(now.getTime() + 800 * 86_400_000) } }, select: { date: true } }),
    ]);
    return {
      windows: hours.length ? new Map(hours.map((h) => [h.weekday, { startMin: h.startMin, endMin: h.endMin }])) : new Map(DEFAULT_WINDOWS),
      holidays: new Set(holidays.map((h) => h.date.toISOString().slice(0, 10))),
    };
  }

  /** Política de la cola para una prioridad; si no está configurada, la propuesta provisoria. */
  async policyFor(queueId: string, priority: string): Promise<SlaPolicy & { isDefault: boolean }> {
    const row = await this.prisma.ticketSla.findUnique({ where: { queueId_priority: { queueId, priority } } });
    if (row) return { firstResponseMin: row.firstResponseMin, resolutionMin: row.resolutionMin, isDefault: false };
    const d = DEFAULT_SLA.find((x) => x.priority === priority) ?? DEFAULT_SLA[2];
    return { firstResponseMin: d.firstResponseMin, resolutionMin: d.resolutionMin, isDefault: true };
  }

  /** Minutos hábiles para resolver: los de la categoría si tiene plazo propio, o los de la política. */
  resolutionMinutes(policy: SlaPolicy, cat: CatLike) { return cat.useOwnSla ? cat.slaHours * 60 : policy.resolutionMin; }

  /** Vencimientos de un ticket a partir de su creación, sumando lo ya pausado. */
  async dueDates(t: Pick<TicketLike, 'createdAt' | 'queueId' | 'priority' | 'slaPausedMin'>, cat: CatLike, cal?: Calendar) {
    const c = cal ?? (await this.calendarFor(t.queueId));
    const p = await this.policyFor(t.queueId, t.priority);
    return {
      firstResponseDueAt: addBusinessMinutes(t.createdAt, p.firstResponseMin + t.slaPausedMin, c),
      slaDueAt: addBusinessMinutes(t.createdAt, this.resolutionMinutes(p, cat) + t.slaPausedMin, c),
    };
  }

  /** Al salir de «Esperando respuesta»: suma lo pausado y corre los vencimientos. */
  async resume(t: TicketLike, cat: CatLike, now: Date) {
    if (!t.slaPausedAt) return {};
    const cal = await this.calendarFor(t.queueId, now);
    const pausedMin = t.slaPausedMin + businessMinutesBetween(t.slaPausedAt, now, cal);
    const due = await this.dueDates({ ...t, slaPausedMin: pausedMin }, cat, cal);
    return { slaPausedAt: null, slaPausedMin: pausedMin, slaDueAt: due.slaDueAt, ...(t.firstResponseAt ? {} : { firstResponseDueAt: due.firstResponseDueAt }) };
  }

  /** Estado del plazo para mostrar en las listas. */
  state(t: { status: string; slaDueAt: Date; firstResponseDueAt: Date | null; firstResponseAt: Date | null; slaPausedAt: Date | null; resolvedAt: Date | null; closedAt: Date | null }, now = new Date()) {
    const open = ['NUEVO', 'EN_CURSO', 'EN_ESPERA'].includes(t.status);
    const paused = !!t.slaPausedAt;
    const resolutionOverdue = open && !paused && t.slaDueAt.getTime() < now.getTime();
    const firstResponseOverdue = open && !paused && !t.firstResponseAt && !!t.firstResponseDueAt && t.firstResponseDueAt.getTime() < now.getTime();
    const soon = open && !paused && !resolutionOverdue && t.slaDueAt.getTime() - now.getTime() <= SOON_MS;
    const done = t.resolvedAt ?? t.closedAt;
    const slaState = paused ? 'PAUSADO' : resolutionOverdue || firstResponseOverdue ? 'VENCIDO' : soon ? 'POR_VENCER'
      : !open && done && t.status !== 'CANCELADO' ? (done.getTime() <= t.slaDueAt.getTime() ? 'CUMPLIDO' : 'FUERA_DE_PLAZO') : 'EN_PLAZO';
    return { open, paused, overdue: resolutionOverdue, firstResponseOverdue, slaState };
  }
}
