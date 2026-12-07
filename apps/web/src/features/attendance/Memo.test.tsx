import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { MemoPage } from './MemoPage';

const ME = { id: 'u', run: '1-9', fullName: 'Jefe de Área', roles: ['JEFATURA'], authMethod: 'claveunica' };
const OPTIONS = { units: [{ id: 'un1', name: 'Subdirección de Planificación y Control de Gestión' }], periods: [{ id: 'p1', from: '2026-10-01', to: '2026-10-31', status: 'ABIERTO' }] };
const MEMO = {
  text: 'MEMORÁNDUM N°: ____________\nLIBRO DE ASISTENCIA MES DE OCTUBRE 2026\nValparaíso, ____ de ____________ de ______', people: [{ id: 'a', name: 'Ana Pérez' }],
  unresolved: 2, total: 5, missing: ['responsable de Gestión de Personas'],
};
afterEach(() => vi.restoreAllMocks());

describe('Memorándum del libro de asistencia', () => {
  it('con una sola unidad la elige sola y muestra el texto, avisos y anexos', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/attendance/memo/options': OPTIONS, '/api/v1/attendance/memo/p1/un1': MEMO });
    renderApp(<MemoPage />);
    expect(await screen.findByText(/LIBRO DE ASISTENCIA MES DE OCTUBRE 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Quedan 2 de 5 día\(s\) sin justificar o sin autorizar/)).toBeInTheDocument();
    expect(screen.getByText(/Falta definir en el organigrama: responsable de Gestión de Personas/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Asistencia Ana Pérez (PDF)' })).toBeInTheDocument();
  });
  it('envía el texto de programas al servidor', async () => {
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/attendance/memo/options': OPTIONS, '/api/v1/attendance/memo/p1/un1': MEMO });
    renderApp(<MemoPage />);
    await screen.findByText(/LIBRO DE ASISTENCIA/);
    fireEvent.change(screen.getByLabelText(/Funcionarios \(programas\)/), { target: { value: 'P 02' } });
    await waitFor(() => expect(calls.some((c) => c.url.includes('programas=P%2002'))).toBe(true));
  });
  it('quien no es responsable de una unidad no puede prepararlo', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/attendance/memo/options': { units: [], periods: [] } });
    renderApp(<MemoPage />);
    expect(await screen.findByText('No eres responsable de ninguna unidad')).toBeInTheDocument();
  });
});
