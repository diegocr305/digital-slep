import { ForbiddenException, Global, Injectable, Module } from '@nestjs/common';
import { AuthUser } from '../auth/auth';
import { PrismaService } from '../prisma/prisma.service';

export const INSTRUMENTS = ['ADP_EE', 'ADP_II', 'CGE', 'FH', 'PAL', 'PEL', 'CDC', 'PMG'] as const;
export type Instrument = (typeof INSTRUMENTS)[number];
export const INSTRUMENT_LABEL: Record<Instrument | 'PLANIFICACION', string> = {
  PLANIFICACION: 'Planificación y Control de Gestión', ADP_EE: 'ADP Directores de establecimientos', ADP_II: 'ADP II nivel jerárquico',
  CGE: 'Convenio de Gestión Educacional', FH: 'FH · Indicadores estratégicos', PAL: 'PAL · Plan Anual Local', PEL: 'PEL · Plan Estratégico Local',
  CDC: 'CDC · Convenio de Desempeño Colectivo', PMG: 'PMG · Programa de Mejoramiento de la Gestión',
};
/** Roles que admite cada instrumento. «administrador» da acceso completo al instrumento. */
export const GRANT_ROLES: Record<string, string[]> = {
  PLANIFICACION: ['administrador'],
  ADP_EE: ['administrador', 'coordinacion', 'comision'],
  ADP_II: ['administrador', 'reporta', 'revisa'],
  CGE: ['administrador'],
  FH: ['administrador', 'reporta', 'revisa'],
  PAL: ['administrador', 'reporta', 'revisa'],
  PEL: ['administrador', 'reporta', 'revisa'],
  CDC: ['administrador', 'reporta', 'revisa'],
  PMG: ['administrador', 'reporta', 'revisa'],
};
export const ROLE_LABEL_PLANNING: Record<string, string> = {
  administrador: 'Administrador/a', coordinacion: 'Coordinación UATP', comision: 'Comisión evaluadora', reporta: 'Reporta', revisa: 'Revisa',
};

/** Perfiles de plataforma que administran el módulo completo. */
export const PLANNING_ADMIN_ROLES: string[] = ['ADMIN_PLATAFORMA', 'PLANIFICACION_CONTROL'];

/** Quién puede ver y hacer qué en el módulo de Planificación. La autorización siempre se decide aquí, en el servidor. */
@Injectable()
export class PlanningAccess {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Administración del módulo: perfil de plataforma «Planificación y Control de Gestión» (lo asigna la administración o TI en Usuarios),
   * Administración de Plataforma, o el acceso «Planificación (administración general)» asignado dentro del módulo.
   */
  async isAdmin(user: AuthUser) {
    if (user.roles.some((r) => PLANNING_ADMIN_ROLES.includes(r))) return true;
    return !!(await this.prisma.instrumentGrant.findFirst({ where: { userId: user.id, instrument: 'PLANIFICACION', role: 'administrador' }, select: { id: true } }));
  }

  async requireAdmin(user: AuthUser) {
    if (!(await this.isAdmin(user))) throw new ForbiddenException();
  }

  async grants(user: AuthUser, instrument: string) {
    return this.prisma.instrumentGrant.findMany({ where: { userId: user.id, instrument } });
  }

  /** Instrumentos que la persona puede abrir. */
  async visibleInstruments(user: AuthUser): Promise<string[]> {
    if (await this.isAdmin(user)) return [...INSTRUMENTS];
    const rows = await this.prisma.instrumentGrant.findMany({ where: { userId: user.id }, select: { instrument: true }, distinct: ['instrument'] });
    return INSTRUMENTS.filter((i) => rows.some((r) => r.instrument === i));
  }

  /** Roles que la persona tiene sobre un establecimiento (RBD) en un instrumento. */
  async rolesOn(user: AuthUser, instrument: Instrument, rbd: string) {
    if (await this.isAdmin(user)) return { roles: new Set(['administrador']), grants: [] as Awaited<ReturnType<PlanningAccess['grants']>> };
    const grants = (await this.grants(user, instrument)).filter((g) => g.role === 'administrador' || g.resources.includes('*') || g.resources.includes(rbd));
    return { roles: new Set(grants.map((g) => g.role)), grants };
  }

  /** RBD que la persona puede ver en un instrumento; null significa todos. */
  async visibleRbds(user: AuthUser, instrument: Instrument): Promise<string[] | null> {
    if (await this.isAdmin(user)) return null;
    const grants = await this.grants(user, instrument);
    if (grants.some((g) => g.role === 'administrador' || g.resources.includes('*'))) return null;
    return [...new Set(grants.flatMap((g) => g.resources))];
  }
}

@Global()
@Module({ providers: [PlanningAccess], exports: [PlanningAccess] })
export class PlanningAccessModule {}
