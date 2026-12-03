import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { UsersPage } from './UsersPage';

const ADMIN = { id: 'a', run: '10000001-6', fullName: 'Admin', roles: ['ADMIN_PLATAFORMA'] };
afterEach(() => vi.restoreAllMocks());

describe('Administración de usuarios', () => {
  it('lista usuarios con roles legibles', async () => {
    mockApi({
      '/api/v1/me': ADMIN,
      '/api/v1/admin/users': { total: 1, page: 1, pageSize: 25, data: [{ id: 'u1', run: '12345678-5', fullName: 'María Pérez', unitName: 'Área Jurídica', roles: ['JEFATURA'], active: true, source: 'import' }] },
    });
    renderApp(<UsersPage />);
    expect(await screen.findByRole('cell', { name: 'María Pérez' })).toBeInTheDocument();
    expect(screen.getByText('Jefatura')).toBeInTheDocument();
  });

  it('CSV: la vista previa muestra el resumen y solo entonces habilita "Importar"', async () => {
    const calls = mockApi({
      '/api/v1/me': ADMIN,
      '/api/v1/admin/users': { total: 0, page: 1, pageSize: 25, data: [] },
      'POST /api/v1/admin/users/import': () => ({
        body: { dryRun: true, applied: false, summary: { total: 2, crear: 1, actualizar: 0, sin_cambios: 0, errores: 1 },
          rows: [{ line: 2, run: '1-9', fullName: 'Ok', action: 'crear', errors: [] }, { line: 3, run: '1-1', fullName: 'Malo', action: 'error', errors: ['RUN inválido'] }] },
      }),
    });
    renderApp(<UsersPage />);
    const input = await screen.findByLabelText('Archivo CSV');
    fireEvent.change(input, { target: { files: [new File(['run;nombre;roles'], 'u.csv', { type: 'text/csv' })] } });
    expect(screen.queryByRole('button', { name: 'Importar' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText(/1 nuevas, 0 a actualizar, 0 sin cambios, 1 con errores/)).toBeInTheDocument();
    expect(screen.getByText('RUN inválido')).toBeInTheDocument();
    // con errores no se ofrece importar
    expect(screen.queryByRole('button', { name: 'Importar' })).not.toBeInTheDocument();
    await waitFor(() => expect(calls.find((c) => c.url.includes('/admin/users/import'))?.url).toContain('dryRun=true'));
  });
});
