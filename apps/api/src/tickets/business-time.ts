/**
 * Reloj de plazos en horario hábil (hora de Chile). Sin acceso a la base: recibe el horario de cada día y los feriados.
 * Los minutos son hábiles: solo cuentan dentro de la jornada de cada día y fuera de feriados y fines de semana.
 */
export const TZ = 'America/Santiago';
export interface Window { startMin: number; endMin: number }
export interface Calendar {
  /** 1 = lunes ... 7 = domingo. Un día sin ventana no es hábil. */
  windows: Map<number, Window>;
  /** Feriados como AAAA-MM-DD (hora de Chile). */
  holidays: Set<string>;
}
/** Horario de atención de TI: lunes a jueves de 07:30 a 19:00 y viernes de 07:30 a 18:00. Se puede cambiar por cola. */
export const DEFAULT_WINDOWS: [number, Window][] = [1, 2, 3, 4, 5].map((d) => [d, { startMin: 7 * 60 + 30, endMin: (d === 5 ? 18 : 19) * 60 }]);

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
function parts(d: Date) {
  const o: Record<string, string> = {};
  for (const p of fmt.formatToParts(d)) o[p.type] = p.value;
  return { y: Number(o.year), mo: Number(o.month), d: Number(o.day), h: Number(o.hour) % 24, mi: Number(o.minute), s: Number(o.second) };
}
const pad = (n: number) => String(n).padStart(2, '0');
/** Fecha local (Chile) como AAAA-MM-DD. */
export function localDate(d: Date) { const p = parts(d); return `${p.y}-${pad(p.mo)}-${pad(p.d)}`; }
/** Minutos transcurridos del día local. */
export function localMinutes(d: Date) { const p = parts(d); return p.h * 60 + p.mi + p.s / 60; }
/** 1 = lunes ... 7 = domingo, de una fecha AAAA-MM-DD. */
export function weekdayOf(date: string) { const [y, m, d] = date.split('-').map(Number); const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return w === 0 ? 7 : w; }
function nextDate(date: string) { const [y, m, d] = date.split('-').map(Number); const n = new Date(Date.UTC(y, m - 1, d + 1)); return `${n.getUTCFullYear()}-${pad(n.getUTCMonth() + 1)}-${pad(n.getUTCDate())}`; }
function offsetMin(at: Date) { const p = parts(at); return (Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(at.getTime() / 1000) * 1000) / 60000; }
/** Instante UTC que corresponde a una fecha y minutos del día en hora de Chile. */
export function zonedToUtc(date: string, minutes: number): Date {
  const [y, m, d] = date.split('-').map(Number);
  const naive = Date.UTC(y, m - 1, d) + minutes * 60000;
  const off = offsetMin(new Date(naive));
  let t = naive - off * 60000;
  const off2 = offsetMin(new Date(t));
  if (off2 !== off) t = naive - off2 * 60000;
  return new Date(t);
}
const MAX_DAYS = 800;

/** Suma minutos hábiles a un instante. Si empieza fuera de horario, cuenta desde la próxima apertura. */
export function addBusinessMinutes(start: Date, minutes: number, cal: Calendar): Date {
  if (minutes <= 0) return new Date(start);
  let remaining = minutes;
  let date = localDate(start);
  let from = localMinutes(start);
  for (let i = 0; i < MAX_DAYS; i++) {
    const w = cal.windows.get(weekdayOf(date));
    if (w && !cal.holidays.has(date)) {
      const s = Math.max(from, w.startMin);
      if (s < w.endMin) {
        const avail = w.endMin - s;
        if (remaining <= avail) return zonedToUtc(date, s + remaining);
        remaining -= avail;
      }
    }
    date = nextDate(date);
    from = 0;
  }
  return zonedToUtc(date, 0); // sin horario hábil configurado: no hay forma de contar
}

/** Minutos hábiles entre dos instantes. */
export function businessMinutesBetween(a: Date, b: Date, cal: Calendar): number {
  if (b.getTime() <= a.getTime()) return 0;
  let total = 0;
  let date = localDate(a);
  const last = localDate(b);
  for (let i = 0; i < MAX_DAYS; i++) {
    const w = cal.windows.get(weekdayOf(date));
    if (w && !cal.holidays.has(date)) {
      const s = zonedToUtc(date, w.startMin).getTime();
      const e = zonedToUtc(date, w.endMin).getTime();
      const overlap = Math.min(b.getTime(), e) - Math.max(a.getTime(), s);
      if (overlap > 0) total += overlap / 60000;
    }
    if (date === last) break;
    date = nextDate(date);
  }
  return Math.round(total);
}

/** Formato de lectura: 90 -> «1 h 30 min». */
export function humanMinutes(min: number) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
}
