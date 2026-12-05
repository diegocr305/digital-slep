import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { ModulesPage } from './ModulesPage';

const TI = { id: 't', run: '1-9', fullName: 'Admin TI', roles: ['ADMIN_TI'], authMethod: 'claveunica' };
const mod = (over: object) => ({
  code: 'activos', name: 'Activos', description: 'Inventario de equipos', section: 'Equipamiento TI', managed: true, restricted: false, selfManaged: false,
  defaultRoles: ['OPERADOR_TI'], enabled: true, sortOrder: null, editable: true, grants: [], ...over,
});
const MODS = [
  mod({}),
  mod({ code: 'permisos', name: 'Permisos y feriados', section: 'Trabajo diario', defaultRoles: null, managed: false }),
  mod({ code: 'devoluciones', name: 'Devoluciones', managed: false }),
  mod({ code: 'usuarios', name: 'Usuarios', section: 'Administración', restricted: true, editable: false, managed: false }),
];
const OPTIONS = { roles: ['JEFATURA', 'FUNCIONARIO'], units: [{ id: 'un1', name: 'Subdirección de Administración', kind: 'SUBDIRECCION' }] };
afterEach(() => vi.restoreAllMocks());

describe('Módulos y accesos', () => {
  it('lista los módulos por sección con su audiencia por defecto', async () => {
    mockApi({ '/api/v1/me': TI, '/api/v1/admin/modules': MODS, '/api/v1/admin/modules/options': OPTIONS });
    renderApp(<ModulesPage />);
    expect(await screen.findByRole('heading', { name: 'Equipamiento TI' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Trabajo diario' })).toBeInTheDocument();
    expect(screen.getByText(/Entra por defecto: todas las personas/)).toBeInTheDocument();
    expect(screen.getAllByText(/todavía usa permisos fijos/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Solo la administración de la plataforma cambia este módulo/)).toBeInTheDocument();
  });

  it('apaga un módulo', async () => {
    const calls = mockApi({ '/api/v1/me': TI, '/api/v1/admin/modules': MODS, '/api/v1/admin/modules/options': OPTIONS, 'PATCH /api/v1/admin/modules/activos': () => ({ body: { code: 'activos' } }) });
    renderApp(<ModulesPage />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Módulo Activos activo' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'PATCH')!.init!.body))).toEqual({ enabled: false });
  });

  it('amplía la audiencia a una unidad con subunidades', async () => {
    const calls = mockApi({ '/api/v1/me': TI, '/api/v1/admin/modules': MODS, '/api/v1/admin/modules/options': OPTIONS, 'POST /api/v1/admin/modules/activos/grants': () => ({ body: { id: 'g1' } }) });
    renderApp(<ModulesPage />);
    const form = await screen.findByRole('form', { name: 'Ampliar audiencia de Activos' });
    const kind = form.querySelector('select') as HTMLSelectElement;
    fireEvent.change(kind, { target: { value: 'UNIT' } });
    fireEvent.change(await screen.findByLabelText('Unidad o área'), { target: { value: 'un1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.init!.body))).toEqual({ kind: 'UNIT', ref: 'un1', includeChildren: true });
  });

  it('muestra y quita ampliaciones existentes', async () => {
    const withGrant = [mod({ grants: [{ id: 'g9', kind: 'ROLE', ref: 'JEFATURA', includeChildren: true, label: 'JEFATURA' }] })];
    const calls = mockApi({ '/api/v1/me': TI, '/api/v1/admin/modules': withGrant, '/api/v1/admin/modules/options': OPTIONS, 'DELETE /api/v1/admin/modules/grants/g9': () => ({ body: { id: 'g9' } }) });
    renderApp(<ModulesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar JEFATURA de Activos' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
  });

  it('sin permiso muestra un aviso', async () => {
    mockApi({ '/api/v1/me': TI, '/api/v1/admin/modules': () => ({ status: 403, body: {} }), '/api/v1/admin/modules/options': () => ({ status: 403, body: {} }) });
    renderApp(<ModulesPage />);
    expect(await screen.findByText(/Solo la administración de la plataforma y TI/)).toBeInTheDocument();
  });
});
