import { RecoveryService } from '../../assets/recovery.service';
import {
  BadRequestException, Controller, HttpCode, Injectable, Module, Post, Query, UnprocessableEntityException, UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { RoleName } from '@slep/shared';
import { decodeBook } from '../../attendance/libro-asistencia';
import { AuditService } from '../../audit/audit.service';
import { RequireModule } from '../../catalog/modules.module';
import { AuthUser, CurrentUser, Roles } from '../../auth/auth';
import { maskRun } from '../../documents/signature-common';
import { PrismaService } from '../../prisma/prisma.service';
import { Finding, PlannedPerson, planOrganigrama } from './organigrama-etl';
import { OrgTransferController, OrgTransferService } from './org-transfer';

type Tx = Prisma.TransactionClient;
export type EtlAction = 'crear' | 'actualizar' | 'sin_cambios' | 'desactivar' | 'omitido';
export interface EtlRow { run: string; fullName: string; action: EtlAction; changes: string[] }

const dateIso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const sameArray = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

const userInclude = { roles: { where: { orgUnitId: null } }, memberships: { include: { orgUnit: true } }, manager: { select: { run: true, source: true, manager: { select: { run: true } } } } } satisfies Prisma.UserInclude;
type ExistingUser = Prisma.UserGetPayload<{ include: typeof userInclude }>;
/** Quien depende de un cargo vacante (subrogado en la plataforma) conserva ese cargo mientras el archivo siga indicando como jefatura a quien está sobre el cargo. */
export const keepsVacantPost = (u: ExistingUser | undefined, managerRun: string | null) => !!u?.manager && u.manager.source === 'cargo' && (u.manager.manager?.run ?? null) === managerRun;

/** Campos de ficha que el archivo de GDP fija (siempre que el archivo los informe). Devuelve los que cambian. */
function scalarChanges(p: PlannedPerson, u: ExistingUser | undefined) {
  const want: Record<string, unknown> = {
    fullName: p.fullName, ...(p.email ? { email: p.email } : {}), ...(p.position ? { position: p.position } : {}), active: p.active,
    extraPositions: p.extraPositions, gender: p.gender, initials: p.initials, employeeType: p.employeeType, escalafon: p.escalafon, legalStatus: p.legalStatus,
    grade: p.grade, workdayHours: p.workdayHours, contractStart: p.contractStart ? new Date(p.contractStart) : null, contractEnd: p.contractEnd ? new Date(p.contractEnd) : null,
    bienniums: p.bienniums, bienniumsDate: p.bienniumsDate ? new Date(p.bienniumsDate) : null, hrNotes: p.hrNotes,
    externalRrhhId: p.externalRrhhId, externalSimpleId: p.externalSimpleId,
  };
  const data: Record<string, unknown> = {};
  const changed: string[] = [];
  for (const [k, v] of Object.entries(want)) {
    const cur = u ? (u as unknown as Record<string, unknown>)[k] : undefined;
    const same = v instanceof Date || cur instanceof Date ? dateIso(v as Date | null) === dateIso(cur as Date | null) : Array.isArray(v) ? sameArray(v as string[], (cur as string[] | undefined) ?? []) : (v ?? null) === (cur ?? null);
    if (!u || !same) { data[k] = v; if (u) changed.push(k); }
  }
  return { data, changed };
}

@Injectable()
export class OrgEtlService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly recovery: RecoveryService) {}

  /** Calcula qué haría la carga contra la base actual, sin escribir nada. */
  private async diff(files: { funcionarios: string; areaUsuarios?: string; rutas?: string }, actor: AuthUser) {
    const plan = planOrganigrama(files);
    const findings: Finding[] = [...plan.findings];
    const runs = plan.people.map((p) => p.run);
    const existing = new Map((await this.prisma.user.findMany({ where: { run: { in: runs } }, include: userInclude })).map((u) => [u.run, u]));
    const planned = new Set(runs);

    // Jefaturas que apuntan a alguien fuera del archivo: deben existir ya en la plataforma.
    const outside = [...new Set(plan.people.map((p) => p.managerRun).filter((r): r is string => !!r && !planned.has(r)))];
    const known = new Set((await this.prisma.user.findMany({ where: { run: { in: outside } }, select: { run: true } })).map((u) => u.run));
    for (const r of outside) if (!known.has(r)) findings.push({ severity: 'error', code: 'JEFATURA_INEXISTENTE', message: 'Una jefatura no está en el archivo ni en la plataforma', run: maskRun(r) });

    const rows: EtlRow[] = [];
    for (const p of plan.people) {
      const u = existing.get(p.run);
      const { changed } = scalarChanges(p, u);
      const extra: string[] = [];
      if (u) {
        const unit = p.unitCode ? plan.units.find((x) => x.code === p.unitCode) : undefined;
        if (unit && u.memberships[0]?.orgUnit.code !== unit.code && u.memberships[0]?.orgUnit.name !== unit.name) extra.push('unidad');
        if ((u.manager?.run ?? null) !== p.managerRun && !keepsVacantPost(u, p.managerRun)) extra.push('jefatura');
        const have = new Set(u.roles.map((r) => r.role));
        if (p.roles.some((r) => !have.has(r))) extra.push('roles');
      }
      let action: EtlAction = !u ? 'crear' : changed.length || extra.length ? 'actualizar' : 'sin_cambios';
      if (u && u.active && !p.active) {
        if (u.id === actor.id || u.roles.some((r) => r.role === 'ADMIN_PLATAFORMA')) {
          findings.push({ severity: 'warning', code: 'ADMIN_NO_DESACTIVADO', message: 'Figura inactiva en el archivo pero es administrador: no se desactiva', run: maskRun(p.run) });
          action = 'omitido';
        } else action = 'desactivar';
      }
      rows.push({ run: maskRun(p.run), fullName: p.fullName, action, changes: [...changed, ...extra] });
    }
    const missingFromFile = await this.prisma.user.count({ where: { run: { notIn: runs }, active: true } });
    if (missingFromFile) findings.push({ severity: 'info', code: 'FUERA_DEL_ARCHIVO', message: `${missingFromFile} usuario(s) activos de la plataforma no están en el archivo; no se modifican` });

    const count = (a: EtlAction) => rows.filter((r) => r.action === a).length;
    const summary = {
      ...plan.summary, errors: findings.filter((f) => f.severity === 'error').length, warnings: findings.filter((f) => f.severity === 'warning').length,
      crear: count('crear'), actualizar: count('actualizar'), sin_cambios: count('sin_cambios'), desactivar: count('desactivar'), omitido: count('omitido'),
    };
    return { plan, findings, rows, summary, existing };
  }

  async run(files: { funcionarios: string; areaUsuarios?: string; rutas?: string }, actor: AuthUser, dryRun: boolean) {
    let d: Awaited<ReturnType<OrgEtlService['diff']>>;
    try { d = await this.diff(files, actor); } catch (e) { throw new BadRequestException((e as Error).message); }
    const result = { dryRun, applied: false, summary: d.summary, findings: d.findings, units: d.plan.units.map((u) => ({ code: u.code, name: u.name, kind: u.kind })), rows: d.rows };
    if (dryRun) return result;
    if (d.summary.errors) throw new UnprocessableEntityException({ code: 'ETL_HAS_ERRORS', message: 'Corrija los errores antes de importar', ...result });

    await this.prisma.$transaction(async (tx) => {
      const unitId = await this.applyUnits(tx, d.plan.units);
      const ids = new Map<string, string>();
      for (const [i, p] of d.plan.people.entries()) ids.set(p.run, await this.applyPerson(tx, p, d.existing.get(p.run), d.rows[i].action, unitId, actor));
      // Segunda pasada: jefaturas (pueden apuntar a personas que se crean más abajo) y responsables de unidad.
      for (const p of d.plan.people) {
        if (keepsVacantPost(d.existing.get(p.run), p.managerRun)) continue;
        const managerId = p.managerRun ? (ids.get(p.managerRun) ?? (await tx.user.findUnique({ where: { run: p.managerRun }, select: { id: true } }))?.id ?? null) : null;
        await tx.user.update({ where: { id: ids.get(p.run)! }, data: { managerId } });
      }
      for (const u of d.plan.units) {
        const responsibleId = u.responsibleRun ? ids.get(u.responsibleRun) ?? null : null;
        await tx.orgUnit.update({ where: { id: unitId.get(u.code)! }, data: { responsibleId } });
        if (responsibleId) await tx.orgMembership.updateMany({ where: { orgUnitId: unitId.get(u.code)!, userId: responsibleId }, data: { isHead: true } });
      }
      for (const [i, p] of d.plan.people.entries()) if (d.rows[i].action === 'desactivar') await this.recovery.openForUser(tx, ids.get(p.run)!, 'DESVINCULACION', actor.id);
      await this.audit.record({ actorId: actor.id, action: 'org.etl.apply', entity: 'User', diff: d.summary as unknown as Prisma.InputJsonValue }, tx);
    }, { timeout: 120_000, maxWait: 10_000 });
    return { ...result, applied: true };
  }

  private async applyUnits(tx: Tx, units: { code: string; name: string; kind: string; parentCode: string | null }[]) {
    const ids = new Map<string, string>();
    for (const u of units) {
      const found = (await tx.orgUnit.findUnique({ where: { code: u.code } })) ?? (await tx.orgUnit.findFirst({ where: { name: u.name, code: null } }));
      const row = found
        ? await tx.orgUnit.update({ where: { id: found.id }, data: { code: u.code, name: u.name, kind: u.kind } })
        : await tx.orgUnit.create({ data: { code: u.code, name: u.name, kind: u.kind } });
      ids.set(u.code, row.id);
    }
    for (const u of units) if (u.parentCode) await tx.orgUnit.update({ where: { id: ids.get(u.code)! }, data: { parentId: ids.get(u.parentCode)! } });
    return ids;
  }

  private async applyPerson(tx: Tx, p: PlannedPerson, u: ExistingUser | undefined, action: EtlAction | undefined, unitId: Map<string, string>, actor: AuthUser) {
    const { data } = scalarChanges(p, u);
    if (u && (action === 'omitido' || u.id === actor.id)) delete data.active; // nunca desactiva a un administrador ni a quien ejecuta la carga
    let id: string;
    if (!u) id = (await tx.user.create({ data: { ...(data as Prisma.UserUncheckedCreateInput), run: p.run, source: 'gdp', lastSyncedAt: new Date() } })).id;
    else { id = u.id; await tx.user.update({ where: { id }, data: { ...(data as Prisma.UserUncheckedUpdateInput), source: 'gdp', lastSyncedAt: new Date() } }); }
    const target = p.unitCode ? unitId.get(p.unitCode) : undefined;
    if (target && u?.memberships[0]?.orgUnitId !== target) {
      await tx.orgMembership.deleteMany({ where: { userId: id } });
      await tx.orgMembership.create({ data: { userId: id, orgUnitId: target, isHead: p.isHead } });
    } else if (target && p.isHead) await tx.orgMembership.updateMany({ where: { userId: id, orgUnitId: target }, data: { isHead: true } });
    // Solo agrega roles; nunca quita los que ya tiene (administración, TI, Gestión de Personas...).
    const have = new Set((u?.roles ?? []).map((r) => r.role));
    const add = p.roles.filter((r: RoleName) => !have.has(r));
    if (add.length) await tx.userRole.createMany({ data: add.map((role) => ({ userId: id, role })), skipDuplicates: true });
    return id;
  }
}

@Controller('api/v1/admin/org-etl')
@RequireModule('organigrama')
export class OrgEtlController {
  constructor(private readonly svc: OrgEtlService) {}

  /** Archivos multipart: "funcionarios" (obligatorio), "area_usuarios" y "rutas" (opcionales). ?dryRun=true (por defecto) solo simula. */
  @Post() @HttpCode(200)
  @UseInterceptors(FileFieldsInterceptor([{ name: 'funcionarios', maxCount: 1 }, { name: 'area_usuarios', maxCount: 1 }, { name: 'rutas', maxCount: 1 }], { limits: { fileSize: 3 * 1024 * 1024 } }))
  run(
    @UploadedFiles() files: { funcionarios?: Express.Multer.File[]; area_usuarios?: Express.Multer.File[]; rutas?: Express.Multer.File[] },
    @Query('dryRun') dryRun: string | undefined, @CurrentUser() u: AuthUser,
  ) {
    const f = files?.funcionarios?.[0];
    if (!f?.buffer?.length) throw new BadRequestException('Adjunte el archivo de funcionarios');
    const text = (x?: Express.Multer.File[]) => (x?.[0]?.buffer?.length ? decodeBook(x[0].buffer) : undefined);
    return this.svc.run({ funcionarios: decodeBook(f.buffer), areaUsuarios: text(files.area_usuarios), rutas: text(files.rutas) }, u, dryRun !== 'false');
  }
}

@Module({ controllers: [OrgEtlController, OrgTransferController], providers: [OrgEtlService, OrgTransferService] })
export class OrgEtlModule {}
