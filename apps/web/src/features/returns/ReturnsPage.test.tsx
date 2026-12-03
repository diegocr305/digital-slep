import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { ME_TI, mockApi, renderApp } from '../../test-utils';
import { ReturnsPage } from './ReturnsPage';

afterEach(() => vi.restoreAllMocks());

it('devolución: busca al funcionario, carga sus equipos y crea el borrador con faltantes', async () => {
  const calls = mockApi({
    '/api/v1/me': ME_TI,
    '/api/v1/users': [{ id: 'u-f', run: '10000003-2', fullName: 'Funcionaria Uno', position: 'Analista' }],
    '/api/v1/assets': (init?: RequestInit) => ({ body: { data: [] }, ...init }),
    'POST /api/v1/movements': () => ({ status: 201, body: { id: 'm-dev' } }),
  });
  // Equipos bajo custodia (consulta con custodianId) y lista de revisión técnica (status=EN_REVISION).
  const fetchSpy = vi.mocked(globalThis.fetch);
  const base = fetchSpy.getMockImplementation()!;
  fetchSpy.mockImplementation(async (input, init) => {
    if (String(input).includes('custodianId=u-f')) {
      return new Response(JSON.stringify({ data: [
        { id: 'a1', category: 'NOTEBOOK', brand: 'Lenovo', model: 'E14', serial: 'SN-1', inventoryNumber: 'INV-1' },
        { id: 'a2', category: 'CARGADOR', brand: 'Lenovo', model: '65W', serial: 'SN-2' },
      ] }), { status: 200 });
    }
    return base(input, init);
  });

  renderApp(<ReturnsPage />);
  fireEvent.change(await screen.findByLabelText('Buscar funcionario por nombre o RUN'), { target: { value: 'Funci' } });
  fireEvent.click(await screen.findByRole('button', { name: /Funcionaria Uno/ }));

  const charger = (await screen.findByText(/CARGADOR Lenovo 65W/)).closest('fieldset')!;
  fireEvent.click(within(charger).getByLabelText(/No fue devuelto/));
  fireEvent.click(screen.getByRole('button', { name: 'Crear borrador de acta de devolución' }));

  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v1/movements')).toBe(true));
  const body = JSON.parse(String(calls.find((c) => c.method === 'POST' && c.url === '/api/v1/movements')!.init!.body));
  expect(body.type).toBe('DEVOLUCION');
  expect(body.recipientRun).toBe('10000003-2');
  expect(body.items).toEqual([
    expect.objectContaining({ assetId: 'a1', condition: 'U', missing: false, serialOrInventory: 'SN-1 / INV-1' }),
    expect.objectContaining({ assetId: 'a2', missing: true }),
  ]);
});
