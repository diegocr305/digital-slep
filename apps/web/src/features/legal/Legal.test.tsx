import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { LegalAdminPage } from './LegalAdminPage';
import { LegalCasePage } from './LegalCasePage';
import { LegalListPage } from './LegalListPage';
import type { CaseDetail } from './legalTypes';

const ME = { id: 'u1', run: '12345678-5', fullName: 'Abogada Equipo', roles: ['JURIDICA', 'FUNCIONARIO'], authMethod: 'claveunica' };
const body = (c: { init?: RequestInit }) => JSON.parse(String(c.init!.body));
const caseDetail = (over: Partial<CaseDetail> = {}): CaseDetail => ({
  id: 'c1', code: 'SUM-2026-001', type: 'SUMARIO', typeLabel: 'Sumario administrativo', regime: 'P01', title: 'Sumario de prueba', subject: 'Hechos ficticios', stage: 'INVESTIGACION', stageLabel: 'Investigación',
  stages: [{ code: 'INSTRUCCION', label: 'Instrucción' }, { code: 'INVESTIGACION', label: 'Investigación' }, { code: 'ACUSACION', label: 'Acusación' }, { code: 'CERRADO', label: 'Cerrado' }],
  rexNumber: '4321', rexDate: '2026-12-01', externalRef: null, reserved: true, openedAt: '2026-12-01', closedAt: null, closeNote: null, folioNext: 1,
  me: { admin: false, roles: ['FISCAL'], lead: true, write: true, manage: false },
  milestones: [{ code: 'CIERRE_INVESTIGACION', label: 'Cierre de la investigación', help: 'Pasa a Acusación.', toStage: 'Acusación', closes: false }],
  deadlines: [{ id: 'd1', code: 'INVESTIGACION', label: 'Cierre de la investigación', startDate: '2026-12-01', days: 20, dueDate: '2026-12-29', originalDueDate: '2026-12-29', extended: false, status: 'VIGENTE', provisional: false, note: null, doneAt: null, canExtend: true, state: 'PROXIMO', stateLabel: 'faltan 2 día(s) hábil(es)', daysLeft: 2 }],
  nextDeadline: { label: 'Cierre de la investigación', dueDate: '2026-12-29', state: 'PROXIMO', stateLabel: 'faltan 2 día(s) hábil(es)', daysLeft: 2 },
  parties: [{ id: 'p1', kind: 'TESTIGO', fullName: 'Testigo Ficticio', run: null, position: 'Docente', email: null, phone: null, note: null }], hearings: [], access: [], documents: [], files: [], index: [],
  templates: [{ code: 'citacion_declarar', name: 'Citación a declarar', folder: 'Diligencias' }], failedNotices: {}, events: [{ id: 'e1', at: '2026-12-01T12:00:00Z', actor: 'Abogada Equipo', kind: 'APERTURA', body: 'Expediente abierto' }], ...over,
});
afterEach(() => vi.restoreAllMocks());

describe('Lista de expedientes', () => {
  const item = { id: 'c1', code: 'SUM-2026-001', type: 'SUMARIO', typeLabel: 'Sumario administrativo', regime: 'P01', title: 'Sumario de prueba', stage: 'INVESTIGACION', stageLabel: 'Investigación', rexNumber: '4321', openedAt: '2026-12-01', closedAt: null, reserved: true, team: [{ role: 'FISCAL', roleLabel: 'Fiscal', name: 'Fiscal Designado' }], next: { label: 'Cierre de la investigación', dueDate: '2026-12-29', state: 'HOY', stateLabel: 'vence hoy', daysLeft: 0 } };
  it('muestra los expedientes con su etapa, equipo y el próximo plazo', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/legal/cases': { canCreate: false, items: [item] } });
    renderApp(<LegalListPage module="juridica_sumarios" />);
    const table = await screen.findByRole('table', { name: 'Expedientes' });
    expect(within(table).getByRole('link', { name: 'SUM-2026-001' })).toHaveAttribute('href', '/juridica/expedientes/c1');
    expect(within(table).getByText(/Cierre de la investigación: 29-12-2026 \(vence hoy\)/)).toBeInTheDocument();
    expect(within(table).getByText('Fiscal Designado (Fiscal)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nuevo expediente' })).not.toBeInTheDocument();
  });
  it('abre un expediente: el régimen es obligatorio para sumarios', async () => {
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/legal/cases': { canCreate: true, types: ['SUMARIO', 'INVESTIGACION_SUMARIA'], items: [] }, 'POST /api/v1/legal/cases': () => ({ body: { id: 'c9', code: 'SUM-2026-009' } }), '/api/v1/legal/people': [] });
    renderApp(<LegalListPage module="juridica_sumarios" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nuevo expediente' }));
    const open = await screen.findByRole('button', { name: 'Abrir expediente' });
    fireEvent.change(screen.getByLabelText(/Título o materia/), { target: { value: 'Sumario por hechos ficticios' } });
    expect(open).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Régimen'), { target: { value: 'P01' } });
    expect(open).toBeEnabled();
    fireEvent.click(open);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST')!)).toMatchObject({ type: 'SUMARIO', regime: 'P01', title: 'Sumario por hechos ficticios' });
  });
});

describe('Expediente', () => {
  it('muestra la etapa, el plazo y registra un hito con su fecha', async () => {
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/legal/cases/c1': caseDetail(), 'POST /api/v1/legal/cases/c1/milestones': () => ({ body: caseDetail({ stage: 'ACUSACION' }) }) });
    renderApp(<LegalCasePage />, { path: '/juridica/expedientes/:id', route: '/juridica/expedientes/c1' });
    expect(await screen.findByText(/SUM-2026-001 · Sumario de prueba/)).toBeInTheDocument();
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Investigación');
    expect(screen.getByText(/Próximo plazo: Cierre de la investigación, vence el 29-12-2026/)).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Plazos' });
    expect(within(table).getByText('faltan 2 día(s) hábil(es)')).toBeInTheDocument();
    const reg = screen.getByRole('button', { name: 'Registrar hito' });
    expect(reg).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Hito'), { target: { value: 'CIERRE_INVESTIGACION' } });
    expect(screen.getByText(/Pasa a «Acusación»/)).toBeInTheDocument();
    fireEvent.click(reg);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/milestones'))).toBe(true));
    expect(body(calls.find((c) => c.url.endsWith('/milestones'))!)).toMatchObject({ code: 'CIERRE_INVESTIGACION' });
  });
  it('quien solo lee no ve formularios y un expediente cerrado no admite cambios', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/legal/cases/c1': caseDetail({ me: { admin: false, roles: ['LECTOR'], lead: false, write: false, manage: false }, milestones: [] }) });
    renderApp(<LegalCasePage />, { path: '/juridica/expedientes/:id', route: '/juridica/expedientes/c1' });
    await screen.findByText(/SUM-2026-001 · Sumario de prueba/);
    expect(screen.queryByRole('button', { name: 'Registrar hito' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ampliar' })).not.toBeInTheDocument();
    vi.restoreAllMocks();
    mockApi({ '/api/v1/me': ME, '/api/v1/legal/cases/c1': caseDetail({ closedAt: '2026-12-20T00:00:00Z', closeNote: 'Resolución firme', stage: 'CERRADO', milestones: [] }) });
    renderApp(<LegalCasePage />, { path: '/juridica/expedientes/:id', route: '/juridica/expedientes/c1' });
    expect(await screen.findByText(/Expediente cerrado/)).toBeInTheDocument();
    expect(screen.getAllByText(/No admite más cambios/).length).toBeGreaterThan(0);
  });
  it('amplía un plazo con su razón', async () => {
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/legal/cases/c1': caseDetail(), 'POST /api/v1/legal/cases/c1/deadlines/d1/extend': () => ({ body: { id: 'd1', warning: null } }) });
    renderApp(<LegalCasePage />, { path: '/juridica/expedientes/:id', route: '/juridica/expedientes/c1' });
    fireEvent.click(await screen.findByRole('button', { name: 'Ampliar' }));
    const save = screen.getByRole('button', { name: 'Guardar ampliación' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Nuevo vencimiento'), { target: { value: '2027-01-05' } });
    fireEvent.change(screen.getByLabelText('Razón de la ampliación'), { target: { value: 'Diligencias pendientes por fuerza mayor' } });
    fireEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/extend'))).toBe(true));
    expect(body(calls.find((c) => c.url.endsWith('/extend'))!)).toEqual({ dueDate: '2027-01-05', reason: 'Diligencias pendientes por fuerza mayor' });
  });
  it('programa una diligencia y exige la razón al reprogramarla', async () => {
    const hearing = { id: 'h1', partyId: 'p1', partyName: 'Testigo Ficticio', kind: 'DECLARACION', modality: 'VIDEO', scheduledAt: '2026-12-20T13:30:00Z', place: 'Enlace', status: 'PROGRAMADA', note: null };
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/legal/cases/c1': caseDetail({ hearings: [hearing] }), 'POST /api/v1/legal/cases/c1/hearings/h1/reschedule': () => ({ body: { id: 'h1' } }) });
    renderApp(<LegalCasePage />, { path: '/juridica/expedientes/:id', route: '/juridica/expedientes/c1' });
    fireEvent.click(await screen.findByRole('tab', { name: /Diligencias/ }));
    const t = await screen.findByRole('table', { name: 'Diligencias' });
    expect(within(t).getByText('Testigo Ficticio')).toBeInTheDocument();
    fireEvent.click(within(t).getByRole('button', { name: 'Reprogramar' }));
    const save = screen.getByRole('button', { name: 'Guardar cambio' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Razón del cambio'), { target: { value: 'La persona pidió otra fecha' } });
    fireEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/reschedule'))).toBe(true));
    expect(body(calls.find((c) => c.url.endsWith('/reschedule'))!)).toMatchObject({ reason: 'La persona pidió otra fecha' });
  });
  it('crea un documento desde una plantilla y avisa si faltan datos antes de finalizar', async () => {
    const doc: CaseDetail['documents'][number] = { id: 'dc1', title: 'Citación a declarar', templateCode: 'citacion_declarar', status: 'BORRADOR', currentVersion: 1, createdAt: '2026-12-02T10:00:00Z', versions: [{ version: 1, status: 'BORRADOR', reason: null, createdAt: '2026-12-02T10:00:00Z', folioFrom: null, folioTo: null, hasPdf: false }] };
    const detail = { id: 'dc1', title: 'Citación a declarar', status: 'BORRADOR', currentVersion: 1, version: 1, content: '<p>Se cita a Testigo Ficticio.</p><p>Actuario: {{actuario}}</p>', versionStatus: 'BORRADOR', missing: ['actuario'], versions: [] };
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/legal/cases/c1': caseDetail({ documents: [doc] }), 'POST /api/v1/legal/cases/c1/documents': () => ({ body: { id: 'dc1' } }),
      '/api/v1/legal/cases/c1/documents/dc1': detail, 'POST /api/v1/legal/cases/c1/documents/dc1/finalize': () => ({ status: 409, body: { message: 'Faltan datos por completar: {{actuario}}.' } }),
    });
    renderApp(<LegalCasePage />, { path: '/juridica/expedientes/:id', route: '/juridica/expedientes/c1' });
    fireEvent.click(await screen.findByRole('tab', { name: /Documentos/ }));
    fireEvent.change(await screen.findByLabelText('Plantilla'), { target: { value: 'citacion_declarar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear documento' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/c1/documents'))).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST' && c.url.endsWith('/c1/documents'))!)).toMatchObject({ templateCode: 'citacion_declarar' });
    expect(await screen.findByText(/Faltan datos/)).toBeInTheDocument();
    expect(await screen.findByLabelText('Texto del documento')).toHaveTextContent('Se cita a Testigo Ficticio.Actuario: {{actuario}}');
    expect(screen.getByRole('toolbar', { name: 'Formato del texto' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Finalizar y generar PDF' }));
    expect(await screen.findByText(/Faltan datos por completar: \{\{actuario\}\}/)).toBeInTheDocument();
  });
it('da formato al documento con la barra y guarda el HTML', async () => {
    const doc: CaseDetail['documents'][number] = { id: 'dc1', title: 'Acta', templateCode: null, status: 'BORRADOR', currentVersion: 1, createdAt: '2026-12-02T10:00:00Z', versions: [{ version: 1, status: 'BORRADOR', reason: null, createdAt: '2026-12-02T10:00:00Z', folioFrom: null, folioTo: null, hasPdf: false }] };
    const detail = { id: 'dc1', title: 'Acta', status: 'BORRADOR', currentVersion: 1, version: 1, content: '<p>Texto del acta</p>', versionStatus: 'BORRADOR', missing: [], versions: [] };
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/legal/cases/c1': caseDetail({ documents: [doc] }), '/api/v1/legal/cases/c1/documents/dc1': detail, 'POST /api/v1/legal/cases/c1/documents/dc1': () => ({ body: { version: 1, created: false } }) });
    renderApp(<LegalCasePage />, { path: '/juridica/expedientes/:id', route: '/juridica/expedientes/c1' });
    fireEvent.click(await screen.findByRole('tab', { name: /Documentos/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir' }));
    expect(await screen.findByLabelText('Texto del documento')).toHaveTextContent('Texto del acta');
    const save = screen.getByRole('button', { name: 'Guardar borrador' });
    expect(save).toBeDisabled(); // sin cambios
    fireEvent.click(screen.getByRole('button', { name: 'Centrar' }));
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/documents/dc1'))).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST' && c.url.endsWith('/documents/dc1'))!).content).toContain('text-align: center');
    // La barra ofrece los estilos y el cambio de estilo de párrafo.
    fireEvent.change(screen.getByLabelText('Estilo del párrafo'), { target: { value: 'h2' } });
    await waitFor(() => expect(screen.getByLabelText('Texto del documento').querySelector('h2')).not.toBeNull());
  });
  it('quien solo lee ve el texto sin barra de formato', async () => {
    const doc: CaseDetail['documents'][number] = { id: 'dc1', title: 'Acta', templateCode: null, status: 'FINAL', currentVersion: 1, createdAt: '2026-12-02T10:00:00Z', versions: [{ version: 1, status: 'FINAL', reason: null, createdAt: '2026-12-02T10:00:00Z', folioFrom: 1, folioTo: 2, hasPdf: true }] };
    mockApi({ '/api/v1/me': ME, '/api/v1/legal/cases/c1': caseDetail({ me: { admin: false, roles: ['LECTOR'], lead: false, write: false, manage: false }, documents: [doc] }), '/api/v1/legal/cases/c1/documents/dc1': { id: 'dc1', title: 'Acta', status: 'FINAL', currentVersion: 1, version: 1, content: '<h2>Acta</h2><p>Cuerpo</p>', versionStatus: 'FINAL', missing: [], versions: [] } });
    renderApp(<LegalCasePage />, { path: '/juridica/expedientes/:id', route: '/juridica/expedientes/c1' });
    fireEvent.click(await screen.findByRole('tab', { name: /Documentos/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir' }));
    expect(await screen.findByLabelText('Texto del documento')).toHaveTextContent('ActaCuerpo');
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
  });
});
describe('Administrar Jurídica', () => {
  const overview = {
    modules: [{ code: 'juridica_sumarios', name: 'Sumarios e investigaciones sumarias', enabled: true, openCases: 3 }, { code: 'juridica_recursos', name: 'Descargos y recursos administrativos', enabled: false, openCases: 0 }, { code: 'juridica_judicial', name: 'Documentos para procesos judiciales', enabled: true, openCases: 1 }],
    team: [{ id: 'm1', run: '1-9', fullName: 'Abogada Equipo', position: 'Abogada', email: null, admin: false, modules: ['juridica_sumarios'] }],
    vars: [{ key: 'expediente', help: 'Código del expediente' }],
  };
  it('habilita submódulos por persona y los enciende o apaga', async () => {
    const calls = mockApi({
      '/api/v1/me': { ...ME, roles: ['JURIDICA_ADMIN'] }, '/api/v1/legal-admin': overview,
      'POST /api/v1/legal-admin/team/m1': () => ({ body: overview }), 'POST /api/v1/legal-admin/modules/juridica_recursos': () => ({ body: overview }),
    });
    renderApp(<LegalAdminPage />);
    const team = await screen.findByRole('table', { name: 'Equipo de Jurídica' });
    const boxes = within(team).getAllByRole('checkbox');
    expect(boxes.map((b) => (b as HTMLInputElement).checked)).toEqual([true, false, false]);
    const save = within(team).getByRole('button', { name: 'Guardar submódulos' });
    expect(save).toBeDisabled();
    fireEvent.click(boxes[1]);
    fireEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/team/m1'))).toBe(true));
    expect(body(calls.find((c) => c.url.endsWith('/team/m1'))!)).toEqual({ modules: ['juridica_sumarios', 'juridica_recursos'] });
    const mods = screen.getByRole('table', { name: 'Submódulos' });
    fireEvent.click(within(mods).getByRole('button', { name: 'Encender' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/modules/juridica_recursos'))).toBe(true));
    expect(body(calls.find((c) => c.url.endsWith('/modules/juridica_recursos'))!)).toEqual({ enabled: true });
    // Quien no es administrador de la plataforma no ofrece designar administradores.
    expect(screen.queryByLabelText(/También administra Jurídica/)).not.toBeInTheDocument();
  });
});
