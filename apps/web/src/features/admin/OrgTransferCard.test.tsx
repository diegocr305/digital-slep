import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { OrgTransferCard } from './OrgTransferCard';
const result = (over: object = {}) => ({
  dryRun: true, applied: false,
  summary: { unidades: { crear: 3, actualizar: 0, sin_cambios: 0 }, integrantes: { crear: 0, actualizar: 0, sin_cambios: 0, omitidos: 3 }, roles: { crear: 0, sin_cambios: 0, omitidos: 1 }, errores: 0, advertencias: 1 },
  findings: [{ severity: 'warning', code: 'PERSONAS_SIN_USUARIO', message: '3 persona(s) del libro todavía no existen en este ambiente.' }], ...over,
});
const book = () => new File(['x'], 'organigrama.xlsx');
afterEach(() => vi.restoreAllMocks());
describe('Pasar el organigrama entre ambientes', () => {
  it('exporta el organigrama y los usuarios', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const calls = mockApi({ '/api/v1/admin/org-transfer/export': { ok: true }, '/api/v1/admin/users/export': { ok: true } });
    renderApp(<OrgTransferCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Exportar el organigrama (Excel)' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/admin/org-transfer/export'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Exportar los usuarios (CSV)' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/admin/users/export'))).toBe(true));
  });
  it('muestra la vista previa con sus advertencias y recién entonces permite importar', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const calls = mockApi({ 'POST /api/v1/admin/org-transfer/import': () => ({ body: result() }) });
    renderApp(<OrgTransferCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Revisar el libro' }));
    expect(await screen.findByText('Selecciona el libro de Excel del organigrama.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Libro del organigrama (Excel)'), { target: { files: [book()] } });
    expect(screen.queryByRole('button', { name: 'Importar el libro' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Revisar el libro' }));
    expect(await screen.findByText(/Vista previa \(aún no se guarda nada\)/)).toBeInTheDocument();
    expect(screen.getByText(/Unidades: 3 nuevas/)).toBeInTheDocument();
    expect(screen.getByText(/todavía no existen en este ambiente/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')!.url).toContain('dryRun=true');
    fireEvent.click(screen.getByRole('button', { name: 'Importar el libro' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    expect(calls.filter((c) => c.method === 'POST')[1].url).toContain('dryRun=false');
  });
  it('con errores en el libro no ofrece importar y los lista', async () => {
    mockApi({ 'POST /api/v1/admin/org-transfer/import': () => ({ status: 422, body: { code: 'ORG_IMPORT_HAS_ERRORS', message: 'Corrija los errores antes de importar', ...result({ summary: { ...result().summary, errores: 1 }, findings: [{ severity: 'error', code: 'PADRE_INEXISTENTE', message: 'Unidades, fila 3: la unidad padre «x» no está en la hoja' }] }) } }) });
    renderApp(<OrgTransferCard />);
    fireEvent.change(screen.getByLabelText('Libro del organigrama (Excel)'), { target: { files: [book()] } });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar el libro' }));
    expect(await screen.findByText(/la unidad padre «x» no está en la hoja/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Importar el libro' })).not.toBeInTheDocument();
  });
});