import type { RoleName } from './enums';
import { LEGAL_MODULE_LABEL } from './legal';

/**
 * Catálogo de módulos de la plataforma. Vive en código: cada módulo declara su opción de menú y quién entra por defecto.
 * La administración puede, sin tocar código, apagar un módulo, ampliar su audiencia (perfil, unidad o persona) y ordenarlo.
 *
 * - `roles`: audiencia por defecto. Sin `roles`, entra cualquier persona autenticada.
 * - `managed`: el servidor decide el acceso con este catálogo (@RequireModule). En los módulos heredados (`managed: false`)
 *   el servidor sigue usando los roles de cada endpoint y el catálogo solo gobierna el menú; se migran de a uno.
 * - `restricted`: solo la administración de la plataforma los cambia y no se pueden apagar (evita quedar sin acceso).
 */
export interface ModuleDef {
  code: string;
  name: string;
  description: string;
  section: string;
  icon: string;
  to: string;
  quick?: boolean;
  roles?: RoleName[];
  managed: boolean;
  restricted?: boolean;
  /** El acceso lo decide el propio módulo (por ejemplo, Planificación con sus asignaciones por instrumento). */
  selfManaged?: boolean;
  /** Lo puede abrir el personal de establecimientos (perfil ESTABLECIMIENTO sin otro perfil). Los demás módulos les quedan cerrados. */
  schools?: boolean;
}

const TI: RoleName[] = ['ADMIN_PLATAFORMA', 'ADMIN_TI', 'OPERADOR_TI'];
const READ_ALL: RoleName[] = [...TI, 'AUDITOR', 'CONSULTA_SERVICIOS_GENERALES'];
const GDP: RoleName[] = ['GESTION_PERSONAS', 'ADMIN_PLATAFORMA'];
/** Área de Presupuesto: emite los CDP y administra el módulo. */
const PRESUPUESTO: RoleName[] = ['PRESUPUESTO', 'ADMIN_PLATAFORMA'];

/** Administración de Jurídica: ve todos los expedientes, arma el equipo y habilita los submódulos. */
const JURIDICA_ADMIN: RoleName[] = ['JURIDICA_ADMIN', 'ADMIN_PLATAFORMA'];
export const MODULES: ModuleDef[] = [
  { code: 'inicio', name: 'Inicio', description: 'Portada con accesos rápidos', section: 'Trabajo diario', icon: 'home', to: '/inicio', managed: false, restricted: true, schools: true },
  { code: 'permisos', name: 'Permisos y feriados', description: 'Solicitudes de feriado legal, permisos administrativos y compensatorios', section: 'Trabajo diario', icon: 'event', to: '/permisos', quick: true, managed: false },
  { code: 'movimientos', name: 'Movimientos y actas', description: 'Actas de entrega y devolución de equipos (quien deba firmar un acta la abre desde el aviso de pendientes)', section: 'Equipamiento TI', icon: 'assignment', to: '/equipamiento/movimientos', quick: true, roles: READ_ALL, managed: false },
  { code: 'asistencia', name: 'Asistencia: justificar horas', description: 'Justifica tus días con diferencias de asistencia y autoriza los de tu equipo', section: 'Trabajo diario', icon: 'event', to: '/asistencia', quick: true, managed: true },
  { code: 'mesa_ayuda', name: 'Mesa de ayuda', description: 'Solicitudes y tickets a las áreas del Servicio', section: 'Trabajo diario', icon: 'support', to: '/mesa-ayuda', quick: true, managed: true, schools: true },
  { code: 'establecimiento', name: 'Mi establecimiento', description: 'Tus datos de contacto y la ficha de tu establecimiento', section: 'Trabajo diario', icon: 'people', to: '/establecimiento', quick: true, roles: ['ESTABLECIMIENTO'], managed: true, schools: true },
  { code: 'subrogancias', name: 'Subrogancias', description: 'Quién reemplaza a una jefatura mientras está ausente, o a quién pasan sus solicitudes', section: 'Trabajo diario', icon: 'swap', to: '/subrogancias', roles: ['JEFATURA', 'SUBDIRECTOR', 'DIRECTOR_EJECUTIVO', ...GDP], managed: true },
  { code: 'juridica_sumarios', name: LEGAL_MODULE_LABEL.juridica_sumarios, description: 'Expedientes reservados: citaciones, actas, plazos en días hábiles y entrega del expediente', section: 'Jurídica', icon: 'assignment', to: '/juridica/sumarios', quick: true, roles: JURIDICA_ADMIN, managed: true },
  { code: 'juridica_recursos', name: LEGAL_MODULE_LABEL.juridica_recursos, description: 'Recepción, plazos, respuesta y documentos de descargos y recursos administrativos', section: 'Jurídica', icon: 'folder', to: '/juridica/recursos', quick: true, roles: JURIDICA_ADMIN, managed: true },
  { code: 'juridica_judicial', name: LEGAL_MODULE_LABEL.juridica_judicial, description: 'Escritos y oficios para causas judiciales, con versiones y plazos', section: 'Jurídica', icon: 'folder', to: '/juridica/judicial', roles: JURIDICA_ADMIN, managed: true },
  { code: 'juridica_admin', name: 'Administrar Jurídica', description: 'Equipo, submódulos habilitados por persona y plantillas de documentos', section: 'Jurídica', icon: 'settings', to: '/juridica/administrar', roles: JURIDICA_ADMIN, managed: true },
  { code: 'activos', name: 'Activos', description: 'Inventario de equipos', section: 'Equipamiento TI', icon: 'laptop', to: '/equipamiento/activos', quick: true, roles: READ_ALL, managed: true },
  { code: 'devoluciones', name: 'Devoluciones', description: 'Revisión técnica de equipos devueltos', section: 'Equipamiento TI', icon: 'swap', to: '/equipamiento/devoluciones', quick: true, roles: TI, managed: false },
  { code: 'recuperacion', name: 'Equipos por recuperar', description: 'Equipos en poder de personas desvinculadas', section: 'Equipamiento TI', icon: 'laptop', to: '/equipamiento/recuperacion', roles: [...TI, 'GESTION_PERSONAS'], managed: true },
  { code: 'cargar_inventario', name: 'Cargar inventario', description: 'Carga del Excel de inventario con vista previa', section: 'Equipamiento TI', icon: 'upload', to: '/equipamiento/cargar-inventario', roles: TI, managed: true },
  { code: 'planificacion', name: 'Planificación y Control de Gestión', description: 'Convenios e instrumentos de gestión', section: 'Planificación', icon: 'assignment', to: '/planificacion', quick: true, managed: false, selfManaged: true },
  { code: 'cdp', name: 'Solicitudes de CDP', description: 'Pedir un certificado de disponibilidad presupuestaria, visar y firmar', section: 'Presupuesto', icon: 'assignment', to: '/presupuesto', quick: true, managed: true },
  { code: 'cdp_bandeja', name: 'Bandeja de Presupuesto', description: 'Revisión de solicitudes, emisión de CDP y libro', section: 'Presupuesto', icon: 'folder', to: '/presupuesto/bandeja', roles: PRESUPUESTO, managed: true },
  { code: 'cdp_admin', name: 'Administrar Presupuesto', description: 'Firmantes del CDP y catálogos (PAC, imputaciones, leyes)', section: 'Presupuesto', icon: 'settings', to: '/presupuesto/administrar', roles: PRESUPUESTO, managed: true },
  { code: 'personas', name: 'Gestión de Personas', description: 'Saldos, festivos y libro de asistencia', section: 'Gestión de Personas', icon: 'people', to: '/personas', quick: true, roles: GDP, managed: true },
  { code: 'asistencia_gdp', name: 'Rectificación de asistencia', description: 'Carga del libro de asistencia y consolidado de justificaciones', section: 'Gestión de Personas', icon: 'event', to: '/asistencia/gdp', quick: true, roles: GDP, managed: true },
  { code: 'organigrama', name: 'Cargar organigrama', description: 'Carga de funcionarios, unidades y jefaturas', section: 'Gestión de Personas', icon: 'upload', to: '/administracion/organigrama', quick: true, roles: GDP, managed: true },
  { code: 'organigrama_visual', name: 'Organigrama', description: 'Ver cómo se conectan jefaturas, unidades y personas', section: 'Gestión de Personas', icon: 'people', to: '/personas/organigrama', quick: true, roles: GDP, managed: true },
  { code: 'mesa_ayuda_admin', name: 'Administrar mesa de ayuda', description: 'Colas, categorías, plazos y agentes', section: 'Administración', icon: 'settings', to: '/mesa-ayuda/administrar', roles: ['ADMIN_PLATAFORMA', 'ADMIN_TI'], managed: true },
  { code: 'modulos', name: 'Módulos y accesos', description: 'Qué módulos ve cada perfil, unidad o persona', section: 'Administración', icon: 'settings', to: '/administracion/modulos', roles: ['ADMIN_PLATAFORMA', 'ADMIN_TI'], managed: true, restricted: true },
  { code: 'usuarios', name: 'Usuarios', description: 'Personas, perfiles y estado', section: 'Administración', icon: 'person', to: '/administracion/usuarios', quick: true, roles: ['ADMIN_PLATAFORMA', 'ADMIN_TI'], managed: false, restricted: true },
  { code: 'solicitudes', name: 'Solicitudes', description: 'Pedir un trámite al Servicio y seguirlo hasta su respuesta', section: 'Trabajo diario', icon: 'assignment', to: '/solicitudes', quick: true, managed: true, schools: true },
  { code: 'solicitudes_admin', name: 'Administrar solicitudes', description: 'Formulario, quién revisa, períodos y carta de cada trámite', section: 'Administración', icon: 'settings', to: '/solicitudes/administrar', roles: ['ADMIN_PLATAFORMA'], managed: true },
  { code: 'marcaje', name: 'Marcar asistencia', description: 'Registrar la entrada y la salida desde el celular, crear el PIN de la tableta y ver sus marcas', section: 'Trabajo diario', icon: 'event', to: '/marcaje', quick: true, managed: true },
  { code: 'marcaje_admin', name: 'Administrar marcaje', description: 'Marcas del día, sede y geocerca, tabletas, exportación y contingencia', section: 'Gestión de Personas', icon: 'settings', to: '/marcaje/administrar', roles: GDP, managed: true },
  { code: 'oirs', name: 'OIRS', description: 'Solicitudes de la ciudadanía: bandeja de OIRS y casos derivados', section: 'Atención ciudadana', icon: 'support', to: '/oirs/bandeja', roles: ['OIRS', 'ADMIN_PLATAFORMA'], managed: false },
  { code: 'procedimientos', name: 'Catálogo de procedimientos', description: 'Procedimientos del Servicio (diagnóstico CPAT), su patrón de flujo y en qué versión se digitalizan', section: 'Administración', icon: 'folder', to: '/procedimientos', roles: ['ADMIN_PLATAFORMA', 'ADMIN_TI', 'DIRECTOR_EJECUTIVO', 'SUBDIRECTOR', 'PLANIFICACION_CONTROL'], managed: true },
  { code: 'auditoria', name: 'Auditoría', description: 'Registro de acciones en la plataforma', section: 'Administración', icon: 'history', to: '/auditoria', roles: ['ADMIN_PLATAFORMA', 'AUDITOR'], managed: true },
];

export const moduleByCode = (code: string) => MODULES.find((m) => m.code === code);
export const GRANT_KINDS = ['ROLE', 'UNIT', 'USER'] as const;
export type GrantKind = (typeof GRANT_KINDS)[number];

/** Módulos que una persona puede abrir, según el catálogo, lo apagado, sus perfiles y las ampliaciones de audiencia. */
export interface ModuleAccessInput {
  roles: readonly string[];
  disabled: ReadonlySet<string>;
  /** Códigos de módulo ampliados para esta persona (por perfil, unidad o directamente). */
  granted: ReadonlySet<string>;
}
/** Personal de establecimiento: tiene el perfil ESTABLECIMIENTO y ningún otro. Solo ve los módulos marcados schools. */
export const isSchoolOnly = (roles: readonly string[]) => roles.includes('ESTABLECIMIENTO') && roles.every((r) => r === 'ESTABLECIMIENTO');
export function canOpenModule(def: ModuleDef, a: ModuleAccessInput): boolean {
  if (isSchoolOnly(a.roles)) return !!def.schools && !(a.disabled.has(def.code) && !def.restricted);
  if (a.disabled.has(def.code) && !def.restricted) return false;
  if (!def.roles) return true;
  if (def.roles.some((r) => a.roles.includes(r))) return true;
  return a.granted.has(def.code);
}
