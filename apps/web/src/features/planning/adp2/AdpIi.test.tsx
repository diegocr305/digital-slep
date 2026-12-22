import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../../test-utils';
import { AdpIiPage } from './AdpIiPage';

const ME = { id: 'u-1', run: '12345678-5', fullName: 'Directivo', roles: ['FUNCIONARIO'], authMethod: 'claveunica' };
const years = [
  { year: 1, from: '2026-03-01', to: '2027-02-28', hitos: [{ hito: '6M', label: 'Revisión a 6 meses', from: '2026-03-01', to: '2026-08-31', due: '2026-09-01' }, { hito: 'ANUAL', label: 'Evaluación anual', from: '2026-03-01', to: '2027-02-28', due: '2027-03-01' }] },
  { year: 2, from: '2027-03-01', to: '2028-02-29', hitos: [{ hito: '6M', label: 'Revisión a 6 meses', from: '2027-03-01', to: '2027-08-31', due: '2027-09-01' }, { hito: 'ANUAL', label: 'Evaluación anual', from: '2027-03-01', to: '2028-02-29', due: '2028-03-01' }] },
];
const item = (over: object = {}) => ({ id: 'i1', code: 'I-1', name: 'Porcentaje de cumplimiento del plan de trabajo anual', objective: null, weight: 60, goal: '80 % (Igual o mayor)', canReport: true, canReview: false, saved: true, hasResult: true, mediaTotal: 2, mediaLoaded: 1, assumption: false, observations: 0, ...over });
const cover = (over: object = {}) => ({
  id: 'p1', code: 'ADP2-1', title: 'ADP II · Directivo · Subdirector', owner: 'Directivo', cargo: 'Subdirector', status: 'VIGENTE', periodFrom: '2026-03-01', periodTo: '2029-02-28',
  rex: { number: '123', date: '2026-02-20', hasFile: true }, years, year: 1, hito: '6M', hitoLabel: 'Revisión a 6 meses', period: years[0].hitos[0],
  delivery: { id: 'd1', status: 'BORRADOR', statusLabel: 'En preparación', sentCount: 0, submittedAt: null, reviewedAt: null },
  items: [item(), item({ id: 'i2', code: 'I-2', name: 'Satisfacción de las unidades con el servicio', goal: '70 %', saved: false, hasResult: false, mediaLoaded: 0, mediaTotal: 1 })],
  events: [], can: { report: true, review: false, admin: false }, editable: true, ...over,
});
const entry = (over: object = {}) => ({
  indicator: { id: 'i1', code: 'I-1', name: 'Porcentaje de cumplimiento del plan de trabajo anual', formula: '(A/B)*100', goal: '80 % (Igual o mayor)' }, year: 1, hito: '6M', status: 'BORRADOR', editable: true,
  numerator: 40, denominator: 50, result: 80, assumptionApplies: false, assumptionName: '',
  media: [{ id: 'm1', name: 'Informe de avance', files: [{ id: 'f2', name: 'Informe v2', filename: 'informe2.pdf', size: 20000, version: 2, current: true, by: 'Directivo', at: '2026-12-01T12:00:00Z' }, { id: 'f1', name: 'Informe v1', filename: 'informe1.pdf', size: 20000, version: 1, current: false, by: 'Directivo', at: '2026-11-01T12:00:00Z' }] }, { id: 'm2', name: 'Acta de reunión', files: [] }],
  assumptionFiles: [], reportComment: '', observations: [], eval6M: null, evalA: null, ...over,
});
const body = (c: { init?: RequestInit }) => JSON.parse(String(c.init!.body));
const BASE = '/api/v1/planning/adp-ii';
const open = (extra = '') => renderApp(<AdpIiPage />, { path: '/planificacion/adp_ii', route: `/planificacion/adp_ii?convenio=p1${extra}` });
afterEach(() => vi.restoreAllMocks());

describe('ADP II: carátula', () => {
  it('muestra el convenio con año e hito separados, la resolución, el perfil y un listado simple con ficha y carga', async () => {
    mockApi({ '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'ADP II · Directivo · Subdirector' }], [`${BASE}/plans/p1`]: cover() });
    open();
    expect(await screen.findByText('Directivo informante')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver resolución (REX 123)' })).toBeInTheDocument();
    expect(screen.getByLabelText('Año de gestión')).toHaveDisplayValue('Año 1 · 2026–2027');
    expect(screen.getByLabelText('Hito de revisión')).toHaveDisplayValue('Revisión a 6 meses');
    const table = await screen.findByRole('table', { name: 'Indicadores del hito seleccionado' });
    expect(within(table).getAllByRole('button', { name: 'Ficha del indicador' })).toHaveLength(2);
    expect(within(table).getAllByRole('button', { name: 'Cargar antecedentes' })).toHaveLength(2);
    expect(within(table).getByText('Meta del año 1')).toBeInTheDocument();
    expect(within(table).queryByText(/Numerador|Resultado|Estado/)).not.toBeInTheDocument(); // retirados de la carátula
    expect(screen.getByRole('button', { name: 'Descargar matriz (Excel)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar entrega a revisión' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Evaluación semestral' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('tab', { name: 'Medios de verificación' })).not.toBeInTheDocument();
  });

  it('envía la entrega a revisión y avisa lo que quedó pendiente', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const calls = mockApi({ '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'x' }], [`${BASE}/plans/p1`]: cover(), [`POST ${BASE}/plans/p1/send`]: () => ({ body: { status: 'ENVIADA', incomplete: [{ code: 'I-2', missingMedia: 1, noResult: true }] } }) });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar entrega a revisión' }));
    expect(await screen.findByText(/Quedaron pendientes: I-2 \(1 medio\(s\) sin archivo\) \(sin resultado\)/)).toBeInTheDocument();
    expect(body(calls.find((c) => c.url.endsWith('/send'))!)).toEqual({ year: 1, hito: '6M' });
  });

  it('con la entrega enviada no ofrece cargar ni enviar de nuevo, y la administración ve sus herramientas', async () => {
    mockApi({ '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'x' }], [`${BASE}/plans/p1`]: cover({ editable: false, delivery: { id: 'd1', status: 'ENVIADA', statusLabel: 'Enviada a Planificación', sentCount: 1, submittedAt: '2026-12-01T12:00:00Z', reviewedAt: null }, can: { report: true, review: true, admin: true } }) });
    open();
    expect(await screen.findByText(/La entrega está en revisión de Planificación/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar entrega a revisión' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Ver antecedentes' })).toHaveLength(2);
    expect(screen.getByRole('tab', { name: 'Medios de verificación' })).toBeInTheDocument();
  });
});

describe('ADP II: cargar antecedentes', () => {
  it('muestra un archivo vigente por medio con sus versiones, calcula el resultado y guarda', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'x' }], [`${BASE}/plans/p1`]: cover(), [`${BASE}/plans/p1/indicators/i1/entry`]: entry(),
      [`POST ${BASE}/plans/p1/indicators/i1/entry`]: () => ({ body: entry({ numerator: 45, denominator: 50, result: 90 }) }),
    });
    open('&indicador=i1');
    expect(await screen.findByText(/Vigente:/)).toBeInTheDocument();
    expect(screen.getByText('Informe de avance')).toBeInTheDocument();
    expect(screen.getByText('Acta de reunión')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reemplazar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cargar archivo' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ver versiones anteriores \(1\)/ }));
    expect(screen.getByText('Informe v1')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Numerador'), { target: { value: '45' } });
    expect(await screen.findByText('90 %')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Avances, dificultades/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar antecedentes' }));
    expect(await screen.findByText('Antecedentes guardados.')).toBeInTheDocument();
    expect(body(calls.find((c) => c.method === 'POST')!)).toMatchObject({ year: 1, hito: '6M', numerator: '45', denominator: '50', assumptionApplies: false });
  });

  it('el supuesto habilita el nombre y el informe solo cuando se marca «Sí»', async () => {
    mockApi({ '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'x' }], [`${BASE}/plans/p1`]: cover(), [`${BASE}/plans/p1/indicators/i1/entry`]: entry({ assumptionApplies: true, assumptionName: 'Informe de caso fortuito' }) });
    open('&indicador=i1');
    expect(await screen.findByLabelText('Nombre del medio del supuesto')).toHaveValue('Informe de caso fortuito');
    expect(screen.getByText('Informe con los antecedentes del supuesto')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('¿Aplica supuesto?'), { target: { value: 'no' } });
    expect(screen.queryByLabelText('Nombre del medio del supuesto')).not.toBeInTheDocument();
  });

  it('si la entrega no se puede modificar, bloquea los campos', async () => {
    mockApi({ '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'x' }], [`${BASE}/plans/p1`]: cover(), [`${BASE}/plans/p1/indicators/i1/entry`]: entry({ editable: false, status: 'ENVIADA' }) });
    open('&indicador=i1');
    expect(await screen.findByText(/Esta entrega no se puede modificar ahora/)).toBeInTheDocument();
    expect(screen.getByLabelText('Numerador')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Guardar antecedentes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reemplazar' })).not.toBeInTheDocument();
  });

  it('la ficha del indicador es de solo lectura y destaca el año seleccionado', async () => {
    mockApi({
      '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'x' }], [`${BASE}/plans/p1`]: cover(),
      [`${BASE}/plans/p1/indicators/i1/sheet`]: { code: 'I-1', name: 'Porcentaje de cumplimiento', objective: 'Cumplir', formula: '(A/B)*100', unit: '%', weight: 60, responsibleUnit: 'Subdirección', notes: 'Nota técnica', warning: null, correction: { formula: '(N° de informes del Plan de Transformación digital / Total comprometido) × 100', status: 'Corrección remitida', sent: 'Corrección del 01-12-2026' }, selectedYear: 1, goals: [{ year: 1, goal: 80, criterion: 'Igual o mayor', media: ['Informe de avance'] }, { year: 2, goal: 90, criterion: null, media: [] }] },
    });
    open('&ficha=i1');
    expect(await screen.findByText('Consulta de solo lectura: no modifica el convenio.')).toBeInTheDocument();
    expect(screen.getByText('Año 1 (seleccionado)')).toBeInTheDocument();
    expect(screen.getByText('Nota técnica')).toBeInTheDocument();
    expect(screen.getByText('Corrección del convenio pendiente de formalizar')).toBeInTheDocument();
    expect(screen.getByText(/Rige la fórmula del convenio firmado/)).toHaveTextContent('Plan de Transformación digital');
    expect(screen.getByRole('button', { name: 'Cerrar la ficha' })).toBeInTheDocument();
  });
});

describe('ADP II: revisión de Planificación', () => {
  it('Planificación ve lo entregado, observa y devuelve para corregir', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'x' }],
      [`${BASE}/plans/p1`]: cover({ editable: false, delivery: { id: 'd1', status: 'ENVIADA', statusLabel: 'Enviada a Planificación', sentCount: 1, submittedAt: '2026-12-01T12:00:00Z', reviewedAt: null }, can: { report: false, review: true, admin: false }, items: [item({ canReport: false, canReview: true })] }),
      [`${BASE}/plans/p1/indicators/i1/entry`]: entry({ editable: false, status: 'ENVIADA' }),
      [`POST ${BASE}/plans/p1/review`]: () => ({ body: { status: 'ENVIADA' } }),
    });
    open('&tab=revision');
    expect(await screen.findByText(/Numerador:/)).toBeInTheDocument();
    expect(screen.getByText(/no asigna un porcentaje final/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Observación sobre I-1'), { target: { value: 'Falta el acta de reunión' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar observación' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && body(c).action === 'OBSERVAR')).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST')!)).toMatchObject({ year: 1, hito: '6M', action: 'OBSERVAR', indicatorId: 'i1', note: 'Falta el acta de reunión' });
    fireEvent.click(screen.getByRole('button', { name: 'Devolver para corregir' }));
    expect(await screen.findByText('Entrega devuelta al directivo para corregir.')).toBeInTheDocument();
  });

  it('quien solo informa no ve acciones de revisión', async () => {
    mockApi({
      '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'x' }],
      [`${BASE}/plans/p1`]: cover({ editable: false, delivery: { id: 'd1', status: 'ENVIADA', statusLabel: 'Enviada a Planificación', sentCount: 1, submittedAt: '2026-12-01T12:00:00Z', reviewedAt: null }, can: { report: true, review: false, admin: false } }),
      [`${BASE}/plans/p1/indicators/i1/entry`]: entry({ editable: false }),
    });
    open('&tab=revision');
    expect(await screen.findByText(/Numerador:/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Finalizar la revisión' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Observación sobre I-1')).not.toBeInTheDocument();
  });
});

describe('ADP II: matriz de monitoreo', () => {
  it('la administración sube el Excel, revisa qué cambiaría y recién entonces aplica', async () => {
    const result = (applied: boolean) => ({ applied, hasErrors: false, problems: ['SGDP-2026-I2: el año 3 no tiene medios de verificación.'], convenios: [{ key: 'SGDP-2026', position: 'Subdirección de Personas', indicators: 5, media: 21 }], lines: [{ level: applied ? 'ok' : 'info', text: 'SGDP-2026-I1: cambiaría: metas (100/100/100 → 80/90/100 %)' }, { level: 'warn', text: 'Las ponderaciones de la matriz suman 99 %, no 100 %.' }] });
    const calls = mockApi({
      '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'x' }], [`${BASE}/plans/p1`]: cover({ can: { report: false, review: true, admin: true } }), [`${BASE}/plans/p1/media`]: [],
      [`POST ${BASE}/matriz`]: (init?: RequestInit) => ({ body: result((init!.body as FormData).get('apply') === 'true') }),
    });
    open();
    fireEvent.click(await screen.findByRole('tab', { name: 'Medios de verificación' }));
    const apply = await screen.findByRole('button', { name: 'Aplicar cambios' });
    expect(apply).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Excel de la matriz'), { target: { files: [new File(['x'], 'matriz.xlsx')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await screen.findByText('Revisión lista: todavía no se guardó nada')).toBeInTheDocument();
    expect(screen.getByText(/SGDP-2026 \(Subdirección de Personas\): 5 indicadores y 21 medios/)).toBeInTheDocument();
    expect(screen.getByText('SGDP-2026-I2: el año 3 no tiene medios de verificación.')).toBeInTheDocument();
    expect(screen.getByText(/cambiaría: metas/)).toBeInTheDocument();
    expect((calls.find((c) => c.method === 'POST' && c.url.endsWith('/matriz'))!.init!.body as FormData).get('apply')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar cambios' }));
    expect(await screen.findByText('Matriz aplicada')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST' && c.url.endsWith('/matriz'))).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Aplicar cambios' })).toBeDisabled();
  });
  it('si el servidor rechaza el archivo lo dice y no deja aplicar', async () => {
    mockApi({
      '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'x' }], [`${BASE}/plans/p1`]: cover({ can: { report: false, review: true, admin: true } }), [`${BASE}/plans/p1/media`]: [],
      [`POST ${BASE}/matriz`]: () => ({ status: 400, body: { message: 'El archivo debe ser un Excel (.xlsx)' } }),
    });
    open();
    fireEvent.click(await screen.findByRole('tab', { name: 'Medios de verificación' }));
    fireEvent.change(await screen.findByLabelText('Excel de la matriz'), { target: { files: [new File(['x'], 'cosa.txt')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await screen.findByText('El archivo debe ser un Excel (.xlsx)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aplicar cambios' })).toBeDisabled();
  });
});

describe('ADP II: modo simulación en QA', () => {
  it('la administración ve el aviso y puede reabrir una entrega revisada para seguir probando', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'x' }],
      [`${BASE}/plans/p1`]: cover({ simulation: true, editable: false, delivery: { id: 'd1', status: 'REVISADA', statusLabel: 'Revisión finalizada', sentCount: 1, submittedAt: '2026-12-01T12:00:00Z', reviewedAt: '2026-12-02T12:00:00Z' }, can: { report: true, review: true, admin: true, reopen: true } }),
      [`POST ${BASE}/plans/p1/reopen`]: () => ({ body: { status: 'BORRADOR' } }),
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    open();
    expect(await screen.findByText('Ambiente de pruebas: modo simulación')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reabrir entrega para seguir probando' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/reopen'))).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST' && c.url.endsWith('/reopen'))!)).toMatchObject({ year: 1, hito: '6M' });
    expect(await screen.findByText(/Entrega reabierta/)).toBeInTheDocument();
  });
  it('en producción no aparece el aviso ni el botón', async () => {
    mockApi({ '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'x' }], [`${BASE}/plans/p1`]: cover({ simulation: false, can: { report: false, review: true, admin: true, reopen: false } }) });
    open();
    expect(await screen.findByText(/Estado de la entrega/)).toBeInTheDocument();
    expect(screen.queryByText('Ambiente de pruebas: modo simulación')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reabrir entrega para seguir probando' })).not.toBeInTheDocument();
  });
});
describe('ADP II: propuesta de calificación provisoria (solo QA)', () => {
  const qaAdmin = (over: object = {}) => cover({ simulation: true, can: { report: true, review: true, admin: true, reopen: false }, ...over });
  const calif = (over: object = {}) => ({
    year: 1, hito: '6M', hitoLabel: 'Revisión a 6 meses', annual: false, delivery: { status: 'BORRADOR', statusLabel: 'En preparación' }, provisional: true, ruleConfigured: false,
    rule: { method: 'PROPORCIONAL', cap: 100, decimals: 2 }, partialAccess: false,
    rows: [
      { id: 'i1', code: 'I-1', name: 'Porcentaje de cumplimiento del plan de trabajo anual', weight: 60, goal: 80, goalText: '80 % (Igual o mayor)', result: 80, achievement: 100, compliance: 100, assumptionInformed: false, note: null },
      { id: 'i2', code: 'I-2', name: 'Satisfacción de las unidades con el servicio', weight: 40, goal: 70, goalText: '70 %', result: null, achievement: null, compliance: null, assumptionInformed: false, note: 'Sin antecedentes cargados' },
    ],
    final: 60, complete: false, missing: ['I-2'], weightsOk: true, totalWeight: 100,
    pendientes: [{ id: 'regla', titulo: 'Confirmar la regla de cumplimiento', detalle: 'Hoy se usa una regla provisoria.' }, { id: 'jefatura', titulo: 'Indicar quién es la jefatura evaluadora de cada convenio', detalle: '¿Es el Director Ejecutivo?' }],
    ...over,
  });
  const routes = (c: object, k: object = calif()) => ({ '/api/v1/me': ME, [`${BASE}/plans`]: [{ id: 'p1', title: 'x' }], [`${BASE}/plans/p1`]: c, [`${BASE}/plans/p1/calificacion`]: k });

  it('en QA, quien administra tiene la pestaña única activa y ve la evaluación con el cálculo y lo que falta de Planificación', async () => {
    const calls = mockApi(routes(qaAdmin()));
    open();
    const tab = await screen.findByRole('tab', { name: 'Evaluación semestral' });
    expect(tab).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByRole('tab', { name: 'Vista preliminar de la calificación' })).not.toBeInTheDocument();
    fireEvent.click(tab);
    expect(await screen.findByText('Versión de prueba (solo ambiente QA)')).toBeInTheDocument();
    expect(screen.getByText(/Regla provisoria, sin confirmar por Planificación: proporcional a la meta, con tope de 100 %/)).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Evaluación semestral por indicador' });
    expect(within(table).getByText('80 % (Igual o mayor)')).toBeInTheDocument();
    expect(within(table).getAllByText('Sin evaluar').length).toBeGreaterThan(0);
    expect(screen.getByText('Resultado final parcial (provisorio)').nextElementSibling).toHaveTextContent('60 %');
    expect(screen.getByText('Faltan antecedentes de: I-2.')).toBeInTheDocument();
    expect(screen.getByText('Qué falta de Planificación para ajustar esta etapa')).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('/calificacion?year=1&hito=6M'))).toBe(true);
  });
  it('el semestre es interno: no ofrece enviar al Director Ejecutivo y sí ver el informe', async () => {
    mockApi(routes(qaAdmin(), calif()));
    open('&tab=propuesta');
    expect(await screen.findByText('Evaluación semestral interna')).toBeInTheDocument();
    expect(screen.getByText(/no se remite al Director Ejecutivo/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver informe (PDF)' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar al Director Ejecutivo' })).not.toBeInTheDocument();
  });
  it('el hito anual muestra la propuesta de calificación y habilita el envío solo con todo evaluado', async () => {
    const annual = qaAdmin({ hito: 'ANUAL', hitoLabel: 'Evaluación anual', period: years[0].hitos[1] });
    const calls = mockApi({
      ...routes(annual, calif({ hito: 'ANUAL', hitoLabel: 'Evaluación anual', annual: true, final: 90, complete: true, allEvaluated: true, missing: [] })),
      [`POST ${BASE}/plans/p1/calificacion/send`]: calif({ hito: 'ANUAL', hitoLabel: 'Evaluación anual', annual: true, final: 90, complete: true, allEvaluated: true, missing: [], proposalSent: { at: '2027-01-05T15:00:00Z', by: 'Planificadora', note: 'Propuesta remitida al Director Ejecutivo: propuesta.pdf' } }),
    });
    open('&hito=ANUAL&tab=propuesta');
    expect(await screen.findByRole('table', { name: 'Propuesta de calificación por indicador' })).toBeInTheDocument();
    expect(screen.queryByText('Evaluación semestral interna')).not.toBeInTheDocument();
    expect(screen.getByText('Resultado final provisorio').nextElementSibling).toHaveTextContent('90 %');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar al Director Ejecutivo' }));
    expect(await screen.findByText('Propuesta remitida')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/calificacion/send'))).toBe(true);
  });
  it('en el anual incompleto el envío está deshabilitado', async () => {
    mockApi(routes(qaAdmin({ hito: 'ANUAL', hitoLabel: 'Evaluación anual', period: years[0].hitos[1] }), calif({ hito: 'ANUAL', hitoLabel: 'Evaluación anual', annual: true })));
    open('&hito=ANUAL&tab=propuesta');
    expect(await screen.findByRole('button', { name: 'Enviar al Director Ejecutivo' })).toBeDisabled();
  });
  it('distingue lo informado de lo evaluado y muestra los comentarios completos', async () => {
    const rows = calif().rows.map((r, i) => (i === 0 ? { ...r, informed: { numerator: 5, denominator: 10, result: 50 }, evaluated: { numerator: 6, denominator: 8, result: 75 }, comment: 'Avance 5 de 10 etapas. Brecha: validación pendiente.', foundation: 'Se verifican 6 de 8 etapas revisadas.' } : r));
    mockApi(routes(qaAdmin(), calif({ rows })));
    open('&tab=propuesta');
    expect(await screen.findByText('5 / 10 = 50 %')).toBeInTheDocument();
    expect(screen.getByText('6 / 8 = 75 %')).toBeInTheDocument();
    expect(screen.getByText(/Avance 5 de 10 etapas\. Brecha: validación pendiente\./)).toBeInTheDocument();
    expect(screen.getByText(/Se verifican 6 de 8 etapas revisadas\./)).toBeInTheDocument();
  });
  it('en producción la pestaña sigue desactivada y no se llama al servidor', async () => {
    const calls = mockApi(routes(cover({ simulation: false, can: { report: false, review: true, admin: true, reopen: false } })));
    open('&tab=propuesta');
    expect(await screen.findByRole('tab', { name: 'Evaluación semestral' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByText('Versión de prueba (solo ambiente QA)')).not.toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('/calificacion'))).toBe(false);
  });
  it('en QA, quien solo informa no la tiene activa', async () => {
    const calls = mockApi(routes(cover({ simulation: true, can: { report: true, review: false, admin: false, reopen: false } })));
    open('&tab=propuesta');
    expect(await screen.findByRole('tab', { name: 'Evaluación semestral' })).toHaveAttribute('aria-disabled', 'true');
    expect(calls.some((c) => c.url.includes('/calificacion'))).toBe(false);
  });  it('si el servidor rechaza el cálculo lo muestra', async () => {
    mockApi({ ...routes(qaAdmin()), [`${BASE}/plans/p1/calificacion`]: () => ({ status: 403, body: { message: 'No le corresponde revisar este convenio' } }) });
    open('&tab=propuesta');
    expect(await screen.findByText('No tiene permisos para esta acción.')).toBeInTheDocument();
  });
});
