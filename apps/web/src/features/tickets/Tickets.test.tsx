import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { NewTicketPage } from './NewTicketPage';
import { TicketAdminPage } from './TicketAdminPage';
import { TicketDetailPage } from './TicketDetailPage';
import { TicketsPage } from './TicketsPage';

const ME = { id: 'u', run: '1-9', fullName: 'Funcionaria', roles: ['FUNCIONARIO'], authMethod: 'claveunica' };
const row = { id: 't1', code: 'MA-2026-0001', title: 'Mi notebook no enciende', status: 'EN_CURSO', priority: 'ALTA', queue: 'Soporte tecnológico (TI)', category: 'Equipo con falla', requester: 'Funcionaria', assignee: 'Agente TI', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', slaDueAt: '2026-12-02T10:00:00Z', overdue: true };
const page = (rows: object[]) => ({ total: rows.length, page: 1, pageSize: 25, data: rows });
afterEach(() => vi.restoreAllMocks());

describe('Mesa de ayuda: listado', () => {
  it('muestra mis solicitudes con el estado y el plazo vencido', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/tickets/summary': { agent: false, mineOpen: 1, waitingOnMe: 1, queueNew: 0, assignedToMe: 0, overdue: 0 }, '/api/v1/tickets/mine': page([row]) });
    renderApp(<TicketsPage />);
    expect(await screen.findByRole('link', { name: 'MA-2026-0001' })).toHaveAttribute('href', '/mesa-ayuda/t1');
    expect(screen.getByText('En curso')).toBeInTheDocument();
    expect(screen.getByText('Vencido')).toBeInTheDocument();
    expect(screen.getByText(/1 solicitud\(es\) que esperan tu respuesta/)).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Bandeja/ })).not.toBeInTheDocument();
  });
  it('quien atiende una cola ve además la bandeja', async () => {
    mockApi({
      '/api/v1/me': ME, '/api/v1/tickets/summary': { agent: true, mineOpen: 0, waitingOnMe: 0, queueNew: 3, assignedToMe: 1, overdue: 1 },
      '/api/v1/tickets/mine': page([]), '/api/v1/tickets/queue': page([row]),
    });
    renderApp(<TicketsPage />);
    fireEvent.click(await screen.findByRole('tab', { name: /Bandeja de la mesa \(3 nuevas, 1 vencidas\)/ }));
    expect(await screen.findByText('Asignado a')).toBeInTheDocument();
    expect(screen.getByText('Agente TI')).toBeInTheDocument();
  });
});

describe('Nueva solicitud', () => {
  it('elige área y categoría, y envía como formulario con el adjunto', async () => {
    const calls = mockApi({
      '/api/v1/me': ME,
      '/api/v1/tickets/catalog': [{ id: 'q1', code: 'TI', name: 'Soporte tecnológico (TI)', description: 'Equipos y accesos', categories: [{ id: 'c1', name: 'Equipo con falla', priority: 'ALTA', slaHours: 24 }] }],
      'POST /api/v1/tickets': () => ({ body: { id: 't9', code: 'MA-2026-0009' } }),
    });
    renderApp(<NewTicketPage />);
    await screen.findByRole('option', { name: 'Soporte tecnológico (TI)' });
    fireEvent.change(await screen.findByLabelText(/¿A qué área/), { target: { value: 'q1' } });
    fireEvent.change(await screen.findByLabelText(/¿Qué necesitas/), { target: { value: 'c1' } });
    expect(screen.getByText(/Plazo de atención: 24 horas/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Asunto/), { target: { value: 'Notebook sin encender' } });
    fireEvent.change(screen.getByLabelText(/Describe el problema/), { target: { value: 'No prende desde ayer en la tarde.' } });
    fireEvent.change(screen.getByLabelText(/Adjunto/), { target: { files: [new File(['%PDF'], 'foto.pdf')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const form = calls.find((c) => c.method === 'POST')!.init!.body as FormData;
    expect([form.get('categoryId'), form.get('title')]).toEqual(['c1', 'Notebook sin encender']);
    expect((form.get('file') as File).name).toBe('foto.pdf');
  });
});

const detail = (over: object = {}) => ({
  ...row, description: 'No prende desde ayer.', assetId: null, rating: null, requesterInfo: null, isRequester: true, isAgent: false,
  abilities: { comment: true, internal: false, take: false, assign: false, status: false, resolve: false, close: false, transfer: false, priority: false, cancel: true, confirm: false, reopen: false },
  entries: [{ id: 'e1', kind: 'EVENT', body: 'Solicitud creada', author: 'Funcionaria', at: '2026-12-01T10:00:00Z', evidence: null }], agents: [], ...over,
});

describe('Detalle del ticket', () => {
  it('quien solicita puede confirmar o reabrir una solicitud resuelta', async () => {
    const calls = mockApi({
      '/api/v1/me': ME,
      '/api/v1/tickets/t1': detail({ status: 'RESUELTO', abilities: { ...detail().abilities, cancel: false, confirm: true, reopen: true } }),
      'POST /api/v1/tickets/t1/actions': () => ({ body: {} }),
    });
    renderApp(<TicketDetailPage />, { path: '/mesa-ayuda/:id', route: '/mesa-ayuda/t1' });
    expect(await screen.findByText('Resuelto')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'No, reabrir' })).toBeDisabled(); // pide el motivo
    fireEvent.click(screen.getByRole('button', { name: 'Sí, está resuelto' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.init!.body))).toMatchObject({ action: 'confirm', rating: 5 });
  });
  it('quien solicita no ve notas internas ni las opciones de atención', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/tickets/t1': detail() });
    renderApp(<TicketDetailPage />, { path: '/mesa-ayuda/:id', route: '/mesa-ayuda/t1' });
    await screen.findByText('Solicitud creada');
    expect(screen.queryByText('Atención')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Nota interna/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar solicitud' })).toBeInTheDocument();
  });
  it('el agente toma la solicitud y puede escribir notas internas', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/tickets/catalog': [],
      '/api/v1/tickets/t1': detail({ isRequester: false, isAgent: true, assignee: null, status: 'NUEVO', abilities: { ...detail().abilities, internal: true, take: true, assign: true, status: true, priority: true, transfer: true, cancel: false }, agents: [{ id: 'a1', name: 'Agente TI' }] }),
      'POST /api/v1/tickets/t1/actions': () => ({ body: {} }),
    });
    renderApp(<TicketDetailPage />, { path: '/mesa-ayuda/:id', route: '/mesa-ayuda/t1' });
    fireEvent.click(await screen.findByRole('button', { name: 'Tomar la solicitud' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.init!.body))).toEqual({ action: 'take' });
    expect(screen.getByLabelText(/Nota interna/)).toBeInTheDocument();
  });
  it('si no existe o no hay acceso, avisa', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/tickets/t1': () => ({ status: 404, body: {} }) });
    renderApp(<TicketDetailPage />, { path: '/mesa-ayuda/:id', route: '/mesa-ayuda/t1' });
    expect(await screen.findByText(/No se encontró la solicitud/)).toBeInTheDocument();
  });
});

describe('Administrar la mesa', () => {
  const queue = { id: 'q1', code: 'TI', name: 'Soporte tecnológico (TI)', description: null, active: true, tickets: 4, categories: [{ id: 'c1', name: 'Equipo con falla', priority: 'ALTA', slaHours: 24, active: true }], agents: [{ id: 'g1', name: 'Agente TI', email: 'a@slepvalparaiso.cl' }] };
  it('lista colas, agentes y categorías', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/ticket-admin/queues': [queue] });
    renderApp(<TicketAdminPage />);
    expect(await screen.findByText(/Agente TI · a@slepvalparaiso.cl/)).toBeInTheDocument();
    expect(screen.getByText('Equipo con falla')).toBeInTheDocument();
  });
  it('carga las colas sugeridas y agrega un agente por RUN', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/ticket-admin/queues': [queue],
      'POST /api/v1/ticket-admin/defaults': () => ({ body: { created: 3 } }), 'POST /api/v1/ticket-admin/agents': () => ({ body: { id: 'g2' } }),
    });
    renderApp(<TicketAdminPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Cargar colas sugeridas/ }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/defaults'))).toBe(true));
    const form = screen.getByRole('form', { name: 'Agregar agente a Soporte tecnológico (TI)' });
    fireEvent.change(form.querySelector('input')!, { target: { value: '12.345.678-5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar agente' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/agents'))).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/agents'))!.init!.body))).toEqual({ queueId: 'q1', run: '12.345.678-5' });
  });
  it('sin permiso muestra un aviso', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/ticket-admin/queues': () => ({ status: 403, body: {} }) });
    renderApp(<TicketAdminPage />);
    expect(await screen.findByText(/No tienes acceso a esta sección/)).toBeInTheDocument();
  });
});
