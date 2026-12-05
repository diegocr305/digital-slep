import type { Finding, SheetGrid } from '../../assets/etl/inventario-etl';
import { parseDate, slug } from '../../assets/etl/inventario-etl';

export interface PlannedVerifier { number: number; medium: string; technicalNote: string | null; provisions: string | null }
export interface PlannedIndicator {
  position: number; area: string; objective: string; name: string; formula: string | null; goals: string[];
  weight: number | null; weightRaw: string | null; assumptions: string | null; verifiers: PlannedVerifier[];
}
export interface PlannedAgreement {
  sourceKey: string; rbd: string; school: string; director: string; startYear: number; startDate: string; endDate: string;
  status: 'EN_SEGUIMIENTO' | 'CERRADO'; statusNote: string | null; indicators: PlannedIndicator[];
}
export interface AdpEePlan {
  agreements: PlannedAgreement[]; findings: Finding[];
  summary: { agreements: number; indicators: number; verifiers: number; closed: number; errors: number; warnings: number };
}

const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const keepLines = (s: string | undefined) => (s ?? '').replace(/[ \t]+/g, ' ').trim();
const EMPTY = /^(-|—|–|n\/a|no aplica|sin dato|)$/i;

/** "0.1", "0,1", "10%", "10" -> 0.1; "-", "No aplica", vacío -> null. */
export function parseWeight(raw: string | undefined): number | null {
  const s = clean(raw);
  if (EMPTY.test(s)) return null;
  const pct = s.endsWith('%');
  const n = Number(s.replace('%', '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return null;
  const v = pct || n > 1 ? n / 100 : n;
  return v > 1 ? null : Math.round(v * 10000) / 10000;
}

/**
 * Planifica la carga de convenios ADP de directores de establecimientos desde la hoja CONVENIO de la base de la unidad.
 * Cada fila es un medio de verificación; se agrupa en convenio (RBD + año de inicio), indicador y medio.
 * Detecta ponderaciones que no suman 100 %, metas vacías, fechas inconsistentes y datos repetidos con valores distintos.
 */
export function planAdpEe(sheets: SheetGrid[]): AdpEePlan {
  const findings: Finding[] = [];
  const add = (severity: Finding['severity'], code: string, message: string, ref?: string) => findings.push({ severity, code, message, ref });
  const sheet = sheets.find((s) => slug(s.name) === 'convenio') ?? sheets[0];
  const empty = (): AdpEePlan => ({ agreements: [], findings, summary: { agreements: 0, indicators: 0, verifiers: 0, closed: 0, errors: findings.filter((f) => f.severity === 'error').length, warnings: 0 } });
  if (!sheet || !sheet.rows.length) { add('error', 'SIN_HOJA', 'No se encontró la hoja CONVENIO.'); return empty(); }
  const head = sheet.rows[0].map(slug);
  const find = (re: RegExp) => head.findIndex((h) => re.test(h));
  const c = {
    school: find(/^establecimiento/), rbd: find(/^rbd/), director: find(/^director/), year: find(/^ano de inicio/), start: find(/^fecha de inicio/), end: find(/^fecha de termino/),
    status: find(/^estado/), area: find(/^area/), objective: find(/^objetivo/), indicator: find(/^indicador/), formula: find(/^formula/),
    goals: [1, 2, 3, 4, 5].map((n) => find(new RegExp(`^meta ano ${n}$`))), weight: find(/^ponderacion/), assumptions: find(/^supuestos/),
    vnum: find(/^n verificador/), medium: find(/^medio de verificacion/), note: find(/^nota tecnica/), provisions: find(/^disposiciones/),
  };
  const need = { Establecimiento: c.school, RBD: c.rbd, 'Director/a': c.director, 'Año de inicio': c.year, Indicador: c.indicator, 'Medio de verificación': c.medium };
  const lacking = Object.entries(need).filter(([, i]) => i < 0).map(([n]) => n);
  if (lacking.length) { add('error', 'COLUMNAS_FALTANTES', `Faltan columnas en la hoja: ${lacking.join(', ')}.`); return empty(); }
  const at = (row: string[], i: number) => (i >= 0 ? keepLines(row[i]) : '');

  const agreements = new Map<string, PlannedAgreement>();
  const indIndex = new Map<string, PlannedIndicator>();
  sheet.rows.slice(1).forEach((row, k) => {
    if (!row.some((x) => clean(x))) return;
    const line = k + 2;
    const rbd = clean(row[c.rbd]);
    const year = Number(clean(row[c.year]));
    if (!/^\d+$/.test(rbd) || !Number.isInteger(year)) { add('warning', 'FILA_SIN_RBD_O_ANO', 'Fila sin RBD o año de inicio válidos: omitida.', `fila ${line}`); return; }
    const key = `${rbd}-${year}`;
    const startDate = parseDate(row[c.start]);
    const endDate = parseDate(row[c.end]);
    let a = agreements.get(key);
    const director = clean(row[c.director]);
    if (!a) {
      if (!startDate || !endDate) add('warning', 'FECHAS_INVALIDAS', `Convenio ${key}: fecha de inicio o término inválida; se usa 1 de enero del año de inicio y 5 años de plazo.`, `fila ${line}`);
      const closed = /cerrad|renuncia|cese/.test(slug(clean(row[c.status])));
      a = {
        sourceKey: key, rbd, school: clean(row[c.school]), director, startYear: year,
        startDate: startDate ?? `${year}-01-01`, endDate: endDate ?? `${year + 5}-01-01`,
        status: closed ? 'CERRADO' : 'EN_SEGUIMIENTO', statusNote: closed ? clean(row[c.status]) : null, indicators: [],
      };
      agreements.set(key, a);
    } else {
      if (director && slug(director) !== slug(a.director)) add('warning', 'DIRECTOR_DISTINTO_EN_CONVENIO', `Convenio ${key}: la fila ${line} trae otro director que las anteriores. Se conserva el primero.`, `fila ${line}`);
      if (startDate && startDate !== a.startDate) add('warning', 'FECHA_INICIO_DISTINTA', `Convenio ${key}: la fila ${line} trae otra fecha de inicio. Se conserva la primera.`, `fila ${line}`);
    }
    const name = at(row, c.indicator);
    const objective = at(row, c.objective);
    if (!name) { add('warning', 'FILA_SIN_INDICADOR', 'Fila sin indicador: omitida.', `fila ${line}`); return; }
    const ik = `${key}|${slug(objective)}|${slug(name)}`;
    let ind = indIndex.get(ik);
    if (!ind) {
      const goals = c.goals.map((i) => at(row, i)).map((g) => (EMPTY.test(g) ? '' : g));
      const wRaw = at(row, c.weight);
      ind = {
        position: a.indicators.length + 1, area: at(row, c.area), objective, name, formula: at(row, c.formula) || null,
        goals, weight: parseWeight(wRaw), weightRaw: wRaw || null, assumptions: EMPTY.test(at(row, c.assumptions)) ? null : at(row, c.assumptions),
        verifiers: [],
      };
      if (!goals.some((g) => g)) add('warning', 'INDICADOR_SIN_METAS', `Convenio ${key}: el indicador ${ind.position} no tiene metas.`, `fila ${line}`);
      if (wRaw && !EMPTY.test(wRaw) && ind.weight == null) add('warning', 'PONDERACION_ILEGIBLE', `Convenio ${key}: ponderación "${wRaw}" no se pudo interpretar.`, `fila ${line}`);
      a.indicators.push(ind);
      indIndex.set(ik, ind);
    } else if (ind.weight == null) {
      const w = parseWeight(at(row, c.weight));
      if (w != null) { ind.weight = w; ind.weightRaw = at(row, c.weight); }
    }
    const medium = at(row, c.medium);
    const number = Number(clean(row[c.vnum])) || ind.verifiers.length + 1;
    if (!medium) { add('warning', 'MEDIO_VACIO', `Convenio ${key}: indicador ${ind.position} con un medio de verificación vacío.`, `fila ${line}`); return; }
    if (ind.verifiers.some((v) => v.number === number)) { add('warning', 'MEDIO_REPETIDO', `Convenio ${key}: indicador ${ind.position} repite el medio Nº ${number}; se omite la repetición.`, `fila ${line}`); return; }
    ind.verifiers.push({ number, medium, technicalNote: at(row, c.note) || null, provisions: at(row, c.provisions) || null });
  });

  for (const a of agreements.values()) {
    const weights = a.indicators.map((i) => i.weight).filter((w): w is number => w != null);
    const sum = Math.round(weights.reduce((x, y) => x + y, 0) * 10000) / 10000;
    if (weights.length && Math.abs(sum - 1) > 0.001) add('warning', 'PONDERACION_NO_SUMA_100', `Convenio ${a.sourceKey} (${a.school}): las ponderaciones suman ${Math.round(sum * 100)} %, no 100 %.`);
    if (!weights.length) add('info', 'SIN_PONDERACIONES', `Convenio ${a.sourceKey} (${a.school}): sin ponderaciones informadas.`);
    const years = (Date.parse(a.endDate) - Date.parse(a.startDate)) / (365.25 * 86_400_000);
    if (a.status === 'EN_SEGUIMIENTO' && Math.abs(years - 5) > 0.1) add('warning', 'VIGENCIA_ATIPICA', `Convenio ${a.sourceKey} (${a.school}): la vigencia es de ${years.toFixed(1)} años, no 5.`);
    if (a.status === 'CERRADO') add('info', 'CONVENIO_CERRADO', `Convenio ${a.sourceKey} (${a.school}): cerrado (${a.statusNote}).`);
    if (Date.parse(a.endDate) < Date.now() && a.status === 'EN_SEGUIMIENTO') add('warning', 'CONVENIO_VENCIDO', `Convenio ${a.sourceKey} (${a.school}): terminó el ${a.endDate} y sigue en seguimiento.`);
  }
  const list = [...agreements.values()];
  const rbdYears = new Map<string, number[]>();
  list.forEach((a) => rbdYears.set(a.rbd, [...(rbdYears.get(a.rbd) ?? []), a.startYear]));
  for (const [rbd, ys] of rbdYears) if (ys.length > 1) add('info', 'VARIOS_CONVENIOS_MISMO_RBD', `El RBD ${rbd} tiene convenios que parten en ${ys.join(' y ')}.`);
  const summary = {
    agreements: list.length, indicators: list.reduce((n, a) => n + a.indicators.length, 0),
    verifiers: list.reduce((n, a) => n + a.indicators.reduce((m, i) => m + i.verifiers.length, 0), 0), closed: list.filter((a) => a.status === 'CERRADO').length,
    errors: findings.filter((f) => f.severity === 'error').length, warnings: findings.filter((f) => f.severity === 'warning').length,
  };
  return { agreements: list, findings, summary };
}
