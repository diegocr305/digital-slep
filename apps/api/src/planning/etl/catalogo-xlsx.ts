/**
 * Catálogo de un instrumento de Planificación (FH, PAL, PEL, CDC, ADP II) en un libro de Excel, para que Planificación lo arme, lo corrija y lo
 * migre sin depender de un archivo JSON. El mismo libro se descarga desde un instrumento ya cargado, se edita y se vuelve a importar.
 *
 * Un libro = un instrumento (un año, un decreto). Hojas:
 *   Plan         dos columnas (campo, valor): instrumento, código, título, desde, hasta, periodicidad, estado, responsable, resolución/decreto.
 *   Cortes       clave, etiqueta, plazo. Opcional si la periodicidad es MENSUAL (se generan los 12 meses del año «desde»).
 *   Indicadores  una fila por indicador (código, equipo/grupo, nombre, fórmula, meta, ponderación, etiquetas del numerador y denominador, notas).
 *   Medios       una fila por medio de verificación: indicador, código, nombre, periodicidad y plazos (fechas separadas por «;»).
 * Cuando un decreto cambia los indicadores se carga un libro nuevo; no hay que tocar código. Importar es repetible y nunca borra reportes.
 */
import ExcelJS from 'exceljs';
import type { Finding } from '../../assets/etl/inventario-etl';
import type { SheetGrid } from '../../assets/etl/inventario-etl';
import { adaptarCdcOficial } from './catalogo-oficial';
import type { CatalogPlan, PlannedIndicator, PlannedMedium, PlannedPeriod, PlannedPlan } from './catalogo-etl';

const INSTRUMENTS = ['FH', 'PAL', 'PEL', 'CDC', 'ADP_II'] as const;
const CADENCES = ['MENSUAL', 'MONITOREOS', 'ANUAL', 'HITOS'] as const;
const STATUSES = ['VIGENTE', 'BORRADOR', 'CERRADO'] as const;
const KINDS = ['percent', 'variation', 'ratio', 'literal'] as const;
const MEDIUM_PERIODICITY = ['MENSUAL', 'TRIMESTRAL', 'SEMESTRAL', 'ANUAL', 'PUNTUAL'] as const;
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const SHEET = { plan: 'Plan', cuts: 'Cortes', indicators: 'Indicadores', media: 'Medios', help: 'Instrucciones' } as const;
export const MAX_INDICATORS = 500;

const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
const keep = (s: unknown) => String(s ?? '').trim();
const num = (s: string) => {
  const t = s.replace(/[%\s$]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};
const isoDate = (s: string) => {
  const m = s.trim().match(/^(\d{4})-(\d{2})-(\d{2})/) ?? s.trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (!m) return null;
  const [y, mo, d] = m[1].length === 4 ? [m[1], m[2], m[3]] : [m[3], m[2].padStart(2, '0'), m[1].padStart(2, '0')];
  const date = new Date(`${y}-${mo}-${d}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== `${y}-${mo}-${d}` ? null : `${y}-${mo}-${d}`;
};
const monthly = (year: number): PlannedPeriod[] => MONTHS.map((m, i) => ({ key: `${year}-${String(i + 1).padStart(2, '0')}`, label: `${m} ${year}` }));
const pick = <T extends string>(v: string, list: readonly T[]): T | null => list.find((x) => norm(x) === norm(v)) ?? null;

/** Columnas de cada hoja: campo interno -> nombres aceptados en el encabezado (sin tildes ni mayúsculas). */
const IND_COLS: Record<string, string[]> = {
  code: ['codigo', 'id', 'codigo indicador'], position: ['orden', 'n', 'numero', 'posicion'], group: ['equipo', 'grupo', 'equipo responsable', 'clasificacion', 'tipo de accion'],
  objective: ['objetivo', 'objetivo de gestion'], name: ['nombre', 'indicador', 'nombre indicador', 'denominacion'], shortName: ['nombre corto', 'corto', 'sigla'],
  formula: ['formula', 'formula de calculo'], unit: ['unidad', 'unidad de medida'], kind: ['tipo', 'tipo de calculo'], goal: ['meta', 'meta anual', 'meta texto'],
  goalValue: ['meta valor', 'valor meta', 'meta numerica'], weight: ['ponderacion', 'peso'], responsibleUnit: ['unidad responsable', 'responsable'],
  numeratorLabel: ['etiqueta numerador', 'numerador'], denominatorLabel: ['etiqueta denominador', 'denominador'], verification: ['medios de verificacion', 'medios', 'verificacion'],
  notes: ['notas', 'notas tecnicas', 'observaciones'],
  /** CDC: como se acumula el avance anual. ULTIMO (por defecto): el ultimo mes validado; SUMA: la suma de los meses validados. */
  accumulation: ['acumulado', 'acumulado anual', 'acumulacion', 'forma de acumulacion'],
};
const MED_COLS: Record<string, string[]> = {
  indicator: ['indicador', 'codigo indicador'], code: ['codigo', 'codigo medio', 'medio'], name: ['nombre', 'nombre medio', 'denominacion'],
  periodicity: ['periodicidad', 'frecuencia'], due: ['plazos', 'plazo', 'fechas', 'fechas de entrega'], notes: ['notas', 'observaciones'],
};
const CUT_COLS: Record<string, string[]> = { key: ['clave', 'codigo'], label: ['etiqueta', 'nombre'], due: ['plazo', 'fecha'] };
const PLAN_KEYS: Record<string, string[]> = {
  instrument: ['instrumento'], code: ['codigo', 'codigo plan'], title: ['titulo', 'nombre'], from: ['desde', 'inicio', 'vigencia desde'], to: ['hasta', 'termino', 'vigencia hasta'],
  cadence: ['periodicidad', 'frecuencia', 'monitoreo'], status: ['estado'], owner: ['responsable', 'directivo'], resolution: ['resolucion', 'decreto', 'resolucion decreto', 'resolucion o decreto', 'rex'],
};

function table(sheet: SheetGrid | undefined, cols: Record<string, string[]>) {
  if (!sheet) return { present: false, unknown: [] as string[], rows: [] as { row: number; v: Record<string, string> }[], at: {} as Record<string, number> };
  const head = (sheet.rows[0] ?? []).map(norm);
  const at: Record<string, number> = {};
  for (const [field, names] of Object.entries(cols)) { const i = head.findIndex((h) => names.includes(h)); if (i >= 0) at[field] = i; }
  const known = new Set(Object.values(at));
  const unknown = (sheet.rows[0] ?? []).filter((h, i) => clean(h) && !known.has(i)).map(clean);
  const rows = sheet.rows.slice(1).map((r, i) => ({ row: i + 2, v: Object.fromEntries(Object.keys(cols).map((f) => [f, at[f] == null ? '' : keep(r?.[at[f]])])) }))
    .filter((r) => Object.values(r.v).some(Boolean));
  return { present: true, unknown, rows, at };
}

export function planCatalogXlsx(input: SheetGrid[]): CatalogPlan {
  const findings: Finding[] = [];
  const add = (severity: Finding['severity'], code: string, message: string, ref?: string) => findings.push({ severity, code, message, ref });
  const oficial = adaptarCdcOficial(input);
  const sheets = oficial ? oficial.sheets : input;
  for (const n of oficial?.notes ?? []) add('info', 'LIBRO_OFICIAL', n);
  const byName = (n: string) => sheets.find((s) => norm(s.name) === norm(n));
  const fail = () => ({ plans: [] as PlannedPlan[], findings, summary: { plans: 0, indicators: 0, history: 0, errors: findings.filter((f) => f.severity === 'error').length, warnings: 0 } });

  // ---- Plan ----
  const planSheet = byName(SHEET.plan);
  if (!planSheet) { add('error', 'SIN_HOJA_PLAN', `Falta la hoja «${SHEET.plan}». Descargue la plantilla y complete sus hojas.`); return fail(); }
  const kv: Record<string, string> = {};
  for (const r of planSheet.rows) {
    const label = norm(r?.[0]);
    for (const [field, names] of Object.entries(PLAN_KEYS)) if (names.includes(label) && kv[field] === undefined) kv[field] = keep(r?.[1]);
  }
  const instrument = pick(kv.instrument ?? '', INSTRUMENTS);
  if (!instrument) add('error', 'INSTRUMENTO', `Instrumento «${kv.instrument ?? ''}» no válido. Use: ${INSTRUMENTS.join(', ')}.`, 'Plan');
  const code = clean(kv.code);
  if (!/^[A-Za-z0-9][A-Za-z0-9_.\-]{2,59}$/.test(code)) add('error', 'CODIGO_PLAN', 'El código del plan es obligatorio (letras, números, guion; por ejemplo CDC-2027).', 'Plan');
  const title = clean(kv.title);
  if (!title) add('error', 'TITULO', 'El título del plan es obligatorio.', 'Plan');
  if (/^ejemplo/i.test(title)) add('error', 'EJEMPLO', 'El libro todavía tiene el título de ejemplo. Reemplace los datos de ejemplo por los del instrumento real.', 'Plan');
  const from = isoDate(kv.from ?? '');
  const to = isoDate(kv.to ?? '');
  if (!from) add('error', 'DESDE', 'La fecha «desde» es obligatoria (aaaa-mm-dd o dd-mm-aaaa).', 'Plan');
  if (!to) add('error', 'HASTA', 'La fecha «hasta» es obligatoria (aaaa-mm-dd o dd-mm-aaaa).', 'Plan');
  if (from && to && to < from) add('error', 'RANGO', 'La fecha «hasta» es anterior a «desde».', 'Plan');
  const cadence = pick(kv.cadence ?? 'MENSUAL', CADENCES);
  if (!cadence) add('error', 'PERIODICIDAD', `Periodicidad «${kv.cadence}» no válida. Use: ${CADENCES.join(', ')}.`, 'Plan');
  const statusRaw = clean(kv.status);
  const status = statusRaw ? pick(statusRaw, STATUSES) : 'VIGENTE';
  if (!status) add('error', 'ESTADO', `Estado «${statusRaw}» no válido. Use: ${STATUSES.join(', ')}.`, 'Plan');

  // ---- Cortes ----
  const cutsT = table(byName(SHEET.cuts), CUT_COLS);
  let periods: PlannedPeriod[] = [];
  const seenCut = new Set<string>();
  for (const { row, v } of cutsT.rows) {
    const key = clean(v.key);
    if (!key) { add('error', 'CORTE_SIN_CLAVE', 'Hay un corte sin clave.', `Cortes fila ${row}`); continue; }
    if (seenCut.has(key)) { add('error', 'CORTE_DUPLICADO', `El corte ${key} está repetido.`, `Cortes fila ${row}`); continue; }
    seenCut.add(key);
    const due = v.due ? isoDate(v.due) : null;
    if (v.due && !due) add('warning', 'CORTE_PLAZO', `El plazo «${v.due}» del corte ${key} no es una fecha válida; se ignora.`, `Cortes fila ${row}`);
    periods.push({ key, label: clean(v.label) || key, ...(due ? { due } : {}) });
  }
  if (!periods.length) {
    if (cadence === 'MENSUAL' && from) periods = monthly(Number(from.slice(0, 4)));
    else if (cadence) add('error', 'SIN_CORTES', `La periodicidad ${cadence} requiere la hoja «${SHEET.cuts}» con los cortes (clave, etiqueta, plazo).`, 'Cortes');
  }

  // ---- Indicadores ----
  const indSheet = byName(SHEET.indicators);
  if (!indSheet) add('error', 'SIN_HOJA_INDICADORES', `Falta la hoja «${SHEET.indicators}».`);
  const indT = table(indSheet, IND_COLS);
  if (indSheet && !('code' in indT.at)) add('error', 'SIN_COLUMNA_CODIGO', 'La hoja de indicadores no tiene la columna «Código».', SHEET.indicators);
  if (indSheet && !('name' in indT.at)) add('error', 'SIN_COLUMNA_NOMBRE', 'La hoja de indicadores no tiene la columna «Nombre».', SHEET.indicators);
  if (indT.unknown.length) add('info', 'COLUMNAS_IGNORADAS', `Columnas no reconocidas en Indicadores (se ignoran): ${indT.unknown.join(', ')}.`);
  if (indT.rows.length > MAX_INDICATORS) add('error', 'DEMASIADOS', `La hoja tiene más de ${MAX_INDICATORS} indicadores.`);
  const indicators: PlannedIndicator[] = [];
  const codes = new Set<string>();
  for (const { row, v } of indT.rows.slice(0, MAX_INDICATORS)) {
    const ref = `Indicadores fila ${row}`;
    const icode = clean(v.code);
    if (!icode) { add('error', 'INDICADOR_SIN_CODIGO', 'Hay un indicador sin código.', ref); continue; }
    if (codes.has(icode)) { add('error', 'INDICADOR_DUPLICADO', `El indicador ${icode} está repetido.`, ref); continue; }
    codes.add(icode);
    if (!clean(v.name)) add('error', 'INDICADOR_SIN_NOMBRE', `El indicador ${icode} no tiene nombre.`, ref);
    const kindRaw = clean(v.kind);
    const kind = kindRaw ? pick(kindRaw, KINDS) : 'percent';
    if (!kind) add('error', 'TIPO', `El tipo «${kindRaw}» del indicador ${icode} no es válido. Use: ${KINDS.join(', ')}.`, ref);
    const goalValue = v.goalValue ? num(v.goalValue) : v.goal ? num(v.goal) : null;
    if (v.goalValue && goalValue == null) add('warning', 'META_VALOR', `La meta numérica «${v.goalValue}» de ${icode} no es un número; se deja sin valor.`, ref);
    const weight = v.weight ? num(v.weight) : null;
    if (v.weight && weight == null) add('warning', 'PONDERACION', `La ponderación «${v.weight}» de ${icode} no es un número; se deja vacía.`, ref);
    if (weight != null && (weight < 0 || weight > 100)) add('error', 'PONDERACION_RANGO', `La ponderación de ${icode} debe estar entre 0 y 100.`, ref);
    const accN = norm(clean(v.accumulation));
    if (accN && accN !== 'ultimo' && accN !== 'suma') add('warning', 'ACUMULADO', `El acumulado anual «${clean(v.accumulation)}» de ${icode} no es válido (use ULTIMO o SUMA); se usa ULTIMO.`, ref);
    const position = num(v.position);
    indicators.push({
      code: icode, position: position != null && position > 0 ? Math.trunc(position) : indicators.length + 1, group: clean(v.group) || null, objective: keep(v.objective) || null,
      name: clean(v.name), shortName: clean(v.shortName) || null, formula: keep(v.formula) || null, unit: clean(v.unit) || null, kind: kind ?? 'percent', goal: clean(v.goal) || null,
      goalValue, weight, responsibleUnit: clean(v.responsibleUnit) || null, numeratorLabel: clean(v.numeratorLabel) || null, denominatorLabel: clean(v.denominatorLabel) || null,
      verification: keep(v.verification) || null, notes: keep(v.notes) || null, extra: accN === 'ultimo' || accN === 'suma' ? { acumulado: accN.toUpperCase() } : null, history: [], medios: [],
    });
  }
  if (indSheet && !indicators.length) add('error', 'SIN_INDICADORES', 'La hoja de indicadores no tiene filas.', SHEET.indicators);

  // ---- Medios de verificación ----
  const medT = table(byName(SHEET.media), MED_COLS);
  for (const { row, v } of medT.rows) {
    const ref = `Medios fila ${row}`;
    const ind = indicators.find((i) => i.code === clean(v.indicator));
    if (!ind) { add('error', 'MEDIO_INDICADOR', `El medio ${clean(v.code) || '(sin código)'} apunta al indicador «${clean(v.indicator)}», que no está en la hoja de indicadores.`, ref); continue; }
    const mcode = clean(v.code);
    if (!mcode) { add('error', 'MEDIO_SIN_CODIGO', `Hay un medio del indicador ${ind.code} sin código (por ejemplo MV-01).`, ref); continue; }
    if (ind.medios!.some((m) => m.code === mcode)) { add('error', 'MEDIO_DUPLICADO', `El medio ${mcode} del indicador ${ind.code} está repetido.`, ref); continue; }
    if (!clean(v.name)) add('error', 'MEDIO_SIN_NOMBRE', `El medio ${mcode} del indicador ${ind.code} no tiene nombre.`, ref);
    const perRaw = clean(v.periodicity);
    const periodicity = perRaw ? pick(perRaw, MEDIUM_PERIODICITY) : 'PUNTUAL';
    if (!periodicity) add('error', 'MEDIO_PERIODICIDAD', `La periodicidad «${perRaw}» del medio ${mcode} no es válida. Use: ${MEDIUM_PERIODICITY.join(', ')}.`, ref);
    const due: string[] = [];
    for (const part of v.due.split(/[;\n]+/).map((x) => x.trim()).filter(Boolean)) {
      const d = isoDate(part);
      if (!d) add('error', 'MEDIO_PLAZO', `El plazo «${part}» del medio ${mcode} no es una fecha válida (aaaa-mm-dd).`, ref);
      else if (!due.includes(d)) due.push(d);
    }
    if (!due.length) add('warning', 'MEDIO_SIN_PLAZOS', `El medio ${mcode} del indicador ${ind.code} no tiene plazos de entrega; no se podrá cargar hasta definirlos.`, ref);
    if (from && to) for (const d of due) if (d < from || d > to) add('warning', 'MEDIO_PLAZO_FUERA', `El plazo ${d} del medio ${mcode} está fuera de la vigencia del plan.`, ref);
    ind.medios!.push({ code: mcode, name: clean(v.name), periodicity: periodicity ?? 'PUNTUAL', due: due.sort(), notes: keep(v.notes) || null });
  }

  const errors = findings.filter((f) => f.severity === 'error').length;
  if (errors || !instrument || !cadence || !status || !from || !to) return { plans: [], findings, summary: { plans: 0, indicators: indicators.length, history: 0, errors, warnings: findings.filter((f) => f.severity === 'warning').length } };
  const plan: PlannedPlan = {
    instrument, code, title, periodFrom: from, periodTo: to, cadence, periods, status, owner: clean(kv.owner) || null,
    meta: { ...(clean(kv.resolution) ? { resolucion: clean(kv.resolution) } : {}), cargado: 'Libro de Excel' }, indicators,
  };
  return { plans: [plan], findings, summary: { plans: 1, indicators: indicators.length, history: 0, errors: 0, warnings: findings.filter((f) => f.severity === 'warning').length } };
}

// ---------- Libro: plantilla y exportación ----------
export interface WorkbookPlan {
  instrument: string; code: string; title: string; periodFrom: string; periodTo: string; cadence: string; status: string; owner: string | null; resolution: string | null;
  periods: PlannedPeriod[]; indicators: (Omit<PlannedIndicator, 'history' | 'extra'> & { medios?: PlannedMedium[]; acumulado?: string | null })[];
}
const HEAD = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2A5C' } } } as const;
function addTable(wb: ExcelJS.Workbook, name: string, header: string[], rows: (string | number | null)[][], widths: number[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow(header).eachCell((c) => { c.font = HEAD.font; c.fill = HEAD.fill; c.alignment = { vertical: 'middle', wrapText: true }; });
  for (const r of rows) ws.addRow(r.map((x) => x ?? ''));
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.eachRow((row, n) => { if (n > 1) row.alignment = { vertical: 'top', wrapText: true }; });
  return ws;
}
export async function buildCatalogWorkbook(p: WorkbookPlan): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const help = wb.addWorksheet(SHEET.help);
  help.getColumn(1).width = 110;
  const lines = [
    'Libro de catálogo de un instrumento de Planificación y Control de Gestión (SLEP Digital)',
    '',
    `1. Hoja «${SHEET.plan}»: los datos del instrumento (instrumento, código, título, vigencia, periodicidad, estado, responsable y resolución o decreto).`,
    `2. Hoja «${SHEET.cuts}»: los cortes de monitoreo (clave, etiqueta, plazo). Si la periodicidad es MENSUAL y la hoja queda vacía, se generan los 12 meses del año de «desde».`,
    `3. Hoja «${SHEET.indicators}»: una fila por indicador. Obligatorios: Código y Nombre. «Equipo» agrupa los indicadores por equipo responsable.`,
    `4. Hoja «${SHEET.media}»: una fila por medio de verificación. Indicador = código del indicador; Código = MV-01, MV-02…; Plazos = fechas aaaa-mm-dd separadas por «;».`,
    '',
    'Periodicidad del instrumento: MENSUAL, MONITOREOS, ANUAL o HITOS. Periodicidad de un medio: MENSUAL, TRIMESTRAL, SEMESTRAL, ANUAL o PUNTUAL.',
    'Tipo de indicador: percent (porcentaje), variation (variación), ratio (razón o monto) o literal (texto).',
    'Importar es repetible: crea el instrumento, actualiza las fichas y agrega indicadores y medios nuevos. Nunca borra reportes ya registrados.',
    'Cuando un decreto cambie los indicadores, cargue un libro nuevo con el código del año o decreto nuevo; los reportes del anterior se conservan.',
    'Antes de guardar cambios, la plataforma muestra una vista previa con los errores y advertencias.',
  ];
  lines.forEach((l, i) => { const c = help.getCell(i + 1, 1); c.value = l; c.alignment = { wrapText: true, vertical: 'top' }; if (i === 0) c.font = { bold: true, size: 13 }; });
  const plan = wb.addWorksheet(SHEET.plan);
  plan.getColumn(1).width = 22; plan.getColumn(2).width = 70;
  const kv: [string, string][] = [
    ['Instrumento', p.instrument], ['Código', p.code], ['Título', p.title], ['Desde', p.periodFrom], ['Hasta', p.periodTo], ['Periodicidad', p.cadence],
    ['Estado', p.status], ['Responsable', p.owner ?? ''], ['Resolución o decreto', p.resolution ?? ''],
  ];
  for (const [k, v] of kv) { const r = plan.addRow([k, v]); r.getCell(1).font = { bold: true }; }
  addTable(wb, SHEET.cuts, ['Clave', 'Etiqueta', 'Plazo'], p.periods.map((x) => [x.key, x.label, x.due ?? '']), [16, 40, 16]);
  addTable(wb, SHEET.indicators,
    ['Código', 'Orden', 'Equipo', 'Objetivo', 'Nombre', 'Nombre corto', 'Fórmula', 'Unidad', 'Tipo', 'Meta', 'Meta valor', 'Ponderación', 'Unidad responsable', 'Etiqueta numerador', 'Etiqueta denominador', 'Medios de verificación', 'Notas', 'Acumulado anual'],
    p.indicators.map((i) => [i.code, i.position, i.group, i.objective, i.name, i.shortName, i.formula, i.unit, i.kind, i.goal, i.goalValue, i.weight, i.responsibleUnit, i.numeratorLabel, i.denominatorLabel, i.verification, i.notes, i.acumulado ?? '']),
    [14, 7, 22, 30, 44, 20, 36, 8, 10, 14, 11, 12, 22, 24, 24, 36, 40, 16]);
  addTable(wb, SHEET.media, ['Indicador', 'Código', 'Nombre', 'Periodicidad', 'Plazos', 'Notas'],
    p.indicators.flatMap((i) => (i.medios ?? []).map((m) => [i.code, m.code, m.name, m.periodicity, m.due.join('; '), m.notes])), [14, 10, 50, 14, 50, 30]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
/** Plantilla con un ejemplo mínimo; el título «EJEMPLO…» impide importarla sin reemplazar los datos. */
export function templatePlan(): WorkbookPlan {
  const y = new Date().getFullYear() + 1;
  return {
    instrument: 'CDC', code: `CDC-${y}`, title: `EJEMPLO · Convenio de Desempeño Colectivo ${y}`, periodFrom: `${y}-01-01`, periodTo: `${y}-12-31`, cadence: 'MENSUAL', status: 'VIGENTE', owner: null, resolution: 'Resolución o decreto que fija los indicadores',
    periods: monthly(y),
    indicators: [
      { code: `CDC-${y}-I01`, position: 1, group: 'Apoyo Técnico-Pedagógico', objective: 'Fortalecer el cumplimiento de los compromisos institucionales.', name: 'Porcentaje de cumplimiento de actividades programadas', shortName: null,
        formula: '(Actividades ejecutadas / Actividades programadas) × 100', unit: '%', kind: 'percent', goal: '90 %', goalValue: 90, weight: 10, responsibleUnit: null,
        numeratorLabel: 'Actividades ejecutadas', denominatorLabel: 'Actividades programadas', verification: null, notes: null,
        medios: [{ code: 'MV-01', name: 'Plan de trabajo aprobado', periodicity: 'PUNTUAL', due: [`${y}-03-31`], notes: null }, { code: 'MV-02', name: 'Informe de cumplimiento', periodicity: 'SEMESTRAL', due: [`${y}-06-30`, `${y}-12-31`], notes: null }] },
      { code: `CDC-${y}-I02`, position: 2, group: 'Apoyo Técnico-Pedagógico', objective: null, name: 'Ejecución del plan de trabajo institucional', shortName: null, formula: null, unit: '%', kind: 'percent', goal: '100 %', goalValue: 100,
        weight: null, responsibleUnit: null, numeratorLabel: null, denominatorLabel: null, verification: null, notes: null, medios: [] },
    ],
  };
}
