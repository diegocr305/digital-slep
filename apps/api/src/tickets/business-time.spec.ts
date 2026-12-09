import { Calendar, DEFAULT_WINDOWS, addBusinessMinutes, businessMinutesBetween, humanMinutes, localDate, zonedToUtc } from './business-time';

// Diciembre en Chile es horario de verano (UTC-3).
const at = (iso: string) => new Date(`${iso}-03:00`);
const cal = (over: Partial<Calendar> = {}): Calendar => ({ windows: new Map(DEFAULT_WINDOWS), holidays: new Set(), ...over });
/** Viernes hasta las 18:00. */
const friday18 = (): Calendar => { const c = cal(); c.windows.set(5, { startMin: 450, endMin: 1080 }); return c; };
const iso = (d: Date) => d.toLocaleString('sv-SE', { timeZone: 'America/Santiago' }).replace(' ', 'T').slice(0, 16);

describe('suma de minutos hábiles', () => {
  it('dentro de la jornada suma de corrido', () => {
    expect(iso(addBusinessMinutes(at('2026-12-07T10:00:00'), 60, cal()))).toBe('2026-12-07T11:00');
  });
  it('pasa a la jornada siguiente cuando se acaba el día', () => {
    // lunes 18:30 + 60: 30 min hasta las 19:00 y 30 el martes desde las 07:30
    expect(iso(addBusinessMinutes(at('2026-12-07T18:30:00'), 60, cal()))).toBe('2026-12-08T08:00');
  });
  it('salta el fin de semana', () => {
    // El horario por defecto cierra el viernes a las 18:00: a las 18:30 ya no corre el plazo hasta el lunes 07:30.
    expect(iso(addBusinessMinutes(at('2026-12-11T18:30:00'), 60, cal()))).toBe('2026-12-14T08:30');
    expect(iso(addBusinessMinutes(at('2026-12-10T18:30:00'), 60, cal()))).toBe('2026-12-11T08:00'); // el jueves sigue hasta las 19:00
  });
  it('usa el horario propio de cada día (viernes hasta las 18:00)', () => {
    expect(iso(addBusinessMinutes(at('2026-12-11T17:30:00'), 60, friday18()))).toBe('2026-12-14T08:00');
  });
  it('lo pedido fuera de horario cuenta desde la próxima apertura', () => {
    expect(iso(addBusinessMinutes(at('2026-12-12T11:00:00'), 120, cal()))).toBe('2026-12-14T09:30'); // sábado
    expect(iso(addBusinessMinutes(at('2026-12-08T05:00:00'), 30, cal()))).toBe('2026-12-08T08:00'); // antes de abrir
  });
  it('no cuenta los feriados', () => {
    const c = cal({ holidays: new Set(['2026-12-08']) });
    expect(iso(addBusinessMinutes(at('2026-12-07T18:30:00'), 60, c))).toBe('2026-12-09T08:00');
  });
  it('un plazo largo atraviesa varios días', () => {
    // 11,5 h hábiles por día: 24 h son dos días completos y 1 h
    expect(iso(addBusinessMinutes(at('2026-12-07T07:30:00'), 24 * 60, cal()))).toBe('2026-12-09T08:30');
  });
  it('cero minutos no mueve el instante', () => {
    const d = at('2026-12-07T10:00:00');
    expect(addBusinessMinutes(d, 0, cal()).getTime()).toBe(d.getTime());
  });
});

describe('minutos hábiles entre dos instantes', () => {
  it('cuenta solo lo que cae dentro de la jornada', () => {
    expect(businessMinutesBetween(at('2026-12-07T10:00:00'), at('2026-12-07T11:30:00'), cal())).toBe(90);
    expect(businessMinutesBetween(at('2026-12-07T18:00:00'), at('2026-12-08T09:00:00'), cal())).toBe(60 + 90); // hasta las 19:00 y desde las 07:30
  });
  it('un fin de semana no suma', () => {
    expect(businessMinutesBetween(at('2026-12-11T17:00:00'), at('2026-12-14T08:30:00'), friday18())).toBe(60 + 60);
  });
  it('un feriado en medio no suma', () => {
    expect(businessMinutesBetween(at('2026-12-07T18:00:00'), at('2026-12-09T08:00:00'), cal({ holidays: new Set(['2026-12-08']) }))).toBe(60 + 30);
  });
  it('es el inverso de la suma', () => {
    const start = at('2026-12-09T15:20:00');
    for (const m of [10, 90, 600, 2400]) expect(businessMinutesBetween(start, addBusinessMinutes(start, m, cal()), cal())).toBe(m);
  });
  it('un intervalo invertido da cero', () => {
    expect(businessMinutesBetween(at('2026-12-07T11:00:00'), at('2026-12-07T10:00:00'), cal())).toBe(0);
  });
});

describe('hora de Chile', () => {
  it('convierte fecha y minutos locales a instante, también con horario de invierno', () => {
    expect(zonedToUtc('2026-12-07', 450).toISOString()).toBe('2026-12-07T10:30:00.000Z'); // UTC-3
    expect(zonedToUtc('2026-06-10', 450).toISOString()).toBe('2026-06-10T11:30:00.000Z'); // UTC-4
  });
  it('una hora cerca de la medianoche cae en el día local, no en el UTC', () => {
    expect(localDate(new Date('2026-12-08T02:00:00Z'))).toBe('2026-12-07');
  });
  it('lee los minutos de forma legible', () => {
    expect(humanMinutes(90)).toBe('1 h 30 min');
    expect(humanMinutes(120)).toBe('2 h');
    expect(humanMinutes(45)).toBe('45 min');
  });
});
