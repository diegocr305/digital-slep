import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Breadcrumb, DataTable, FormField, StatusChip } from './index';

describe('componentes base', () => {
  it('FormField asocia etiqueta y error accesible', () => {
    render(<FormField label="RUT" error="RUN inválido" />);
    const input = screen.getByLabelText('RUT');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('RUN inválido');
  });

  it('StatusChip muestra texto, no solo color', () => {
    render(<StatusChip status="EN_REVISION" />);
    expect(screen.getByText('En revisión')).toBeInTheDocument();
  });

  it('DataTable usa caption y encabezados con scope', () => {
    render(<DataTable caption="Activos" rows={[{ id: '1', n: 'A' }]} rowKey={(r) => r.id} columns={[{ header: 'Nombre', cell: (r) => r.n }]} />);
    expect(screen.getByRole('table', { name: 'Activos' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Nombre' })).toHaveAttribute('scope', 'col');
  });

  it('Breadcrumb marca la página actual', () => {
    render(<MemoryRouter><Breadcrumb items={[{ label: 'Inicio', to: '/' }, { label: 'Activos' }]} /></MemoryRouter>);
    expect(screen.getByText('Activos')).toHaveAttribute('aria-current', 'page');
  });
});
