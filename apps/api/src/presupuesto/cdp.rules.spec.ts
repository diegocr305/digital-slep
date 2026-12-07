import { cdpBody, cdpProblems, checkRequest, computeTotals, csvCell, draftSchema, finalBalance, parseCatalog, substantiveHash } from './cdp.rules';

const form = (over: Record<string, unknown> = {}) => draftSchema.parse({
  program: 'P02', title: 'P02 Licencias de simulador', subsidy: 'SEP', inPac: true, pacCode: '1132470-5-PC25',
  items: [{ quantity: 2, detail: 'Licencia anual', unitPrice: 1_000_000 }, { quantity: 1.5, detail: 'Hora de soporte', unitPrice: 33_333 }], ...over,
});
const body = (over: Record<string, unknown> = {}) => cdpBody.parse({
  activity: 'P02 Licencias', financing: 'SEP', budgetFolio: '344', subtitle: '29', item: '07', assignment: '001', exerciseYear: 2026, totalBudget: 17_596_000, committed: 5_281_547,
  actAmount: 4_763_094, balanceSource: 'Consulta del 30-10-2026', balanceDate: '2026-10-30', lines: [{ rbd: '1517', subsidy: 'SEP', name: 'Liceo', amount: 4_763_094 }], ...over,
});
const ctx = { requestTotal: 4_763_094, imputations: new Map<string, string>(), lawName: 'Ley N°21.796', hasBalanceEvidence: true };

describe('cálculo de montos', () => {
  it('neto, 19 % de impuesto y total en pesos enteros', () => {
    const t = computeTotals(form().items, false);
    expect(t.lines).toEqual([2_000_000, 50_000]); // 1,5 x 33.333 = 49.999,5 -> 50.000
    expect(t.net).toBe(2_050_000);
    expect(t.tax).toBe(389_500);
    expect(t.total).toBe(2_439_500);
  });
  it('una compra exenta no lleva impuesto', () => {
    expect(computeTotals(form().items, true)).toMatchObject({ tax: 0, total: 2_050_000 });
  });
  it('el saldo final es presupuesto − comprometido − acto (cifras del CDP 292)', () => {
    expect(finalBalance(body())).toBe(7_551_359);
  });
});

describe('huella de lo sustantivo', () => {
  it('no cambia con datos que no alteran la compra y sí con ítems, programa o bases técnicas', () => {
    const base = substantiveHash(form(), ['aaa']);
    expect(substantiveHash(form({ contact: 'otro contacto', justification: 'texto', dispatchAddress: 'otra calle' }), ['aaa'])).toBe(base);
    expect(substantiveHash(form(), ['aaa'])).toBe(base);
    expect(substantiveHash(form({ program: 'P01' }), ['aaa'])).not.toBe(base);
    expect(substantiveHash(form({ items: [{ quantity: 3, detail: 'Licencia anual', unitPrice: 1_000_000 }] }), ['aaa'])).not.toBe(base);
    expect(substantiveHash(form(), ['bbb'])).not.toBe(base);
  });
});

describe('revisión de la solicitud', () => {
  const run = (f = form(), attached: string[] = ['BASES', 'PME'], pac: string[] = []) => checkRequest({ form: f, attached: new Set(attached as never[]), pacCodes: new Set(pac) });
  it('SEP exige evidencia del PME', () => {
    const c = run(form(), ['BASES']);
    expect(c.find((x) => x.code === 'PME')).toMatchObject({ ok: false, blocking: true });
    expect(run().every((x) => x.ok)).toBe(true);
  });
  it('una compra fuera del PAC exige su justificación y no pide código', () => {
    const c = run(form({ inPac: false, pacCode: '', subsidy: 'REGULAR' }), ['BASES']);
    expect(c.find((x) => x.code === 'PAC_JUSTIFICACION')).toMatchObject({ ok: false, blocking: true });
    expect(c.find((x) => x.code === 'PAC_CODIGO')).toBeUndefined();
  });
  it('valida el código PAC contra el catálogo cuando hay catálogo', () => {
    expect(run(form(), ['BASES', 'PME'], ['otro-codigo']).find((x) => x.code === 'PAC_CATALOGO')).toMatchObject({ ok: false });
    expect(run(form(), ['BASES', 'PME'], ['1132470-5-PC25']).find((x) => x.code === 'PAC_CATALOGO')).toBeUndefined();
  });
  it('avisa (sin bloquear) cuando el nombre dice P01 y el programa es P02', () => {
    const c = run(form({ title: 'P01 Bases técnicas conectividad' })).find((x) => x.code === 'PROGRAMA');
    expect(c).toMatchObject({ ok: false, blocking: false });
  });
  it('sin bases técnicas no se puede enviar', () => {
    expect(run(form(), ['PME']).find((x) => x.code === 'BASES')).toMatchObject({ ok: false, blocking: true });
  });
});

describe('problemas del certificado', () => {
  it('sin problemas con el caso del CDP 292', () => {
    expect(cdpProblems(body(), ctx).filter((p) => p.blocking)).toEqual([]);
  });
  it('la falta de saldo bloquea', () => {
    const p = cdpProblems(body({ totalBudget: 5_000_000 }), ctx);
    expect(p.find((x) => x.code === 'SALDO_INSUFICIENTE')?.blocking).toBe(true);
  });
  it('la distribución debe cuadrar con el monto del acto', () => {
    const p = cdpProblems(body({ lines: [{ rbd: '1517', subsidy: 'SEP', name: 'Liceo', amount: 4_000_000 }] }), ctx);
    expect(p.find((x) => x.code === 'DISTRIBUCION_NO_CUADRA')?.blocking).toBe(true);
  });
  it('dos fuentes cuadran con el total', () => {
    const lines = [{ rbd: '1517', subsidy: 'SEP', name: 'Liceo A', amount: 2_000_000 }, { rbd: '1525', subsidy: 'FAEP', name: 'Liceo B', amount: 2_763_094 }];
    expect(cdpProblems(body({ lines }), ctx).some((x) => x.code === 'DISTRIBUCION_NO_CUADRA')).toBe(false);
  });
  it('una imputación fuera del catálogo vigente bloquea; sin catálogo cargado no se valida', () => {
    const cat = new Map([['22-04-002', 'Recursos de aprendizaje']]);
    expect(cdpProblems(body(), { ...ctx, imputations: cat }).find((x) => x.code === 'IMPUTACION_INCONSISTENTE')?.blocking).toBe(true);
    expect(cdpProblems(body({ subtitle: '22', item: '04', assignment: '002' }), { ...ctx, imputations: cat }).some((x) => x.code === 'IMPUTACION_INCONSISTENTE')).toBe(false);
  });
  it('exige la ley de presupuestos del año y el respaldo del saldo', () => {
    const p = cdpProblems(body(), { ...ctx, lawName: null, hasBalanceEvidence: false }).map((x) => x.code);
    expect(p).toEqual(expect.arrayContaining(['LEY_FALTANTE', 'RESPALDO_SALDO']));
  });
  it('el monto del acto distinto del total de la solicitud es solo un aviso', () => {
    const p = cdpProblems(body(), { ...ctx, requestTotal: 1 }).find((x) => x.code === 'MONTO_DISTINTO');
    expect(p).toMatchObject({ blocking: false });
  });
});

describe('catálogos y exportación', () => {
  it('normaliza las imputaciones y señala las líneas con error', () => {
    const r = parseCatalog('IMPUTACION', '22 04 002;Recursos de aprendizaje\n29.07.001;Programas computacionales\nmala;x\n22-04-002;repetida');
    expect(r.entries).toEqual([{ code: '22-04-002', label: 'Recursos de aprendizaje' }, { code: '29-07-001', label: 'Programas computacionales' }]);
    expect(r.errors).toHaveLength(2);
  });
  it('la ley se identifica por año', () => {
    expect(parseCatalog('LEY', '2026;Ley N°21.796').entries[0]).toEqual({ code: '2026', label: 'Ley N°21.796' });
    expect(parseCatalog('LEY', 'veintiseis;Ley').errors).toHaveLength(1);
  });
  it('el CSV neutraliza fórmulas de Excel', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('normal')).toBe('"normal"');
  });
});
