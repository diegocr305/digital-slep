import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { OrgEtlPage } from './OrgEtlPage';

const GDP = { id: 'g', run: '1-9', fullName: 'Gestora', roles: ['GESTION_PERSONAS'], authMethod: 'claveunica' };
const summary = (errors: number) => ({ people: 2, active: 2, inactive: 0, units: 1, roots: 1, errors, warnings: 1, crear: 2, actualizar: 0, sin_cambios: 0, desactivar: 0, omitido: 0 });
const result = (errors: number, applied = false) => ({
  dryRun: !applied, applied, summary: summary(errors), units: [{ code: 'direccion', name: 'Dirección Ejecutiva', kind: 'DIRECCION' }],
  findings: [
    ...(errors ? [{ severity: 'error', code: 'RUN_INVALIDO', message: 'Línea 3: RUN inválido o ausente' }] : []),
    { severity: 'warning', code: 'JEFATURA_DISTINTA_ENTRE_ARCHIVOS', message: '34 persona(s) tienen una jefatura distinta en area_usuarios; se usa la de funcionarios' },
  ],
  rows: [{ run: '***678-5', fullName: 'María Pérez', action: 'crear', changes: [] }, { run: '***001-6', fullName: 'Jorge Soto', action: 'crear', changes: [] }],
});
afterEach(() => vi.restoreAllMocks());
const pick = (label: RegExp, name: string) => fireEvent.change(screen.getByLabelText(label), { target: { files: [new File(['rut'], name, { type: 'text/csv' })] } });

describe('Cargar organigrama', () => {
  it('exige el archivo de funcionarios antes de la vista previa', async () => {
    mockApi({ '/api/v1/me': GDP });
    renderApp(<OrgEtlPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText(/Selecciona el archivo de funcionarios/)).toBeInTheDocument();
  });

  it('vista previa: muestra resumen, hallazgos por gravedad y recién entonces ofrece Importar', async () => {
    const calls = mockApi({ '/api/v1/me': GDP, 'POST /api/v1/admin/org-etl': () => ({ body: result(0) }) });
    renderApp(<OrgEtlPage />);
    pick(/Funcionarios \(obligatorio\)/, 'f.csv');
    pick(/Rutas de aprobación/, 'r.csv');
    expect(screen.queryByRole('button', { name: 'Importar' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText(/2 personas \(2 activas, 0 inactivas\) en 1 unidades/)).toBeInTheDocument();
    expect(screen.getByText(/Advertencias \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/34 persona\(s\) tienen una jefatura distinta/)).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'María Pérez' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Importar' })).toBeInTheDocument();
    await waitFor(() => expect(calls.find((c) => c.url.includes('/admin/org-etl'))?.url).toContain('dryRun=true'));
    const body = calls.find((c) => c.url.includes('/admin/org-etl'))!.init!.body as FormData;
    expect([...body.keys()].sort()).toEqual(['funcionarios', 'rutas']);
  });

  it('con errores no se ofrece importar', async () => {
    mockApi({ '/api/v1/me': GDP, 'POST /api/v1/admin/org-etl': () => ({ body: result(1) }) });
    renderApp(<OrgEtlPage />);
    pick(/Funcionarios \(obligatorio\)/, 'f.csv');
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText(/Errores \(impiden importar\) \(1\)/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Importar' })).not.toBeInTheDocument();
  });

  it('importar pide confirmación y envía dryRun=false', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    let applied = false;
    const calls = mockApi({ '/api/v1/me': GDP, 'POST /api/v1/admin/org-etl': () => ({ body: result(0, applied) }) });
    renderApp(<OrgEtlPage />);
    pick(/Funcionarios \(obligatorio\)/, 'f.csv');
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Importar' }));
    applied = true;
    await waitFor(() => expect(calls.filter((c) => c.url.includes('dryRun=false'))).toHaveLength(1));
    expect(await screen.findByText(/Importación aplicada/)).toBeInTheDocument();
  });
});
