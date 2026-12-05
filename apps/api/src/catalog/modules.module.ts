import {
  BadRequestException, Body, CanActivate, ConflictException, Controller, Delete, ExecutionContext, ForbiddenException, Get, Global, HttpCode, Injectable, Module, NotFoundException,
  Param, ParseUUIDPipe, Patch, Post, SetMetadata, UseGuards, applyDecorators,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GRANT_KINDS, MODULES, ModuleDef, ROLES, canOpenModule, moduleByCode } from '@slep/shared';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../auth/auth';
import { parse } from '../common/zod';
import { PrismaService } from '../prisma/prisma.service';

/** Personas que administran módulos y accesos: la administración de la plataforma y TI. */
const MANAGERS = ['ADMIN_PLATAFORMA', 'ADMIN_TI'] as const;
const isManager = (u: AuthUser) => MANAGERS.some((r) => u.roles.includes(r));
const isPlatformAdmin = (u: AuthUser) => u.roles.includes('ADMIN_PLATAFORMA');

@Injectable()
export class ModuleAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Ampliaciones de audiencia que alcanzan a la persona: por perfil, por unidad (y sus superiores con subunidades) o directas. */
  private async grantedCodes(user: AuthUser): Promise<Set<string>> {
    const grants = await this.prisma.moduleGrant.findMany();
    if (!grants.length) return new Set();
    const memberships = await this.prisma.orgMembership.findMany({ where: { userId: user.id }, select: { orgUnitId: true } });
    const units = new Map((await this.prisma.orgUnit.findMany({ select: { id: true, parentId: true } })).map((u) => [u.id, u.parentId]));
    const chain = new Map<string, number>(); // unidad -> distancia desde la pertenencia (0 = su propia unidad)
    for (const m of memberships) {
      let id: string | null | undefined = m.orgUnitId;
      for (let d = 0; id && d < 20; d++, id = units.get(id)) if (!chain.has(id) || chain.get(id)! > d) chain.set(id, d);
    }
    const out = new Set<string>();
    for (const g of grants) {
      if (g.kind === 'ROLE' && user.roles.includes(g.ref as never)) out.add(g.moduleCode);
      else if (g.kind === 'USER' && g.ref === user.id) out.add(g.moduleCode);
      else if (g.kind === 'UNIT' && chain.has(g.ref) && (g.includeChildren || chain.get(g.ref) === 0)) out.add(g.moduleCode);
    }
    return out;
  }

  private async disabled() {
    return new Set((await this.prisma.moduleSetting.findMany({ where: { enabled: false }, select: { code: true } })).map((s) => s.code));
  }

  /** Módulos que la persona puede abrir, en el orden del menú. */
  async forUser(user: AuthUser) {
    const [disabled, granted, settings] = await Promise.all([this.disabled(), this.grantedCodes(user), this.prisma.moduleSetting.findMany()]);
    const order = new Map(settings.map((s) => [s.code, s.sortOrder]));
    const input = { roles: user.roles, disabled, granted };
    return MODULES.map((m, i) => ({ m, i })).filter(({ m }) => canOpenModule(m, input))
      .sort((a, b) => (order.get(a.m.code) ?? 1000 + a.i) - (order.get(b.m.code) ?? 1000 + b.i))
      .map(({ m }) => ({ code: m.code, name: m.name, description: m.description, section: m.section, icon: m.icon, to: m.to, quick: !!m.quick, selfManaged: !!m.selfManaged }));
  }

  async canUse(user: AuthUser, code: string) {
    const def = moduleByCode(code);
    if (!def) return false;
    return canOpenModule(def, { roles: user.roles, disabled: await this.disabled(), granted: await this.grantedCodes(user) });
  }
}

export const MODULE_KEY = 'module';
/** El servidor decide el acceso con el catálogo de módulos (audiencia por defecto + ampliaciones) y respeta los módulos apagados. */
@Injectable()
export class ModuleGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly access: ModuleAccessService) {}
  async canActivate(ctx: ExecutionContext) {
    const code = this.reflector.getAllAndOverride<string>(MODULE_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!code) return true;
    const user = ctx.switchToHttp().getRequest().user as AuthUser | undefined;
    if (!user || !(await this.access.canUse(user, code))) throw new ForbiddenException();
    return true;
  }
}
export const RequireModule = (code: string) => applyDecorators(SetMetadata(MODULE_KEY, code), UseGuards(ModuleGuard));

const grantBody = z.object({
  kind: z.enum(GRANT_KINDS),
  ref: z.string().trim().min(1).max(100),
  includeChildren: z.boolean().default(true),
});
const settingBody = z.object({ enabled: z.boolean().optional(), sortOrder: z.number().int().min(0).max(1000).nullable().optional() });

@Injectable()
export class ModuleAdminService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private requireManager(u: AuthUser) { if (!isManager(u)) throw new ForbiddenException(); }
  private def(code: string): ModuleDef {
    const d = moduleByCode(code);
    if (!d) throw new NotFoundException('Módulo inexistente');
    return d;
  }
  /** Los módulos de administración solo los cambia la administración de la plataforma. */
  private canChange(u: AuthUser, d: ModuleDef) { return isPlatformAdmin(u) || !d.restricted; }

  async list(u: AuthUser) {
    this.requireManager(u);
    const [settings, grants, units, people] = await Promise.all([
      this.prisma.moduleSetting.findMany(), this.prisma.moduleGrant.findMany({ orderBy: { createdAt: 'asc' } }),
      this.prisma.orgUnit.findMany({ select: { id: true, name: true } }),
      this.prisma.user.findMany({ where: { id: { in: (await this.prisma.moduleGrant.findMany({ where: { kind: 'USER' }, select: { ref: true } })).map((g) => g.ref) } }, select: { id: true, fullName: true } }),
    ]);
    const set = new Map(settings.map((s) => [s.code, s]));
    const unitName = new Map(units.map((x) => [x.id, x.name]));
    const personName = new Map(people.map((x) => [x.id, x.fullName]));
    return MODULES.map((m, i) => ({
      code: m.code, name: m.name, description: m.description, section: m.section, to: m.to, managed: m.managed, restricted: !!m.restricted, selfManaged: !!m.selfManaged,
      defaultRoles: m.roles ?? null, enabled: set.get(m.code)?.enabled ?? true, sortOrder: set.get(m.code)?.sortOrder ?? null, position: i,
      editable: this.canChange(u, m),
      grants: grants.filter((g) => g.moduleCode === m.code).map((g) => ({
        id: g.id, kind: g.kind, ref: g.ref, includeChildren: g.includeChildren,
        label: g.kind === 'UNIT' ? (unitName.get(g.ref) ?? 'Unidad eliminada') : g.kind === 'USER' ? (personName.get(g.ref) ?? 'Persona eliminada') : g.ref,
      })),
    }));
  }

  /** Opciones para ampliar la audiencia: perfiles y unidades. Las personas se buscan por RUN. */
  async options(u: AuthUser) {
    this.requireManager(u);
    return {
      roles: ROLES.filter((r) => r !== 'ADMIN_PLATAFORMA'),
      units: await this.prisma.orgUnit.findMany({ select: { id: true, name: true, kind: true }, orderBy: { name: 'asc' } }),
    };
  }

  async setting(u: AuthUser, code: string, body: z.infer<typeof settingBody>) {
    this.requireManager(u);
    const d = this.def(code);
    if (!this.canChange(u, d)) throw new ForbiddenException('Solo la administración de la plataforma cambia este módulo');
    if (body.enabled === false && d.restricted) throw new ConflictException('Este módulo no se puede apagar');
    const data = { ...(body.enabled !== undefined ? { enabled: body.enabled } : {}), ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}), updatedById: u.id };
    await this.prisma.moduleSetting.upsert({ where: { code }, create: { code, ...data }, update: data });
    await this.audit.record({ actorId: u.id, action: 'module.setting', entity: 'ModuleSetting', diff: { code, ...body } });
    return { code };
  }

  async addGrant(u: AuthUser, code: string, body: z.infer<typeof grantBody>) {
    this.requireManager(u);
    const d = this.def(code);
    if (!this.canChange(u, d)) throw new ForbiddenException('Solo la administración de la plataforma cambia este módulo');
    if (!d.roles) throw new BadRequestException('Este módulo ya es para todas las personas');
    if (body.kind === 'ROLE' && (!(ROLES as readonly string[]).includes(body.ref) || body.ref === 'ADMIN_PLATAFORMA')) throw new BadRequestException('Perfil no válido');
    if (body.kind === 'UNIT' && !(await this.prisma.orgUnit.findUnique({ where: { id: body.ref } }))) throw new BadRequestException('La unidad no existe');
    if (body.kind === 'USER') {
      const target = await this.prisma.user.findFirst({ where: { id: body.ref, active: true } });
      if (!target) throw new BadRequestException('La persona no existe o está inactiva');
    }
    const g = await this.prisma.moduleGrant.upsert({
      where: { moduleCode_kind_ref: { moduleCode: code, kind: body.kind, ref: body.ref } },
      create: { moduleCode: code, kind: body.kind, ref: body.ref, includeChildren: body.includeChildren, createdById: u.id }, update: { includeChildren: body.includeChildren },
    });
    await this.audit.record({ actorId: u.id, action: 'module.grant.add', entity: 'ModuleGrant', entityId: g.id, diff: { code, kind: body.kind } });
    return { id: g.id };
  }

  async removeGrant(u: AuthUser, id: string) {
    this.requireManager(u);
    const g = await this.prisma.moduleGrant.findUnique({ where: { id } });
    if (!g) throw new NotFoundException();
    if (!this.canChange(u, this.def(g.moduleCode))) throw new ForbiddenException('Solo la administración de la plataforma cambia este módulo');
    await this.prisma.moduleGrant.delete({ where: { id } });
    await this.audit.record({ actorId: u.id, action: 'module.grant.remove', entity: 'ModuleGrant', entityId: id, diff: { code: g.moduleCode, kind: g.kind } });
    return { id };
  }
}

@Controller('api/v1')
export class ModulesController {
  constructor(private readonly access: ModuleAccessService, private readonly admin: ModuleAdminService) {}

  /** Menú y accesos rápidos de la persona conectada. */
  @Get('me/modules') mine(@CurrentUser() u: AuthUser) { return this.access.forUser(u); }

  @Get('admin/modules') list(@CurrentUser() u: AuthUser) { return this.admin.list(u); }
  @Get('admin/modules/options') options(@CurrentUser() u: AuthUser) { return this.admin.options(u); }
  @Patch('admin/modules/:code') @HttpCode(200) setting(@Param('code') code: string, @Body() body: unknown, @CurrentUser() u: AuthUser) { return this.admin.setting(u, code, parse(settingBody, body)); }
  @Post('admin/modules/:code/grants') @HttpCode(200) add(@Param('code') code: string, @Body() body: unknown, @CurrentUser() u: AuthUser) { return this.admin.addGrant(u, code, parse(grantBody, body)); }
  @Delete('admin/modules/grants/:id') remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.admin.removeGrant(u, id); }
}

@Global()
@Module({ controllers: [ModulesController], providers: [ModuleAccessService, ModuleAdminService, ModuleGuard], exports: [ModuleAccessService, ModuleGuard] })
export class CatalogModule {}
