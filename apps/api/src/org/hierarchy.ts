/**
 * Jerarquía de derivación (reutilizable por permisos, rectificación de asistencia y futuros flujos).
 *
 * Regla: cada funcionario tiene una jefatura directa (User.managerId, cargada desde el CSV "jefatura_run").
 *   - Jefatura directa: la primera persona ACTIVA subiendo por la cadena (si la jefatura está inactiva, sube a la siguiente).
 *   - Subdirección: la primera persona activa con rol SUBDIRECTOR subiendo por la cadena, sin contar al solicitante.
 *   - Responsable del centro de responsabilidad: la primera persona activa con rol SUBDIRECTOR o DIRECTOR_EJECUTIVO subiendo
 *     por la cadena (quienes dependen directamente de Dirección responden ante el Director Ejecutivo).
 *     Si la unidad del usuario tiene responsable explícito (OrgUnit.responsibleId), ese manda.
 * Gestión de Personas no depende de la cadena: son los usuarios con rol GESTION_PERSONAS.
 */
import { Controller, Get, Global, Injectable, Module } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../auth/auth';
import { PrismaService } from '../prisma/prisma.service';
import { SubrogationLookup } from './subrogation';

export const MAX_DEPTH = 20;

export interface ChainNode {
  id: string;
  run: string;
  fullName: string;
  email: string | null;
  active: boolean;
  managerId: string | null;
  roles: string[];
  /** Presente cuando esta persona ocupa el lugar de otra que está ausente (subrogancia vigente). */
  subrogating?: { id: string; fullName: string };
}
export interface ChainPerson { id: string; run: string; fullName: string; email: string | null; subrogating?: { id: string; fullName: string } }
export interface ApprovalChain {
  manager: ChainPerson | null;
  subdirector: ChainPerson | null;
  /** Responsable del centro de responsabilidad: primer SUBDIRECTOR o DIRECTOR_EJECUTIVO activo hacia arriba. */
  responsible: ChainPerson | null;
}

const person = (n: ChainNode): ChainPerson => ({ id: n.id, run: n.run, fullName: n.fullName, email: n.email, ...(n.subrogating ? { subrogating: n.subrogating } : {}) });
/** Nombre para documentos y avisos: indica cuando la persona actúa como subrogante. */
export const personLabel = (p: { fullName: string; subrogating?: { fullName: string } }) => (p.subrogating ? `${p.fullName} (subrogante de ${p.subrogating.fullName})` : p.fullName);

/** Ancestros desde la jefatura del usuario hacia arriba (sin el usuario). Se detiene ante ciclos o MAX_DEPTH. */
export function ancestors(userId: string, byId: Map<string, ChainNode>, absences?: Map<string, ChainNode | null>): ChainNode[] {
  const out: ChainNode[] = [];
  const seen = new Set([userId]);
  let next = byId.get(userId)?.managerId ?? null;
  while (next && !seen.has(next) && out.length < MAX_DEPTH) {
    const n = byId.get(next);
    if (!n) break;
    seen.add(next);
    if (absences?.has(n.id)) {
      // Persona ausente: ocupa su lugar su subrogante (con su calidad de subdirección o dirección) o, si no hay, se salta.
      const s = absences.get(n.id);
      if (s && s.id !== userId && !out.some((o) => o.id === s.id)) {
        out.push({ ...s, roles: [...new Set([...s.roles, ...n.roles.filter((r) => r === 'SUBDIRECTOR' || r === 'DIRECTOR_EJECUTIVO')])], subrogating: { id: n.id, fullName: n.fullName } });
      }
    } else if (!out.some((o) => o.id === n.id)) out.push(n);
    next = n.managerId;
  }
  return out;
}

/**
 * unitResponsible: responsable explícito de la unidad del usuario (ruta de aprobación). Si está activo y no es el propio usuario,
 * manda sobre la cadena de jefaturas; si no, el responsable se deduce subiendo por las jefaturas.
 */
export function resolveChain(userId: string, byId: Map<string, ChainNode>, unitResponsible: ChainNode | null = null, absences?: Map<string, ChainNode | null>): ApprovalChain {
  const up = ancestors(userId, byId, absences);
  if (unitResponsible && absences?.has(unitResponsible.id)) {
    const s = absences.get(unitResponsible.id);
    unitResponsible = s ? { ...s, subrogating: { id: unitResponsible.id, fullName: unitResponsible.fullName } } : null;
  }
  const manager = up.find((n) => n.active);
  const subdirector = up.find((n) => n.active && n.roles.includes('SUBDIRECTOR'));
  const responsible = up.find((n) => n.active && (n.roles.includes('SUBDIRECTOR') || n.roles.includes('DIRECTOR_EJECUTIVO')));
  return {
    manager: manager ? person(manager) : null,
    subdirector: subdirector ? person(subdirector) : null,
    responsible: unitResponsible && unitResponsible.active && unitResponsible.id !== userId ? person(unitResponsible) : responsible ? person(responsible) : null,
  };
}

/**
 * Devuelve el RUN que cierra un ciclo si se asignan las jefaturas indicadas, o null.
 * managerOf: RUN -> RUN de su jefatura (estado resultante completo: base actual + cambios).
 */
export function findCycle(managerOf: Map<string, string | null>): string | null {
  for (const start of managerOf.keys()) {
    const seen = new Set<string>([start]);
    let cur = managerOf.get(start) ?? null;
    let steps = 0;
    while (cur && steps++ <= managerOf.size) {
      if (cur === start) return start;
      if (seen.has(cur)) break; // ciclo que no incluye a start: se informará al recorrer ese RUN
      seen.add(cur);
      cur = managerOf.get(cur) ?? null;
    }
  }
  return null;
}

@Injectable()
export class HierarchyService {
  constructor(private readonly prisma: PrismaService, private readonly subs: SubrogationLookup) {}

  /** Carga la cadena hacia arriba de un usuario (consultas acotadas por MAX_DEPTH). */
  async chainFor(userId: string): Promise<ApprovalChain> {
    const byId = new Map<string, ChainNode>();
    let id: string | null = userId;
    for (let i = 0; id && i <= MAX_DEPTH && !byId.has(id); i++) {
      const u: { id: string; run: string; fullName: string; email: string | null; active: boolean; managerId: string | null; roles: { role: string }[] } | null =
        await this.prisma.user.findUnique({
          where: { id },
          select: { id: true, run: true, fullName: true, email: true, active: true, managerId: true, roles: { where: { orgUnitId: null }, select: { role: true } } },
        });
      if (!u) break;
      byId.set(u.id, { ...u, roles: u.roles.map((r) => r.role) });
      id = u.managerId;
    }
    // Responsable explícito de la unidad principal del usuario (ruta de aprobación).
    const unit = await this.prisma.orgMembership.findFirst({
      where: { userId },
      orderBy: { id: 'asc' },
      select: { orgUnit: { select: { responsible: { select: { id: true, run: true, fullName: true, email: true, active: true } } } } },
    });
    const r = unit?.orgUnit.responsible;
    const absences = await this.absencesFor([...byId.keys(), ...(r ? [r.id] : [])]);
    return resolveChain(userId, byId, r ? { ...r, managerId: null, roles: [] } : null, absences);
  }
  /** Quién ocupa hoy el lugar de cada persona ausente de la lista (null: nadie, se salta). Vacío si no hay subrogancias vigentes. */
  private async absencesFor(ids: string[]): Promise<Map<string, ChainNode | null> | undefined> {
    const eff = await this.subs.effective();
    const absent = ids.filter((id) => eff.has(id));
    if (!absent.length) return undefined;
    const subIds = [...new Set(absent.map((id) => eff.get(id)).filter((s): s is string => !!s))];
    const users = await this.prisma.user.findMany({
      where: { id: { in: subIds } },
      select: { id: true, run: true, fullName: true, email: true, active: true, managerId: true, roles: { where: { orgUnitId: null }, select: { role: true } } },
    });
    const node = new Map(users.map((u) => [u.id, { ...u, roles: u.roles.map((x) => x.role) } as ChainNode]));
    return new Map(absent.map((id) => [id, node.get(eff.get(id) ?? '') ?? null]));
  }
}

@Controller('api/v1/me')
export class HierarchyController {
  constructor(private readonly svc: HierarchyService) {}

  /** A quién se derivan las solicitudes del usuario actual (para mostrarlo antes de enviar). */
  @Get('approval-chain')
  chain(@CurrentUser() u: AuthUser) {
    return this.svc.chainFor(u.id);
  }
}

@Global()
@Module({ controllers: [HierarchyController], providers: [HierarchyService, SubrogationLookup], exports: [HierarchyService, SubrogationLookup] })
export class OrgModule {}
