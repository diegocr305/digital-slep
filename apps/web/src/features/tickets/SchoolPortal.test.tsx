import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { SchoolStaffTab } from './admin/SchoolStaffTab';
import { NewTicketPage } from './NewTicketPage';
import { SchoolHome, SchoolPortalPage, SchoolMe } from './SchoolPortalPage';

const ME = { id: 'u', run: '12345678-5', fullName: 'Daniela Directora', roles: ['ESTABLECIMIENTO'], authMethod: 'claveunica' };
const school = (confirmed: boolean): SchoolMe => ({
  person: { fullName: 'Daniela Directora', run: '12345678-5', email: 'daniela@colegio.cl', roleLabel: confirmed ? 'Director/a' : 'Otro', phone: confirmed ? '+56 9 1111 2222' : null, confirmed },
  school: { rbd: '1511', name: 'Escuela Reino de Suecia', address: null, colleagues: 3 },
  techProfile: { conectividad: 'Fibra óptica', velocidadMbps: 300 }, techUpdatedAt: null,
  roleLabels: ['Director/a', 'Docente', 'Otro'],
});
const body = (c: { init?: RequestInit }) => JSON.parse(String(c.init!.body));
const MODULES = [{ code: 'mesa_ayuda', name: 'Mesa de ayuda', description: '', section: 'Trabajo diario', icon: 'support', to: '/mesa-ayuda', quick: true, selfManaged: false }];
afterEach(() => vi.restoreAllMocks());

describe('Portada del personal de establecimientos', () => {
  it('pide confirmar los datos de contacto antes de la primera solicitud', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/me/modules': MODULES, '/api/v1/school-portal': school(false), '/api/v1/tickets/summary': { waitingOnMe: 0 } });
    renderApp(<SchoolHome />);
    expect(await screen.findByText('Escuela Reino de Suecia')).toBeInTheDocument();
    expect(await screen.findByText('Confirme sus datos de contacto')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Mi establecimiento/ })).toHaveAttribute('href', '/establecimiento');
    expect(screen.getByRole('link', { name: 'Pedir ayuda a TI' })).toHaveAttribute('href', '/mesa-ayuda/nueva');
  });
  it('avisa si la cuenta no está asociada a un establecimiento', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/me/modules': MODULES, '/api/v1/school-portal': () => ({ status: 403, body: { message: 'sin vínculo' } }), '/api/v1/tickets/summary': { waitingOnMe: 0 } });
    renderApp(<SchoolHome />);
    expect(await screen.findByText(/aún no está asociada a un establecimiento/)).toBeInTheDocument();
  });
});

describe('Mi establecimiento', () => {
  it('guarda el cargo y el teléfono', async () => {
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/school-portal': school(false), 'POST /api/v1/school-portal/contact': () => ({ body: { ok: true } }) });
    renderApp(<SchoolPortalPage />);
    expect(await screen.findByText('Falta un paso')).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Guardar mis datos' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Su cargo en el establecimiento'), { target: { value: 'Director/a' } });
    fireEvent.change(screen.getByLabelText('Teléfono de contacto'), { target: { value: '+56 9 1111 2222' } });
    fireEvent.click(save);
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/school-portal/contact'))).toBeTruthy());
    expect(body(calls.find((c) => c.url.endsWith('/school-portal/contact'))!)).toEqual({ roleLabel: 'Director/a', phone: '+56 9 1111 2222' });
    expect(await screen.findByText(/Ya puede enviar solicitudes/)).toBeInTheDocument();
  });
  it('guarda la ficha informática sin enviar los campos vacíos', async () => {
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/school-portal': school(true), 'POST /api/v1/school-portal/profile': () => ({ body: { ok: true } }) });
    renderApp(<SchoolPortalPage />);
    const speed = await screen.findByLabelText('Velocidad (Mbps)');
    await waitFor(() => expect(speed).toHaveValue(300));
    fireEvent.change(screen.getByLabelText('Notebooks'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar la ficha' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/school-portal/profile'))).toBeTruthy());
    expect(body(calls.find((c) => c.url.endsWith('/school-portal/profile'))!)).toEqual({ conectividad: 'Fibra óptica', velocidadMbps: '300', notebooks: '12' });
  });
});

describe('Nueva solicitud del establecimiento', () => {
  const catalog = [{ id: 'q1', code: 'TI', name: 'Soporte tecnológico (TI)', description: null, categories: [{ id: 'c1', name: 'Sin internet o red lenta', priority: 'ALTA', description: null, fields: [], autoReply: false, autoClose: false, slaHours: 16, firstResponseMin: 120, resolutionMin: 480 }] }];
  it('bloquea el envío mientras no confirme sus datos y lo deja claro', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/tickets/catalog': catalog, '/api/v1/tickets/schools': [], '/api/v1/school-portal': school(false) });
    renderApp(<NewTicketPage />);
    expect(await screen.findByText('Falta confirmar sus datos de contacto')).toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText('¿Qué necesitas?'), { target: { value: 'c1' } });
    expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toBeDisabled();
  });
  it('con los datos confirmados muestra el establecimiento y permite enviar', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/tickets/catalog': catalog, '/api/v1/tickets/schools': [], '/api/v1/school-portal': school(true) });
    renderApp(<NewTicketPage />);
    expect(await screen.findByText('Escuela Reino de Suecia')).toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText('¿Qué necesitas?'), { target: { value: 'c1' } });
    expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toBeEnabled();
  });
});

describe('Administración: personal de establecimientos', () => {
  const staff = [{ id: 's1', run: '12345678-5', fullName: 'Daniela Directora', email: 'daniela@colegio.cl', active: true, rbd: '1511', school: 'Escuela Reino de Suecia', roleLabel: 'Director/a', phone: '+56 9 1111 2222', confirmed: false }];
  it('revisa la planilla antes de cargarla y muestra las filas con error', async () => {
    const calls = mockApi({
      '/api/v1/ticket-admin/school-staff': staff,
      'POST /api/v1/ticket-admin/school-staff/import': (init?: RequestInit) => (JSON.parse(String(init!.body)).apply
        ? { body: { applied: true, counts: { creada: 1, actualizada: 0, sin_cambios: 0, error: 1 }, rows: [] } }
        : { body: { applied: false, counts: { creada: 1, actualizada: 0, sin_cambios: 0, error: 1 }, rows: [{ line: 2, run: '12345678-5', status: 'creada' }, { line: 3, run: '1-9', status: 'error', message: 'RUN inválido' }] } }),
    });
    renderApp(<SchoolStaffTab />);
    expect(await screen.findByText('Daniela Directora')).toBeInTheDocument();
    expect(screen.getByText('Falta confirmar datos')).toBeInTheDocument();
    const load = screen.getByRole('button', { name: 'Cargar las filas válidas' });
    expect(load).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Planilla pegada/), { target: { value: 'run;nombre;rbd\n12345678-5;Daniela Directora;1511\n1-9;Mal;1511' } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await screen.findByText(/Revisión \(aún no se guardó nada\): 1 nuevas/)).toBeInTheDocument();
    const err = screen.getByRole('table', { name: 'Filas con error' });
    expect(within(err).getByText('RUN inválido')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cargar las filas válidas' }));
    expect(await screen.findByText(/Carga realizada/)).toBeInTheDocument();
    expect(calls.filter((c) => c.url.endsWith('/school-staff/import')).map((c) => body(c).apply)).toEqual([false, true]);
  });
  it('ofrece la planilla de ejemplo con el formato del directorio', async () => {
    mockApi({ '/api/v1/ticket-admin/school-staff': [] });
    renderApp(<SchoolStaffTab />);
    expect(await screen.findByRole('button', { name: 'Descargar planilla de ejemplo' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Planilla pegada/)).toHaveAttribute('placeholder', expect.stringContaining('Email Institucional'));
  });
  it('quita el acceso a una persona', async () => {
    const calls = mockApi({ '/api/v1/ticket-admin/school-staff': staff, 'POST /api/v1/ticket-admin/school-staff/s1/active': () => ({ body: { id: 's1', active: false } }) });
    renderApp(<SchoolStaffTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar acceso' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/s1/active'))).toBe(true));
    expect(body(calls.find((c) => c.url.endsWith('/s1/active'))!)).toEqual({ active: false });
  });
  it('revisa a los directores y solo habilita tras la revisión', async () => {
    const calls = mockApi({
      '/api/v1/ticket-admin/school-staff': [],
      'POST /api/v1/ticket-admin/school-staff/directors': (init?: RequestInit) => ({ body: { applied: JSON.parse(String(init!.body)).apply, total: 3, counts: { creada: 2, actualizada: 0, sin_cambios: 0, error: 1 }, problems: [{ rbd: '1512', school: 'Escuela Otra', message: 'Ya es funcionario/a' }] } }),
    });
    renderApp(<SchoolStaffTab />);
    const enable = await screen.findByRole('button', { name: 'Habilitar a los directores' });
    expect(enable).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Revisar directores' }));
    expect(await screen.findByText(/de 3 directores, 2 se habilitan/)).toBeInTheDocument();
    expect(screen.getByText(/Escuela Otra \(RBD 1512\): Ya es funcionario/)).toBeInTheDocument();
    fireEvent.click(enable);
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith('/school-staff/directors')).length).toBe(2));
    expect(calls.filter((c) => c.url.endsWith('/school-staff/directors')).map((c) => body(c).apply)).toEqual([false, true]);
  });
});
