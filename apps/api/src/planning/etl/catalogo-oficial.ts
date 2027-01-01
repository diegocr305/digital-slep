/**
 * Adaptador del libro oficial del convenio (por ejemplo «Indicadores_FH_PAL_CDC_2027.xlsx», con las hojas FH, PAL, CDC y ADP II) al formato de
 * carga de la plataforma (hojas Plan, Cortes, Indicadores y Medios). Solo convierte la hoja del CDC; las demás se ignoran.
 *
 * Lo que el libro trae se copia tal cual (equipo, nombre, fórmula, meta, ponderación, fecha de cumplimiento, medios y nota técnica). Lo que el libro
 * no trae (el acumulado anual de cada indicador, el responsable) se deja vacío para que Planificación lo complete. Los plazos de los medios se
 * derivan de la fecha de cumplimiento y del corte de junio, y se avisa en un hallazgo informativo.
 */
import type { SheetGrid } from '../../assets/etl/inventario-etl';

const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
const pad2 = (n: number) => String(n).padStart(2, '0');

/** Fecha de una celda: ISO, dd-mm-aaaa o número de serie de Excel. */
function toIso(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) return `${m[3]}-${pad2(Number(m[2]))}-${pad2(Number(m[1]))}`;
  const n = Number(s.replace(',', '.'));
  if (Number.isFinite(n) && n > 20000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.trunc(n) * 86400000).toISOString().slice(0, 10);
  return null;
}

/** Separa «1. Plan… 2. Informe de avance. 3. …» en medios. Sin numeración, todo el texto es un medio. */
export function splitMedios(text: string): string[] {
  const items: string[] = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = line.match(/^\d{1,2}[.)]\s+(.*)$/);
    if (m) items.push(m[1]);
    else if (items.length) items[items.length - 1] += ` ${line}`;
    else items.push(line);
  }
  return items.map((i) => clean(i).replace(/[.;]\s*$/, '')).filter(Boolean);
}

export interface OficialResult { sheets: SheetGrid[]; notes: string[]; }

export function adaptarCdcOficial(sheets: SheetGrid[]): OficialResult | null {
  if (sheets.some((s) => norm(s.name) === 'plan')) return null;
  const src = sheets.find((s) => {
    const h = (s.rows[0] ?? []).map(norm);
    return h.includes('equipo de trabajo') && h.includes('nombre del indicador');
  });
  if (!src) return null;
  const head = (src.rows[0] ?? []).map(norm);
  const col = (...names: string[]) => head.findIndex((h) => names.some((n) => h === n || h.startsWith(`${n} `)));
  const c = {
    year: col('ano'), n: col('n indicador'), team: col('equipo de trabajo'), center: col('centro de ejecucion'), objective: col('objetivo del indicador'),
    name: col('nombre del indicador'), formula: col('formula de calculo'), unit: col('unidad de medida'), goal: col('efectivo'), due: col('fecha de cumplimiento'),
    weight: col('ponderacion'), media: col('medios de verificacion'), notes: col('nota tecnica'),
  };
  const cell = (r: string[], i: number) => (i >= 0 ? String(r?.[i] ?? '').trim() : '');
  const rows = src.rows.slice(1).filter((r) => cell(r, c.name));
  const notes: string[] = [];
  const headerYear = head.map((h) => h.match(/\b(20\d{2})\b/)?.[1]).find(Boolean);
  const year = Number(cell(rows[0] ?? [], c.year)) || Number(headerYear) || new Date().getFullYear();
  const out: SheetGrid[] = [
    { name: 'Plan', rows: [
      ['Instrumento', 'CDC'], ['Código', `CDC-${year}`], ['Título', `Convenio de Desempeño Colectivo ${year}`], ['Desde', `${year}-01-01`], ['Hasta', `${year}-12-31`],
      ['Periodicidad', 'MENSUAL'], ['Estado', 'VIGENTE'],
    ] },
  ];
  const ind: string[][] = [['Código', 'Orden', 'Equipo', 'Objetivo', 'Nombre', 'Fórmula', 'Unidad', 'Meta', 'Meta valor', 'Ponderación', 'Unidad responsable', 'Medios de verificación', 'Notas']];
  const med: string[][] = [['Indicador', 'Código', 'Nombre', 'Periodicidad', 'Plazos', 'Notas']];
  let derived = 0;
  rows.forEach((r, i) => {
    const n = Number(cell(r, c.n)) || i + 1;
    const code = `CDC-${year}-${pad2(n)}`;
    const goal = cell(r, c.goal).replace('%', '').trim();
    const unit = cell(r, c.unit);
    ind.push([
      code, String(n), cell(r, c.team), cell(r, c.objective), cell(r, c.name), cell(r, c.formula), unit, goal && /^porcentaje/i.test(unit) ? `${goal}%` : goal, goal,
      cell(r, c.weight).replace('%', '').trim(), cell(r, c.center), cell(r, c.media), cell(r, c.notes),
    ]);
    const end = toIso(cell(r, c.due)) ?? `${year}-12-31`;
    splitMedios(cell(r, c.media)).forEach((name, k) => {
      const mid = /avance/i.test(name) ? `${year}-06-30` : end;
      derived += 1;
      med.push([code, `MV-${pad2(k + 1)}`, name, 'PUNTUAL', mid, '']);
    });
  });
  out.push({ name: 'Indicadores', rows: ind }, { name: 'Medios', rows: med });
  notes.push(
    `Libro oficial reconocido: se convirtió la hoja «${src.name}» (${rows.length} indicadores, año ${year}). Las demás hojas del libro no se cargan.`,
    `Los plazos de ${derived} medios se dedujeron: «avance» al 30 de junio y los demás a la fecha de cumplimiento del indicador. Planificación puede ajustarlos después.`,
    'El libro no indica cómo se acumula el avance anual de cada indicador; quedó vacío (se asume ULTIMO) hasta que Planificación lo confirme.',
  );
  return { sheets: out, notes };
}
