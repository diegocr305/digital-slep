import { DEFAULT_RULE, PENDIENTES_PLANIFICACION, achievement, calificacionDe, complianceOf, parseGoal, ruleOf, ruleSchema, weightedFinal } from './adp-calificacion';

describe('cumplimiento de un indicador', () => {
  it('por defecto es proporcional a la meta y no pasa de 100 %', () => {
    expect(complianceOf(80, 100)).toBe(80);
    expect(complianceOf(45, 90)).toBe(50);
    expect(complianceOf(120, 100)).toBe(100);
    expect(complianceOf(100, 80)).toBe(100);
  });
  it('sin resultado o sin meta válida no se calcula', () => {
    expect(complianceOf(null, 100)).toBeNull();
    expect(complianceOf(50, null)).toBeNull();
    expect(complianceOf(50, 0)).toBeNull();
    expect(achievement(Number.NaN, 100)).toBeNull();
  });
  it('todo o nada: cumple la meta o no suma', () => {
    const r = ruleSchema.parse({ method: 'TODO_O_NADA' });
    expect(complianceOf(100, 100, r)).toBe(100);
    expect(complianceOf(99.9, 100, r)).toBe(0);
    expect(complianceOf(90, 90, r)).toBe(100);
  });
  it('por tramos: usa el tramo más alto alcanzado', () => {
    const r = ruleSchema.parse({ method: 'TRAMOS', tramos: [{ desde: 95, cumplimiento: 100 }, { desde: 75, cumplimiento: 60 }, { desde: 50, cumplimiento: 30 }] });
    expect([96, 95, 80, 50, 49].map((x) => complianceOf(x, 100, r))).toEqual([100, 100, 60, 30, 0]);
    expect(() => ruleSchema.parse({ method: 'TRAMOS' })).toThrow(/al menos un tramo/);
  });
  it('un supuesto aceptado da el indicador por cumplido, aunque no haya resultado', () => {
    expect(complianceOf(null, 100, DEFAULT_RULE, { assumptionAccepted: true })).toBe(100);
    expect(complianceOf(10, 100, ruleSchema.parse({ assumptionCountsAsMet: false }), { assumptionAccepted: true })).toBe(10);
  });
  it('el tope es configurable', () => {
    expect(complianceOf(120, 100, ruleSchema.parse({ cap: 120 }))).toBe(120);
  });
});
describe('resultado final ponderado', () => {
  const items = [{ code: 'I1', weight: 30, compliance: 100 }, { code: 'I2', weight: 20, compliance: 50 }, { code: 'I3', weight: 20, compliance: 100 }, { code: 'I4', weight: 15, compliance: 80 }, { code: 'I5', weight: 15, compliance: 0 }];
  it('suma ponderación × cumplimiento', () => {
    expect(weightedFinal(items)).toMatchObject({ final: 72, complete: true, missing: [], weightsOk: true });
  });
  it('un indicador sin informar deja el resultado parcial y lo nombra', () => {
    const r = weightedFinal([...items.slice(0, 4), { code: 'I5', weight: 15, compliance: null }]);
    expect(r).toMatchObject({ final: 72, complete: false, missing: ['I5'] });
  });
  it('avisa si las ponderaciones no suman 100', () => {
    expect(weightedFinal([{ code: 'A', weight: 60, compliance: 100 }, { code: 'B', weight: 30, compliance: 100 }])).toMatchObject({ weightsOk: false, complete: false, totalWeight: 90 });
  });
  it('redondea a los decimales de la regla', () => {
    expect(weightedFinal([{ code: 'A', weight: 33.33, compliance: 100 }, { code: 'B', weight: 66.67, compliance: 33.3333 }], 2).final).toBe(55.55);
    expect(weightedFinal([{ code: 'A', weight: 100, compliance: 33.3333 }], 0).final).toBe(33);
  });
});
describe('meta numérica del año', () => {
  it('acepta números y textos como «80», «80 %» o «80,5»', () => {
    expect([100, '80', '80 %', ' 80,5 % ', '12.5'].map(parseGoal)).toEqual([100, 80, 80, 80.5, 12.5]);
  });
  it('cualquier otro texto no es una meta calculable', () => {
    expect([null, undefined, '', 'Diagnóstico y línea base', Number.NaN, {}].map(parseGoal)).toEqual([null, null, null, null, null, null]);
  });
});
describe('propuesta de calificación provisoria', () => {
  const base = { saved: true, assumptionInformed: false, criterion: null };
  const input = (over: object) => ({ id: 'x', code: 'I1', name: 'Indicador', weight: 50, goalRaw: 100, result: 80, ...base, ...over });
  it('calcula el cumplimiento de cada indicador y el resultado final ponderado', () => {
    const r = calificacionDe([input({ id: 'a', code: 'I1', weight: 50, goalRaw: 100, result: 80 }), input({ id: 'b', code: 'I2', weight: 50, goalRaw: '80 %', result: 100 })]);
    expect(r.rows.map((x) => [x.code, x.achievement, x.compliance])).toEqual([['I1', 80, 80], ['I2', 125, 100]]);
    expect(r).toMatchObject({ final: 90, complete: true, missing: [], weightsOk: true });
  });
  it('un indicador sin antecedentes o sin resultado deja el resultado parcial y explica por qué', () => {
    const r = calificacionDe([input({ id: 'a', code: 'I1', result: 80 }), input({ id: 'b', code: 'I2', saved: false, result: null }), input({ id: 'c', code: 'I3', weight: null, result: null })]);
    expect(r.rows[1]).toMatchObject({ compliance: null, note: 'Sin antecedentes cargados' });
    expect(r.rows[2].note).toBe('Sin resultado: falta el numerador y el denominador');
    expect(r).toMatchObject({ complete: false, missing: ['I2'] });
  });
  it('una meta que no es número no se calcula y lo dice', () => {
    const r = calificacionDe([input({ goalRaw: 'Diagnóstico y línea base', result: 100 })]);
    expect(r.rows[0]).toMatchObject({ goal: null, compliance: null });
    expect(r.rows[0].note).toMatch(/meta no es un número/);
  });
  it('el supuesto informado NO se da por cumplido hasta que la jefatura lo acepte', () => {
    const r = calificacionDe([input({ goalRaw: 100, result: 50, assumptionInformed: true, weight: 100 })]);
    expect(r.rows[0].compliance).toBe(50);
    expect(r.rows[0].note).toMatch(/Supuesto informado/);
  });
  it('usa la regla configurada (todo o nada) cuando existe', () => {
    const r = calificacionDe([input({ goalRaw: 100, result: 99, weight: 100 })], ruleSchema.parse({ method: 'TODO_O_NADA' }));
    expect(r.rows[0].compliance).toBe(0);
    expect(r.final).toBe(0);
  });
  it('junta la meta con su criterio para mostrarla igual que la carátula', () => {
    const r = calificacionDe([input({ goalRaw: 80, criterion: 'Igual o mayor', result: 80 })]);
    expect(r.rows[0].goalText).toBe('80 % (Igual o mayor)');
  });
});
describe('pendientes de Planificación', () => {
  it('lista lo que falta definir, sin repetir ni dejar textos vacíos', () => {
    const ids = PENDIENTES_PLANIFICACION.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(['regla', 'jefatura', 'condiciones', 'fechas-hitos']));
    for (const p of PENDIENTES_PLANIFICACION) { expect(p.titulo.length).toBeGreaterThan(5); expect(p.detalle.length).toBeGreaterThan(10); }
  });
});
describe('configuración del convenio', () => {
  it('usa la regla configurada o, si no hay o es inválida, la provisoria', () => {
    expect(ruleOf({})).toEqual({ rule: DEFAULT_RULE, configured: false });
    expect(ruleOf({ reglaCumplimiento: { method: 'TODO_O_NADA' } })).toMatchObject({ configured: true, rule: { method: 'TODO_O_NADA', cap: 100 } });
    expect(ruleOf({ reglaCumplimiento: { method: 'INVENTADO' } }).configured).toBe(false);
    expect(ruleOf(null).configured).toBe(false);
  });
});