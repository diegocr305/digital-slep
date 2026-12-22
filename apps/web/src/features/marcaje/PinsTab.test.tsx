import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PinsTab } from './PinsTab';
import { mockApi } from '../../test-utils';

const RESULT = (applied: boolean) => ({
  dryRun: !applied, applied,
  rows: [
    { line: 2, run: '***.000-1', name: 'Funcionaria Uno', action: 'crear', note: '' },
    { line: 3, run: '***.000-2', name: 'Funcionario Dos', action: 'error', note: 'El PIN no puede ser una secuencia' },
  ],
  totals: { crear: 1, reemplazar: 0, sin_cambios: 0, omitida: 0, error: 1 },
});
const view = (demo = true) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PinsTab demo={demo} /></QueryClientProvider>);
const pick = () => fireEvent.change(screen.getByLabelText('Archivo CSV'), { target: { files: [new File(['run;nombre;pin\n'], 'pins.csv', { type: 'text/csv' })] } });

describe('carga de PIN', () => {
  it('revisa primero y solo aplica después de confirmar', async () => {
    const calls = mockApi({
      'POST /api/v1/marcaje/admin/pins/import': RESULT(false),
    });
    view();
    expect(screen.getByRole('button', { name: 'Revisar' })).toBeDisabled();
    pick();
    fireEvent.click(screen.getByLabelText(/6 primeros dígitos del RUN/));
    fireEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await screen.findByText('Revisión: todavía no se guardó nada')).toBeInTheDocument();
    expect(screen.getByText('El PIN no puede ser una secuencia')).toBeInTheDocument();
    const first = calls.find((c) => c.method === 'POST')!;
    expect(first.url).toContain('dryRun=true');
    expect(first.url).toContain('useRunPin=true');
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeEnabled();
  });
  it('en producción no ofrece el PIN armado con el RUN', () => {
    mockApi({});
    view(false);
    expect(screen.getByLabelText(/6 primeros dígitos del RUN/)).toBeDisabled();
  });
  it('no deja aplicar si no hay nada que cargar', async () => {
    mockApi({ 'POST /api/v1/marcaje/admin/pins/import': { dryRun: true, applied: false, rows: [], totals: { crear: 0, reemplazar: 0, sin_cambios: 3, omitida: 0, error: 0 } } });
    view();
    pick();
    fireEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    await screen.findByText('Revisión: todavía no se guardó nada');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Aplicar' })).toBeDisabled());
  });
});
