import { DEFAULT_RULE, achievement, complianceOf, ruleOf, ruleSchema, weightedFinal } from './adp-calificacion';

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
describe('configuración del convenio', () => {
  it('usa la regla configurada o, si no hay o es inválida, la provisoria', () => {
    expect(ruleOf({})).toEqual({ rule: DEFAULT_RULE, configured: false });
    expect(ruleOf({ reglaCumplimiento: { method: 'TODO_O_NADA' } })).toMatchObject({ configured: true, rule: { method: 'TODO_O_NADA', cap: 100 } });
    expect(ruleOf({ reglaCumplimiento: { method: 'INVENTADO' } }).configured).toBe(false);
    expect(ruleOf(null).configured).toBe(false);
  });
});