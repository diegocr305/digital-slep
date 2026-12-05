import { ROLE_LABEL } from '@slep/shared';
import type { NavItem } from '../components/ui';
import { GDP_ROLES, Me, READ_ALL, TI_STAFF, hasAny } from '../lib/api';

/** Módulos de la plataforma, agrupados como en el menú y en los accesos rápidos. Los roles solo ocultan opciones: la autorización la hace el servidor. */
export const NAV: (NavItem & { roles?: string[]; quick?: boolean; planning?: boolean })[] = [
  { to: '/inicio', label: 'Inicio', icon: 'home', section: 'Trabajo diario' },
  { to: '/permisos', label: 'Permisos y feriados', icon: 'event', section: 'Trabajo diario', quick: true },
  { to: '/equipamiento/movimientos', label: 'Movimientos y actas', icon: 'assignment', section: 'Trabajo diario', quick: true },
  { to: '/equipamiento/activos', label: 'Activos', icon: 'laptop', section: 'Equipamiento TI', roles: READ_ALL, quick: true },
  { to: '/equipamiento/devoluciones', label: 'Devoluciones', icon: 'swap', section: 'Equipamiento TI', roles: TI_STAFF, quick: true },
  { to: '/equipamiento/recuperacion', label: 'Equipos por recuperar', icon: 'laptop', section: 'Equipamiento TI', roles: [...TI_STAFF, 'GESTION_PERSONAS'] },
  { to: '/equipamiento/cargar-inventario', label: 'Cargar inventario', icon: 'upload', section: 'Equipamiento TI', roles: TI_STAFF },
  { to: '/planificacion', label: 'Planificación y Control de Gestión', icon: 'assignment', section: 'Planificación', planning: true, quick: true },
  { to: '/personas', label: 'Gestión de Personas', icon: 'people', section: 'Gestión de Personas', roles: GDP_ROLES, quick: true },
  { to: '/administracion/organigrama', label: 'Cargar organigrama', icon: 'upload', section: 'Gestión de Personas', roles: GDP_ROLES, quick: true },
  { to: '/administracion/usuarios', label: 'Usuarios', icon: 'person', section: 'Administración', roles: ['ADMIN_PLATAFORMA'], quick: true },
  { to: '/auditoria', label: 'Auditoría', icon: 'history', section: 'Administración', roles: ['ADMIN_PLATAFORMA', 'AUDITOR'] },
];

/** planning indica si la persona tiene acceso al módulo de Planificación (lo informa el servidor). */
export const navFor = (me: Me | null, planning = false) => NAV.filter((n) => (n.planning ? planning : !n.roles || hasAny(me, n.roles)));
export const quickFor = (me: Me | null, planning = false) => navFor(me, planning).filter((n) => n.quick);
/** Perfil que se muestra bajo el nombre: el rol de mayor responsabilidad que tenga la persona. */
const ORDER = ['ADMIN_PLATAFORMA', 'DIRECTOR_EJECUTIVO', 'SUBDIRECTOR', 'GESTION_PERSONAS', 'ADMIN_TI', 'OPERADOR_TI', 'JEFATURA', 'AUDITOR', 'FUNCIONARIO'] as const;
export const profileOf = (me: Me | null) => {
  const r = ORDER.find((x) => me?.roles.includes(x));
  return r ? ROLE_LABEL[r] : undefined;
};
