import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent } from '@testing-library/react';
import { vi } from 'vitest';
import { Alert, Breadcrumb, Button, DataTable, FormField, Pager, StatusChip, Stepper, Tabs, pageWindow } from './index';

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
  it('Button: ícono ⊕ por defecto en primario y sin ícono en peligro; el nombre accesible no cambia', () => {
    render(<><Button>Aceptar</Button><Button variant="danger">Rechazar</Button><Button icon={null}>Sin ícono</Button></>);
    expect(screen.getByRole('button', { name: 'Aceptar' }).querySelector('svg')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Rechazar' }).querySelector('svg')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sin ícono' }).querySelector('svg')).toBeNull();
    expect(screen.getByRole('button', { name: 'Aceptar' })).toHaveClass('btn', 'btn-primary');
  });
  it('Alert: error y advertencia se anuncian; el resto es informativo; se puede cerrar', () => {
    const onClose = vi.fn();
    render(<><Alert tone="danger" onClose={onClose}>Falló</Alert><Alert tone="info">Dato</Alert></>);
    expect(screen.getByRole('alert')).toHaveTextContent('Falló');
    expect(screen.getByRole('status')).toHaveTextContent('Dato');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar aviso' }));
    expect(onClose).toHaveBeenCalled();
  });
  it('Pager: ventana de páginas, rango mostrado y límites', () => {
    expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(8, 15)).toEqual([1, '…', 7, 8, 9, '…', 15]);
    const onPage = vi.fn();
    render(<Pager page={2} pageSize={5} total={18} onPage={onPage} />);
    expect(screen.getByText(/6 - 10/)).toBeInTheDocument();
    expect(screen.getByText('2')).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(onPage).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByRole('button', { name: 'Página 4' }));
    expect(onPage).toHaveBeenCalledWith(4);
  });
  it('Pager: sin resultados y primera página deshabilita Anterior', () => {
    render(<Pager page={1} pageSize={25} total={0} onPage={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  });
  it('Tabs: rol tab, selección y cambio', () => {
    const onChange = vi.fn();
    render(<Tabs label="Secciones" value="a" onChange={onChange} tabs={[{ id: 'a', label: 'Uno' }, { id: 'b', label: 'Dos' }]} />);
    expect(screen.getByRole('tab', { name: 'Uno' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Dos' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });
  it('Stepper: marca el paso actual', () => {
    render(<Stepper steps={[{ label: 'Uno', state: 'done' }, { label: 'Dos', state: 'active' }, { label: 'Tres', state: 'todo' }]} />);
    expect(screen.getByText('Dos').closest('li')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText('Tres').closest('li')).not.toHaveAttribute('aria-current');
  });
  it('Breadcrumb: incluye las herramientas de accesibilidad (contraste y tamaño de texto)', () => {
    render(<MemoryRouter><Breadcrumb items={[{ label: 'Inicio', to: '/' }, { label: 'Activos' }]} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar tamaño del texto' }));
    expect(document.documentElement.style.fontSize).toBe('112.5%');
    fireEvent.click(screen.getByRole('button', { name: 'Alto contraste' }));
    expect(document.documentElement).toHaveClass('contraste');
    fireEvent.click(screen.getByRole('button', { name: 'Alto contraste' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reducir tamaño del texto' }));
  });
});
