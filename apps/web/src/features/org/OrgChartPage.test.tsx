import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { ME_FUNC, mockApi, renderApp } from '../../test-utils';
import { OrgChartPage } from './OrgChartPage';

afterEach(() => vi.restoreAllMocks());
const ME_GDP = { ...ME_FUNC, roles: ['FUNCIONARIO', 'GESTION_PERSONAS'] };
const person = (id: string, name: string, over: object = {}) => ({ id, name, position: 'Analista', active: true, managerId: null, unitId: 'u1', isHead: false, hasEmail: true, isDirector: false, isSubdirector: false, ...over });
const CHART = {
  units: [{ id: 'u0', name: 'Dirección Ejecutiva', code: 'direccion', kind: 'DIRECCION', parentId: null }, { id: 'u1', name: 'Subdirección de Prueba', code: 'sub', kind: 'SUBDIRECCION', parentId: 'u0' }],
  people: [
    person('d', 'Director Ejecutivo', { position: 'Director Ejecutivo', isDirector: true, unitId: 'u0' }),
    person('s', 'Subdirectora Area', { position: 'Subdirectora', managerId: 'd', isSubdirector: true, isHead: true }),
    person('j', 'Jefe Unidad', { position: 'Jefe de unidad', managerId: 's' }),
    person('f', 'Funcionaria Equipo', { managerId: 'j' }),
    person('x', 'Persona Inactiva', { managerId: 'j', active: false }),
    person('o', 'Sin Jefatura Registrada', { unitId: null }),
  ],
  stats: { people: 6, active: 5, inactive: 1, withoutManager: 1, inactiveWithTeam: 0 },
};
const DETAIL = {
  id: 'f', name: 'Funcionaria Equipo', run: '12345678-5', email: null, position: 'Analista', active: true, unit: { id: 'u1', name: 'Subdirección de Prueba' }, roles: ['Funcionario'],
  manager: { id: 'j', name: 'Jefe Unidad' }, responsible: { id: 's', name: 'Subdirectora Area' },
  route: [{ label: 'Jefatura directa', id: 'j', name: 'Jefe Unidad' }, { label: 'Responsable del centro de responsabilidad', id: 's', name: 'Subdirectora Area' }, { label: 'Gestión de Personas', id: null, name: 'Verifica el saldo y registra' }],
  reports: [], notes: ['No tiene correo institucional registrado: no recibe avisos por correo.'],
};
const mock = () => mockApi({ '/api/v1/me': ME_GDP, '/api/v1/personas/organigrama': CHART, '/api/v1/personas/organigrama/people/f': DETAIL });

describe('Organigrama visual', () => {
  it('muestra los totales, avisa lo que conviene revisar y parte con la Dirección abierta', async () => {
    mock();
    renderApp(<OrgChartPage />);
    expect(await screen.findByText('Director Ejecutivo', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('Personas activas')).toBeInTheDocument();
    expect(screen.getByText(/1 persona\(s\) activa\(s\) no tienen jefatura registrada/)).toBeInTheDocument();
    expect(screen.getByText('Subdirectora Area')).toBeInTheDocument(); // primer nivel visible
    expect(screen.queryByText('Jefe Unidad')).not.toBeInTheDocument(); // segundo nivel cerrado
    const orphans = screen.getByRole('list', { name: 'Personas sin jefatura registrada' });
    expect(within(orphans).getByText('Sin Jefatura Registrada')).toBeInTheDocument();
  });
  it('se expande rama por rama y todo a la vez; los inactivos se muestran solo si se piden', async () => {
    mock();
    renderApp(<OrgChartPage />);
    await screen.findByText('Subdirectora Area');
    fireEvent.click(screen.getByRole('button', { name: 'Expandir el equipo de Subdirectora Area' }));
    expect(await screen.findByText('Jefe Unidad')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expandir todo' }));
    expect(await screen.findByText('Funcionaria Equipo')).toBeInTheDocument();
    expect(screen.queryByText('Persona Inactiva')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Mostrar personas inactivas'));
    expect(await screen.findByText('Persona Inactiva')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Contraer' }));
    await waitFor(() => expect(screen.queryByText('Funcionaria Equipo')).not.toBeInTheDocument());
  });
  it('la búsqueda abre la rama hasta la persona y oculta el resto', async () => {
    mock();
    renderApp(<OrgChartPage />);
    await screen.findByText('Subdirectora Area');
    fireEvent.change(screen.getByLabelText('Buscar por nombre, cargo o unidad'), { target: { value: 'FUNCIONARIA equipo' } });
    expect(await screen.findByText('Funcionaria Equipo')).toBeInTheDocument();
    expect(screen.getByText('Jefe Unidad')).toBeInTheDocument(); // sus ancestros
    expect(screen.queryByText('Sin Jefatura Registrada')).not.toBeInTheDocument();
    expect(screen.getByText(/1 coincidencia\(s\)/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Buscar por nombre, cargo o unidad'), { target: { value: 'zzzz' } });
    expect(await screen.findByText('Nadie coincide con la búsqueda')).toBeInTheDocument();
  });
  it('al elegir a una persona muestra su ficha con quién aprueba sus solicitudes y marca la cadena en el árbol', async () => {
    mock();
    renderApp(<OrgChartPage />);
    await screen.findByText('Subdirectora Area');
    fireEvent.click(screen.getByRole('button', { name: 'Expandir todo' }));
    fireEvent.click(await screen.findByRole('button', { name: /Funcionaria Equipo/ }));
    expect(await screen.findByRole('heading', { name: 'Funcionaria Equipo' })).toBeInTheDocument();
    expect(screen.getByText('12345678-5')).toBeInTheDocument();
    expect(screen.getByText('Sin correo registrado')).toBeInTheDocument();
    expect(screen.getByText(/No tiene correo institucional registrado/)).toBeInTheDocument();
    const side = screen.getByRole('complementary', { name: 'Ficha de la persona' });
    const route = side.querySelector('ol')!;
    const steps = within(route).getAllByRole('listitem').map((li) => li.textContent);
    expect(steps[0]).toMatch(/Jefatura directa: Jefe Unidad/);
    expect(steps[1]).toMatch(/Responsable del centro de responsabilidad: Subdirectora Area/);
    expect(steps[2]).toMatch(/Gestión de Personas/);
    expect(screen.getByText('Jefatura directa de Funcionaria')).toBeInTheDocument(); // etiqueta sobre el árbol
    expect(screen.getByText('Responsable del centro de Funcionaria')).toBeInTheDocument();
  });
  it('la vista por unidad agrupa a las personas y deja elegirlas', async () => {
    mock();
    renderApp(<OrgChartPage />);
    await screen.findByText('Subdirectora Area');
    fireEvent.click(screen.getByRole('tab', { name: 'Por unidad' }));
    expect(await screen.findByText('Dirección Ejecutiva')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expandir todo' }));
    expect(await screen.findByText('Jefatura de la unidad')).toBeInTheDocument();
    expect(screen.getByText(/Subdirección · 3 persona\(s\)/)).toBeInTheDocument(); // la persona inactiva no se cuenta
    expect(screen.getByText(/Dirección · 4 persona\(s\)/)).toBeInTheDocument(); // incluye lo que hay en sus subunidades
    fireEvent.click(screen.getByRole('button', { name: /Funcionaria Equipo/ }));
    expect(await screen.findByRole('heading', { name: 'Funcionaria Equipo' })).toBeInTheDocument();
  });
});
