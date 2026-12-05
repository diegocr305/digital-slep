import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { InventoryImportPage } from './InventoryImportPage';
import { RecoveryPage } from './RecoveryPage';

const TI = { id: 't', run: '1-9', fullName: 'Operador', roles: ['OPERADOR_TI'], authMethod: 'claveunica' };
const result = (errors: number, applied = false) => ({
  dryRun: !applied, applied,
  summary: { assets: 2, withCustodian: 1, available: 1, recoveries: 1, acquisitions: 0, errors, warnings: 1, crear: 2, actualizar: 0, completar: 0, sin_cambios: 0 },
  findings: [
    ...(errors ? [{ severity: 'error', code: 'X', message: 'Hoja ilegible' }] : []),
    { severity: 'warning', code: 'CUSTODIO_POR_NOMBRE', message: '"María Gómez" se asoció por nombre', ref: 'PF4HR799' },
  ],
  rows: [{ key: 'PF4HR799', category: 'NOTEBOOK', model: 'K14', custodian: 'María Gómez', action: 'crear', changes: [] }],
});
const recovery = {
  total: 1, page: 1, pageSize: 25,
  data: [{ id: 'r1', status: 'ABIERTO', source: 'CARGA', reason: 'No entregado', openedAt: '2026-01-01T00:00:00Z', dueAt: '2026-01-31T00:00:00Z', overdue: true, notes: null,
    asset: { id: 'a1', category: 'NOTEBOOK', brand: 'HP', model: 'Probook', serial: 'HPSERIE01', hostname: null, site: null }, user: { id: 'u1', fullName: 'Luis Salido', email: null, position: 'Analista' } }],
};
afterEach(() => vi.restoreAllMocks());

describe('Cargar inventario', () => {
  it('exige el archivo antes de la vista previa', async () => {
    mockApi({ '/api/v1/me': TI });
    renderApp(<InventoryImportPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText(/Selecciona el archivo Excel/)).toBeInTheDocument();
  });
  it('vista previa muestra resumen y hallazgos, y luego ofrece Importar', async () => {
    const calls = mockApi({ '/api/v1/me': TI, 'POST /api/v1/assets/import': () => ({ body: result(0) }) });
    renderApp(<InventoryImportPage />);
    fireEvent.change(screen.getByLabelText(/Inventario \(Excel\)/), { target: { files: [new File(['x'], 'inv.xlsx')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText(/2 equipos \(1 con responsable, 1 disponibles, 1 por recuperar\)/)).toBeInTheDocument();
    expect(screen.getByText(/se asoció por nombre/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Importar' })).toBeInTheDocument();
    await waitFor(() => expect(calls.find((c) => c.url.includes('/assets/import'))?.url).toContain('dryRun=true'));
  });
  it('con errores no se ofrece importar', async () => {
    mockApi({ '/api/v1/me': TI, 'POST /api/v1/assets/import': () => ({ body: result(1) }) });
    renderApp(<InventoryImportPage />);
    fireEvent.change(screen.getByLabelText(/Inventario \(Excel\)/), { target: { files: [new File(['x'], 'inv.xlsx')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText(/Errores \(impiden importar\) \(1\)/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Importar' })).not.toBeInTheDocument();
  });
});

describe('Equipos por recuperar', () => {
  it('lista los casos con el plazo vencido y permite marcar recuperado', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const calls = mockApi({ '/api/v1/me': TI, '/api/v1/recoveries': recovery, 'POST /api/v1/recoveries/r1/resolve': () => ({ body: { id: 'r1', status: 'RECUPERADO' } }) });
    renderApp(<RecoveryPage />);
    expect(await screen.findByText('Luis Salido')).toBeInTheDocument();
    expect(screen.getByText(/HPSERIE01/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Recuperado' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/recoveries/r1/resolve'))).toBe(true));
  });
  it('la revisión informa los casos nuevos', async () => {
    mockApi({ '/api/v1/me': TI, '/api/v1/recoveries': recovery, 'POST /api/v1/recoveries/sweep': () => ({ body: { usuariosRevisados: 3, casosAbiertos: 2 } }) });
    renderApp(<RecoveryPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar desvinculados' }));
    expect(await screen.findByText(/3 persona\(s\) desvinculadas con equipos, 2 caso\(s\) nuevos/)).toBeInTheDocument();
  });
});
