import { screen } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { render } from '@testing-library/react';
import { AppHeader } from '../../components/ui';
import { navFor } from '../../app/nav';
import { mockApi, renderApp } from '../../test-utils';
import { PendingPage } from './PendingPage';

const ME = { id: 'u', run: '1-9', fullName: 'Ana Pérez', roles: ['FUNCIONARIO'], authMethod: 'claveunica' };
afterEach(() => vi.restoreAllMocks());

describe('Pendientes', () => {
  it('lista cada pendiente con su enlace, incluidas las actas por firmar', async () => {
    mockApi({
      '/api/v1/me': ME,
      '/api/v1/me/pending': { total: 4, items: [
        { code: 'actas_firma', label: 'Actas de equipos esperan tu firma', count: 1, to: '/inicio', entries: [{ label: 'Acta de Ana Pérez', to: '/equipamiento/movimientos/m1' }] },
        { code: 'asistencia_justificar', label: 'Días de asistencia por justificar', count: 3, to: '/asistencia' },
      ] },
    });
    renderApp(<PendingPage />);
    expect(await screen.findByRole('link', { name: 'Acta de Ana Pérez' })).toHaveAttribute('href', '/equipamiento/movimientos/m1');
    expect(screen.getByText('Días de asistencia por justificar')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Revisar/ })).toHaveAttribute('href', '/asistencia');
  });
  it('sin pendientes lo dice', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/me/pending': { total: 0, items: [] } });
    renderApp(<PendingPage />);
    expect(await screen.findByText('No tienes pendientes')).toBeInTheDocument();
  });
  it('la campana muestra el total y lleva a Pendientes', () => {
    render(<MemoryRouter><AppHeader userName="Ana" notifications={4} /></MemoryRouter>);
    const bell = screen.getByRole('link', { name: 'Tienes 4 pendientes' });
    expect(bell).toHaveAttribute('href', '/pendientes');
    expect(bell).toHaveTextContent('4');
  });
  it('un funcionario no ve los módulos de equipos ni de actas en el menú', () => {
    const labels = navFor({ ...ME, authMethod: 'claveunica' as const }).map((n) => n.label);
    expect(labels).not.toEqual(expect.arrayContaining(['Movimientos y actas']));
    expect(labels).not.toContain('Activos');
    expect(navFor({ ...ME, roles: ['OPERADOR_TI'], authMethod: 'claveunica' as const }).map((n) => n.label)).toEqual(expect.arrayContaining(['Movimientos y actas', 'Activos']));
  });
});