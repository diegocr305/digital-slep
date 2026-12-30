/**
 * Planificador de la carga de catálogos de Planificación y Control de Gestión desde los «recursos» del aplicativo anterior
 * (archivo Recursos_Monitoreo_*.json del aplicativo de Google; se usa la versión más reciente). No toca la base: el servicio compara.
 *
 * Instrumentos que trae el archivo:
 *   FH_CATALOG    -> FH-<año>        (7 indicadores, monitoreo mensual)
 *   PAL_CATALOG   -> PAL-<año>       (8 acciones, 3 monitoreos)
 *   PEL_CATALOG   -> PEL-<período>   (83 compromisos, monitoreo anual) + antecedentes 2021-2026 como reportes históricos
 *   CDC_CATALOG   -> CDC-<año>       (9 indicadores, monitoreo mensual)
 *   ADP2_BASE     -> un plan por convenio ADP II (hitos: revisión a 6 meses y evaluación anual de cada año de gestión)
 * ADP_BASE (convenios ADP de directores) se carga con su propia carga desde la base de convenios en Excel.
 */
import type { Finding } from '../../assets/etl/inventario-etl';

export interface PlannedPeriod { key: string; label: string; due?: string }
/** Medio de verificación comprometido de un indicador: periodicidad y plazos propios. Se guarda en la ficha del indicador (extra.medios). */
export interface PlannedMedium { code: string; name: string; periodicity: string; due: string[]; notes: string | null }
export interface PlannedIndicator {
  code: string; position: number; group: string | null; objective: string | null; name: string; shortName: string | null; formula: string | null;
  unit: string | null; kind: 'percent' | 'variation' | 'ratio' | 'literal'; goal: string | null; goalValue: number | null; weight: number | null;
  responsibleUnit: string | null; numeratorLabel: string | null; denominatorLabel: string | null; verification: string | null; notes: string | null;
  extra: Record<string, unknown> | null;
  /** Si viene definido, reemplaza la lista de medios de verificación de la ficha (el libro de Excel siempre la trae). */
  medios?: PlannedMedium[];
  history: { periodKey: string; statusText: string | null; resultText: string | null; comment: string | null; sourceRef: string | null }[];
}
export interface PlannedPlan {
  instrument: 'FH' | 'PAL' | 'PEL' | 'CDC' | 'ADP_II'; code: string; title: string; periodFrom: string; periodTo: string;
  cadence: 'MENSUAL' | 'MONITOREOS' | 'ANUAL' | 'HITOS'; periods: PlannedPeriod[]; status: string; owner: string | null;
  meta: Record<string, unknown>; indicators: PlannedIndicator[];
}
export interface CatalogPlan { plans: PlannedPlan[]; findings: Finding[]; summary: { plans: number; indicators: number; history: number; errors: number; warnings: number } }

type Obj = Record<string, unknown>;
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const str = (v: unknown) => (v == null ? null : String(v).replace(/\s+/g, ' ').trim() || null);
const keep = (v: unknown) => (v == null ? null : String(v).trim() || null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^-?\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.replace(',', '.')) : null);
const iso = (v: unknown) => { const s = str(v); return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null; };
const monthly = (year: number): PlannedPeriod[] => MONTHS.map((m, i) => ({ key: `${year}-${String(i + 1).padStart(2, '0')}`, label: `${m} ${year}` }));
/** Texto de notas técnicas numeradas, una por línea. */
const notesText = (notes: unknown) => Array.isArray(notes)
  ? notes.map((n) => (typeof n === 'object' && n ? `${(n as Obj).number ?? (n as Obj).section ?? ''}${(n as Obj).number ? '.' : ''} ${(n as Obj).text ?? ''}`.trim() : String(n))).filter(Boolean).join('\n')
  : keep(notes);
const addMonths = (isoDate: string, m: number) => {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + m);
  return d.toISOString().slice(0, 10);
};

export function planCatalog(json: unknown): CatalogPlan {
  const findings: Finding[] = [];
  const add = (severity: Finding['severity'], code: string, message: string, ref?: string) => findings.push({ severity, code, message, ref });
  const root = (json && typeof json === 'object' ? json : {}) as Obj;
  const data = (root.data && typeof root.data === 'object' ? root.data : root) as Obj;
  const plans: PlannedPlan[] = [];

  // ---------- FH ----------
  const fh = Array.isArray(data.FH_CATALOG) ? (data.FH_CATALOG as Obj[]) : null;
  if (fh?.length) {
    const year = Number(String(fh[0].id ?? '').match(/(\d{4})/)?.[1]) || new Date().getFullYear();
    plans.push({
      instrument: 'FH', code: `FH-${year}`, title: `FH ${year} · Indicadores estratégicos (DIPRES)`, periodFrom: `${year}-01-01`, periodTo: `${year}-12-31`,
      cadence: 'MENSUAL', periods: monthly(year), status: 'VIGENTE', owner: null, meta: { fuente: 'FH aprobado DIPRES', cargado: 'Recursos del aplicativo anterior' },
      indicators: fh.map((f, i) => ({
        code: String(f.id), position: Number(f.number) || i + 1, group: str(f.classification), objective: keep(f.objective), name: keep(f.name) ?? String(f.id), shortName: str(f.short),
        formula: keep(f.formula), unit: str(f.unit), kind: f.kind === 'variation' ? 'variation' : str(f.unit) === 'M$' ? 'ratio' : 'percent',
        goal: f.target != null ? `${f.target}${str(f.unit) === '%' ? ' %' : ` ${str(f.unit) ?? ''}`}`.trim() : null, goalValue: num(f.target), weight: null, responsibleUnit: null,
        numeratorLabel: str(f.numeratorLabel), denominatorLabel: str(f.denominatorLabel), verification: null, notes: notesText(f.technicalNotes),
        extra: { metaNumerador: f.targetNumerator ?? null, metaDenominador: f.targetDenominator ?? null, estimado2026: str(f.estimated2026Text), hitos: f.deadlines ?? [], operandosEnPorcentaje: !!f.operandPercent },
        history: [],
      })),
    });
  } else add('info', 'SIN_FH', 'El archivo no trae el catálogo FH.');

  // ---------- PAL ----------
  const pal = data.PAL_CATALOG as Obj | undefined;
  if (pal && Array.isArray(pal.indicators)) {
    const year = Number(pal.year) || new Date().getFullYear();
    const monitors = Array.isArray(pal.monitors) ? (pal.monitors as Obj[]) : [];
    plans.push({
      instrument: 'PAL', code: `PAL-${year}`, title: `PAL ${year} · Plan Anual Local`, periodFrom: `${year}-01-01`, periodTo: `${year}-12-31`, cadence: 'MONITOREOS',
      periods: (monitors.length ? monitors : [{ number: 1, month: `${year}-03-01` }, { number: 2, month: `${year}-07-01` }, { number: 3, month: `${year}-12-01` }]).map((m) => {
        const month = iso(m.month) ?? `${year}-01-01`;
        return { key: `M${m.number}`, label: `Monitoreo ${m.number} · ${MONTHS[Number(month.slice(5, 7)) - 1].toLowerCase()}`, due: month };
      }),
      status: str(pal.status) ?? 'VIGENTE', owner: null, meta: { estado: str(pal.status), cronograma: str(pal.scheduleText) },
      indicators: (pal.indicators as Obj[]).map((a, i) => {
        const sf = (a.sourceFields ?? {}) as Obj;
        const tech = (a.technical ?? {}) as Obj;
        return {
          code: String(a.id), position: Number(a.number) || i + 1, group: str(sf['Tipo de acción']), objective: keep(sf['Objetivo Estratégico PEL']),
          name: keep(tech['Indicador']) ?? keep(sf['Nombre acción']) ?? String(a.id), shortName: str(a.short), formula: keep(tech['Fórmula']), unit: '%', kind: 'percent',
          goal: keep(tech['Meta']), goalValue: num(a.target) != null ? Number(a.target) * 100 : null, weight: null,
          responsibleUnit: str(sf['Unidad responsable y unidades corresponsables']) ?? str(a.area), numeratorLabel: str(a.numeratorLabel), denominatorLabel: str(a.denominatorLabel),
          verification: keep(tech['Medios de verificación']), notes: keep(tech['Notas Metodológicas']),
          extra: {
            accion: keep(sf['Nombre acción']), descripcion: keep(sf['Descripción acción']), lineaPEL: keep(sf['Línea Estratégica PEL']), plazo: str(a.due),
            avanceEsperado: keep(sf['Avance anual esperado']), poblacion: keep(sf['Población objetivo/ cobertura/ institución']), periodicidad: str(sf['Periodicidad de ejecución']),
            hallazgo: keep(tech['Hallazgo o justificación']), aclaracion: str(a.warning),
          },
          history: [],
        };
      }),
    });
    for (const a of pal.indicators as Obj[]) if (str(a.warning)) add('warning', 'PAL_ACLARAR_FORMULACION', `${a.id}: ${str(a.warning)}`, String(a.id));
  } else add('info', 'SIN_PAL', 'El archivo no trae el catálogo PAL.');

  // ---------- PEL ----------
  const pel = data.PEL_CATALOG as Obj | undefined;
  if (pel && Array.isArray(pel.indicators)) {
    const period = str(pel.period) ?? '2021-2027';
    const [y1, y2] = period.split('-').map(Number);
    const years: PlannedPeriod[] = [];
    for (let y = y1; y <= y2; y++) years.push({ key: String(y), label: `Año ${y}` });
    let history = 0;
    plans.push({
      instrument: 'PEL', code: `PEL-${period}`, title: `PEL ${period} · Plan Estratégico Local`, periodFrom: `${y1}-01-01`, periodTo: `${y2}-12-31`, cadence: 'ANUAL', periods: years,
      status: 'VIGENTE', owner: null, meta: { versionCatalogo: str(pel.version), corte: str(pel.cutoff), criterios: pel.criteria ?? [] },
      indicators: (pel.indicators as Obj[]).map((p, i) => {
        const annual = (p.annual ?? {}) as Record<string, Obj | null>;
        const hist = Object.entries(annual).filter(([, a]) => a && (str(a.status) || str(a.result))).map(([y, a]) => ({
          periodKey: y, statusText: str(a!.status), resultText: str(a!.result), comment: keep(a!.reason),
          sourceRef: [str(a!.location), str(a!.sourceDate) ? `fecha ${str(a!.sourceDate)}` : null, str(a!.dataYear) ? `dato ${str(a!.dataYear)}` : null].filter(Boolean).join(' · ') || null,
        }));
        history += hist.length;
        return {
          code: String(p.id), position: i + 1, group: str(p.group), objective: keep(p.objective), name: keep(p.name) ?? String(p.id), shortName: str(p.code) ? `${p.code}` : null,
          formula: keep(p.formula), unit: /%/.test(String(p.target ?? '')) ? '%' : null, kind: /%/.test(String(p.target ?? '')) ? 'percent' : 'literal',
          goal: str(p.target), goalValue: num(String(p.target ?? '').replace('%', '')), weight: null, responsibleUnit: str(p.owner), numeratorLabel: null, denominatorLabel: null,
          verification: keep(p.verification), notes: [keep(p.originalObservation), keep(p.designObservation)].filter(Boolean).join('\n') || null,
          extra: {
            codigoFuente: str(p.code), periodicidad: str(p.frequency), lineaBase: str(p.baseline), notasAuditoria: keep(p.auditNotes), ultimoAnioConResultado: p.lastResultYear ?? null,
            aniosNoReportados: str(p.unreportedYears), retiroFormal: str(p.formalRemoval), proximaAccion: str(p.nextAction), criterioNoMedicion: p.nonMeasurementCriterion ?? null,
          },
          history: hist,
        };
      }),
    });
    add('info', 'PEL_HISTORICO', `PEL: se cargan ${history} antecedentes anuales (2021-2026) como reportes históricos, con su estado y fuente originales.`);
  } else add('info', 'SIN_PEL', 'El archivo no trae el catálogo PEL.');

  // ---------- CDC ----------
  const cdc = Array.isArray(data.CDC_CATALOG) ? (data.CDC_CATALOG as Obj[]) : null;
  if (cdc?.length) {
    const year = Number(String(cdc[0].id ?? '').match(/(\d{4})/)?.[1]) || new Date().getFullYear();
    const teams = new Map<string, number>();
    for (const c of cdc) teams.set(String(c.team), (teams.get(String(c.team)) ?? 0) + (num(c.weight) ?? 0));
    for (const [t, w] of teams) if (Math.abs(w - 100) > 0.01) add('warning', 'CDC_PONDERACION_EQUIPO', `CDC ${year}: las ponderaciones del equipo «${t}» suman ${w} %, no 100 %.`);
    plans.push({
      instrument: 'CDC', code: `CDC-${year}`, title: `CDC ${year} · Convenio de Desempeño Colectivo`, periodFrom: `${year}-01-01`, periodTo: `${year}-12-31`,
      cadence: 'MENSUAL', periods: monthly(year), status: 'VIGENTE', owner: null, meta: {},
      indicators: cdc.map((c, i) => {
        const sf = (c.sourceFields ?? {}) as Obj;
        return {
          code: String(c.id), position: i + 1, group: str(c.team), objective: keep(c.objective), name: keep(c.name) ?? String(c.id), shortName: null, formula: keep(c.formula),
          unit: '%', kind: 'percent', goal: num(c.target) != null ? `${c.target} %` : str(c.target), goalValue: num(c.target), weight: num(c.weight), responsibleUnit: str(c.unit),
          numeratorLabel: null, denominatorLabel: null, verification: keep(c.evidence), notes: notesText(c.notes),
          extra: { plazo: iso(c.due), dimension: str(sf['Dimensión']), ambito: str(sf['Ámbito de control']) },
          history: [],
        };
      }),
    });
  } else add('info', 'SIN_CDC', 'El archivo no trae el catálogo CDC.');

  // ---------- ADP II ----------
  const adp2 = Array.isArray(data.ADP2_BASE) ? (data.ADP2_BASE as Obj[]) : [];
  for (const a of adp2) {
    const start = iso(a.start);
    const end = iso(a.end);
    if (!start || !end) { add('error', 'ADP2_FECHAS', `Convenio ADP II ${a.id}: faltan fechas de inicio o término.`, String(a.id)); continue; }
    const years = Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / (365.25 * 86_400_000)));
    const periods: PlannedPeriod[] = [];
    for (let y = 1; y <= years; y++) {
      periods.push({ key: `A${y}-6M`, label: `Año ${y} · revisión a 6 meses`, due: addMonths(start, (y - 1) * 12 + 6) });
      periods.push({ key: `A${y}-ANUAL`, label: `Año ${y} · evaluación anual`, due: addMonths(start, y * 12) });
    }
    const corr = (a.correction ?? null) as Obj | null;
    if (corr && str(corr.status)) add('warning', 'ADP2_CORRECCION_PENDIENTE', `Convenio ADP II ${a.id}: ${str(corr.status)} (${str(corr.date) ?? 's/f'}). Se carga el convenio firmado; la corrección queda como antecedente.`, String(a.id));
    plans.push({
      instrument: 'ADP_II', code: String(a.id), title: `ADP II · ${str(a.director)} · ${str(a.role)}`, periodFrom: start, periodTo: end, cadence: 'HITOS', periods, status: 'VIGENTE',
      owner: str(a.director),
      meta: { cargo: str(a.role), firmado: iso(a.signed), resolucion: str(a.resolution), fechaResolucion: iso(a.resolutionDate), baseFechas: keep(a.dateBasis), glosario: keep(a.glossary), correccion: corr },
      indicators: (Array.isArray(a.indicators) ? (a.indicators as Obj[]) : []).map((ind, i) => {
        const targets = Array.isArray(ind.targets) ? ind.targets : [];
        const criteria = Array.isArray(ind.criteria) ? ind.criteria.map(String) : [];
        const evidence = Array.isArray(ind.evidence) ? (ind.evidence as unknown[]).map((year, k) => `Año ${k + 1}: ${Array.isArray(year) ? (year as Obj[]).map((e) => str(e.name)).join('; ') : ''}`) : [];
        return {
          code: String(ind.id), position: Number(ind.number) || i + 1, group: null, objective: keep(ind.objective), name: keep(ind.name) ?? String(ind.id), shortName: null,
          formula: keep(ind.formula), unit: '%', kind: 'percent', goal: targets.length ? targets.map((t, k) => `Año ${k + 1}: ${t} %${criteria[k] ? ` (${criteria[k]})` : ''}`).join(' · ') : null,
          goalValue: num(targets[0]), weight: num(ind.weight), responsibleUnit: str(a.role), numeratorLabel: null, denominatorLabel: null,
          verification: evidence.join('\n') || null, notes: [keep(ind.notes), keep(ind.assumptions) ? `Supuestos: ${keep(ind.assumptions)}` : null].filter(Boolean).join('\n') || null,
          extra: { metasPorAnio: targets, criteriosPorAnio: criteria, advertencia: str(ind.warning), paginas: str(ind.pages) },
          history: [],
        };
      }),
    });
    const w = (Array.isArray(a.indicators) ? (a.indicators as Obj[]) : []).reduce((n, x) => n + (num(x.weight) ?? 0), 0);
    if (Math.abs(w - 100) > 0.01) add('warning', 'ADP2_PONDERACION', `Convenio ADP II ${a.id}: las ponderaciones suman ${w} %, no 100 %.`, String(a.id));
  }
  if (!adp2.length) add('info', 'SIN_ADP2', 'El archivo no trae convenios ADP II.');

  if (!plans.length) add('error', 'ARCHIVO_SIN_CATALOGOS', 'El archivo no trae catálogos reconocibles (FH_CATALOG, PAL_CATALOG, PEL_CATALOG, CDC_CATALOG o ADP2_BASE).');
  for (const p of plans) {
    const codes = new Set<string>();
    for (const i of p.indicators) {
      if (codes.has(i.code)) add('error', 'INDICADOR_REPETIDO', `${p.code}: el indicador ${i.code} viene repetido.`, i.code);
      codes.add(i.code);
      if (!i.formula) add('info', 'SIN_FORMULA', `${p.code} · ${i.code}: sin fórmula informada.`, i.code);
    }
  }
  const summary = {
    plans: plans.length, indicators: plans.reduce((n, p) => n + p.indicators.length, 0), history: plans.reduce((n, p) => n + p.indicators.reduce((m, i) => m + i.history.length, 0), 0),
    errors: findings.filter((f) => f.severity === 'error').length, warnings: findings.filter((f) => f.severity === 'warning').length,
  };
  return { plans, findings, summary };
}

/** Resultado de un reporte según el tipo de indicador. Devuelve null si faltan datos o el denominador es 0. */
export function computeResult(kind: string, numerator: number | null, denominator: number | null): number | null {
  if (numerator == null || denominator == null || denominator === 0) return null;
  const r = kind === 'variation' ? (numerator / denominator - 1) * 100 : kind === 'ratio' ? numerator / denominator : (numerator / denominator) * 100;
  return Math.round(r * 100) / 100;
}
