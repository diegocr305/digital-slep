import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { AttendanceGdpPage } from './AttendanceGdpPage';
import { AttendancePage } from './AttendancePage';

const ME = { id: 'u', run: '1-9', fullName: 'Ana Pérez', roles: ['FUNCIONARIO'], authMethod: 'claveunica' };
const period = { id: 'p1', from: '2026-10-01', to: '2026-10-31', status: 'ABIERTO' };
const item = (id: string, date: string, status = 'PENDIENTE', over: object = {}) => ({
  id, date, type: 'SIN_MARCA_SALIDA', typeLabel: 'Falta marca de salida', entry: '08:10', exit: null, owedMinutes: 540, status, statusLabel: status === 'PENDIENTE' ? 'Pendiente de justificar' : status === 'JUSTIFICADA' ? 'Esperando a la jefatura' : status,
  reason: null, reasonLabel: null, justification: null, reviewNote: null, ...over,
});
const REASONS = [{ code: 'OLVIDO_MARCA', label: 'Olvido de marcar' }, { code: 'FALLA_RELOJ', label: 'Falla del reloj control o de la tarjeta' }];
afterEach(() => vi.restoreAllMocks());

describe('Justificar horas', () => {
  it('cada día lleva su motivo, su explicación y la hora que falta; no se envía incompleto', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/attendance/summary': { mine: 2, toReview: 0 }, '/api/v1/attendance/team': { isBoss: false, people: [] },
      '/api/v1/attendance/mine': { reasons: REASONS, periods: [{ period, items: [item('i1', '2026-10-05'), item('i2', '2026-10-06', 'PENDIENTE', { type: 'SIN_MARCA_ENTRADA', typeLabel: 'Falta marca de entrada', entry: null, exit: '17:30' })] }] },
      'POST /api/v1/attendance/justify': () => ({ body: { updated: 2 } }),
    });
    renderApp(<AttendancePage />);
    expect(await screen.findByText(/Tienes 2 día\(s\) por justificar/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Seleccionar lun/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Seleccionar mar/ }));
    // Día 1: falta salida -> pide la hora en que se fue. Día 2: falta entrada -> pide la hora en que llegó.
    const exit = screen.getByLabelText(/Hora en que te fuiste \(lun/);
    const entry = screen.getByLabelText(/Hora en que llegaste \(mar/);
    expect(screen.queryByLabelText(/Hora en que llegaste \(lun/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Qué ocurrió \(lun/), { target: { value: 'Olvidé marcar la salida ese día.' } });
    fireEvent.change(screen.getByLabelText(/Motivo \(mar/), { target: { value: 'FALLA_RELOJ' } });
    fireEvent.change(screen.getByLabelText(/Qué ocurrió \(mar/), { target: { value: 'El reloj no leyó mi tarjeta.' } });
    const send = screen.getByRole('button', { name: /Enviar 2 día\(s\) a mi jefatura/ });
    expect(send).toBeDisabled();
    expect(screen.getByText(/Antes de enviar, completa/)).toBeInTheDocument();
    fireEvent.change(exit, { target: { value: '17:40' } });
    fireEvent.change(entry, { target: { value: '08:20' } });
    expect(send).toBeEnabled();
    fireEvent.click(send);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.init!.body))).toEqual({ items: [
      { id: 'i1', reason: 'OLVIDO_MARCA', comment: 'Olvidé marcar la salida ese día.', entry: '', exit: '17:40' },
      { id: 'i2', reason: 'FALLA_RELOJ', comment: 'El reloj no leyó mi tarjeta.', entry: '08:20', exit: '' },
    ] });
    expect(await screen.findByText(/Enviaste 2 día\(s\) a tu jefatura/)).toBeInTheDocument();
  });

  it('el mismo motivo se puede copiar a varios días marcados', async () => {
    mockApi({
      '/api/v1/me': ME, '/api/v1/attendance/summary': { mine: 2, toReview: 0 }, '/api/v1/attendance/team': { isBoss: false, people: [] },
      '/api/v1/attendance/mine': { reasons: REASONS, periods: [{ period, items: [item('i1', '2026-10-05'), item('i2', '2026-10-07')] }] },
    });
    renderApp(<AttendancePage />);
    fireEvent.click(await screen.findByRole('button', { name: /Seleccionar todos los pendientes \(2\)/ }));
    fireEvent.change(screen.getByLabelText('Motivo para todos'), { target: { value: 'FALLA_RELOJ' } });
    fireEvent.change(screen.getByLabelText('Explicación para todos'), { target: { value: 'El reloj estuvo sin conexión.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Copiar a los días marcados' }));
    expect(screen.getByLabelText(/Qué ocurrió \(lun/)).toHaveValue('El reloj estuvo sin conexión.');
    expect(screen.getByLabelText(/Qué ocurrió \(mié/)).toHaveValue('El reloj estuvo sin conexión.');
    expect(screen.getByLabelText(/Motivo \(mié/)).toHaveValue('FALLA_RELOJ');
  });
  it('muestra la observación de la jefatura en un día rechazado', async () => {
    mockApi({
      '/api/v1/me': ME, '/api/v1/attendance/summary': { mine: 1, toReview: 0 }, '/api/v1/attendance/team': { isBoss: false, people: [] },
      '/api/v1/attendance/mine': { reasons: REASONS, periods: [{ period, items: [item('i1', '2026-10-05', 'RECHAZADA', { reviewNote: 'Falta el respaldo' })] }] },
    });
    renderApp(<AttendancePage />);
    expect(await screen.findByText(/Falta el respaldo/)).toBeInTheDocument();
  });

  it('la jefatura aprueba lo justificado por su equipo y debe explicar un rechazo', async () => {
    const calls = mockApi({
      '/api/v1/me': { ...ME, roles: ['JEFATURA'] }, '/api/v1/attendance/summary': { mine: 0, toReview: 1 },
      '/api/v1/attendance/mine': { reasons: REASONS, periods: [] },
      '/api/v1/attendance/team': { isBoss: true, people: [{ id: 'x', name: 'Luis Soto', position: null, toReview: 1, pending: 0, items: [item('i9', '2026-10-07', 'JUSTIFICADA', { reasonLabel: 'Falla del reloj', justification: 'No marcó el reloj', period })] }] },
      'POST /api/v1/attendance/review': () => ({ body: { updated: 1 } }),
    });
    renderApp(<AttendancePage />);
    fireEvent.click(await screen.findByRole('tab', { name: /Mi equipo/ }));
    expect(await screen.findByText('Luis Soto')).toBeInTheDocument();
    expect(screen.getByText(/No marcó el reloj/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Seleccionar todo lo que espera/ }));
    expect(screen.getByRole('button', { name: 'Rechazar' })).toBeDisabled(); // sin observación
    fireEvent.click(screen.getByRole('button', { name: /Aprobar 1 día/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.init!.body))).toMatchObject({ ids: ['i9'], decision: 'APROBADA' });
  });
});

describe('Consolidado de GDP', () => {
  const periods = [{ id: 'p1', from: '2026-10-01', to: '2026-10-31', status: 'ABIERTO', total: 4, pending: 1, awaiting: 1, approved: 2, rejected: 0 }];
  const consolidated = {
    period, totals: { total: 4, pending: 1, awaiting: 1, approved: 2, rejected: 0 },
    units: [{ name: 'Área de Tecnología', total: 4, pending: 1, awaiting: 1, approved: 2, rejected: 0, people: [{
      name: 'Ana Pérez', position: 'Analista', manager: 'Jefe de Área', pending: 0, awaiting: 0, approved: 2, rejected: 0,
      items: [{ id: 'i1', date: '2026-10-05', typeLabel: 'Falta marca de salida', owedMinutes: 540, statusLabel: 'Aprobada', reasonLabel: 'Olvido de marcar', justification: 'Olvidé marcar', reviewer: 'Jefe de Área', reviewNote: null }],
    }] }],
  };
  it('lista los períodos y muestra el consolidado por unidad', async () => {
    mockApi({ '/api/v1/me': { ...ME, roles: ['GESTION_PERSONAS'] }, '/api/v1/attendance/gdp/periods': periods, '/api/v1/attendance/gdp/periods/p1': consolidated });
    renderApp(<AttendanceGdpPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Ver consolidado/ }));
    expect((await screen.findAllByText(/2 aprobados/)).length).toBeGreaterThan(0);
    expect(screen.getByText('Área de Tecnología', { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/Jefatura: Jefe de Área/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Descargar consolidado (CSV)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cerrar período' })).toBeInTheDocument();
  });
  it('la vista previa de la carga avisa de personas sin jefatura', async () => {
    mockApi({
      '/api/v1/me': { ...ME, roles: ['GESTION_PERSONAS'] }, '/api/v1/attendance/gdp/periods': [],
      'POST /api/v1/attendance/gdp/import': () => ({ body: {
        dryRun: true, applied: false, summary: { periodFrom: '2026-10-01', periodTo: '2026-10-31', employees: 74, withIncidences: 62, incidences: 210, loadable: 60, loadableIncidences: 200, noUser: 2, noManager: 5, errors: 0, warnings: 7 },
        findings: [{ severity: 'warning', code: 'SIN_JEFATURA', message: 'Luis Soto no tiene jefatura directa activa' }],
        rows: [{ name: 'Luis Soto', unit: 'Área de Tecnología', incidences: 3, minutes: 120, state: 'sin_jefatura' }],
      } }),
    });
    renderApp(<AttendanceGdpPage />);
    fireEvent.change(await screen.findByLabelText(/Libro de asistencia/), { target: { files: [new File(['x'], 'c.csv')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText(/62 de 74 personas con días por justificar/)).toBeInTheDocument();
    expect(screen.getByText(/2 sin ficha y 5 sin jefatura directa/)).toBeInTheDocument();
    expect(screen.getAllByText(/Sin jefatura directa|no tiene jefatura/).length).toBeGreaterThan(0);
  });
});
