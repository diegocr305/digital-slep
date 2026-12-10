import { Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe } from '@nestjs/common';
import { ROLE_LABEL, RoleName } from '@slep/shared';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../auth/auth';
import { RequireModule } from '../catalog/modules.module';
import { PrismaService } from '../prisma/prisma.service';
import { HierarchyService } from './hierarchy';
import { SubrogationLookup } from './subrogation';

/**
 * Organigrama visual para Gestión de Personas: solo lectura. La lista que alimenta el árbol no lleva RUN ni correo (solo si tiene correo);
 * esos datos se piden persona por persona y cada consulta queda en la auditoría.
 * Quedan fuera las personas que no son del Servicio central (los directores de establecimientos del directorio).
 */
@Injectable()
export class OrgChartService {
  constructor(private readonly prisma: PrismaService, private readonly hierarchy: HierarchyService, private readonly audit: AuditService, private readonly subs: SubrogationLookup) {}

  /** Cargo del organigrama: el de la carga de GDP más los asignados en la plataforma; un cargo vacante dice quién lo ejerce. */
  private positionText(u: { position: string | null; localPositions: string[]; source: string }, actingName: string | null) {
    if (u.source === 'cargo') return actingName ? `Cargo vacante. Lo ejerce ${actingName} (S)` : 'Cargo vacante. Sin subrogante: las solicitudes suben a la jefatura';
    return [u.position, ...u.localPositions].filter(Boolean).join(' · ') || null;
  }
  async chart() {
    const [units, users] = await Promise.all([
      this.prisma.orgUnit.findMany({ select: { id: true, name: true, code: true, kind: true, parentId: true, responsibleId: true }, orderBy: { name: 'asc' } }),
      this.prisma.user.findMany({
        where: { source: { not: 'directorio' } },
        select: {
          id: true, fullName: true, position: true, localPositions: true, source: true, active: true, managerId: true, email: true,
          memberships: { select: { orgUnitId: true, isHead: true }, take: 1, orderBy: { id: 'asc' } }, roles: { where: { orgUnitId: null }, select: { role: true } },
        },
        orderBy: { fullName: 'asc' },
      }),
    ]);
    // Cargos vacantes: se muestran como activos y dicen quién los ejerce hoy.
    const vacant = users.filter((u) => u.source === 'cargo');
    const acting = vacant.length ? await this.subs.holders(vacant.map((u) => u.id)) : new Map();
    const people = users.map((u) => ({
      id: u.id, name: u.fullName, position: this.positionText(u, acting.get(u.id)?.fullName ?? null), vacant: u.source === 'cargo', active: u.source === 'cargo' || u.active, managerId: u.managerId, unitId: u.memberships[0]?.orgUnitId ?? null, isHead: u.memberships[0]?.isHead ?? false,
      hasEmail: !!u.email, isDirector: u.roles.some((r) => r.role === 'DIRECTOR_EJECUTIVO'), isSubdirector: u.roles.some((r) => r.role === 'SUBDIRECTOR'),
    }));
    const ids = new Set(people.map((p) => p.id));
    const active = people.filter((p) => p.active);
    return {
      units, people,
      stats: {
        people: people.length, active: active.length, inactive: people.length - active.length,
        withoutManager: active.filter((p) => !p.isDirector && (!p.managerId || !ids.has(p.managerId))).length,
        inactiveWithTeam: people.filter((p) => !p.active && people.some((q) => q.active && q.managerId === p.id)).length,
      },
    };
  }

  /** Ficha de una persona con su cadena de aprobación real (la misma que usan permisos y asistencia). */
  async person(viewer: AuthUser, id: string) {
    const u = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true, fullName: true, run: true, email: true, position: true, localPositions: true, active: true, managerId: true, source: true,
        memberships: { select: { orgUnit: { select: { id: true, name: true } } }, take: 1, orderBy: { id: 'asc' } }, roles: { where: { orgUnitId: null }, select: { role: true } },
      },
    });
    if (!u) throw new NotFoundException();
    const [chain, directManager, reports] = await Promise.all([
      this.hierarchy.chainFor(id),
      u.managerId ? this.prisma.user.findUnique({ where: { id: u.managerId }, select: { id: true, fullName: true, active: true } }) : Promise.resolve(null),
      this.prisma.user.findMany({ where: { managerId: id, source: { not: 'directorio' } }, select: { id: true, fullName: true, position: true, active: true }, orderBy: { fullName: 'asc' } }),
    ]);
    const roles = u.roles.map((r) => r.role as RoleName);
    const isDirector = roles.includes('DIRECTOR_EJECUTIVO');
    const vacantPost = u.source === 'cargo';
    const actingHolder = vacantPost ? (await this.subs.holders([id])).get(id) ?? null : null;
    const notes: string[] = [];
    if (!vacantPost && u.active && !isDirector && !chain.manager) notes.push('No tiene jefatura registrada: no puede enviar solicitudes que requieran visación.');
    if (!vacantPost && u.active && directManager && !directManager.active && chain.manager) notes.push(`Su jefatura directa registrada (${directManager.fullName}) está inactiva: sus solicitudes suben a ${chain.manager.fullName}.`);
    if (!vacantPost && u.active && !chain.responsible && !isDirector) notes.push('No se encontró al responsable de su centro de responsabilidad.');
    if (!vacantPost && !u.active && reports.some((r) => r.active)) notes.push(`Está inactiva y todavía tiene ${reports.filter((r) => r.active).length} persona(s) activa(s) a su cargo.`);
    if (!vacantPost && u.active && !u.email) notes.push('No tiene correo institucional registrado: no recibe avisos por correo.');
    // Ruta que siguen sus solicitudes de permisos: jefatura directa, responsable del centro (si es otra persona) y Gestión de Personas.
    const route: { label: string; id: string | null; name: string }[] = [];
    if (chain.manager) route.push({ label: 'Jefatura directa', id: chain.manager.id, name: chain.manager.fullName });
    if (chain.responsible && chain.responsible.id !== chain.manager?.id) route.push({ label: 'Responsable del centro de responsabilidad', id: chain.responsible.id, name: chain.responsible.fullName });
    route.push({ label: 'Gestión de Personas', id: null, name: 'Verifica el saldo y registra' });
    await this.audit.record({ actorId: viewer.id, action: 'org.person.view', entity: 'User', entityId: id });
    return {
      id: u.id, name: u.fullName, run: vacantPost ? '' : u.run, email: u.email, position: this.positionText(u, actingHolder?.fullName ?? null), vacant: vacantPost, active: vacantPost || u.active, unit: u.memberships[0]?.orgUnit ?? null,
      roles: roles.map((r) => ROLE_LABEL[r] ?? r), manager: chain.manager ? { id: chain.manager.id, name: chain.manager.fullName } : null,
      responsible: chain.responsible ? { id: chain.responsible.id, name: chain.responsible.fullName } : null,
      route, reports: reports.map((r) => ({ id: r.id, name: r.fullName, position: r.position, active: r.active })), notes,
    };
  }
}

@Controller('api/v1/personas/organigrama')
@RequireModule('organigrama_visual')
export class OrgChartController {
  constructor(private readonly svc: OrgChartService) {}
  @Get() chart() { return this.svc.chart(); }
  @Get('people/:id') person(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.person(u, id); }
}

@Module({ controllers: [OrgChartController], providers: [OrgChartService] })
export class OrgChartModule {}
