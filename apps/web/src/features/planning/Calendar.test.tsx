import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { CalendarPage, gridDays } from './CalendarPage';
afterEach(() => vi.restoreAllMocks());
const act = { id: 'a1', title: 'Enviar PMG por plataforma', startDate: '2027-01-14', endDate: '2027-01-14', startTime: '08:00', endTime: '14:00', category: 'PMG', kind: 'PLAZO', status: 'PENDIENTE', responsible: 'Py CI', place: null, notes: null, createdBy: 'Diego' };
const cal = { activities: [act], automatic: [{ id: 'p1:2027-01', title: 'CDC: plazo del reporte de Enero 2027', date: '2027-02-15', category: 'CDC', source: 'CDC-2027', to: '/planificacion/cdc?plan=p1' }], holidays: [{ date: '2027-01-01', name: 'Año Nuevo' }] };
const at = (d: string) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${d}T12:00:00`)); };
describe('Calendario de Planificación', () => {
  it('arma el mes desde el lunes y cubre todas las semanas', () => {
    const d = gridDays(2027, 0);
    expect(d[0]).toBe('2026-12-28');
    expect(d[d.length - 1]).toBe('2027-01-31');
    expect(d.length % 7).toBe(0);
  });
  it('muestra actividades, feriados y el detalle del día, y filtra por estado', async () => {
    at('2027-01-14');
    const calls = mockApi({ '/api/v1/planning/calendar': cal });
    renderApp(<CalendarPage />);
    const grid = await screen.findByRole('table', { name: /Calendario de enero de 2027/ });
    expect(await within(grid).findByText('Año Nuevo')).toBeInTheDocument();
    expect(within(grid).getByText('08:00 Enviar PMG por plataforma')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Día seleccionado' })).toHaveTextContent('Enviar PMG por plataforma');
    expect(calls[0].url).toContain('from=2026-12-28&to=2027-01-31');
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'COMPLETADA' } });
    await waitFor(() => expect(within(grid).queryByText('08:00 Enviar PMG por plataforma')).not.toBeInTheDocument());
    vi.useRealTimers();
  });
  it('en febrero aparece el plazo del CDC con enlace y en la agenda se lista por día', async () => {
    at('2027-02-10');
    mockApi({ '/api/v1/planning/calendar': { ...cal, activities: [], holidays: [] } });
    renderApp(<CalendarPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Agenda/ }));
    expect(await screen.findByText(/CDC: plazo del reporte de Enero 2027 · plazo del instrumento/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mes' }));
    fireEvent.click(await screen.findByRole('button', { name: /Lun 15 de febrero/ }));
    expect(await screen.findByRole('link', { name: 'Abrir en la plataforma' })).toHaveAttribute('href', '/planificacion/cdc?plan=p1');
    vi.useRealTimers();
  });
  it('crea una actividad con el formulario', async () => {
    at('2027-01-14');
    const calls = mockApi({ '/api/v1/planning/calendar': cal, 'POST /api/v1/planning/calendar/activities': act });
    renderApp(<CalendarPage />);
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Nueva actividad' }));
    const form = await screen.findByRole('form', { name: 'Actividad' });
    fireEvent.change(within(form).getByLabelText('Nombre de la actividad'), { target: { value: 'Reunión de seguimiento PMG' } });
    fireEvent.change(within(form).getByLabelText('Instrumento o categoría'), { target: { value: 'PMG' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Guardar actividad' }));
    expect(await screen.findByText('Actividad guardada.')).toBeInTheDocument();
    const sent = JSON.parse(String(calls.find((c) => c.method === 'POST')!.init!.body));
    expect(sent).toMatchObject({ title: 'Reunión de seguimiento PMG', startDate: '2027-01-14', endDate: '2027-01-14', category: 'PMG', kind: 'ACTIVIDAD', status: 'PENDIENTE' });
    vi.useRealTimers();
  });
});