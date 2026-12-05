/**
 * Solicitudes de permisos de Gestión de Personas (digitalizan los formularios en papel de GDP):
 *   - Feriado Legal (Estatuto Administrativo, art. 102-107), días hábiles lunes a viernes sin festivos.
 *   - Permiso Administrativo (días o medios días), con 48 horas de anticipación.
 *   - Permiso Compensatorio (horas).
 * Reglas puras y sin dependencias para que la API y la web calculen exactamente lo mismo.
 */
import { z } from 'zod';

export const PERMIT_KINDS = ['FERIADO_LEGAL', 'PERMISO_ADMINISTRATIVO', 'PERMISO_COMPENSATORIO'] as const;
export type PermitKind = (typeof PERMIT_KINDS)[number];
export const PERMIT_KIND_LABEL: Record<PermitKind, string> = {
  FERIADO_LEGAL: 'Feriado Legal',
  PERMISO_ADMINISTRATIVO: 'Permiso Administrativo',
  PERMISO_COMPENSATORIO: 'Permiso Compensatorio',
};
/** Unidad del saldo de cada tipo. */
export const PERMIT_UNIT: Record<PermitKind, 'días' | 'horas'> = { FERIADO_LEGAL: 'días', PERMISO_ADMINISTRATIVO: 'días', PERMISO_COMPENSATORIO: 'horas' };

export const PERMIT_STATUSES = ['PENDIENTE_SOLICITANTE', 'PENDIENTE_JEFATURA', 'PENDIENTE_RESPONSABLE', 'PENDIENTE_GDP', 'APROBADA', 'RECHAZADA', 'ANULADA'] as const;
export type PermitStatus = (typeof PERMIT_STATUSES)[number];
export const PERMIT_STATUS_LABEL: Record<PermitStatus, string> = {
  PENDIENTE_SOLICITANTE: 'Pendiente de firma del solicitante',
  PENDIENTE_JEFATURA: 'Pendiente de la jefatura directa',
  PENDIENTE_RESPONSABLE: 'Pendiente del responsable del centro de responsabilidad',
  PENDIENTE_GDP: 'Pendiente de Gestión de Personas',
  APROBADA: 'Aprobada',
  RECHAZADA: 'Rechazada',
  ANULADA: 'Anulada',
};
/** Estados en los que la solicitud descuenta saldo y bloquea las fechas. */
export const PERMIT_ACTIVE_STATUSES: PermitStatus[] = ['PENDIENTE_SOLICITANTE', 'PENDIENTE_JEFATURA', 'PENDIENTE_RESPONSABLE', 'PENDIENTE_GDP', 'APROBADA'];

/** Calidad de cada firma, en el orden en que se firma (SIGNER_ROLE_LABEL en la API). */
export const PERMIT_SIGNER_ORDER = ['SOLICITANTE', 'JEFATURA', 'RESPONSABLE', 'GDP'] as const;
export type PermitSignerRole = (typeof PERMIT_SIGNER_ORDER)[number];

export const ADMIN_LEAVE_NOTICE_HOURS = 48;
export const LEGAL_LEAVE_MIN_FRACTION = 10;

// ---------- Fechas (AAAA-MM-DD, sin zona horaria) ----------
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const toUtc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const fromUtc = (d: Date) => d.toISOString().slice(0, 10);
export const isIsoDate = (s: string) => ISO_DATE.test(s) && fromUtc(toUtc(s)) === s;
export const addDays = (iso: string, n: number) => fromUtc(new Date(toUtc(iso).getTime() + n * 86_400_000));
/** 0 = domingo ... 6 = sábado. */
export const weekday = (iso: string) => toUtc(iso).getUTCDay();
export const isBusinessDay = (iso: string, holidays: ReadonlySet<string>) => { const w = weekday(iso); return w !== 0 && w !== 6 && !holidays.has(iso); };

/** Días hábiles (lun-vie, sin festivos) entre dos fechas, ambas incluidas. */
export function businessDaysBetween(from: string, to: string, holidays: ReadonlySet<string>): number {
  if (to < from) return 0;
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (isBusinessDay(d, holidays)) n++;
  return n;
}
/** Fecha del último día hábil de un permiso de `days` días hábiles que empieza en `from` (que debe ser hábil). */
export function endDateForBusinessDays(from: string, days: number, holidays: ReadonlySet<string>): string {
  let remaining = Math.max(1, Math.ceil(days));
  let d = from;
  while (!isBusinessDay(d, holidays)) d = addDays(d, 1);
  while (remaining > 1) { d = addDays(d, 1); if (isBusinessDay(d, holidays)) remaining--; }
  return d;
}

// ---------- Entrada ----------
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida (HH:MM)');
const halves = (v: number) => Number.isFinite(v) && Math.round(v * 2) === v * 2;

/** Solicitud de permiso. `days`/`hours` y fechas según el tipo; la API calcula y valida el resto. */
export const permitRequestSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('FERIADO_LEGAL'),
    startDate: z.string().refine(isIsoDate, 'Fecha inválida'),
    endDate: z.string().refine(isIsoDate, 'Fecha inválida'),
    exceptionReason: z.string().trim().max(300).optional(),
  }),
  z.object({
    kind: z.literal('PERMISO_ADMINISTRATIVO'),
    startDate: z.string().refine(isIsoDate, 'Fecha inválida'),
    days: z.number().refine((v) => v >= 0.5 && v <= 6 && halves(v), 'Indique días en múltiplos de 0,5'),
    dayPart: z.enum(['MANANA', 'TARDE']).optional(),
    reason: z.string().trim().min(3, 'Indique el motivo').max(300),
    exceptionReason: z.string().trim().max(300).optional(),
  }),
  z.object({
    kind: z.literal('PERMISO_COMPENSATORIO'),
    startDate: z.string().refine(isIsoDate, 'Fecha inválida'),
    hours: z.number().refine((v) => v >= 0.5 && v <= 44 && halves(v), 'Indique horas en múltiplos de 0,5'),
    startTime: hhmm.optional(),
    endTime: hhmm.optional(),
    reason: z.string().trim().min(3, 'Indique el motivo').max(300),
    exceptionReason: z.string().trim().max(300).optional(),
  }),
]);
export type PermitRequestInput = z.infer<typeof permitRequestSchema>;

// ---------- Reglas ----------
export interface PermitContext {
  /** Fecha de hoy en Santiago (AAAA-MM-DD) y hora actual en ms (para el plazo de 48 h). */
  today: string;
  nowMs: number;
  holidays: ReadonlySet<string>;
  /** Saldo disponible del tipo y año de la solicitud (null = GDP aún no lo cargó). */
  available: number | null;
  /** Días hábiles de otras fracciones de feriado legal activas ese año (art. 104). */
  otherLegalFractions: number[];
}
export interface PermitComputed {
  kind: PermitKind;
  startDate: string;
  endDate: string;
  /** días u horas, según PERMIT_UNIT */
  amount: number;
  needsException: boolean;
  /** Para permisos de media jornada. */
  dayPart: 'MANANA' | 'TARDE' | null;
}
export interface PermitIssue { code: string; message: string }

/** Instante (ms) en que empieza `date` en Santiago, para medir las 48 horas de anticipación. Usa el desfase de esa fecha. */
export function santiagoMidnightMs(date: string): number {
  const probe = toUtc(date).getTime() + 12 * 3_600_000;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', timeZoneName: 'shortOffset' }).formatToParts(new Date(probe));
  const off = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT-3'; // ej. GMT-3 / GMT-4
  const hours = Number(/GMT([+-]\d+)/.exec(off)?.[1] ?? -3);
  return toUtc(date).getTime() - hours * 3_600_000;
}

/** Calcula los valores derivados y devuelve los problemas que impiden crear la solicitud. */
export function evaluatePermit(input: PermitRequestInput, ctx: PermitContext): { computed: PermitComputed | null; issues: PermitIssue[] } {
  const issues: PermitIssue[] = [];
  const bad = (code: string, message: string) => issues.push({ code, message });
  const unit = PERMIT_UNIT[input.kind];
  let endDate = input.startDate;
  let amount = 0;
  let dayPart: PermitComputed['dayPart'] = null;

  if (input.kind === 'FERIADO_LEGAL') {
    endDate = input.endDate;
    if (endDate < input.startDate) bad('FECHAS', 'La fecha de término es anterior a la de inicio');
    else amount = businessDaysBetween(input.startDate, endDate, ctx.holidays);
    if (amount < 1 && endDate >= input.startDate) bad('SIN_DIAS_HABILES', 'El período no incluye días hábiles');
    if (!isBusinessDay(input.startDate, ctx.holidays)) bad('INICIO_NO_HABIL', 'El feriado debe comenzar en un día hábil');
    if (amount > 0 && amount < LEGAL_LEAVE_MIN_FRACTION) {
      const hasLong = ctx.otherLegalFractions.some((f) => f >= LEGAL_LEAVE_MIN_FRACTION);
      const left = ctx.available == null ? Infinity : ctx.available - amount;
      if (!hasLong && left < LEGAL_LEAVE_MIN_FRACTION) {
        bad('FRACCION_MINIMA', `El feriado puede fraccionarse, pero una de las fracciones no puede ser inferior a ${LEGAL_LEAVE_MIN_FRACTION} días hábiles (art. 104, Ley 18.834). Con esta solicitud no quedaría saldo para una fracción de ${LEGAL_LEAVE_MIN_FRACTION} días.`);
      }
    }
  } else if (input.kind === 'PERMISO_ADMINISTRATIVO') {
    amount = input.days;
    if (!isBusinessDay(input.startDate, ctx.holidays)) bad('INICIO_NO_HABIL', 'El permiso debe comenzar en un día hábil');
    if (amount === 0.5) {
      dayPart = input.dayPart ?? null;
      if (!dayPart) bad('MEDIA_JORNADA', 'Indique si el medio día es de mañana o de tarde');
    } else if (input.dayPart) bad('MEDIA_JORNADA', 'La jornada (mañana o tarde) solo aplica a medio día');
    endDate = amount <= 1 ? input.startDate : endDateForBusinessDays(input.startDate, amount, ctx.holidays);
  } else {
    amount = input.hours;
    if ((input.startTime == null) !== (input.endTime == null)) bad('HORARIO', 'Indique hora de inicio y de término, o ninguna');
    if (input.startTime && input.endTime && input.endTime <= input.startTime) bad('HORARIO', 'La hora de término debe ser posterior a la de inicio');
  }

  const needsException = input.kind === 'PERMISO_ADMINISTRATIVO'
    ? santiagoMidnightMs(input.startDate) < ctx.nowMs + ADMIN_LEAVE_NOTICE_HOURS * 3_600_000
    : input.startDate < ctx.today;
  if (needsException && !(input.exceptionReason && input.exceptionReason.length >= 10)) {
    bad('EXCEPCION', input.kind === 'PERMISO_ADMINISTRATIVO'
      ? `El Permiso Administrativo debe solicitarse con ${ADMIN_LEAVE_NOTICE_HOURS} horas de anticipación. Si es una excepción, explíquela (mínimo 10 caracteres).`
      : 'La fecha de inicio ya pasó. Si es una regularización, explique el motivo (mínimo 10 caracteres).');
  }
  if (ctx.available != null && amount > ctx.available) {
    bad('SALDO', `Saldo insuficiente: solicita ${fmtAmount(amount)} ${unit} y dispone de ${fmtAmount(ctx.available)}.`);
  }
  if (issues.length && amount === 0) return { computed: null, issues };
  return { computed: { kind: input.kind, startDate: input.startDate, endDate, amount, needsException, dayPart }, issues };
}

export const fmtAmount = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/** Dos solicitudes de días (feriado/administrativo) no pueden cubrir la misma fecha; las horas no pueden caer en un día ya cubierto. */
export function overlaps(a: { kind: PermitKind; startDate: string; endDate: string }, b: { kind: PermitKind; startDate: string; endDate: string }): boolean {
  const aHours = a.kind === 'PERMISO_COMPENSATORIO';
  const bHours = b.kind === 'PERMISO_COMPENSATORIO';
  if (aHours && bHours) return false; // se valida por horario en la API
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

// ---------- Saldos (carga de GDP) ----------
export const BALANCE_CSV_COLUMNS = ['run', 'anio', 'feriado_legal', 'permiso_administrativo', 'horas_compensatorias', 'fecha_corte'] as const;
/** "6", "6,5" y "6.5" son válidos; vacío = no se informa ese saldo. */
export function parseDecimal(raw: string | undefined): number | null | 'invalid' {
  const v = (raw ?? '').trim().replace(',', '.');
  if (!v) return null;
  return /^\d+(\.\d{1,2})?$/.test(v) ? Number(v) : 'invalid';
}
