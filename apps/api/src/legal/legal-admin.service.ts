import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { LEGAL_MODULES, LEGAL_MODULE_LABEL, LEGAL_MODULE_OF_TYPE, LEGAL_TEMPLATE_VARS, LEGAL_TYPES, LegalModule, LegalType, isRich, sanitizeRich } from '@slep/shared';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth';
import { parse } from '../common/zod';
import { PrismaService } from '../prisma/prisma.service';
import { LEGAL_TEMPLATE_SEEDS } from './legal.templates';

const modulesBody = z.array(z.enum(LEGAL_MODULES)).max(LEGAL_MODULES.length);
const templateBody = z.object({
  code: z.string().trim().regex(/^[a-z][a-z0-9_]{1,40}$/, 'El código usa minúsculas, números y guion bajo').optional(), name: z.string().trim().min(3).max(120), folder: z.string().trim().max(60).optional().transform((v) => v || null),
  types: z.array(z.enum(LEGAL_TYPES)).min(1), body: z.string().trim().min(10).max(120_000), active: z.boolean().default(true),
});

/**
 * Administración de Jurídica: el equipo con su perfil genérico, los submódulos que ve cada persona, qué submódulos están encendidos y las plantillas.
 * Usa el catálogo de módulos de la plataforma: un submódulo «habilitado» es un acceso por persona (ModuleGrant) o el módulo encendido.
 */
@Injectable()
export class LegalAdminService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}
  private isPlatformAdmin(u: AuthUser) { return u.roles.includes('ADMIN_PLATAFORMA'); }

  async overview() {
    const users = await this.prisma.user.findMany({
      where: { active: true, roles: { some: { role: { in: ['JURIDICA', 'JURIDICA_ADMIN'] } } } },
      select: { id: true, run: true, fullName: true, position: true, email: true, roles: { select: { role: true } } }, orderBy: { fullName: 'asc' },
    });
    const grants = await this.prisma.moduleGrant.findMany({ where: { kind: 'USER', moduleCode: { in: [...LEGAL_MODULES] }, ref: { in: users.map((x) => x.id) } } });
    const settings = await this.prisma.moduleSetting.findMany({ where: { code: { in: [...LEGAL_MODULES] } } });
    const counts = await this.prisma.legalCase.groupBy({ by: ['type'], where: { closedAt: null }, _count: true });
    return {
      modules: LEGAL_MODULES.map((code) => ({ code, name: LEGAL_MODULE_LABEL[code], enabled: settings.find((s) => s.code === code)?.enabled ?? true, openCases: counts.filter((c) => LEGAL_TYPES.some((t) => t === c.type) && moduleOf(c.type) === code).reduce((n, c) => n + c._count, 0) })),
      team: users.map((x) => ({
        id: x.id, run: x.run, fullName: x.fullName, position: x.position, email: x.email, admin: x.roles.some((r) => r.role === 'JURIDICA_ADMIN'),
        modules: LEGAL_MODULES.filter((m) => grants.some((g) => g.ref === x.id && g.moduleCode === m)),
      })),
      vars: LEGAL_TEMPLATE_VARS,
    };
  }

  /** Suma a una persona al equipo de Jurídica con el perfil genérico y los submódulos que verá. */
  async addMember(u: AuthUser, raw: unknown) {
    const b = parse(z.object({ userId: z.string().uuid(), modules: modulesBody, admin: z.boolean().default(false) }), raw);
    if (b.admin && !this.isPlatformAdmin(u)) throw new ForbiddenException('Solo la administración de la plataforma designa a quien administra Jurídica');
    const target = await this.prisma.user.findUnique({ where: { id: b.userId }, include: { roles: true } });
    if (!target || !target.active) throw new NotFoundException('La persona no existe o está inactiva');
    if (target.roles.some((r) => r.role === 'ESTABLECIMIENTO')) throw new BadRequestException('El personal de establecimientos no integra Jurídica');
    await this.prisma.$transaction(async (tx) => {
      for (const role of b.admin ? ['JURIDICA', 'JURIDICA_ADMIN'] : ['JURIDICA']) {
        if (!target.roles.some((r) => r.role === role && !r.orgUnitId)) await tx.userRole.create({ data: { userId: target.id, role } });
      }
      await this.setGrants(tx, target.id, b.modules, u.id);
      await this.audit.record({ actorId: u.id, action: 'legal.team.add', entity: 'User', entityId: target.id, diff: { modules: b.modules, admin: b.admin } }, tx);
    });
    return this.overview();
  }
  async updateMember(u: AuthUser, userId: string, raw: unknown) {
    const b = parse(z.object({ modules: modulesBody }), raw);
    const target = await this.prisma.user.findUnique({ where: { id: userId }, include: { roles: true } });
    if (!target || !target.roles.some((r) => r.role === 'JURIDICA' || r.role === 'JURIDICA_ADMIN')) throw new NotFoundException();
    await this.prisma.$transaction(async (tx) => {
      await this.setGrants(tx, userId, b.modules, u.id);
      await this.audit.record({ actorId: u.id, action: 'legal.team.modules', entity: 'User', entityId: userId, diff: { modules: b.modules } }, tx);
    });
    return this.overview();
  }
  async removeMember(u: AuthUser, userId: string) {
    const target = await this.prisma.user.findUnique({ where: { id: userId }, include: { roles: true } });
    if (!target || !target.roles.some((r) => r.role === 'JURIDICA' || r.role === 'JURIDICA_ADMIN')) throw new NotFoundException();
    const wasAdmin = target.roles.some((r) => r.role === 'JURIDICA_ADMIN');
    if (wasAdmin && !this.isPlatformAdmin(u)) throw new ForbiddenException('Solo la administración de la plataforma quita a quien administra Jurídica');
    if (userId === u.id && wasAdmin) throw new ConflictException('No puede quitarse a sí mismo la administración de Jurídica');
    await this.prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId, role: { in: ['JURIDICA', 'JURIDICA_ADMIN'] } } });
      // Conserva el acceso a los submódulos que aún necesita por expedientes en los que interviene.
      const keep = new Set<string>();
      const active = await tx.legalAccess.findMany({ where: { userId, toAt: null }, select: { case: { select: { type: true } } } });
      for (const a of active) keep.add(moduleOf(a.case.type));
      await tx.moduleGrant.deleteMany({ where: { kind: 'USER', ref: userId, moduleCode: { in: LEGAL_MODULES.filter((m) => !keep.has(m)) } } });
      await this.audit.record({ actorId: u.id, action: 'legal.team.remove', entity: 'User', entityId: userId }, tx);
    });
    return this.overview();
  }
  private async setGrants(tx: Pick<PrismaService, 'moduleGrant' | 'legalAccess'>, userId: string, modules: LegalModule[], by: string) {
    const current = await tx.moduleGrant.findMany({ where: { kind: 'USER', ref: userId, moduleCode: { in: [...LEGAL_MODULES] } } });
    const active = await tx.legalAccess.findMany({ where: { userId, toAt: null }, select: { case: { select: { type: true } } } });
    const keep = new Set<string>(active.map((a) => moduleOf(a.case.type)));
    for (const m of modules) if (!current.some((g) => g.moduleCode === m)) await tx.moduleGrant.create({ data: { moduleCode: m, kind: 'USER', ref: userId, createdById: by } });
    for (const g of current) if (!modules.includes(g.moduleCode as LegalModule) && !keep.has(g.moduleCode)) await tx.moduleGrant.delete({ where: { id: g.id } });
  }

  /** Enciende o apaga un submódulo para todas las personas. */
  async setModule(u: AuthUser, code: string, raw: unknown) {
    const b = parse(z.object({ enabled: z.boolean() }), raw);
    if (!LEGAL_MODULES.includes(code as LegalModule)) throw new NotFoundException();
    await this.prisma.moduleSetting.upsert({ where: { code }, create: { code, enabled: b.enabled, updatedById: u.id }, update: { enabled: b.enabled, updatedById: u.id } });
    await this.audit.record({ actorId: u.id, action: 'legal.module', entity: 'ModuleSetting', diff: { code, enabled: b.enabled } });
    return this.overview();
  }

  // ---------- plantillas ----------
  async templates() {
    return this.prisma.legalTemplate.findMany({ orderBy: [{ folder: 'asc' }, { name: 'asc' }] });
  }
  async saveTemplate(u: AuthUser, raw: unknown, id?: string) {
    const b = parse(templateBody, raw);
    // Las plantillas con formato se guardan saneadas; las antiguas, en texto plano, se conservan hasta que se editen.
    if (isRich(b.body)) b.body = sanitizeRich(b.body);
    if (id) {
      const cur = await this.prisma.legalTemplate.findUnique({ where: { id } });
      if (!cur) throw new NotFoundException();
      // El código no cambia: los documentos ya generados lo conservan. Si cambia el texto, sube la versión.
      const changed = cur.body !== b.body;
      await this.prisma.legalTemplate.update({ where: { id }, data: { name: b.name, folder: b.folder, types: b.types, body: b.body, active: b.active, version: changed ? { increment: 1 } : undefined, updatedById: u.id } });
      await this.audit.record({ actorId: u.id, action: 'legal.template.update', entity: 'LegalTemplate', entityId: id, diff: { versionUp: changed } });
      return { id };
    }
    if (!b.code) throw new BadRequestException('Indique el código de la plantilla');
    if (await this.prisma.legalTemplate.findUnique({ where: { code: b.code } })) throw new ConflictException('Ya existe una plantilla con ese código');
    const t = await this.prisma.legalTemplate.create({ data: { code: b.code, name: b.name, folder: b.folder, types: b.types, body: b.body, active: b.active, updatedById: u.id } });
    await this.audit.record({ actorId: u.id, action: 'legal.template.create', entity: 'LegalTemplate', entityId: t.id });
    return { id: t.id };
  }
  /** Carga las plantillas iniciales que falten. No pisa las que Jurídica ya editó. */
  async defaults(u: AuthUser) {
    let created = 0;
    for (const s of LEGAL_TEMPLATE_SEEDS) {
      if (await this.prisma.legalTemplate.findUnique({ where: { code: s.code } })) continue;
      await this.prisma.legalTemplate.create({ data: { code: s.code, name: s.name, folder: s.folder, types: s.types, body: s.body, updatedById: u.id } });
      created++;
    }
    await this.audit.record({ actorId: u.id, action: 'legal.templates.defaults', entity: 'LegalTemplate', diff: { created } });
    return { created, total: LEGAL_TEMPLATE_SEEDS.length };
  }
}

const moduleOf = (type: string): LegalModule => LEGAL_MODULE_OF_TYPE[type as LegalType];
