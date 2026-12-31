import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { AdminQueue } from './admin/adminTypes';
import { AgentSettingsPage } from './AgentSettingsPage';
import { NewTicketPage } from './NewTicketPage';
import { TicketAdminPage } from './TicketAdminPage';
import { TicketDetailPage } from './TicketDetailPage';
import { TicketsPage } from './TicketsPage';

const ME = { id: 'u', run: '12345678-5', fullName: 'Funcionaria Solicitante', roles: ['FUNCIONARIO'], authMethod: 'claveunica' };
const row = { id: 't1', code: 'MA-2026-0001', title: 'Mi notebook no enciende', status: 'EN_CURSO', priority: 'ALTA', queue: 'Soporte tecnológico (TI)', category: 'Equipo con falla', requester: 'Funcionaria', assignee: 'Agente TI', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', slaDueAt: '2026-12-02T10:00:00Z', overdue: true };
const page = (rows: object[]) => ({ total: rows.length, page: 1, pageSize: 25, data: rows });
const body = (c: { init?: RequestInit }) => JSON.parse(String(c.init!.body));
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
    expect(screen.queryByRole('link', { name: 'Mi firma y respuestas' })).not.toBeInTheDocument();
  });
  it('quien atiende ve la bandeja con el estado del plazo, el filtro de vencidos y sus accesos', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/tickets/summary': { agent: true, supervisor: true, mineOpen: 0, waitingOnMe: 0, queueNew: 3, assignedToMe: 1, overdue: 1 },
      '/api/v1/tickets/mine': page([]), '/api/v1/tickets/queue': page([{ ...row, slaState: 'PAUSADO', paused: true, overdue: false }]),
    });
    renderApp(<TicketsPage />);
    expect(await screen.findByRole('link', { name: 'Mi firma y respuestas' })).toHaveAttribute('href', '/mesa-ayuda/mi-configuracion');
    expect(screen.getByRole('link', { name: 'Informe' })).toHaveAttribute('href', '/mesa-ayuda/informe');
    fireEvent.click(screen.getByRole('tab', { name: /Bandeja de la mesa \(3 nuevas, 1 vencidas\)/ }));
    expect(await screen.findByText('Asignado a')).toBeInTheDocument();
    expect(screen.getByText('En pausa')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Plazo'), { target: { value: 'vencidos' } });
    await waitFor(() => expect(calls.some((c) => c.url.includes('sla=vencidos'))).toBe(true));
  });
});

const catalog = [{
  id: 'q1', code: 'TI', name: 'Soporte tecnológico (TI)', description: 'Equipos, cuentas y sistemas',
  categories: [
    {
      id: 'c1', name: 'Restablecer o cambiar contraseña', priority: 'ALTA', description: 'La clave provisoria se entrega en esta solicitud.', autoReply: false, autoClose: false, slaHours: 8, firstResponseMin: 120, resolutionMin: 480,
      fields: [
        { key: 'nombre', label: 'Nombre completo de la persona', type: 'text', required: true, prefill: 'nombre' }, { key: 'rut', label: 'RUN de la persona', type: 'rut', required: true, prefill: 'rut' },
        { key: 'establecimiento', label: 'Escuela o jardín', type: 'school', required: false }, { key: 'cuenta', label: 'Cuenta o correo', type: 'text', required: true },
        { key: 'motivo', label: 'Motivo', type: 'select', required: false, options: ['Olvidó la clave', 'Cuenta bloqueada'] },
      ],
    },
    { id: 'c2', name: 'Otra consulta de TI', priority: 'MEDIA', description: null, autoReply: false, autoClose: false, slaHours: 24, firstResponseMin: 240, resolutionMin: 1440, fields: [] },
    { id: 'c3', name: 'Clave o consulta de la intranet', priority: 'BAJA', description: null, autoReply: true, autoClose: true, slaHours: 8, firstResponseMin: 480, resolutionMin: 2880, fields: [] },
  ],
}];

describe('Nueva solicitud', () => {
  const base = { '/api/v1/me': ME, '/api/v1/tickets/catalog': catalog, '/api/v1/tickets/schools': [{ rbd: '1511', name: 'Escuela Reino de Suecia' }] };
  it('con una sola área no la pregunta y pide los datos de la categoría, sugiriendo nombre y RUN', async () => {
    const calls = mockApi({ ...base, 'POST /api/v1/tickets': () => ({ body: { id: 't9', code: 'MA-2026-0009' } }) });
    renderApp(<NewTicketPage />);
    expect(screen.queryByLabelText(/¿A qué área/)).not.toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText(/¿Qué necesitas/), { target: { value: 'c1' } });
    expect(screen.getByText('La clave provisoria se entrega en esta solicitud.')).toBeInTheDocument();
    expect(screen.getByText(/Primera respuesta en 2 h hábiles, solución en 8 h hábiles/)).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre completo de la persona')).toHaveValue('Funcionaria Solicitante');
    expect(screen.getByLabelText('RUN de la persona')).toHaveValue('12345678-5');
    expect(screen.getByLabelText('Asunto (opcional)')).toBeInTheDocument(); // con formulario, asunto y detalle son opcionales
    fireEvent.change(screen.getByLabelText('Cuenta o correo'), { target: { value: 'ana@slepvalpo.onmicrosoft.com' } });
    fireEvent.change(screen.getByLabelText('Escuela o jardín (opcional)'), { target: { value: '1511' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const form = calls.find((c) => c.method === 'POST')!.init!.body as FormData;
    expect(form.get('categoryId')).toBe('c1');
    expect(JSON.parse(String(form.get('data')))).toMatchObject({ nombre: 'Funcionaria Solicitante', rut: '12345678-5', cuenta: 'ana@slepvalpo.onmicrosoft.com', establecimiento: '1511' });
  });
  it('una categoría sin formulario pide asunto y descripción, y adjunta archivos', async () => {
    const calls = mockApi({ ...base, 'POST /api/v1/tickets': () => ({ body: { id: 't9', code: 'MA-2026-0009' } }) });
    renderApp(<NewTicketPage />);
    fireEvent.change(await screen.findByLabelText(/¿Qué necesitas/), { target: { value: 'c2' } });
    fireEvent.change(screen.getByLabelText('Asunto'), { target: { value: 'Notebook sin encender' } });
    fireEvent.change(screen.getByLabelText(/Describe el problema/), { target: { value: 'No prende desde ayer en la tarde.' } });
    fireEvent.change(screen.getByLabelText('Adjuntar archivos'), { target: { files: [new File(['%PDF'], 'foto.pdf'), new File(['x'], 'error.mp4')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const form = calls.find((c) => c.method === 'POST')!.init!.body as FormData;
    expect([form.get('categoryId'), form.get('title')]).toEqual(['c2', 'Notebook sin encender']);
    expect(form.getAll('files').map((f) => (f as File).name)).toEqual(['foto.pdf', 'error.mp4']);
  });
  it('avisa cuando la solicitud se responde sola y marca el campo con error', async () => {
    mockApi({ ...base, 'POST /api/v1/tickets': () => ({ status: 400, body: { code: 'DATOS_INCOMPLETOS', message: 'RUN de la persona: RUN inválido', issues: [{ field: 'rut', message: 'RUN de la persona: RUN inválido' }] } }) });
    renderApp(<NewTicketPage />);
    fireEvent.change(await screen.findByLabelText(/¿Qué necesitas/), { target: { value: 'c3' } });
    expect(screen.getByText(/se responde automáticamente apenas la envías y se cierra/)).toBeInTheDocument();
    expect(screen.queryByText(/Primera respuesta en/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/¿Qué necesitas/), { target: { value: 'c1' } });
    fireEvent.change(screen.getByLabelText('Cuenta o correo'), { target: { value: 'ana@x.cl' } });
    fireEvent.change(screen.getByLabelText('RUN de la persona'), { target: { value: '1-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
    expect((await screen.findAllByText('RUN de la persona: RUN inválido')).length).toBeGreaterThan(0);
  });
});

const detail = (over: object = {}) => ({
  ...row, description: 'No prende desde ayer.', assetId: null, rating: null, requesterInfo: null, isRequester: true, isAgent: false, slaState: 'VENCIDO', paused: false, firstResponseDueAt: null, firstResponseAt: null, firstResponseOverdue: false, autoClosed: false,
  data: null, fields: [],
  abilities: { comment: true, internal: false, reply: false, take: false, assign: false, status: false, resolve: false, close: false, transfer: false, priority: false, cancel: true, confirm: false, reopen: false },
  entries: [{ id: 'e1', kind: 'EVENT', body: 'Solicitud creada', author: 'Funcionaria', at: '2026-12-01T10:00:00Z', evidence: null }], agents: [], ...over,
});
const at = { path: '/mesa-ayuda/:id', route: '/mesa-ayuda/t1' };

describe('Detalle del ticket', () => {
  it('quien solicita puede confirmar o reabrir una solicitud resuelta', async () => {
    const calls = mockApi({
      '/api/v1/me': ME,
      '/api/v1/tickets/t1': detail({ status: 'RESUELTO', abilities: { ...detail().abilities, cancel: false, confirm: true, reopen: true } }),
      'POST /api/v1/tickets/t1/actions': () => ({ body: {} }),
    });
    renderApp(<TicketDetailPage />, at);
    expect(await screen.findByText('Resuelto')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'No, reabrir' })).toBeDisabled(); // pide el motivo
    fireEvent.click(screen.getByRole('button', { name: 'Sí, está resuelto' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST')!)).toMatchObject({ action: 'confirm', rating: 5 });
  });
  it('quien atiende fusiona un duplicado por código y ve las fusionadas', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/tickets/catalog': [],
      '/api/v1/tickets/t1': detail({ isRequester: false, isAgent: true, mergedFrom: [{ id: 't7', code: 'MA-2026-0007' }], abilities: { ...detail().abilities, merge: true, comment: false, cancel: false } }),
      'POST /api/v1/tickets/t1/actions': () => ({ body: {} }),
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderApp(<TicketDetailPage />, at);
    expect(await screen.findByRole('link', { name: 'MA-2026-0007' })).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: 'Fusionar' });
    expect(btn).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Fusionar con la solicitud/), { target: { value: 'MA-2026-0001' } });
    fireEvent.click(btn);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST')!)).toEqual({ action: 'merge', targetCode: 'MA-2026-0001' });
  });
  it('la duplicada avisa a qué solicitud se unió y se puede reabrir', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/tickets/t1': detail({ status: 'CERRADO', mergedInto: { code: 'MA-2026-0001', id: null }, abilities: { ...detail().abilities, comment: false, cancel: false, reopen: true } }) });
    renderApp(<TicketDetailPage />, at);
    expect(await screen.findByText(/se unió a MA-2026-0001/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reabrir la solicitud' })).toBeInTheDocument();
  });
  it('una solicitud cerrada automáticamente se puede reabrir con un motivo', async () => {
    const calls = mockApi({
      '/api/v1/me': ME,
      '/api/v1/tickets/t1': detail({ status: 'CERRADO', autoClosed: true, slaState: 'CUMPLIDO', abilities: { ...detail().abilities, comment: false, cancel: false, reopen: true } }),
      'POST /api/v1/tickets/t1/actions': () => ({ body: {} }),
    });
    renderApp(<TicketDetailPage />, at);
    expect(await screen.findByText(/se cerró automáticamente con una respuesta/)).toBeInTheDocument();
    expect(screen.getByText(/Cerrado \(cerrada automáticamente\)/)).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: 'Reabrir la solicitud' });
    expect(btn).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/¿Qué necesitas/), { target: { value: 'Igual necesito ayuda' } });
    fireEvent.click(btn);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST')!)).toEqual({ action: 'reopen', note: 'Igual necesito ayuda' });
  });
  it('muestra los datos del formulario y el estado del plazo', async () => {
    mockApi({
      '/api/v1/me': ME,
      '/api/v1/tickets/t1': detail({
        paused: true, slaState: 'PAUSADO', firstResponseDueAt: '2026-12-01T12:00:00Z', fields: [{ key: 'cuenta', label: 'Cuenta o correo', type: 'text', required: true }, { key: 'establecimiento', label: 'Escuela o jardín', type: 'school', required: false }],
        data: { cuenta: 'ana@slepvalpo.onmicrosoft.com', establecimiento: { rbd: '1511', name: 'Escuela Reino de Suecia' } },
      }),
    });
    renderApp(<TicketDetailPage />, at);
    const data = await screen.findByRole('list', { name: 'Datos de la solicitud' }).catch(() => null);
    void data;
    expect(await screen.findByText('ana@slepvalpo.onmicrosoft.com')).toBeInTheDocument();
    expect(screen.getByText('Escuela Reino de Suecia (RBD 1511)')).toBeInTheDocument();
    expect(screen.getByText('En pausa')).toBeInTheDocument();
    expect(screen.getByText(/El plazo está en pausa mientras se espera/)).toBeInTheDocument();
  });
  it('quien solicita no ve notas internas ni las opciones de atención', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/tickets/t1': detail() });
    renderApp(<TicketDetailPage />, at);
    await screen.findByText('Solicitud creada');
    expect(screen.queryByText('Atención')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Nota interna/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Respuesta frecuente/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar solicitud' })).toBeInTheDocument();
  });
  const agentView = (over: object = {}) => detail({
    isRequester: false, isAgent: true, assignee: null, status: 'NUEVO',
    abilities: { ...detail().abilities, internal: true, reply: true, take: true, assign: true, status: true, priority: true, transfer: true, cancel: false }, agents: [{ id: 'a1', name: 'Agente TI' }], ...over,
  });
  it('muestra la actividad en pestañas, "Asignarme a mí" y las solicitudes similares', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/tickets/catalog': [],
      '/api/v1/tickets/t1': agentView({
        similar: [{ id: 't9', code: 'MA-2026-0009', title: 'Otro equipo', status: 'CERRADO', createdAt: '2026-11-01T10:00:00Z', reason: 'Misma persona' }],
        entries: [
          { id: 'e1', kind: 'EVENT', body: 'Solicitud creada', author: 'Sistema', at: '2026-12-01T10:00:00Z', evidence: null },
          { id: 'e2', kind: 'PUBLIC', body: 'Mensaje público', author: 'Funcionaria', at: '2026-12-01T11:00:00Z', evidence: null },
          { id: 'e3', kind: 'INTERNAL', body: 'Nota solo del equipo', author: 'Agente TI', at: '2026-12-01T12:00:00Z', evidence: null },
        ],
      }),
      '/api/v1/tickets/t1/composer': { replies: [], signature: 'Agente TI', separator: '\n\n--\n' }, 'POST /api/v1/tickets/t1/actions': () => ({ body: {} }),
    });
    renderApp(<TicketDetailPage />, at);
    expect(await screen.findByText('Nota solo del equipo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Comentarios/ }));
    expect(screen.queryByText('Nota solo del equipo')).not.toBeInTheDocument();
    expect(screen.getByText('Mensaje público')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Notas internas/ }));
    expect(screen.getByText('Nota solo del equipo')).toBeInTheDocument();
    expect(screen.queryByText('Mensaje público')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'MA-2026-0009' })).toHaveAttribute('href', '/mesa-ayuda/t9');
    fireEvent.click(screen.getByRole('button', { name: 'Asignarme a mí' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST')!)).toEqual({ action: 'take' });
  });
  it('el agente toma la solicitud', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/tickets/catalog': [], '/api/v1/tickets/t1': agentView(),
      '/api/v1/tickets/t1/composer': { replies: [], signature: 'Agente TI', separator: '\n\n--\n' }, 'POST /api/v1/tickets/t1/actions': () => ({ body: {} }),
    });
    renderApp(<TicketDetailPage />, at);
    fireEvent.click(await screen.findByRole('button', { name: 'Tomar la solicitud' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST')!)).toEqual({ action: 'take' });
    expect(await screen.findByLabelText(/Nota interna/)).toBeInTheDocument();
  });
  it('el agente responde con una respuesta frecuente, genera la clave y envía con su firma y el estado', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/tickets/catalog': [], '/api/v1/tickets/t1': agentView({ status: 'EN_CURSO' }),
      '/api/v1/tickets/t1/composer': { replies: [{ id: 'r1', title: 'Clave provisoria (cambio de contraseña)', folder: 'Cuentas y claves', action: 'RESUELTO', personal: false, secrets: 1 }], signature: 'Agente TI\nAnalista de Tecnología', separator: '\n\n--\n' },
      'POST /api/v1/tickets/t1/render-reply': () => ({ body: { body: 'Estimado/a Funcionaria, su clave provisoria es {{clave_provisoria}} para ana@slepvalpo.onmicrosoft.com.', action: 'RESUELTO', missing: [], secrets: 1, secretHours: 24 } }),
      'POST /api/v1/tickets/secrets': () => ({ body: { passwords: ['Xk7#mPq2wZ8a'] } }),
      'POST /api/v1/tickets/t1/reply': () => ({ body: {} }),
    });
    renderApp(<TicketDetailPage />, at);
    await screen.findByRole('option', { name: /Clave provisoria/ });
    fireEvent.change(await screen.findByLabelText('Respuesta frecuente (opcional)'), { target: { value: 'r1' } });
    expect(await screen.findByText(/Falta generar 1 clave provisoria/)).toBeInTheDocument();
    expect(screen.getByLabelText('Respuesta a quien solicita')).toHaveValue('Estimado/a Funcionaria, su clave provisoria es {{clave_provisoria}} para ana@slepvalpo.onmicrosoft.com.');
    expect(screen.getByLabelText('Estado al enviar')).toHaveValue('RESUELTO'); // la plantilla lo propone
    expect(screen.getByText(/Agente TI\s+Analista de Tecnología/)).toBeInTheDocument(); // firma que se agrega
    const send = screen.getByRole('button', { name: 'Enviar respuesta' });
    expect(send).toBeDisabled(); // no se envía con marcas sin generar
    fireEvent.click(screen.getByRole('button', { name: 'Generar la clave' }));
    expect(await screen.findByText('Claves generadas')).toBeInTheDocument();
    expect(screen.getByLabelText('Respuesta a quien solicita')).toHaveValue('Estimado/a Funcionaria, su clave provisoria es Xk7#mPq2wZ8a para ana@slepvalpo.onmicrosoft.com.');
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/reply'))).toBe(true));
    const form = calls.find((c) => c.url.endsWith('/reply'))!.init!.body as FormData;
    expect([form.get('replyId'), form.get('status'), form.get('signature')]).toEqual(['r1', 'RESUELTO', 'true']);
    expect(String(form.get('body'))).toContain('Xk7#mPq2wZ8a');
    expect(JSON.parse(String(form.get('secrets')))).toEqual(['Xk7#mPq2wZ8a']);
  });
  it('una nota interna se guarda sin firma ni claves', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/tickets/catalog': [], '/api/v1/tickets/t1': agentView({ status: 'EN_CURSO' }),
      '/api/v1/tickets/t1/composer': { replies: [], signature: 'Agente TI', separator: '\n\n--\n' }, 'POST /api/v1/tickets/t1/comments': () => ({ body: {} }),
    });
    renderApp(<TicketDetailPage />, at);
    fireEvent.click(await screen.findByLabelText('Nota interna'));
    expect(screen.queryByText('Firma que se agrega al final')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Nota interna \(no la ve/), { target: { value: 'Revisar garantía antes de cambiar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar nota interna' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/comments'))).toBe(true));
    const form = calls.find((c) => c.url.endsWith('/comments'))!.init!.body as FormData;
    expect([form.get('internal'), form.get('body')]).toEqual(['true', 'Revisar garantía antes de cambiar']);
  });
  it('si no existe o no hay acceso, avisa', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/tickets/t1': () => ({ status: 404, body: {} }) });
    renderApp(<TicketDetailPage />, at);
    expect(await screen.findByText(/No se encontró la solicitud/)).toBeInTheDocument();
  });
});

describe('Mi firma y respuestas', () => {
  it('guarda la firma de la persona', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/tickets/me/agent': [{ queueId: 'q1', queue: 'Soporte tecnológico (TI)', role: 'AGENTE', scope: 'TODOS', signature: '', defaultSignature: '{{agente}}\n{{cargo}}', preview: 'Agente TI' }],
      '/api/v1/tickets/replies': [], 'POST /api/v1/tickets/me/signature': () => ({ body: { ok: true } }),
    });
    renderApp(<AgentSettingsPage />);
    fireEvent.change(await screen.findByLabelText('Texto de la firma'), { target: { value: 'Agente TI\nEncargado de cuentas' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar firma' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/me/signature'))).toBe(true));
    expect(body(calls.find((c) => c.url.endsWith('/me/signature'))!)).toEqual({ queueId: 'q1', signature: 'Agente TI\nEncargado de cuentas' });
    expect(await screen.findByText('Firma guardada.')).toBeInTheDocument();
  });
});

describe('Administrar la mesa', () => {
  const queue: AdminQueue = {
    id: 'q1', code: 'TI', name: 'Soporte tecnológico (TI)', description: null, active: true, copyTeam: true, tickets: 4, hoursIsDefault: true,
    hours: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMin: 450, endMin: 1140 })),
    sla: [{ priority: 'BAJA', firstResponseMin: 480, resolutionMin: 2880, isDefault: true }, { priority: 'MEDIA', firstResponseMin: 240, resolutionMin: 1440, isDefault: true }, { priority: 'ALTA', firstResponseMin: 120, resolutionMin: 480, isDefault: true }, { priority: 'URGENTE', firstResponseMin: 60, resolutionMin: 240, isDefault: true }],
    groups: [{ id: 'g1', name: 'Cuentas', active: true, members: [{ id: 'u1', name: 'Agente TI' }] }],
    categories: [{ id: 'c1', name: 'Equipo con falla', priority: 'ALTA', slaHours: 24, useOwnSla: false, active: true, description: null, fields: [], autoReply: null, autoClose: false, groupId: null, audience: 'INTERNO' }],
    agents: [{ id: 'a1', userId: 'u1', name: 'Agente TI', email: 'a@slepvalparaiso.cl', role: 'AGENTE', scope: 'TODOS', hasSignature: false, groupIds: ['g1'] }],
  };
  const routes = { '/api/v1/me': ME, '/api/v1/ticket-admin/queues': [queue] };
  it('lista los tipos de solicitud de la cola y carga el catálogo sugerido', async () => {
    const calls = mockApi({ ...routes, 'POST /api/v1/ticket-admin/defaults': () => ({ body: { queue: 0, categories: 7, hours: 5, sla: 4, replies: 7 } }) });
    renderApp(<TicketAdminPage />);
    expect(await screen.findByText('Equipo con falla')).toBeInTheDocument();
    expect(screen.getByText(/0 campo\(s\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cargar catálogo sugerido de TI' }));
    expect(await screen.findByText(/Catálogo de TI cargado: 7 tipos de solicitud, 7 respuestas frecuentes, horario y plazos sugeridos nuevos/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/defaults'))).toBe(true);
  });
  it('importa tickets de Jira: vista previa con avisos y, sin errores, la importación con las opciones elegidas', async () => {
    const preview = {
      dryRun: true, applied: false, summary: { errors: 0, total: 201, tickets: 179, existing: 0, spam: 22, messages: 460, redactions: 409, newRequesters: 104, matchedAgents: 0 },
      findings: [{ severity: 'warning', code: 'AGENTE', message: 'El agente «Mauricio Casanova» (94 ticket(s)) no tiene cuenta en la plataforma: sus tickets quedarían sin asignar.' }],
      rows: [{ tipo: 'Creación de cuentas', tickets: 48 }],
    };
    let n = 0;
    const calls = mockApi({ ...routes, 'POST /api/v1/ticket-admin/import-jira': () => ({ body: n++ === 0 ? preview : { ...preview, dryRun: false, applied: true } }) });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderApp(<TicketAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Importar de Jira' }));
    fireEvent.change(screen.getByLabelText(/Asignación de agentes/), { target: { value: 'Mauricio Casanova = mauricio.casanova@slepvalparaiso.cl' } });
    fireEvent.change(screen.getByLabelText('RUN dentro de los textos'), { target: { value: 'completo' } });
    fireEvent.click(screen.getByLabelText(/Incluir también los correos automáticos/));
    fireEvent.change(screen.getByLabelText('Archivo CSV exportado de Jira'), { target: { files: [new File(['a,b'], 'jira.csv', { type: 'text/csv' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText(/179 ticket\(s\) nuevo\(s\) de 201 filas/)).toBeInTheDocument();
    expect(screen.getByText(/Mauricio Casanova.*no tiene cuenta/)).toBeInTheDocument();
    expect(screen.getByText('Creación de cuentas')).toBeInTheDocument();
    const first = calls.find((c) => c.method === 'POST' && c.url.includes('import-jira'))!;
    expect(first.url).toContain('dryRun=true');
    expect(first.url).toContain('cola=TI');
    expect(first.url).toContain('spam=1');
    expect(first.url).toContain('rut=completo');
    expect(decodeURIComponent(first.url)).toContain('agentes=Mauricio Casanova = mauricio.casanova@slepvalparaiso.cl');
    fireEvent.click(screen.getByRole('button', { name: 'Importar' }));
    expect(await screen.findByText(/Importación aplicada/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('dryRun=false'))).toBe(true);
  });  it('arma el formulario de una solicitud con sus campos', async () => {
    const calls = mockApi({ ...routes, 'POST /api/v1/ticket-admin/categories/c1': () => ({ body: { id: 'c1' } }) });
    renderApp(<TicketAdminPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Equipo con falla' }));
    fireEvent.click(screen.getByRole('button', { name: 'Agregar campo' }));
    fireEvent.change(screen.getByLabelText('Etiqueta del campo 1'), { target: { value: 'Correo alternativo' } });
    fireEvent.change(screen.getByLabelText('Clave interna 1'), { target: { value: 'correo_alternativo' } });
    fireEvent.change(screen.getByLabelText('Tipo 1'), { target: { value: 'email' } });
    fireEvent.change(screen.getByLabelText('Grupo que la atiende'), { target: { value: 'g1' } });
    fireEvent.change(screen.getByLabelText(/Texto de la respuesta/), { target: { value: 'Gracias {{nombre}}' } });
    fireEvent.click(screen.getByLabelText(/Cerrar la solicitud al responder/));
    fireEvent.click(within(screen.getByRole('form', { name: 'Editar Equipo con falla' })).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const sent = body(calls.find((c) => c.method === 'POST')!);
    expect(sent).toMatchObject({ name: 'Equipo con falla', groupId: 'g1', autoReply: 'Gracias {{nombre}}', autoClose: true, useOwnSla: false });
    expect(sent.fields).toEqual([{ key: 'correo_alternativo', label: 'Correo alternativo', type: 'email', required: true }]);
  });
  it('cambia el rol y los grupos de una persona del equipo y agrega a otra', async () => {
    const calls = mockApi({ ...routes, 'POST /api/v1/ticket-admin/agents/a1': () => ({ body: { id: 'a1' } }), 'POST /api/v1/ticket-admin/agents': () => ({ body: { id: 'a2' } }) });
    renderApp(<TicketAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Equipo y visibilidad' }));
    fireEvent.change(await screen.findByLabelText('Rol de Agente TI'), { target: { value: 'SUPERVISOR' } });
    expect(screen.getByLabelText('Qué tickets ve Agente TI')).toBeDisabled(); // el supervisor ve todo
    fireEvent.click(screen.getByRole('button', { name: 'Guardar a Agente TI' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/agents/a1'))).toBe(true));
    expect(body(calls.find((c) => c.url.endsWith('/agents/a1'))!)).toEqual({ role: 'SUPERVISOR', scope: 'TODOS', groupIds: ['g1'] });
    const form = screen.getByRole('form', { name: 'Agregar agente a Soporte tecnológico (TI)' });
    fireEvent.change(within(form).getByLabelText('RUN de la persona'), { target: { value: '12.345.678-5' } });
    fireEvent.change(within(form).getByLabelText('Qué tickets ve'), { target: { value: 'GRUPO' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar agente' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/agents') && c.method === 'POST')).toBe(true));
    expect(body(calls.find((c) => c.url.endsWith('/agents') && c.method === 'POST')!)).toEqual({ queueId: 'q1', run: '12.345.678-5', role: 'AGENTE', scope: 'GRUPO' });
  });
  it('guarda el horario de atención y los plazos por prioridad', async () => {
    const calls = mockApi({ ...routes, 'POST /api/v1/ticket-admin/queues/q1/hours': () => ({ body: { id: 'q1' } }), 'POST /api/v1/ticket-admin/queues/q1/sla': () => ({ body: { id: 'q1' } }) });
    renderApp(<TicketAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Horario y plazos' }));
    expect(await screen.findByText(/Todavía no se ha guardado un horario/)).toBeInTheDocument();
    expect(screen.getAllByText('(propuesta)')).toHaveLength(4);
    fireEvent.change(screen.getByLabelText('Hasta el viernes'), { target: { value: '18:00' } });
    fireEvent.click(screen.getByLabelText('Atiende el sábado'));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar horario' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/hours'))).toBe(true));
    const days = body(calls.find((c) => c.url.endsWith('/hours'))!).days as { weekday: number; endMin: number }[];
    expect(days.find((d) => d.weekday === 5)!.endMin).toBe(18 * 60);
    expect(days.map((d) => d.weekday)).toEqual([1, 2, 3, 4, 5, 6]);
    fireEvent.change(screen.getByLabelText('Solución Alta'), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar plazos' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/sla'))).toBe(true));
    const policies = body(calls.find((c) => c.url.endsWith('/sla'))!).policies as { priority: string; resolutionMin: number }[];
    expect(policies.find((p) => p.priority === 'ALTA')!.resolutionMin).toBe(300);
  });
  it('crea una respuesta frecuente de la cola', async () => {
    const calls = mockApi({
      ...routes, '/api/v1/ticket-admin/replies': [{ id: 'r1', title: 'Propuesta de visita técnica', folder: 'Visitas', body: 'Hola', action: 'ESPERA', secretHours: 24, active: true, uses: 3 }],
      'POST /api/v1/ticket-admin/replies': () => ({ body: { id: 'r2' } }),
    });
    renderApp(<TicketAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Respuestas frecuentes' }));
    expect(await screen.findByText('Propuesta de visita técnica')).toBeInTheDocument();
    expect(screen.getByText(/Pasa a «Esperando respuesta» · usada 3 vez/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Nueva respuesta frecuente' }));
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Cierre de cortesía' } });
    fireEvent.change(screen.getByLabelText('Texto'), { target: { value: 'Gracias, quedamos atentos.' } });
    fireEvent.change(screen.getByLabelText('Al enviarla'), { target: { value: 'RESUELTO' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar respuesta' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST')!)).toMatchObject({ queueId: 'q1', title: 'Cierre de cortesía', action: 'RESUELTO', body: 'Gracias, quedamos atentos.' });
  });
  it('muestra el informe de cumplimiento', async () => {
    mockApi({
      ...routes, '/api/v1/tickets/report': {
        days: 30, total: 12, open: 4, autoClosed: 2, overdueOpen: 1, byCategory: [{ name: 'Restablecer o cambiar contraseña', count: 7 }], bySchool: [{ rbd: '1511', count: 3 }],
        firstResponse: { measured: 10, within: 9, pct: 90, avgMinutes: 95 }, resolution: { measured: 8, within: 6, pct: 75 }, rating: { count: 2, avg: 4.5 },
      },
    });
    renderApp(<TicketAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Informe' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Cumplimiento' }));
    expect(await screen.findByText('90 % (9 de 10)')).toBeInTheDocument();
    expect(screen.getByText('75 % (6 de 8)')).toBeInTheDocument();
    expect(screen.getByText('1 h 35 min hábiles')).toBeInTheDocument();
    expect(screen.getByText('Restablecer o cambiar contraseña')).toBeInTheDocument();
  });
  it('consulta de casos: busca por palabras, marca los que respaldan el informe, contrasta los plazos con la mesa y exporta lo marcado', async () => {
    const st = (n: number, resWithin: number, resMeasured: number, frWithin: number, frMeasured: number, med: number) => ({ n, resMeasured, resWithin, resPct: Math.round((resWithin / resMeasured) * 100), frMeasured, frWithin, frPct: Math.round((frWithin / frMeasured) * 100), avgResMin: med, medResMin: med, avgFrMin: 30, medFrMin: 30 });
    const mk = (id: string, code: string, ext: string, title: string, resWithin: boolean, resMin: number) => ({ id, code, externalId: ext, source: 'JIRA', title, category: 'Internet o red', status: 'CERRADO', priority: 'MEDIA', createdAt: '2026-04-06T15:00:00Z', firstResponseAt: '2026-04-06T15:30:00Z', resolvedAt: '2026-04-07T15:00:00Z', frMin: 30, resMin, frWithin: true, resWithin });
    const cases = [mk('c1', 'MA-2026-0010', 'SOP-10', 'Internet lento en la escuela', true, 120), mk('c2', 'MA-2026-0011', 'SOP-11', 'Cámaras sin imagen', false, 3000)];
    let n = 0;
    const calls = mockApi({
      ...routes,
      '/api/v1/tickets/report/cases': () => { n++; return { body: { filter: { words: ['camara'], excluded: [] }, cases, truncated: false, summary: { filtered: st(2, 1, 2, 2, 2, 1560), global: st(40, 36, 40, 38, 40, 300) } } }; },
      'POST /api/v1/tickets/report/cases/export': { ok: true },
    });
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn();
    renderApp(<TicketAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Informe' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Consulta de casos' }));
    expect(screen.getByRole('button', { name: 'Buscar casos' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cámaras' }));
    fireEvent.click(screen.getByRole('button', { name: 'Buscar casos' }));
    expect(await screen.findByText('Internet lento en la escuela')).toBeInTheDocument();
    expect(n).toBe(1);
    expect(calls.find((c) => c.url.includes('report/cases'))!.url).toContain('q=c%C3%A1mara');
    expect(screen.getByText('50 % / 90 %')).toBeInTheDocument(); // resolución: marcados / total de la mesa
    expect(screen.getByText('SOP-10')).toBeInTheDocument();
    // al desmarcar el que quedó fuera de plazo, los marcados cumplen el 100 %
    fireEvent.click(screen.getByLabelText('Marcar MA-2026-0011 (SOP-11)'));
    expect(screen.getByText('1 de 2')).toBeInTheDocument();
    expect(screen.getByText('100 % / 90 %')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copiar números' }));
    await waitFor(() => expect(write).toHaveBeenCalledWith('MA-2026-0010 (SOP-10)'));
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/report/cases/export'))).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.init!.body))).toMatchObject({ ids: ['c1'] });
  });
  it('recalcula los plazos de lo importado de Jira', async () => {
    const calls = mockApi({ ...routes, 'POST /api/v1/ticket-admin/import-jira/recalc-sla': { updated: 179, measured: 179, within: 160, pct: 89 } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderApp(<TicketAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Importar de Jira' }));
    fireEvent.click(screen.getByRole('button', { name: 'Recalcular plazos de lo importado' }));
    expect(await screen.findByText(/179 ticket\(s\) de Jira con los plazos recalculados\. Dentro del plazo de resolución: 160 de 179 \(89 %\)/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/recalc-sla'))).toBe(true);
  });  it('el panel de vencimientos muestra la carga por agente y lo vencido', async () => {
    const row = { id: 't5', code: 'MA-2026-0005', title: 'Sin internet en la escuela', status: 'EN_CURSO', priority: 'ALTA', queue: 'TI', requester: 'Directora', assignee: 'Agente Uno', slaDueAt: '2026-12-22T15:00:00Z', firstResponseOverdue: false };
    mockApi({
      ...routes, '/api/v1/tickets/panel': {
        generatedAt: '2026-12-23T12:00:00Z', totals: { open: 6, new: 1, overdue: 1, soon: 2, unassigned: 1, waiting: 1 },
        overdue: [row], soon: [], unassigned: [], byAgent: [{ id: 'a1', name: 'Agente Uno', open: 4, overdue: 1, soon: 1, waiting: 0, resolved30: 12 }],
      },
    });
    renderApp(<TicketAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Informe' }));
    expect(await screen.findByRole('link', { name: 'MA-2026-0005' })).toHaveAttribute('href', '/mesa-ayuda/t5');
    expect(screen.getAllByText('Agente Uno')).toHaveLength(2); // en la carga por agente y en la solicitud vencida
    expect(screen.getByText('Nada por vencer en las próximas 2 horas')).toBeInTheDocument();
    expect(screen.getByText('Todo está asignado')).toBeInTheDocument();
  });
  it('el reporte mensual descarga el libro del mes elegido', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const calls = mockApi({ ...routes, '/api/v1/tickets/panel': { generatedAt: '', totals: { open: 0, new: 0, overdue: 0, soon: 0, unassigned: 0, waiting: 0 }, overdue: [], soon: [], unassigned: [], byAgent: [] }, '/api/v1/tickets/report/monthly': { ok: true } });
    renderApp(<TicketAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Informe' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Reporte mensual' }));
    fireEvent.change(screen.getByLabelText('Mes'), { target: { value: '2026-11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Descargar el libro' }));
    await waitFor(() => expect(calls.some((c) => c.url.includes('/tickets/report/monthly?month=2026-11'))).toBe(true));
  });
  it('sin permiso muestra un aviso', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/ticket-admin/queues': () => ({ status: 403, body: {} }) });
    renderApp(<TicketAdminPage />);
    expect(await screen.findByText(/No tienes acceso a esta sección/)).toBeInTheDocument();
  });
});
