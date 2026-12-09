import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { SubrogationPage } from './SubrogationPage';

const ME = { id: 'u-j', run: '12345678-5', fullName: 'Jefe Unidad', roles: ['JEFATURA', 'FUNCIONARIO'], authMethod: 'claveunica' };
const item = (over: object = {}) => ({
  id: 's1', status: 'VIGENTE', absent: { id: 'u-j', fullName: 'Jefe Unidad', position: 'Jefe de Unidad' }, substitute: null, reasonLabel: 'Feriado legal', fromDate: '2026-12-01', toDate: null,
  note: null, document: 'Memo 45', createdBy: 'Gestora Personas', actingNow: 'Subdirectora Area', canEnd: true, ...over,
});
const listing = (items: object[], canManageAll = false) => ({ canManageAll, today: '2026-12-10', items });
const body = (c: { init?: RequestInit }) => JSON.parse(String(c.init!.body));
afterEach(() => vi.restoreAllMocks());

describe('Subrogancias', () => {
  it('muestra quién actúa hoy cuando no hay subrogante y permite terminar la ausencia', async () => {
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/subrogations': listing([item()]), 'POST /api/v1/subrogations/s1/end': () => ({ body: { id: 's1' } }) });
    renderApp(<SubrogationPage />);
    const table = await screen.findByRole('table', { name: 'Subrogancias' });
    expect(within(table).getByText('Siguiente nivel: Subdirectora Area')).toBeInTheDocument();
    expect(within(table).getByText('01-12-2026 al nuevo aviso')).toBeInTheDocument();
    expect(within(table).getByText('Memo 45')).toBeInTheDocument();
    fireEvent.click(within(table).getByRole('button', { name: 'Terminar' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/s1/end'))).toBe(true));
    expect(await screen.findByText(/Las solicitudes vuelven a la jefatura titular/)).toBeInTheDocument();
  });
  it('no ofrece terminar una ausencia ya finalizada', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/subrogations': listing([item({ status: 'FINALIZADA', canEnd: false, actingNow: null })]) });
    renderApp(<SubrogationPage />);
    const table = await screen.findByRole('table', { name: 'Subrogancias' });
    expect(within(table).getByText('Finalizada')).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: 'Terminar' })).not.toBeInTheDocument();
  });
  it('registra la propia ausencia con subrogante elegido por búsqueda', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/subrogations': listing([]),
      '/api/v1/subrogations/people': [{ id: 'u-c', run: '9-9', fullName: 'Colega Jefatura', position: 'Jefa de Área' }],
      'POST /api/v1/subrogations': () => ({ body: { id: 's2', reports: 4, actingNow: 'Colega Jefatura', startsToday: true } }),
    });
    renderApp(<SubrogationPage />);
    expect(await screen.findByText('Sin subrogancias')).toBeInTheDocument();
    const register = screen.getByRole('button', { name: 'Registrar' });
    expect(register).toBeDisabled();
    fireEvent.click(await screen.findByRole('button', { name: /Soy yo: Jefe Unidad/ }));
    fireEvent.change(screen.getByLabelText('Subrogante'), { target: { value: 'Cole' } });
    fireEvent.change(await screen.findByLabelText(/Resultados para/), { target: { value: 'u-c' } });
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-10' } });
    fireEvent.click(screen.getByLabelText('Hasta nuevo aviso'));
    expect(register).toBeEnabled();
    fireEvent.click(register);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/api/v1/subrogations'))).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST')!)).toMatchObject({ absentId: 'u-j', substituteId: 'u-c', fromDate: '2026-12-10', toDate: null, reason: 'VACACIONES' });
    expect(await screen.findByText(/Desde hoy sus solicitudes llegan a Colega Jefatura\. Tiene 4 persona\(s\) a su cargo/)).toBeInTheDocument();
  });
  it('sin subrogante se registra con substituteId nulo', async () => {
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/subrogations': listing([], true), 'POST /api/v1/subrogations': () => ({ body: { id: 's3', reports: 0, actingNow: 'Subdirectora Area', startsToday: true } }) });
    renderApp(<SubrogationPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Soy yo: Jefe Unidad/ }));
    fireEvent.click(screen.getByLabelText(/Nadie: todo pasa al siguiente nivel/));
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST')!)).toMatchObject({ substituteId: null, toDate: '2026-12-20' });
  });
});
