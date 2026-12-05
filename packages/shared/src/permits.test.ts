import { describe, expect, it } from 'vitest';
import {
  PermitContext, PermitRequestInput, businessDaysBetween, endDateForBusinessDays, evaluatePermit, overlaps, parseDecimal, permitRequestSchema, santiagoMidnightMs,
} from './permits';

const NO_HOLIDAYS = new Set<string>();
const ctx = (over: Partial<PermitContext> = {}): PermitContext => ({
  today: '2026-07-28', nowMs: Date.parse('2026-07-28T15:00:00Z'), holidays: NO_HOLIDAYS, available: 15, otherLegalFractions: [], ...over,
});
const codes = (i: PermitRequestInput, c = ctx()) => evaluatePermit(i, c).issues.map((x) => x.code);

describe('días hábiles', () => {
  it('feriado del formulario de ejemplo: 31-07-2026 al 14-08-2026 = 11 días hábiles', () => {
    expect(businessDaysBetween('2026-07-31', '2026-08-14', NO_HOLIDAYS)).toBe(11);
  });
  it('descuenta festivos y excluye fines de semana', () => {
    expect(businessDaysBetween('2026-10-09', '2026-10-13', new Set(['2026-10-12']))).toBe(2); // vie + mar (lun 12 festivo)
    expect(businessDaysBetween('2026-08-15', '2026-08-16', NO_HOLIDAYS)).toBe(0);
    expect(businessDaysBetween('2026-08-14', '2026-08-13', NO_HOLIDAYS)).toBe(0);
  });
  it('último día de un permiso de varios días', () => {
    expect(endDateForBusinessDays('2026-07-30', 3, NO_HOLIDAYS)).toBe('2026-08-03'); // jue, vie, lun
    expect(endDateForBusinessDays('2026-07-30', 1, NO_HOLIDAYS)).toBe('2026-07-30');
  });
});

describe('feriado legal', () => {
  const fl = (s: string, e: string): PermitRequestInput => ({ kind: 'FERIADO_LEGAL', startDate: s, endDate: e });
  it('calcula los días y acepta el ejemplo del formulario', () => {
    const r = evaluatePermit(fl('2026-07-31', '2026-08-14'), ctx());
    expect(r.issues).toEqual([]);
    expect(r.computed).toMatchObject({ amount: 11, endDate: '2026-08-14', needsException: false });
  });
  it('exige inicio en día hábil y período con días hábiles', () => {
    expect(codes(fl('2026-08-01', '2026-08-14'))).toContain('INICIO_NO_HABIL');
    expect(codes(fl('2026-08-01', '2026-08-02'))).toContain('SIN_DIAS_HABILES');
    expect(codes(fl('2026-08-14', '2026-08-03'))).toContain('FECHAS');
  });
  it('art. 104: una fracción debe ser de 10 días o más', () => {
    // 5 días con saldo 15: queda 10 para una fracción de 10 -> permitido
    expect(codes(fl('2026-08-03', '2026-08-07'), ctx({ available: 15 }))).toEqual([]);
    // 5 días con saldo 12: quedarían 7 y no hay otra fracción larga -> rechazado
    expect(codes(fl('2026-08-03', '2026-08-07'), ctx({ available: 12 }))).toContain('FRACCION_MINIMA');
    // con otra fracción de 10 ya solicitada, una corta es válida
    expect(codes(fl('2026-08-03', '2026-08-07'), ctx({ available: 12, otherLegalFractions: [10] }))).toEqual([]);
  });
  it('saldo insuficiente', () => {
    expect(codes(fl('2026-07-31', '2026-08-14'), ctx({ available: 8 }))).toContain('SALDO');
  });
  it('sin saldo cargado por GDP no bloquea (se muestra como no informado)', () => {
    expect(codes(fl('2026-07-31', '2026-08-14'), ctx({ available: null }))).toEqual([]);
  });
});

describe('permiso administrativo', () => {
  const pa = (s: string, d = 1, extra: Partial<Extract<PermitRequestInput, { kind: 'PERMISO_ADMINISTRATIVO' }>> = {}): PermitRequestInput =>
    ({ kind: 'PERMISO_ADMINISTRATIVO', startDate: s, days: d, reason: 'Trámites personales', ...extra });
  it('con 48 horas de anticipación no requiere excepción', () => {
    const r = evaluatePermit(pa('2026-07-31'), ctx());
    expect(r.issues).toEqual([]);
    expect(r.computed?.needsException).toBe(false);
  });
  it('menos de 48 horas exige explicar la excepción (como el permiso del 12 para el 13 de marzo)', () => {
    const c = ctx({ today: '2026-03-12', nowMs: Date.parse('2026-03-12T15:00:00Z') });
    expect(codes(pa('2026-03-13'), c)).toContain('EXCEPCION');
    expect(codes(pa('2026-03-13', 1, { exceptionReason: 'Trámite notarial urgente' }), c)).toEqual([]);
    expect(evaluatePermit(pa('2026-03-13', 1, { exceptionReason: 'Trámite notarial urgente' }), c).computed?.needsException).toBe(true);
  });
  it('medio día exige indicar mañana o tarde, y solo aplica a medio día', () => {
    expect(codes(pa('2026-07-31', 0.5))).toContain('MEDIA_JORNADA');
    expect(codes(pa('2026-07-31', 0.5, { dayPart: 'TARDE' }))).toEqual([]);
    expect(codes(pa('2026-07-31', 1, { dayPart: 'TARDE' }))).toContain('MEDIA_JORNADA');
  });
  it('varios días terminan en el último día hábil y respetan el saldo', () => {
    expect(evaluatePermit(pa('2026-07-30', 3), ctx({ available: 6 })).computed?.endDate).toBe('2026-08-03');
    expect(codes(pa('2026-07-31', 1), ctx({ available: 0.5 }))).toContain('SALDO');
  });
  it('el esquema rechaza fracciones que no son múltiplos de 0,5', () => {
    expect(permitRequestSchema.safeParse(pa('2026-07-31', 0.3)).success).toBe(false);
    expect(permitRequestSchema.safeParse(pa('2026-07-31', 7)).success).toBe(false);
  });
});

describe('permiso compensatorio', () => {
  const pc = (extra: object = {}): PermitRequestInput => permitRequestSchema.parse({ kind: 'PERMISO_COMPENSATORIO', startDate: '2026-08-05', hours: 3, reason: 'Motivos personales', ...extra });
  it('horas con horario del formulario (07:30 a 16:30)', () => {
    expect(evaluatePermit(pc({ startTime: '07:30', endTime: '16:30' }), ctx()).computed).toMatchObject({ amount: 3, endDate: '2026-08-05' });
  });
  it('valida el horario', () => {
    expect(codes(pc({ startTime: '10:00' }))).toContain('HORARIO');
    expect(codes(pc({ startTime: '16:00', endTime: '09:00' }))).toContain('HORARIO');
  });
  it('fecha pasada = regularización con explicación', () => {
    expect(codes(pc({ startDate: '2026-07-01' }))).toContain('EXCEPCION');
    expect(codes(pc({ startDate: '2026-07-01', exceptionReason: 'Regularización de horas del mes' }))).toEqual([]);
  });
  it('saldo en horas', () => {
    expect(codes(pc({ hours: 5 }), ctx({ available: 2 }))).toContain('SALDO');
  });
});

describe('utilidades', () => {
  it('solapamiento de días; las horas se validan por horario', () => {
    const a = { kind: 'FERIADO_LEGAL' as const, startDate: '2026-08-03', endDate: '2026-08-07' };
    expect(overlaps(a, { kind: 'PERMISO_ADMINISTRATIVO', startDate: '2026-08-07', endDate: '2026-08-07' })).toBe(true);
    expect(overlaps(a, { kind: 'PERMISO_ADMINISTRATIVO', startDate: '2026-08-10', endDate: '2026-08-10' })).toBe(false);
    expect(overlaps(a, { kind: 'PERMISO_COMPENSATORIO', startDate: '2026-08-05', endDate: '2026-08-05' })).toBe(true);
    expect(overlaps({ ...a, kind: 'PERMISO_COMPENSATORIO' }, { kind: 'PERMISO_COMPENSATORIO', startDate: '2026-08-03', endDate: '2026-08-07' })).toBe(false);
  });
  it('decimales con coma o punto', () => {
    expect(parseDecimal('6,5')).toBe(6.5);
    expect(parseDecimal('6.25')).toBe(6.25);
    expect(parseDecimal('')).toBeNull();
    expect(parseDecimal('abc')).toBe('invalid');
    expect(parseDecimal('1,234')).toBe('invalid');
  });
  it('medianoche de Santiago respeta el horario de verano e invierno', () => {
    expect(new Date(santiagoMidnightMs('2026-07-15')).toISOString()).toBe('2026-07-15T04:00:00.000Z'); // invierno GMT-4
    expect(new Date(santiagoMidnightMs('2026-01-15')).toISOString()).toBe('2026-01-15T03:00:00.000Z'); // verano GMT-3
  });
});
