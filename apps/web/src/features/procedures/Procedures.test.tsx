import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { ProceduresPage } from './ProceduresPage';

const ME = { id: 'u-a', run: '12345678-5', fullName: 'Admin', roles: ['ADMIN_PLATAFORMA'], authMethod: 'claveunica' };
const item = (over: object = {}) => ({ id: 'p1', code: 'PA-1', name: 'Permiso sin goce de remuneraciones', kind: 'FUNCION_COMUN', area: 'Recursos humanos', volume: 73, pattern: 'SOLICITUD_APROBACION', wave: 'V1', system: 'Permisos administrativos', note: null, status: 'PENDIENTE', dimensions: {}, ...over });
const listing = (canEdit: boolean, items: object[]) => ({
  canEdit, total: items.length, waves: [{ wave: 'HECHO', procedures: 8, volume: 41, ready: 0 }, { wave: 'V1', procedures: 12, volume: 550, ready: 2 }, { wave: 'V2', procedures: 15, volume: 2816, ready: 0 }, { wave: 'V3', procedures: 15, volume: 341, ready: 0 }, { wave: 'EXTERNO', procedures: 19, volume: 4763, ready: 0 }],
  areas: [{ value: 'Recursos humanos', count: 1 }], patterns: [{ value: 'SOLICITUD_APROBACION', count: 1 }], items,
});
afterEach(() => vi.restoreAllMocks());

describe('Catálogo de procedimientos', () => {
  it('muestra el avance por versión y los procedimientos', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/procedures': listing(false, [item(), item({ id: 'p2', name: 'Pago a proveedores', wave: 'EXTERNO', pattern: 'EXTERNO', system: 'SIGFE', status: 'PENDIENTE' })]) });
    renderApp(<ProceduresPage />);
    const table = await screen.findByRole('table', { name: 'Procedimientos' });
    expect(within(table).getByText('Permiso sin goce de remuneraciones')).toBeInTheDocument();
    expect(within(table).getByText('Solicitud con aprobación')).toBeInTheDocument();
    expect(screen.getByText(/Versión 1 · 550 trámites al año/)).toBeInTheDocument();
    expect(screen.getByText('2/12')).toBeInTheDocument();
    expect(screen.queryByLabelText('Archivo del catálogo (.json)')).not.toBeInTheDocument();
    expect(within(table).queryByLabelText(/Versión de/)).not.toBeInTheDocument();
  });

  it('la administración cambia la versión y el estado de un procedimiento', async () => {
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/procedures': listing(true, [item()]), 'POST /api/v1/procedures/p1': () => ({ body: { id: 'p1' } }) });
    renderApp(<ProceduresPage />);
    fireEvent.change(await screen.findByLabelText('Versión de Permiso sin goce de remuneraciones'), { target: { value: 'V2' } });
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/procedures/p1') && JSON.parse(String(c.init!.body)).wave === 'V2')).toBe(true));
    fireEvent.change(screen.getByLabelText('Estado de Permiso sin goce de remuneraciones'), { target: { value: 'EN_CURSO' } });
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/procedures/p1') && JSON.parse(String(c.init!.body)).status === 'EN_CURSO')).toBe(true));
    expect(screen.getByLabelText('Archivo del catálogo (.json)')).toBeInTheDocument();
  });

  it('carga el catálogo desde un archivo JSON y avisa el resultado', async () => {
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/procedures': listing(true, [item()]), 'POST /api/v1/procedures/import': () => ({ body: { created: 2, updated: 1 } }) });
    renderApp(<ProceduresPage />);
    const input = await screen.findByLabelText('Archivo del catálogo (.json)');
    const file = new File([JSON.stringify({ items: [{ code: 'PA-9' }] })], 'catalogo.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(JSON.stringify({ items: [{ code: 'PA-9' }] })) });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText(/Catálogo cargado: 2 nuevos y 1 actualizados/)).toBeInTheDocument();
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/import'))!.init!.body))).toEqual({ items: [{ code: 'PA-9' }] });
  });
});
