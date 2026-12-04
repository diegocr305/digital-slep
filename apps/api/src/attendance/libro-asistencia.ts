/**
 * ETL del "Libro de Asistencia" que exporta el sistema de control horario (archivo C-AUSEN, CSV en Windows-1252).
 * Documentado en docs/gestion-personas.md (sección "Formato del libro de asistencia").
 *
 * Estructura observada (octubre 2026):
 *   - Línea 1: "LIBRO DE ASISTENCIA", "Correspondiente al periodo de DD/MM/AAAA hasta DD/MM/AAAA ...".
 *   - Una línea por funcionario (registros separados por \n; dentro de la línea hay \r sueltos como separadores visuales):
 *       "Codigo", n, "N.Tarjeta", n, "Nombre", texto, "R.U.T:", rut, "Departamento", texto, "Direccion", texto, "Seccion", texto,
 *       encabezados del día (Dia, Entrada, Sal.Col, Ent.Col, Salida, N°Dias, Permisos, Desde, Hasta, Atrasos, 25%, 50%),
 *       luego un bloque de 14 celdas por día que empieza con "DD|Ddd" (ej. "01|Jue"),
 *       y al final los totales ("Días Trabajados:", "Asistencia", "Inasistencia", ...).
 *   - "Atrasos" (HH:MM) es el tiempo que el sistema considera NO cumplido de la jornada del día:
 *       jornada completa (09:00 lun-jue, 08:00 vie) si falta una marca, o la diferencia si la jornada fue incompleta.
 *   - "Permisos" justifica el día: LICENCIA MEDICA, FERIADO LEGAL, PERMISO ADMINISTRATIV, TIEMPO COMPENSADO, P.S.G.R., FESTIVO...
 */
import { isValidRun, normalizeRun } from '@slep/shared';

export interface AttendanceDay {
  date: string; // AAAA-MM-DD
  weekday: string; // Lun, Mar, Mie, Jue, Vie, Sab, Dom
  entry: string | null; // HH:MM
  lunchOut: string | null;
  lunchIn: string | null;
  exit: string | null;
  permit: string | null; // texto del sistema (ej. "FERIADO LEGAL")
  permitFrom: string | null; // AAAA-MM-DD
  permitTo: string | null;
  owedMinutes: number; // columna "Atrasos"
}
export interface AttendanceEmployee {
  line: number;
  code: string;
  run: string | null; // normalizado "12345678-5", null si el RUT del archivo es inválido
  rawRun: string;
  name: string;
  department: string;
  direction: string;
  section: string;
  days: AttendanceDay[];
  totals: { workedDays: number | null; attendance: number | null; absence: number | null };
}
export interface AttendanceBook {
  periodFrom: string; // AAAA-MM-DD
  periodTo: string;
  employees: AttendanceEmployee[];
  warnings: string[];
}

export type IncidenceType = 'SIN_MARCAS' | 'SIN_MARCA_ENTRADA' | 'SIN_MARCA_SALIDA' | 'JORNADA_INCOMPLETA';
export const INCIDENCE_LABEL: Record<IncidenceType, string> = {
  SIN_MARCAS: 'Sin marcas (inasistencia)',
  SIN_MARCA_ENTRADA: 'Falta marca de entrada',
  SIN_MARCA_SALIDA: 'Falta marca de salida',
  JORNADA_INCOMPLETA: 'Jornada incompleta (salida anticipada o ingreso tardío)',
};
export interface Incidence {
  date: string;
  weekday: string;
  type: IncidenceType;
  entry: string | null;
  exit: string | null;
  owedMinutes: number;
}
export interface DetectionRules {
  /** Diferencias menores o iguales a esto no se informan (ej. 00:01 por segundos). */
  toleranceMinutes: number;
}
export const DEFAULT_RULES: DetectionRules = { toleranceMinutes: 0 };

const DAY_CELL = /^(\d{2})\|(Lun|Mar|Mie|Jue|Vie|Sab|Dom)$/;
const HHMM = /^(\d{1,2}):(\d{2})$/;
const DDMMYYYY = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const BLOCK = 14;

/** UTF-8 si es válido; si no, Windows-1252 (el sistema de control horario exporta en Windows-1252). */
export function decodeBook(buf: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

/** CSV con comillas; los registros se separan solo por \n (los \r sueltos quedan dentro de celdas y se descartan). */
export function splitRecords(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const push = () => { row.push(cell.replace(/\r/g, '').trim()); cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') push();
    else if (c === '\n') { push(); rows.push(row); row = []; }
    else cell += c;
  }
  if (cell || row.length) { push(); rows.push(row); }
  return rows.filter((r) => r.some((c) => c));
}

const toIso = (dmy: string) => {
  const m = DDMMYYYY.exec(dmy.trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
const time = (v: string | undefined) => (v && HHMM.test(v.trim()) ? v.trim().padStart(5, '0') : null);
export const minutes = (hhmm: string | null | undefined) => {
  const m = hhmm ? HHMM.exec(hhmm.trim()) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};
const num = (v: string | undefined) => (v && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : null);
const after = (cells: string[], label: string) => {
  const i = cells.findIndex((c) => c.replace(/\s+/g, ' ').trim().toLowerCase() === label.toLowerCase());
  return i >= 0 ? (cells[i + 1] ?? '').trim() : '';
};

export function parseAttendanceBook(text: string): AttendanceBook {
  const rows = splitRecords(text);
  const warnings: string[] = [];
  const header = rows[0]?.join(' ') ?? '';
  const period = /periodo de\s+(\d{2}\/\d{2}\/\d{4})\s+hasta\s+(\d{2}\/\d{2}\/\d{4})/i.exec(header);
  if (!/LIBRO DE ASISTENCIA/i.test(header) || !period) throw new Error('El archivo no parece un Libro de Asistencia (falta el encabezado con el período)');
  const periodFrom = toIso(period[1])!;
  const periodTo = toIso(period[2])!;
  const [year, month] = periodFrom.split('-');

  const employees: AttendanceEmployee[] = [];
  rows.slice(1).forEach((cells, idx) => {
    const line = idx + 2;
    if (!cells.some((c) => /^codigo$/i.test(c))) return;
    const rawRun = after(cells, 'R.U.T:');
    const run = rawRun && isValidRun(rawRun) ? normalizeRun(rawRun) : null;
    if (!run) warnings.push(`Línea ${line}: RUT inválido o ausente`);
    const days: AttendanceDay[] = [];
    cells.forEach((c, i) => {
      const m = DAY_CELL.exec(c);
      if (!m) return;
      const b = cells.slice(i, i + BLOCK);
      days.push({
        date: `${year}-${month}-${m[1]}`,
        weekday: m[2],
        entry: time(b[1]),
        lunchOut: time(b[2]),
        lunchIn: time(b[3]),
        exit: time(b[4]),
        permit: b[6]?.trim() || null,
        permitFrom: toIso(b[7] ?? ''),
        permitTo: toIso(b[8] ?? ''),
        owedMinutes: minutes(b[9]),
      });
    });
    if (!days.length) warnings.push(`Línea ${line}: sin días en el período`);
    employees.push({
      line,
      code: after(cells, 'Codigo'),
      run,
      rawRun,
      name: after(cells, 'Nombre').replace(/\s+/g, ' '),
      department: after(cells, 'Departamento'),
      direction: after(cells, 'Direccion'),
      section: after(cells, 'Seccion'),
      days,
      totals: { workedDays: num(after(cells, 'Días Trabajados:')), attendance: num(after(cells, 'Asistencia')), absence: num(after(cells, 'Inasistencia')) },
    });
  });
  if (!employees.length) throw new Error('El archivo no contiene funcionarios');
  return { periodFrom, periodTo, employees, warnings };
}

/**
 * Días que el funcionario debe justificar: días hábiles (lun-vie) sin permiso registrado (FESTIVO cuenta como permiso)
 * en los que el sistema informa tiempo no cumplido, o que no tienen ninguna marca.
 */
export function detectIncidences(e: AttendanceEmployee, rules: DetectionRules = DEFAULT_RULES): Incidence[] {
  const out: Incidence[] = [];
  for (const d of e.days) {
    if (d.weekday === 'Sab' || d.weekday === 'Dom' || d.permit) continue;
    let type: IncidenceType | null = null;
    if (!d.entry && !d.exit) type = 'SIN_MARCAS';
    else if (!d.entry) type = 'SIN_MARCA_ENTRADA';
    else if (!d.exit) type = 'SIN_MARCA_SALIDA';
    else if (d.owedMinutes > rules.toleranceMinutes) type = 'JORNADA_INCOMPLETA';
    if (type) out.push({ date: d.date, weekday: d.weekday, type, entry: d.entry, exit: d.exit, owedMinutes: d.owedMinutes });
  }
  return out;
}

/** Resumen sin datos personales (para la vista previa y el registro de auditoría). */
export function summarize(book: AttendanceBook, rules: DetectionRules = DEFAULT_RULES) {
  const byType = Object.fromEntries(Object.keys(INCIDENCE_LABEL).map((k) => [k, 0])) as Record<IncidenceType, number>;
  let withIncidences = 0;
  for (const e of book.employees) {
    const inc = detectIncidences(e, rules);
    if (inc.length) withIncidences++;
    for (const i of inc) byType[i.type]++;
  }
  return { periodFrom: book.periodFrom, periodTo: book.periodTo, employees: book.employees.length, withIncidences, byType, warnings: book.warnings.length };
}
