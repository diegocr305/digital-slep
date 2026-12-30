import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../../test-utils';
import { CdcPage } from './CdcPage';

const ME = { id: 'u', run: '1-9', fullName: 'Responsable ATP', roles: ['FUNCIONARIO'], authMethod: 'claveunica' };
const PLANS = [{ id: 'p1', code: 'CDC-2027', title: 'CDC 2027', year: 2027, status: 'VIGENTE', resolution: 'Res. Ex. 123/2026', teams: ['Apoyo Técnico-Pedagógico'], indicators: 2, profile: 'RESPONSABLE' }];
const item = (over: object = {}) => ({
  id: 'i1', code: 'CDC-2027-I01', position: 1, name: 'Porcentaje de cumplimiento de actividades programadas', shortName: null, group: 'Apoyo Técnico-Pedagógico', goal: '90 %', weight: 10, unit: '%',
  monthsSent: 1, monthsDue: 3, monthsReturned: 0, media: { total: 3, pending: 1, observed: 0, validated: 1 }, canReport: true, canReview: false, ...over,
});
const periods = [{ key: '2027-01', label: 'Enero 2027' }, { key: '2027-02', label: 'Febrero 2027' }, { key: '2027-03', label: 'Marzo 2027' }, { key: '2027-04', label: 'Abril 2027' }];
const cover = (profile = 'RESPONSABLE', items = [item(), item({ id: 'i2', code: 'CDC-2027-I02', name: 'Ejecución del plan de trabajo institucional', group: 'Gestión Educativa', goal: '100 %', weight: null, canReview: profile === 'PLANIFICACION' })].map((x) => (profile === 'PLANIFICACION' ? { ...x, canReview: true } : x))) => ({
  id: 'p1', code: 'CDC-2027', title: 'CDC 2027', year: 2027, status: 'VIGENTE', resolution: 'Res. Ex. 123/2026', profile, today: '2027-03-10', currentPeriod: '2027-03', periods, items, teams: ['Apoyo Técnico-Pedagógico', 'Gestión Educativa'],
});
const months = (over: Record<string, object> = {}) => periods.map((p) => ({ key: p.key, label: p.label, state: 'SIN_DATOS', version: 0, editable: true, numerator: null, denominator: null, result: null, comment: '', submittedAt: null, reviewNote: null, cureDeadline: null, ...(over[p.key] ?? {}) }));
const report = (m = months({ '2027-01': { state: 'ENVIADO', editable: false, numerator: 10, denominator: 100, result: 10, version: 1 }, '2027-04': { state: 'FUTURO', editable: false } })) => ({
  plan: { id: 'p1', code: 'CDC-2027', title: 'CDC 2027', status: 'VIGENTE' }, indicator: { id: 'i1', code: 'CDC-2027-I01', name: 'Porcentaje de cumplimiento de actividades programadas', goal: '90 %', kind: 'percent', unit: '%', numeratorLabel: 'Actividades ejecutadas', denominatorLabel: 'Actividades programadas' },
  canReport: true, months: m, today: '2027-03-10',
});
const base = { '/api/v1/me': ME, '/api/v1/planning/me': { admin: false, instruments: [{ code: 'CDC', label: 'CDC', loaded: true }] }, '/api/v1/planning/cdc/plans': PLANS };
afterEach(() => vi.restoreAllMocks());

describe('CDC: listado de indicadores', () => {
  it('muestra la carátula, los indicadores con sus dos accesos y filtra por equipo', async () => {
    mockApi({ ...base, '/api/v1/planning/cdc/plans/p1': cover() });
    renderApp(<CdcPage />);
    expect(await screen.findByText('Porcentaje de cumplimiento de actividades programadas')).toBeInTheDocument();
    expect(screen.getByText(/Perfil:/)).toHaveTextContent('Responsable de reporte');
    expect(screen.getAllByRole('button', { name: 'Cargar reporte mensual' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Cargar medios de verificación' })).toHaveLength(2);
    expect(screen.getByText(/Meta anual: 90 %/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Equipo responsable'), { target: { value: 'Gestión Educativa' } });
    await waitFor(() => expect(screen.queryByText('Porcentaje de cumplimiento de actividades programadas')).not.toBeInTheDocument());
    expect(screen.getByText('Ejecución del plan de trabajo institucional')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver resolución (REX)' }));
    expect(screen.getByText('Res. Ex. 123/2026')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Revisión de Planificación' })).not.toBeInTheDocument();
  });

  it('Planificación ve la pestaña de revisión', async () => {
    mockApi({ ...base, '/api/v1/planning/cdc/plans': [{ ...PLANS[0], profile: 'PLANIFICACION' }], '/api/v1/planning/cdc/plans/p1': cover('PLANIFICACION') });
    renderApp(<CdcPage />);
    expect(await screen.findByRole('tab', { name: 'Revisión de Planificación' })).toBeInTheDocument();
    expect(screen.getByText(/Perfil:/)).toHaveTextContent('Planificación');
  });

  it('la ficha se abre en solo lectura con medios y notas completos', async () => {
    mockApi({
      ...base, '/api/v1/planning/cdc/plans/p1': cover(),
      '/api/v1/planning/cdc/plans/p1/indicators/i1': {
        plan: { id: 'p1', code: 'CDC-2027', title: 'CDC 2027' },
        indicator: { id: 'i1', code: 'CDC-2027-I01', name: 'Porcentaje de cumplimiento de actividades programadas', shortName: null, group: 'ATP', objective: 'Fortalecer el cumplimiento', formula: '(Ejecutadas / Programadas) × 100', unit: '%', kind: 'percent', goal: '90 %', weight: 10, responsibleUnit: null, numeratorLabel: null, denominatorLabel: null, verification: null, notes: 'Nota técnica completa 1', extra: {} },
        medios: [{ code: 'MV-01', name: 'Plan de trabajo aprobado', periodicity: 'PUNTUAL', due: ['2027-03-31'], notes: null }],
      },
    });
    renderApp(<CdcPage />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Ficha del indicador CDC-2027-I01' }))[0]);
    expect(await screen.findByText('Fórmula de cálculo')).toBeInTheDocument();
    expect(screen.getByText('(Ejecutadas / Programadas) × 100')).toBeInTheDocument();
    expect(screen.getByText(/MV-01. Plan de trabajo aprobado/)).toBeInTheDocument();
    expect(screen.getByText('Nota técnica completa 1')).toBeInTheDocument();
    expect(screen.getByText(/Entrega única/)).toBeInTheDocument();
  });
});

describe('CDC: reporte mensual (3A)', () => {
  const route = '/?plan=p1&ind=i1&vista=reporte';
  it('meses enviados en lectura, futuros bloqueados y resultado automático al digitar', async () => {
    mockApi({ ...base, '/api/v1/planning/cdc/plans/p1': cover(), '/api/v1/planning/cdc/plans/p1/indicators/i1/report': report() });
    renderApp(<CdcPage />, { route });
    expect(await screen.findByLabelText('Numerador Enero 2027')).toBeDisabled();
    expect(screen.getByLabelText('Numerador Abril 2027')).toBeDisabled();
    const n = screen.getByLabelText('Numerador Marzo 2027');
    expect(n).toBeEnabled();
    fireEvent.change(n, { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Denominador Marzo 2027'), { target: { value: '10' } });
    const row = screen.getByRole('row', { name: /Marzo 2027/ });
    expect(within(row).getByText('90 %')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar marzo a revisión' })).toBeEnabled();
  });

  it('guarda solo los meses modificados y los envía a revisión mes por mes', async () => {
    const calls = mockApi({
      ...base, '/api/v1/planning/cdc/plans/p1': cover(), '/api/v1/planning/cdc/plans/p1/indicators/i1/report': report(),
      'PUT /api/v1/planning/cdc/plans/p1/indicators/i1/report': { saved: 1 },
      'POST /api/v1/planning/cdc/plans/p1/indicators/i1/report/send': { sent: true, version: 1, mediaMissing: ['MV-01 · Plan de trabajo'] },
    });
    renderApp(<CdcPage />, { route });
    fireEvent.change(await screen.findByLabelText('Numerador Marzo 2027'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Denominador Marzo 2027'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar antecedentes' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const put = JSON.parse(String(calls.find((c) => c.method === 'PUT')!.init!.body));
    expect(put.rows).toEqual([{ period: '2027-03', numerator: '9', denominator: '10', comment: '' }]);
    fireEvent.change(await screen.findByLabelText('Numerador Marzo 2027'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Denominador Marzo 2027'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar Marzo 2027 a revisión' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/report/send'))).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/report/send'))!.init!.body))).toEqual({ period: '2027-03' });
    expect(await screen.findByText(/medios exigibles sin archivo: MV-01/)).toBeInTheDocument();
  });

  it('un mes devuelto muestra la observación y el plazo de subsanación', async () => {
    const m = months({ '2027-03': { state: 'DEVUELTO', version: 1, numerator: 9, denominator: 10, result: 90, reviewNote: 'Falta respaldo del denominador', cureDeadline: '2027-03-20' }, '2027-04': { state: 'FUTURO', editable: false } });
    mockApi({ ...base, '/api/v1/planning/cdc/plans/p1': cover(), '/api/v1/planning/cdc/plans/p1/indicators/i1/report': report(m) });
    renderApp(<CdcPage />, { route });
    expect(await screen.findByText(/Falta respaldo del denominador/)).toBeInTheDocument();
    expect(screen.getByText(/Plazo de subsanación: 20-03-2027/)).toBeInTheDocument();
  });

  it('quien solo consulta no ve acciones de guardado', async () => {
    mockApi({ ...base, '/api/v1/planning/cdc/plans/p1': cover(), '/api/v1/planning/cdc/plans/p1/indicators/i1/report': { ...report(months({ '2027-04': { state: 'FUTURO', editable: false } }).map((x) => ({ ...x, editable: false }))), canReport: false } });
    renderApp(<CdcPage />, { route });
    expect(await screen.findByText(/acceso de consulta/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar antecedentes' })).not.toBeInTheDocument();
  });
});

describe('CDC: medios de verificación (3B)', () => {
  const route = '/?plan=p1&ind=i1&vista=medios';
  const view = {
    plan: { id: 'p1', code: 'CDC-2027', title: 'CDC 2027' }, indicator: { id: 'i1', code: 'CDC-2027-I01', name: 'Porcentaje de cumplimiento' }, canReport: true, maxFiles: 10,
    medios: [
      { code: 'MV-01', name: 'Plan de trabajo aprobado', periodicity: 'PUNTUAL', notes: null, deliveries: [{ due: '2027-03-31', state: 'VALIDADO', status: 'VALIDADO', files: [{ id: 'f1', slot: 's1', name: 'Plan de trabajo.pdf', version: 1, current: true, size: 20480, createdAt: '2027-03-05T12:00:00Z' }], reviewNote: null, cureDeadline: null, canUpload: false }] },
      { code: 'MV-02', name: 'Informe de cumplimiento', periodicity: 'SEMESTRAL', notes: null, deliveries: [
        { due: '2027-03-31', state: 'OBSERVADO', status: 'OBSERVADO', files: [], reviewNote: 'Complementar los respaldos', cureDeadline: '2027-04-15', canUpload: true },
        { due: '2027-12-31', state: 'NO_EXIGIBLE', status: 'PENDIENTE', files: [], reviewNote: null, cureDeadline: null, canUpload: false },
      ] },
    ],
  };
  it('muestra cada medio con su estado, la observación y solo permite cargar lo exigible', async () => {
    mockApi({ ...base, '/api/v1/planning/cdc/plans/p1': cover(), '/api/v1/planning/cdc/plans/p1/indicators/i1/media': view });
    renderApp(<CdcPage />, { route });
    expect(await screen.findByText('MV-01. Plan de trabajo aprobado')).toBeInTheDocument();
    expect(screen.getByText('Plan de trabajo.pdf')).toBeInTheDocument();
    expect(screen.getByText('Validado')).toBeInTheDocument();
    expect(screen.getByText('Con observaciones')).toBeInTheDocument();
    expect(screen.getByText(/Complementar los respaldos/)).toBeInTheDocument();
    expect(screen.getByText('No exigible todavía')).toBeInTheDocument();
    expect(screen.getByText(/Próxima entrega: diciembre 2027/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Seleccionar archivos' })).toHaveLength(1); // solo el medio exigible y no validado
    expect(screen.queryByRole('button', { name: 'Reemplazar' })).not.toBeInTheDocument(); // el validado está bloqueado
  });

  it('sube los archivos elegidos con su medio y plazo', async () => {
    const calls = mockApi({ ...base, '/api/v1/planning/cdc/plans/p1': cover(), '/api/v1/planning/cdc/plans/p1/indicators/i1/media': view, 'POST /api/v1/planning/cdc/plans/p1/indicators/i1/media/files': { id: 'x', version: 1 } });
    renderApp(<CdcPage />, { route });
    await screen.findByText('MV-02. Informe de cumplimiento');
    const input = screen.getByLabelText('Archivos de MV-02 marzo 2027');
    const f1 = new File(['%PDF-1.4'], 'informe.pdf', { type: 'application/pdf' });
    const f2 = new File(['%PDF-1.4'], 'anexo.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [f1, f2] } });
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    const form = calls.find((c) => c.method === 'POST')!.init!.body as FormData;
    expect(form.get('mediumCode')).toBe('MV-02');
    expect(form.get('due')).toBe('2027-03-31');
    expect((form.get('file') as File).name).toBe('informe.pdf');
  });
});

describe('CDC: revisión de Planificación (4) y monitoreo (3C)', () => {
  const plan = { ...PLANS[0], profile: 'PLANIFICACION' };
  const review = {
    counters: { mediaToReview: 1, mediaObserved: 0, mediaValidated: 1, reportsToReview: 1 }, estado: 'por_revisar', truncated: false, today: '2027-03-10',
    items: [
      { kind: 'REPORTE', key: 'R|i1|2027-03', indicator: { id: 'i1', code: 'CDC-2027-I01', name: 'Porcentaje de cumplimiento', group: 'ATP', position: 1 }, periodKey: '2027-03', status: 'ENVIADO', version: 1, numerator: 85, denominator: 100, result: 85, comment: 'Avance al día', reviewNote: null, cureDeadline: null, draft: null, ownReport: false },
      { kind: 'MEDIO', key: 'M|d1', indicator: { id: 'i1', code: 'CDC-2027-I01', name: 'Porcentaje de cumplimiento', group: 'ATP', position: 1 }, periodKey: '2027-03', mediumCode: 'MV-02', mediumName: 'Informe de cumplimiento', dueDate: '2027-03-31', status: 'CARGADO',
        files: [{ id: 'f9', name: 'Informe primer semestre.pdf', version: 1 }], reviewNote: null, cureDeadline: null, draft: null, report: { numerator: 85, denominator: 100, result: 85, status: 'ENVIADO' } },
    ],
  };
  const routes = () => ({ ...base, '/api/v1/planning/cdc/plans': [plan], '/api/v1/planning/cdc/plans/p1': cover('PLANIFICACION'), '/api/v1/planning/cdc/plans/p1/review': review });

  it('muestra contadores, los datos informados en solo lectura y los medios por revisar', async () => {
    mockApi(routes());
    renderApp(<CdcPage />, { route: '/?plan=p1&tab=revision' });
    expect(await screen.findByText('Numerador informado')).toBeInTheDocument();
    expect(screen.getByText('Medios por revisar')).toBeInTheDocument();
    expect(screen.getByText('MV-02. Informe de cumplimiento')).toBeInTheDocument();
    expect(screen.getByText(/Avance al día/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Finalizar revisión' })[0]).toBeDisabled();
  });

  it('devolver exige observación y plazo; finalizar solo si se valida sin observaciones', async () => {
    const calls = mockApi({ ...routes(), 'POST /api/v1/planning/cdc/plans/p1/review': { ok: true } });
    renderApp(<CdcPage />, { route: '/?plan=p1&tab=revision' });
    await screen.findByText('MV-02. Informe de cumplimiento');
    const media = screen.getByText('MV-02. Informe de cumplimiento').closest('div')!.parentElement as HTMLElement;
    const devolver = within(media).getByRole('button', { name: 'Devolver con observaciones' });
    const finalizar = within(media).getByRole('button', { name: 'Finalizar revisión' });
    expect(devolver).toBeDisabled();
    fireEvent.click(within(media).getByLabelText('Validado'));
    expect(finalizar).toBeEnabled();
    fireEvent.change(within(media).getByLabelText('Observaciones de Planificación'), { target: { value: 'Complementar los respaldos' } });
    expect(finalizar).toBeDisabled(); // una observación pendiente impide validar
    fireEvent.click(within(media).getByLabelText('Con observaciones'));
    expect(devolver).toBeDisabled(); // falta el plazo de subsanación
    fireEvent.change(within(media).getByLabelText('Plazo de subsanación'), { target: { value: '2027-04-15' } });
    expect(devolver).toBeEnabled();
    fireEvent.click(devolver);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/review'))).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.init!.body))).toMatchObject({
      kind: 'MEDIO', indicatorId: 'i1', mediumCode: 'MV-02', dueDate: '2027-03-31', action: 'DEVOLVER', decision: 'OBSERVADO', note: 'Complementar los respaldos', cureDeadline: '2027-04-15',
    });
  });

  it('el monitoreo muestra el reporte del equipo en solo lectura y guarda lo efectivo sin tocarlo', async () => {
    const calls = mockApi({
      ...routes(),
      '/api/v1/planning/cdc/plans/p1/indicators/i1/monitoring': {
        indicator: { id: 'i1', code: 'CDC-2027-I01', name: 'Porcentaje', kind: 'percent', unit: '%', goal: '90 %' },
        months: [{ key: '2027-03', label: 'Marzo 2027', future: false, reported: { status: 'ENVIADO', version: 1, numerator: 85, denominator: 100, result: 85, comment: null }, monitoring: null }, { key: '2027-04', label: 'Abril 2027', future: true, reported: null, monitoring: null }],
      },
      'PUT /api/v1/planning/cdc/plans/p1/indicators/i1/monitoring': { saved: 1 },
    });
    renderApp(<CdcPage />, { route: '/?plan=p1&tab=revision' });
    fireEvent.click(await screen.findByRole('tab', { name: 'Monitoreo mensual' }));
    expect(await screen.findByLabelText('Numerador efectivo Marzo 2027')).toBeEnabled();
    expect(screen.getByLabelText('Numerador efectivo Abril 2027')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Numerador efectivo Marzo 2027'), { target: { value: '80' } });
    fireEvent.change(screen.getByLabelText('Denominador efectivo Marzo 2027'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar monitoreo' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'PUT')!.init!.body)).rows).toEqual([{ period: '2027-03', numerator: '80', denominator: '100', comment: '' }]);
  });
});

describe('CDC: historial (5)', () => {
  it('lista las versiones y abre una con sus actuaciones y documentos', async () => {
    mockApi({
      ...base, '/api/v1/planning/cdc/plans/p1': cover(),
      '/api/v1/planning/cdc/plans/p1/indicators/i1/history': {
        plan: { id: 'p1', code: 'CDC-2027', title: 'CDC 2027' }, indicator: { id: 'i1', code: 'CDC-2027-I01', name: 'Porcentaje', unit: '%' },
        reports: [
          { id: 'r2', periodKey: '2027-03', version: 2, status: 'ENVIADO', result: 88, numerator: 88, denominator: 100, comment: 'corregido', submittedAt: '2027-03-25T12:00:00Z', reviewNote: null, cureDeadline: null },
          { id: 'r1', periodKey: '2027-03', version: 1, status: 'DEVUELTO', result: 85, numerator: 85, denominator: 100, comment: null, submittedAt: '2027-03-10T12:00:00Z', reviewNote: 'Falta respaldo', cureDeadline: '2027-03-20' },
        ],
        monitoring: [], media: [{ id: 'd1', mediumCode: 'MV-01', mediumName: 'Plan', dueDate: '2027-03-31', status: 'CARGADO', reviewNote: null, files: [{ id: 'f1', slot: 's', name: 'plan.pdf', version: 2, current: true, createdAt: '2027-03-12T12:00:00Z' }, { id: 'f0', slot: 's', name: 'plan.pdf', version: 1, current: false, createdAt: '2027-03-05T12:00:00Z' }] }],
        events: [{ id: 'e1', type: 'REPORTE_DEVUELTO', periodKey: '2027-03', mediumCode: null, note: 'Falta respaldo', actor: 'Claudia', createdAt: '2027-03-12T12:00:00Z' }],
      },
    });
    renderApp(<CdcPage />, { route: '/?plan=p1&tab=historial&ind=i1' });
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir versión 1 de marzo 2027' }));
    expect(await screen.findByText('Archivos y actuaciones de la versión seleccionada')).toBeInTheDocument();
    expect(screen.getByText(/Reporte devuelto con observaciones/)).toBeInTheDocument();
    expect(screen.getByText(/Observación de Planificación: Falta respaldo/)).toBeInTheDocument();
    expect(screen.getAllByText(/plan\.pdf · versión/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/\(anterior\)/).length).toBeGreaterThanOrEqual(1);
  });
});
