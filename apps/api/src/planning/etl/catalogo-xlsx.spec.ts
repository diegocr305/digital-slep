import { describe, expect, it } from 'vitest';
import { readWorkbook } from '../../assets/etl/xlsx-reader';
import { WorkbookPlan, buildCatalogWorkbook, planCatalogXlsx, templatePlan } from './catalogo-xlsx';

const real = (): WorkbookPlan => {
  const t = templatePlan();
  return { ...t, title: 'Convenio de Desempeño Colectivo 2027', code: 'CDC-2027', periodFrom: '2027-01-01', periodTo: '2027-12-31' };
};
const load = async (p: WorkbookPlan) => planCatalogXlsx(await readWorkbook(await buildCatalogWorkbook(p)));
const codes = (r: { findings: { code: string; severity: string }[] }) => r.findings.filter((f) => f.severity === 'error').map((f) => f.code);

describe('catálogo en Excel', () => {
  it('la plantilla de ejemplo no se puede importar sin reemplazar los datos', async () => {
    const r = await load(templatePlan());
    expect(codes(r)).toContain('EJEMPLO');
    expect(r.plans).toHaveLength(0);
  });

  it('un libro completo se lee: plan, 12 cortes mensuales, indicadores y medios con plazos', async () => {
    const r = await load(real());
    expect(r.summary.errors).toBe(0);
    const p = r.plans[0];
    expect(p).toMatchObject({ instrument: 'CDC', code: 'CDC-2027', cadence: 'MENSUAL', status: 'VIGENTE', periodFrom: '2027-01-01', periodTo: '2027-12-31' });
    expect(p.periods).toHaveLength(12);
    expect(p.meta).toMatchObject({ resolucion: 'Resolución o decreto que fija los indicadores' });
    expect(p.periods[0]).toEqual({ key: '2027-01', label: 'Enero 2027' });
    expect(p.indicators.map((i) => i.code)).toEqual(['CDC-2027-I01', 'CDC-2027-I02']);
    const i1 = p.indicators[0];
    expect(i1).toMatchObject({ group: 'Apoyo Técnico-Pedagógico', goalValue: 90, weight: 10, numeratorLabel: 'Actividades ejecutadas', kind: 'percent' });
    expect(i1.medios).toEqual([
      { code: 'MV-01', name: 'Plan de trabajo aprobado', periodicity: 'PUNTUAL', due: ['2027-03-31'], notes: null },
      { code: 'MV-02', name: 'Informe de cumplimiento', periodicity: 'SEMESTRAL', due: ['2027-06-30', '2027-12-31'], notes: null },
    ]);
    expect(p.indicators[1].medios).toEqual([]);
  });

  it('exportar y volver a importar conserva el catálogo (para migrar o corregir)', async () => {
    const first = await load(real());
    const again = await load({
      ...real(), indicators: first.plans[0].indicators.map((i) => ({ ...i })),
    });
    expect(again.plans[0].indicators).toEqual(first.plans[0].indicators);
  });

  it('exige hoja Plan y datos obligatorios', async () => {
    expect(codes(planCatalogXlsx([{ name: 'Otra', rows: [['a']] }]))).toContain('SIN_HOJA_PLAN');
    const r = await load({ ...real(), instrument: 'XYZ', code: '', periodTo: '2026-01-01' });
    expect(codes(r)).toEqual(expect.arrayContaining(['INSTRUMENTO', 'CODIGO_PLAN', 'RANGO']));
  });

  it('detecta indicadores repetidos, medios huérfanos o repetidos, plazos y periodicidad inválidos', async () => {
    const p = real();
    const dup = { ...p.indicators[0] };
    p.indicators = [p.indicators[0], dup];
    let r = await load(p);
    expect(codes(r)).toContain('INDICADOR_DUPLICADO');

    const q = real();
    q.indicators[0].medios = [
      { code: 'MV-01', name: 'A', periodicity: 'QUINCENAL', due: ['2027-02-30'], notes: null },
      { code: 'MV-01', name: 'B', periodicity: 'ANUAL', due: [], notes: null },
    ];
    r = await load(q);
    expect(codes(r)).toEqual(expect.arrayContaining(['MEDIO_PERIODICIDAD', 'MEDIO_PLAZO', 'MEDIO_DUPLICADO']));
  });

  it('un medio sin plazos es advertencia; plazo fuera de la vigencia también', async () => {
    const q = real();
    q.indicators[0].medios = [{ code: 'MV-09', name: 'Sin plazo', periodicity: 'ANUAL', due: [], notes: null }, { code: 'MV-10', name: 'Fuera', periodicity: 'PUNTUAL', due: ['2028-01-15'], notes: null }];
    const r = await load(q);
    expect(r.summary.errors).toBe(0);
    expect(r.findings.map((f) => f.code)).toEqual(expect.arrayContaining(['MEDIO_SIN_PLAZOS', 'MEDIO_PLAZO_FUERA']));
  });

  it('periodicidad por monitoreos exige la hoja de cortes', async () => {
    const r = await load({ ...real(), cadence: 'MONITOREOS', periods: [] });
    expect(codes(r)).toContain('SIN_CORTES');
    const ok = await load({ ...real(), cadence: 'MONITOREOS', periods: [{ key: 'M1', label: 'Monitoreo 1', due: '2027-03-31' }, { key: 'M2', label: 'Monitoreo 2' }] });
    expect(ok.plans[0].periods).toEqual([{ key: 'M1', label: 'Monitoreo 1', due: '2027-03-31' }, { key: 'M2', label: 'Monitoreo 2' }]);
  });

  it('acepta fechas dd-mm-aaaa y números con coma o signo %', async () => {
    const p = real();
    const book = await readWorkbook(await buildCatalogWorkbook(p));
    const plan = book.find((s) => s.name === 'Plan')!;
    plan.rows[3] = ['Desde', '01-01-2027'];
    const ind = book.find((s) => s.name === 'Indicadores')!;
    const head = ind.rows[0].map((h) => h.toLowerCase());
    ind.rows[1][head.indexOf('meta valor')] = '92,5 %';
    ind.rows[1][head.indexOf('ponderación')] = '12,5';
    const r = planCatalogXlsx(book);
    expect(r.summary.errors).toBe(0);
    expect(r.plans[0].periodFrom).toBe('2027-01-01');
    expect(r.plans[0].indicators[0]).toMatchObject({ goalValue: 92.5, weight: 12.5 });
  });
});

describe('acumulado anual del indicador', () => {
  it('la columna Acumulado anual (ULTIMO o SUMA) pasa a la ficha; vacío no cambia nada; un valor inválido avisa', async () => {
    const plan = real();
    plan.indicators = [{ ...plan.indicators[0], acumulado: 'suma' }, { ...plan.indicators[1], acumulado: null }];
    const r = await load(plan);
    expect(r.plans[0].indicators.map((i) => i.extra)).toEqual([{ acumulado: 'SUMA' }, null]);
    const bad = await load({ ...plan, indicators: [{ ...plan.indicators[0], acumulado: 'promedio' }, plan.indicators[1]] });
    expect(bad.findings.map((f) => f.code)).toContain('ACUMULADO');
    expect(bad.plans[0].indicators[0].extra).toBeNull();
  });
});