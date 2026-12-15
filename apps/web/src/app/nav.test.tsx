import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Sidebar } from '../components/ui';
import { navFor, profileOf, quickFor } from './nav';

const me = (roles: string[]) => ({ id: 'u', run: '1-9', fullName: 'Persona', roles, authMethod: 'claveunica' as const });

describe('menú y accesos según el perfil', () => {
  it('un funcionario solo ve los módulos que le corresponden', () => {
    const labels = navFor(me(['FUNCIONARIO'])).map((n) => n.label);
    expect(labels).toEqual(['Inicio', 'Permisos y feriados', 'Asistencia: justificar horas', 'Mesa de ayuda', 'Solicitudes de CDP', 'Solicitudes', 'Marcar asistencia']);
    expect(quickFor(me(['FUNCIONARIO'])).map((n) => n.label)).not.toContain('Inicio');
  });
  it('Gestión de Personas ve su sección; el administrador ve todo', () => {
    expect(navFor(me(['GESTION_PERSONAS'])).map((n) => n.label)).toEqual(expect.arrayContaining(['Gestión de Personas', 'Cargar organigrama']));
    expect(navFor(me(['GESTION_PERSONAS'])).map((n) => n.label)).not.toContain('Usuarios');
    expect(navFor(me(['ADMIN_PLATAFORMA'])).map((n) => n.label)).toEqual(expect.arrayContaining(['Usuarios', 'Auditoría', 'Activos']));
  });
  it('el perfil mostrado es el de mayor responsabilidad', () => {
    expect(profileOf(me(['FUNCIONARIO', 'JEFATURA']))).toBe('Jefatura');
    expect(profileOf(me(['FUNCIONARIO', 'SUBDIRECTOR', 'JEFATURA']))).toBe('Subdirector(a)');
    expect(profileOf(me(['ADMIN_PLATAFORMA', 'FUNCIONARIO']))).toBe('Administrador de Plataforma');
  });
});

describe('Sidebar', () => {
  const items = [{ to: '/a', label: 'Uno', section: 'Trabajo' }, { to: '/b', label: 'Dos', section: 'Trabajo' }, { to: '/c', label: 'Tres', section: 'Administración' }];
  it('agrupa por secciones y se puede contraer (los nombres siguen disponibles para lectores de pantalla)', () => {
    localStorage.clear();
    render(<MemoryRouter initialEntries={['/a']}><Sidebar items={items} open onClose={() => undefined} /></MemoryRouter>);
    expect(screen.getByText('Trabajo')).toBeInTheDocument();
    expect(screen.getByText('Administración')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Uno' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: 'Contraer' }));
    expect(screen.queryByText('Trabajo')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Dos' })).toBeInTheDocument();
  });
});