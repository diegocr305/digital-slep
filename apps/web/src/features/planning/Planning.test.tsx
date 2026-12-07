import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { AdpEePage } from './AdpEePage';
import { AdpImportPage } from './AdpImportPage';
import { GrantsPage } from './GrantsPage';
import { InstrumentPending, PlanningHome } from './PlanningHome';

const ME = { id: 'u', run: '1-9', fullName: 'Claudia Planificación', roles: ['FUNCIONARIO'], authMethod: 'claveunica' };
const ALL = ['ADP_EE', 'ADP_II', 'CGE', 'FH', 'PAL', 'PEL', 'CDC', 'PMG'].map((code) => ({ code, label: code }));
afterEach(() => vi.restoreAllMocks());

describe('Portada de Planificación', () => {
  it('la administración ve todos los instrumentos y las herramientas de administración', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/planning/me': { admin: true, instruments: ALL } });
    renderApp(<PlanningHome />);
    expect(await screen.findByRole('link', { name: /^ADP EE/ })).toHaveAttribute('href', '/planificacion/adp-ee');
    expect(screen.getByRole('link', { name: /^CDC/ })).toHaveAttribute('href', '/planificacion/cdc');
    expect(screen.getByRole('link', { name: /Accesos por instrumento/ })).toBeInTheDocument();
    expect(screen.getAllByText('En construcción').length).toBeGreaterThan(5);
  });
  it('quien solo tiene ADP EE no ve otros instrumentos ni administración', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/planning/me': { admin: false, instruments: [{ code: 'ADP_EE', label: 'ADP EE' }] } });
    renderApp(<PlanningHome />);
    expect(await screen.findByRole('link', { name: /ADP EE/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^CDC/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Accesos por instrumento/ })).not.toBeInTheDocument();
  });
  it('sin acceso muestra un aviso', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/planning/me': () => ({ status: 403, body: {} }) });
    renderApp(<PlanningHome />);
    expect(await screen.findByText(/No tiene acceso al módulo/)).toBeInTheDocument();
  });
  it('un instrumento sin matriz muestra la página en construcción', async () => {
    mockApi({ '/api/v1/me': ME });
    renderApp(<InstrumentPending />, { path: '/planificacion/:code', route: '/planificacion/pmg' });
    expect(await screen.findByText('En construcción')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'PMG' })).toBeInTheDocument();
  });
});

const agreement = { id: 'a1', rbd: '1511', school: 'Centro Educativo Reino de Suecia', director: 'Juan Salas', startYear: 2022, startDate: '2022-06-01', endDate: '2027-06-01', status: 'EN_SEGUIMIENTO' };
const detail = (writeMedia = true) => ({
  id: 'a1', rbd: '1511', school: agreement.school, director: 'Juan Salas', currentDirector: 'Otra Persona', startDate: agreement.startDate, endDate: agreement.endDate, status: 'EN_SEGUIMIENTO', statusNote: null,
  years: [2022, 2023, 2024, 2025, 2026, 2027], year: 2026, managementYear: 5, abilities: { writeMedia, writeAccompaniment: writeMedia, evaluate: false },
  indicators: [{
    id: 'i1', position: 1, area: 'LIDERAZGO', objective: 'Mejorar el liderazgo', name: 'Porcentaje de planes ejecutados', formula: 'A/B', goal: '100%', weight: 0.6, weightRaw: '0.6', assumptions: null,
    verifiers: [{ id: 'v1', number: 1, medium: 'Plan de trabajo', technicalNote: null, provisions: null, current: null }],
  }],
  accompaniment: [], commission: null, history: [],
});

describe('ADP EE', () => {
  it('elige convenio, muestra la ficha y el aviso de director vigente distinto', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/planning/adp-ee/agreements': [agreement], '/api/v1/planning/adp-ee/agreements/a1': detail() });
    renderApp(<AdpEePage />);
    fireEvent.change(await screen.findByLabelText('Convenio / establecimiento'), { target: { value: 'a1' } });
    expect(await screen.findByText('Porcentaje de planes ejecutados'.replace(/^/, ''), { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Director/a vigente')).toBeInTheDocument();
    expect(screen.getByText(/Meta del año 5:/)).toBeInTheDocument();
    expect(screen.getByText(/ponderación 60 %/)).toBeInTheDocument();
  });
  it('registra un medio con respaldo como formulario multipart', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/planning/adp-ee/agreements': [agreement], '/api/v1/planning/adp-ee/agreements/a1': detail(),
      'POST /api/v1/planning/adp-ee/agreements/a1/records': () => ({ body: { id: 'r1' } }),
    });
    renderApp(<AdpEePage />);
    fireEvent.change(await screen.findByLabelText('Convenio / establecimiento'), { target: { value: 'a1' } });
    await screen.findByText(/Medio 1: Plan de trabajo/);
    fireEvent.change(screen.getByLabelText('¿Cargado?'), { target: { value: 'true' } });
    fireEvent.change(screen.getByLabelText(/Respaldo \(PDF/), { target: { files: [new File(['%PDF'], 'plan.pdf', { type: 'application/pdf' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar medio 1' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/records'))).toBe(true));
    const form = calls.find((c) => c.method === 'POST')!.init!.body as FormData;
    expect(form.get('type')).toBe('MEDIO');
    expect(form.get('verifierId')).toBe('v1');
    expect(form.get('loaded')).toBe('true');
    expect((form.get('file') as File).name).toBe('plan.pdf');
  });
  it('sin permiso de escritura no ofrece guardar', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/planning/adp-ee/agreements': [agreement], '/api/v1/planning/adp-ee/agreements/a1': detail(false) });
    renderApp(<AdpEePage />);
    fireEvent.change(await screen.findByLabelText('Convenio / establecimiento'), { target: { value: 'a1' } });
    await screen.findByText(/Medio 1: Plan de trabajo/);
    expect(screen.queryByRole('button', { name: /Guardar medio/ })).not.toBeInTheDocument();
  });
});

describe('Cargar convenios y accesos', () => {
  it('la carga de convenios muestra la vista previa y habilita Importar', async () => {
    mockApi({
      '/api/v1/me': ME,
      'POST /api/v1/planning/adp-ee/import': () => ({ body: {
        dryRun: true, applied: false, summary: { agreements: 1, indicators: 2, verifiers: 3, crear: 1, existentes: 0, errors: 0 },
        findings: [{ severity: 'warning', code: 'PONDERACION_NO_SUMA_100', message: 'Las ponderaciones suman 75 %' }],
        rows: [{ key: '1511-2022', school: 'Reino de Suecia', director: 'Juan', startYear: 2022, status: 'EN_SEGUIMIENTO', indicators: 2, verifiers: 3, action: 'crear' }],
      } }),
    });
    renderApp(<AdpImportPage />);
    fireEvent.change(screen.getByLabelText(/Base de convenios/), { target: { files: [new File(['x'], 'c.xlsx')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText(/1 convenios, 2 indicadores, 3 medios de verificación/)).toBeInTheDocument();
    expect(screen.getByText(/ponderaciones suman 75 %/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Importar' })).toBeInTheDocument();
  });
  it('los accesos se listan y se asignan', async () => {
    const calls = mockApi({
      '/api/v1/me': ME,
      '/api/v1/planning/grants': [{ id: 'g1', instrument: 'ADP_EE', instrumentLabel: 'ADP Directores', role: 'coordinacion', resources: ['1511'], canEvaluate: false, reference: null, person: { name: 'Coordinadora UATP', run: '***-1', email: 'c@slepvalparaiso.cl' } }],
      'POST /api/v1/planning/grants': () => ({ body: { id: 'g2' } }),
    });
    renderApp(<GrantsPage />);
    expect(await screen.findByText('Coordinadora UATP')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('RUN de la persona'), { target: { value: '12.345.678-5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar acceso' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const body = JSON.parse(String(calls.find((c) => c.method === 'POST')!.init!.body));
    expect(body).toMatchObject({ run: '12.345.678-5', instrument: 'ADP_EE', role: 'coordinacion' });
  });
});
