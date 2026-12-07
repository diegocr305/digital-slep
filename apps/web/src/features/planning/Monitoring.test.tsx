import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { MonitoringPage } from './MonitoringPage';
import { PlanningHome } from './PlanningHome';

const ME = { id: 'u', run: '1-9', fullName: 'Claudia Planificación', roles: ['FUNCIONARIO'], authMethod: 'claveunica' };
const PLANS = [{ id: 'p1', code: 'FH-2027', instrument: 'FH', title: 'FH 2027 · Indicadores estratégicos (DIPRES)', owner: null, periodFrom: '2027-01-01', periodTo: '2027-12-31', indicators: 2, status: 'VIGENTE' }];
const periods = [{ key: '2027-01', label: 'Enero 2027' }, { key: '2027-03', label: 'Marzo 2027' }];
const item = (over: object = {}) => ({
  id: 'i1', code: 'FH2027-01', group: 'Eficacia', name: 'Variación de estudiantes en nivel III', shortName: 'Lectura DIA', objective: 'Mejorar aprendizajes', responsibleUnit: 'UATP',
  unit: '%', kind: 'variation', goal: '124 %', weight: null, numeratorLabel: 'Nivel III 2027', denominatorLabel: 'Nivel III 2026', report: null, canReport: true, canReview: false, ...over,
});
const plan = (items: object[]) => ({ id: 'p1', code: 'FH-2027', instrument: 'FH', title: 'FH 2027', owner: null, status: 'VIGENTE', periods, period: '2027-03', summary: { indicators: items.length, reported: 0, validated: 0, observed: 0, inReview: 0, historic: 0 }, items });
const detail = { indicator: { ...item(), formula: '((A/B)-1)*100', verification: 'Informe DIA', notes: '1. Nota', extra: { hallazgo: 'Resultados bajos' } }, canReport: true, canReview: false, history: [], plan: { periods } };
afterEach(() => vi.restoreAllMocks());

describe('Monitoreo de indicadores', () => {
  it('muestra el plan, el corte y los indicadores con su estado', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/planning/monitoring/plans': PLANS, '/api/v1/planning/monitoring/plans/p1': plan([item(), item({ id: 'i2', code: 'FH2027-02', shortName: 'Infraestructura', canReport: false, report: { id: 'r1', periodKey: '2027-03', numerator: 7, denominator: 4, result: 75, resultText: null, status: 'VALIDADO', statusLabel: 'Validado', comment: 'ok', source: 'plataforma', sourceRef: null, evidenceId: null, author: 'X', reviewer: 'Y', reviewNote: null, createdAt: '2027-03-30' } })]) });
    renderApp(<MonitoringPage instrument="FH" />);
    expect(await screen.findByText('Lectura DIA', { exact: false })).toBeInTheDocument();
    expect(screen.getByLabelText('Mes de monitoreo')).toHaveValue('2027-03');
    expect(screen.getByText('75 %')).toBeInTheDocument();
    expect(screen.getByText('Validado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir FH2027-01' })).toHaveTextContent('Revisar / registrar');
    expect(screen.getByRole('button', { name: 'Abrir FH2027-02' })).toHaveTextContent('Ver ficha');
    expect(screen.getByRole('button', { name: /Descargar matriz/ })).toBeInTheDocument();
  });
  it('abre la ficha y registra el monitoreo como formulario con respaldo', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/planning/monitoring/plans': PLANS, '/api/v1/planning/monitoring/plans/p1': plan([item()]),
      '/api/v1/planning/monitoring/plans/p1/indicators/i1': detail, 'POST /api/v1/planning/monitoring/plans/p1/indicators/i1/reports': () => ({ body: { id: 'r9' } }),
    });
    renderApp(<MonitoringPage instrument="FH" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir FH2027-01' }));
    expect(await screen.findByText('((A/B)-1)*100')).toBeInTheDocument();
    expect(screen.getByText('Resultados bajos')).toBeInTheDocument();
    expect(screen.getByText(/\(\(numerador \/ denominador\) − 1\) × 100/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Numerador \(Nivel III 2027\)/), { target: { value: '31,73' } });
    fireEvent.change(screen.getByLabelText(/Denominador \(Nivel III 2026\)/), { target: { value: '14.18' } });
    fireEvent.change(screen.getByLabelText('Avances, dificultades y medidas'), { target: { value: 'Informe DIA de marzo recibido.' } });
    fireEvent.change(screen.getByLabelText(/Respaldo/), { target: { files: [new File(['%PDF'], 'dia.pdf')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar monitoreo' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const form = calls.find((c) => c.method === 'POST')!.init!.body as FormData;
    expect([form.get('periodKey'), form.get('numerator'), form.get('denominator')]).toEqual(['2027-03', '31,73', '14.18']);
    expect((form.get('file') as File).name).toBe('dia.pdf');
  });
  it('quien revisa valida u observa el reporte en revisión', async () => {
    const inReview = { id: 'r5', periodKey: '2027-03', numerator: 30, denominator: 14, result: 114.29, resultText: null, status: 'REPORTADO', statusLabel: 'En revisión', comment: 'Avance', source: 'plataforma', sourceRef: null, evidenceId: null, author: 'Analista', reviewer: null, reviewNote: null, createdAt: '2027-03-30' };
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/planning/monitoring/plans': PLANS, '/api/v1/planning/monitoring/plans/p1': plan([item({ canReport: false, canReview: true, report: inReview })]),
      '/api/v1/planning/monitoring/plans/p1/indicators/i1': { ...detail, canReport: false, canReview: true, history: [inReview] }, 'POST /api/v1/planning/monitoring/reports/r5/review': () => ({ body: { id: 'r5', status: 'VALIDADO' } }),
    });
    renderApp(<MonitoringPage instrument="FH" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir FH2027-01' }));
    expect(await screen.findByRole('button', { name: 'Observar' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Validar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.init!.body))).toMatchObject({ decision: 'VALIDADO' });
  });
  it('sin datos cargados lo indica', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/planning/monitoring/plans': [] });
    renderApp(<MonitoringPage instrument="CDC" />);
    expect(await screen.findByText('Aún no hay datos cargados')).toBeInTheDocument();
  });
  it('la portada deja de mostrar «En construcción» en los instrumentos cargados', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/planning/me': { admin: true, instruments: [{ code: 'FH', label: 'FH', loaded: true }, { code: 'PMG', label: 'PMG', loaded: false }] } });
    renderApp(<PlanningHome />);
    const fh = await screen.findByRole('link', { name: /^FH/ });
    expect(fh).not.toHaveTextContent('En construcción');
    expect(screen.getByRole('link', { name: /^PMG/ })).toHaveTextContent('En construcción');
    expect(screen.getByRole('link', { name: /Cargar catálogos/ })).toHaveAttribute('href', '/planificacion/cargar-catalogos');
  });
});
