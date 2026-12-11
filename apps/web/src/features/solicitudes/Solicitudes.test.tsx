import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { NewSolicitudPage } from './NewSolicitudPage';
import { SolicitudDetailPage } from './SolicitudDetailPage';
import { SolicitudesAdminPage } from './SolicitudesAdminPage';
import { SolicitudesPage } from './SolicitudesPage';

const ME = { id: 'u-1', run: '12345678-5', fullName: 'Revisora', roles: ['FUNCIONARIO'], authMethod: 'claveunica' };
const ADMIN = { ...ME, roles: ['ADMIN_PLATAFORMA'] };
const SCHOOL = { ...ME, fullName: 'Directora', roles: ['ESTABLECIMIENTO'] };
const summary = (over: object = {}) => ({ id: 's1', code: 'SP-2026-0001', type: 'Salida pedagógica', status: 'EN_REVISION', statusLabel: 'En revisión', requester: 'Directora', school: 'Escuela A (RBD 1001)', createdAt: '2026-12-01T12:00:00Z', dueAt: '2026-12-10', overdue: false, step: 'Revisión técnico-pedagógica', ...over });
const detail = (over: object = {}) => ({
  id: 's1', code: 'SP-2026-0001', type: 'Salida pedagógica', status: 'EN_REVISION', statusLabel: 'En revisión', requester: 'Directora', requesterId: 'u-2', school: 'Escuela A (RBD 1001)', createdAt: '2026-12-01T12:00:00Z', dueAt: '2026-12-10', closedAt: null,
  step: 'Revisión técnico-pedagógica', stepIndex: 0, steps: ['Revisión técnico-pedagógica'], reviewers: ['Revisora'],
  fields: [{ key: 'destino', label: 'Destino', type: 'text', required: true, value: 'Museo' }], hasLetter: true, letterNumber: null, letterAt: null, docDigitalRef: null,
  events: [{ id: 'e1', at: '2026-12-01T12:00:00Z', actor: 'Directora', kind: 'CREADA', note: null, stepLabel: 'Revisión técnico-pedagógica', authMethod: null, digest: null }],
  canReview: false, canRespond: false, canCancel: false, canIssueLetter: false, canRegisterSend: false, ...over,
});
const body = (c: { init?: RequestInit }) => JSON.parse(String(c.init!.body));
afterEach(() => vi.restoreAllMocks());

describe('Solicitudes', () => {
  it('lista las propias y, a quien revisa, las que esperan su decisión; la administración ve todas', async () => {
    mockApi({ '/api/v1/me': ADMIN, '/api/v1/solicitudes/mine': [summary({ code: 'SP-2026-0007' })], '/api/v1/solicitudes/to-review': [summary()], '/api/v1/solicitudes/all': [summary({ code: 'SP-2026-0009', overdue: true })] });
    renderApp(<SolicitudesPage />);
    expect(await screen.findByRole('link', { name: 'SP-2026-0007' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('tab', { name: 'Por revisar (1)' }));
    expect(await screen.findByRole('link', { name: 'SP-2026-0001' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('tab', { name: 'Todas' }));
    expect(await screen.findByRole('link', { name: 'SP-2026-0009' })).toBeInTheDocument();
    expect(screen.getByText('Vencido')).toBeInTheDocument();
  });

  it('el personal de un establecimiento no ve la pestaña de revisión', async () => {
    mockApi({ '/api/v1/me': SCHOOL, '/api/v1/solicitudes/mine': [] });
    renderApp(<SolicitudesPage />);
    await screen.findByRole('tablist');
    expect(screen.getByRole('tab', { name: 'Mis solicitudes' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Por revisar/ })).not.toBeInTheDocument();
  });

  it('pide el trámite con su formulario y avisa si el período está cerrado', async () => {
    const catalog = [
      { id: 't1', name: 'Salida pedagógica', description: 'Pedir una salida', responseDays: 5, open: true, nextOpenFrom: null, windows: [], fields: [{ key: 'destino', label: 'Destino', type: 'text', required: true }, { key: 'transporte', label: 'Transporte', type: 'select', required: true, options: ['Bus', 'A pie'] }] },
      { id: 't2', name: 'Calendario', description: null, responseDays: 5, open: false, nextOpenFrom: '2027-03-01', windows: [], fields: [] },
    ];
    const calls = mockApi({ '/api/v1/me': SCHOOL, '/api/v1/solicitudes/catalog': catalog, '/api/v1/tickets/schools': [], 'POST /api/v1/solicitudes': () => ({ body: { id: 's9', code: 'SP-2026-0009', dueAt: '2026-12-10' } }) });
    renderApp(<NewSolicitudPage />);
    fireEvent.change(await screen.findByLabelText('Trámite'), { target: { value: 't2' } });
    expect(await screen.findByText(/solo se puede pedir en ciertos períodos\. El próximo comienza el 01-03-2027/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Trámite'), { target: { value: 't1' } });
    fireEvent.change(await screen.findByLabelText(/Destino/), { target: { value: 'Museo' } });
    fireEvent.change(screen.getByLabelText(/Transporte/), { target: { value: 'Bus' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/solicitudes'))).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST')!)).toEqual({ typeId: 't1', data: { destino: 'Museo', transporte: 'Bus' } });
  });

  it('quien revisa aprueba con su firma y, si debe volver a ingresar, se le indica', async () => {
    let first = true;
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/tickets/schools': [], '/api/v1/solicitudes/s1': detail({ canReview: true }),
      'POST /api/v1/solicitudes/s1/review': () => (first ? ((first = false), { status: 401, body: { code: 'REAUTH_REQUIRED', message: 'Para firmar debe volver a ingresar.' } }) : { body: { id: 's1', status: 'APROBADA' } }),
    });
    renderApp(<SolicitudDetailPage />, { path: '/solicitudes/:id', route: '/solicitudes/s1' });
    expect(await screen.findByText('Museo')).toBeInTheDocument();
    expect(screen.getByText('Revisa')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Aprobar' }));
    expect(await screen.findByRole('link', { name: 'Volver a ingresar' })).toHaveAttribute('href', expect.stringContaining('/auth/claveunica/login'));
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    expect(await screen.findByText(/Aprobación registrada con su firma electrónica simple/)).toBeInTheDocument();
    expect(body(calls.filter((c) => c.url.endsWith('/review')).at(-1)!)).toMatchObject({ decision: 'APROBAR' });
  });

  it('quien solicitó corrige y responde las observaciones', async () => {
    const calls = mockApi({
      '/api/v1/me': { ...ME, id: 'u-2' }, '/api/v1/tickets/schools': [],
      '/api/v1/solicitudes/s1': detail({ status: 'OBSERVADA', statusLabel: 'Con observaciones', canRespond: true, canCancel: true, events: [{ id: 'e2', at: '2026-12-02T12:00:00Z', actor: 'Revisora', kind: 'OBSERVADA', note: 'Falta la empresa de transporte.', stepLabel: null, authMethod: null, digest: null }] }),
      'POST /api/v1/solicitudes/s1/respond': () => ({ body: { id: 's1' } }),
    });
    renderApp(<SolicitudDetailPage />, { path: '/solicitudes/:id', route: '/solicitudes/s1' });
    expect(await screen.findByText('Falta la empresa de transporte.')).toBeInTheDocument();
    const form = await screen.findByRole('form', { name: 'Responder las observaciones' });
    fireEvent.change(within(form).getByLabelText(/Destino/), { target: { value: 'Museo Nacional' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Enviar respuesta' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/respond'))).toBe(true));
    expect(body(calls.find((c) => c.url.endsWith('/respond'))!).data).toEqual({ destino: 'Museo Nacional' });
  });

  it('el revisor del último paso emite la carta y registra el envío por DocDigital', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/tickets/schools': [],
      '/api/v1/solicitudes/s1': detail({ status: 'APROBADA', statusLabel: 'Aprobada', canIssueLetter: false, canRegisterSend: true, letterNumber: 3 }),
      'POST /api/v1/solicitudes/s1/docdigital': () => ({ body: { id: 's1' } }),
    });
    renderApp(<SolicitudDetailPage />, { path: '/solicitudes/:id', route: '/solicitudes/s1' });
    expect(await screen.findByRole('link', { name: 'Ver PDF' })).toHaveAttribute('href', '/api/v1/solicitudes/s1/letter.pdf');
    const button = screen.getByRole('button', { name: 'Registrar envío y cerrar' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Número del envío en DocDigital'), { target: { value: 'DD-2026-456' } });
    fireEvent.click(button);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/docdigital'))).toBe(true));
    expect(body(calls.find((c) => c.url.endsWith('/docdigital'))!)).toEqual({ ref: 'DD-2026-456' });
  });

  it('la administración carga los trámites sugeridos y ve quién revisa cada uno', async () => {
    const type = { id: 't1', code: 'SALIDA_PEDAGOGICA', prefix: 'SP', name: 'Salida pedagógica', description: null, procedureCode: null, audience: 'ESTABLECIMIENTO', fields: [], windows: [{ from: '2026-12-01', to: '2026-12-31' }], responseDays: 5, letterTo: null, letterBody: null, active: false, requests: 0, steps: [{ label: 'Revisión', users: [{ id: 'u-9', name: 'Revisora Tecnica', active: true }] }] };
    const calls = mockApi({ '/api/v1/me': ADMIN, '/api/v1/solicitudes-admin/types': [type], 'POST /api/v1/solicitudes-admin/defaults': () => ({ body: { created: 2 } }) });
    renderApp(<SolicitudesAdminPage />);
    expect(await screen.findByText(/Revisión: Revisora Tecnica/)).toBeInTheDocument();
    expect(screen.getByText(/períodos: 01-12-2026 a 31-12-2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cargar trámites sugeridos' }));
    expect(await screen.findByText(/Se cargaron 2 trámites sugeridos/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/solicitudes-admin/defaults'))).toBe(true);
  });
});
