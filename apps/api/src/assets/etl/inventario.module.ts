import { BadRequestException, Controller, HttpCode, Injectable, Module, Post, Query, UnprocessableEntityException, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import { RequireModule } from '../../catalog/modules.module';
import { AuthUser, CurrentUser, Roles, TI_STAFF } from '../../auth/auth';
import { PrismaService } from '../../prisma/prisma.service';
import { RecoveryService } from '../recovery.service';
import { Finding, PlannedAsset, PlannedPerson, SheetGrid, planInventario, slug } from './inventario-etl';
import { readWorkbook } from './xlsx-reader';

type Tx = Prisma.TransactionClient;
export type InvAction = 'crear' | 'actualizar' | 'sin_cambios' | 'completar';
export interface InvRow { key: string; category: string; model: string | null; custodian: string | null; action: InvAction; changes: string[] }

type Known = { id: string; run: string; fullName: string; active: boolean };
const tokens = (s: string) => slug(s).split(' ').filter((t) => t.length > 1);
const day = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/** Persona de la planilla -> usuario de la plataforma: por RUN y, si no, por nombre cuando es Ãºnico. */
function resolvePerson(p: PlannedPerson, byRun: Map<string, Known>, all: (Known & { tk: Set<string> })[]) {
  if (p.run && byRun.has(p.run)) return { user: byRun.get(p.run)!, how: 'run' as const };
  const want = tokens(p.name);
  if (want.length < 2) return { user: null, how: 'ninguno' as const };
  const hits = all.filter((u) => want.every((t) => u.tk.has(t)));
  if (hits.length === 1) return { user: hits[0], how: 'nombre' as const };
  return { user: null, how: hits.length > 1 ? ('ambiguo' as const) : ('ninguno' as const) };
}

@Injectable()
export class InventarioService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly recovery: RecoveryService) {}

  async run(grids: SheetGrid[], actor: AuthUser, dryRun: boolean) {
    const plan = planInventario(grids);
    const findings: Finding[] = [...plan.findings];
    const users = await this.prisma.user.findMany({ select: { id: true, run: true, fullName: true, active: true } });
    const byRun = new Map(users.map((u) => [u.run, u]));
    const all = users.map((u) => ({ ...u, tk: new Set(tokens(u.fullName)) }));
    const keyOf = (a: PlannedAsset) => (a.serial ? a.serial.toUpperCase() : a.externalKey);
    const serials = plan.assets.map((a) => a.serial?.toUpperCase()).filter((x): x is string => !!x);
    const keys = plan.assets.map((a) => a.externalKey).filter((x): x is string => !!x);
    const found = await this.prisma.asset.findMany({
      where: { OR: [{ serial: { in: serials, mode: 'insensitive' } }, { externalKey: { in: keys } }] },
      include: { assignments: { where: { endedAt: null } }, _count: { select: { items: true } } },
    });
    const existing = new Map<string, (typeof found)[number]>();
    for (const a of found) { if (a.serial) existing.set(a.serial.toUpperCase(), a); if (a.externalKey) existing.set(a.externalKey, a); }
    const invTaken = new Map((await this.prisma.asset.findMany({ where: { inventoryNumber: { not: null } }, select: { id: true, inventoryNumber: true } })).map((a) => [a.inventoryNumber!, a.id]));

    type Item = { p: PlannedAsset; ex?: (typeof found)[number]; userId: string | null; prev: { userId: string; until: string | null }[]; recoveryUser: { run: string | null; name: string; email: string | null } | null; action: InvAction; changes: string[] };
    const items: Item[] = [];
    for (const p of plan.assets) {
      const ref = p.serial ?? p.externalKey ?? p.key;
      const ex = existing.get(keyOf(p) ?? '');
      let userId: string | null = null;
      let recoveryUser: Item['recoveryUser'] = null;
      if (p.custodian) {
        const r = resolvePerson(p.custodian, byRun, all);
        if (r.user) {
          userId = r.user.id;
          if (r.how === 'nombre') findings.push({ severity: 'warning', code: 'CUSTODIO_POR_NOMBRE', message: `"${p.custodian.name}" se asociÃ³ por nombre con ${r.user.fullName}. Verifique.`, ref });
        } else if (p.recovery && p.custodian.run) recoveryUser = p.custodian;
        else findings.push({ severity: 'warning', code: r.how === 'ambiguo' ? 'CUSTODIO_AMBIGUO' : 'CUSTODIO_SIN_FICHA', message: `"${p.custodian.name}" no tiene ficha Ãºnica en la plataforma: el equipo queda sin asignar.`, ref });
      }
      const prev: Item['prev'] = [];
      for (const q of p.previous) {
        const r = resolvePerson(q, byRun, all);
        if (r.user && r.user.id !== userId) prev.push({ userId: r.user.id, until: q.until });
      }
      if (p.inventoryNumber && invTaken.has(p.inventoryNumber) && invTaken.get(p.inventoryNumber) !== ex?.id) {
        findings.push({ severity: 'warning', code: 'N_INVENTARIO_REPETIDO', message: `El NÂº de inventario ${p.inventoryNumber} ya pertenece a otro equipo: no se asigna.`, ref });
        p.inventoryNumber = null;
      }
      const changes = ex ? this.changes(p, ex, ex._count.items > 0, userId) : [];
      const action: InvAction = !ex ? 'crear' : ex._count.items > 0 && changes.length ? 'completar' : changes.length ? 'actualizar' : 'sin_cambios';
      items.push({ p, ex, userId, prev, recoveryUser, action, changes });
    }
    const rows: InvRow[] = items.map((i) => ({ key: i.p.serial ?? i.p.externalKey ?? i.p.key, category: i.p.category, model: i.p.model, custodian: i.p.custodian?.name ?? null, action: i.action, changes: i.changes }));
    const count = (a: InvAction) => rows.filter((r) => r.action === a).length;
    const summary = {
      ...plan.summary, errors: findings.filter((f) => f.severity === 'error').length, warnings: findings.filter((f) => f.severity === 'warning').length,
      crear: count('crear'), actualizar: count('actualizar'), completar: count('completar'), sin_cambios: count('sin_cambios'),
    };
    const result = { dryRun, applied: false, summary, findings: findings.map((f) => ({ ...f, ref: f.ref })), rows, acquisitions: plan.acquisitions.map((a) => ({ purchaseOrder: a.purchaseOrder, supplier: a.supplier })) };
    if (dryRun) return result;
    if (summary.errors) throw new UnprocessableEntityException({ code: 'ETL_HAS_ERRORS', message: 'Corrija los errores antes de importar', ...result });

    await this.prisma.$transaction(async (tx) => {
      const acq = new Map<string, string>();
      for (const a of plan.acquisitions) {
        const data = { orderDate: day(a.orderDate), supplier: a.supplier, supplierRun: a.supplierRun, dispatchGuide: a.dispatchGuide, dispatchDate: day(a.dispatchDate), subsidy: a.subsidy };
        acq.set(a.purchaseOrder, (await tx.assetAcquisition.upsert({ where: { purchaseOrder: a.purchaseOrder }, create: { purchaseOrder: a.purchaseOrder, ...data }, update: data })).id);
      }
      for (const i of items) await this.applyAsset(tx, i, acq, actor, byRun);
      await this.audit.record({ actorId: actor.id, action: 'inventory.import', entity: 'Asset', diff: summary as unknown as Prisma.InputJsonValue }, tx);
    }, { timeout: 120_000, maxWait: 10_000 });
    return { ...result, applied: true };
  }

  /** Campos que la planilla cambiarÃ­a. Con movimientos en la plataforma solo se completan los vacÃ­os. */
  private changes(p: PlannedAsset, ex: { [k: string]: unknown }, hasMovements: boolean, userId: string | null) {
    const want: Record<string, unknown> = {
      category: p.category, brand: p.brand, model: p.model, color: p.color, hostname: p.hostname, physicalStatus: p.physicalStatus, site: p.site, location: p.location,
      accessories: p.accessories, inventoryNumber: p.inventoryNumber, yearsInUse: p.yearsInUse, usefulLifeYears: p.usefulLifeYears, accountCode: p.accountCode, warranty: p.warranty,
    };
    const out: string[] = [];
    for (const [k, v] of Object.entries(want)) {
      if (v == null) continue;
      const cur = ex[k] ?? null;
      if (cur === v) continue;
      if (hasMovements && cur != null && cur !== '') continue;
      out.push(k);
    }
    if (p.deliveredAt && iso(ex.deliveredAt as Date | null) !== p.deliveredAt && !(hasMovements && ex.deliveredAt)) out.push('deliveredAt');
    if (p.purchaseValue != null && Number(ex.purchaseValue ?? NaN) !== p.purchaseValue && !(hasMovements && ex.purchaseValue != null)) out.push('purchaseValue');
    const cur = (ex.assignments as { userId: string }[] | undefined)?.[0]?.userId ?? null;
    if (!hasMovements && userId && cur !== userId) out.push('custodio');
    return out;
  }

  private async applyAsset(tx: Tx, i: { p: PlannedAsset; ex?: { id: string; _count: { items: number }; assignments: { id: string; userId: string }[] } & Record<string, unknown>; userId: string | null; prev: { userId: string; until: string | null }[]; recoveryUser: PlannedPerson | null }, acq: Map<string, string>, actor: AuthUser, byRun: Map<string, Known>) {
    const { p, ex } = i;
    const hasMov = !!ex && ex._count.items > 0;
    let userId = i.userId;
    if (!userId && i.recoveryUser?.run) {
      const u = byRun.get(i.recoveryUser.run) ?? (await tx.user.create({ data: { run: i.recoveryUser.run, fullName: i.recoveryUser.name, email: i.recoveryUser.email, active: false, source: 'inventario' } }));
      byRun.set(i.recoveryUser.run, { id: u.id, run: u.run, fullName: u.fullName, active: false });
      userId = u.id;
    }
    const data = {
      category: p.category, brand: p.brand, model: p.model, color: p.color, hostname: p.hostname, physicalStatus: p.physicalStatus, site: p.site, location: p.location,
      accessories: p.accessories, inventoryNumber: p.inventoryNumber, deliveredAt: day(p.deliveredAt), yearsInUse: p.yearsInUse, purchaseValue: p.purchaseValue,
      usefulLifeYears: p.usefulLifeYears, accountCode: p.accountCode, warranty: p.warranty, acquisitionId: p.purchaseOrder ? acq.get(p.purchaseOrder) ?? null : null,
    };
    let assetId: string;
    if (!ex) {
      assetId = (await tx.asset.create({ data: { ...data, serial: p.serial, externalKey: p.externalKey, operationalStatus: userId ? 'ASIGNADO' : p.operationalStatus === 'ASIGNADO' ? 'DISPONIBLE' : p.operationalStatus } })).id;
    } else {
      assetId = ex.id;
      const set: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(data)) {
        if (v == null) continue;
        if (hasMov && ex[k] != null && ex[k] !== '') continue;
        set[k] = v;
      }
      if (!hasMov) set.operationalStatus = userId ? 'ASIGNADO' : p.operationalStatus === 'ASIGNADO' ? 'DISPONIBLE' : p.operationalStatus;
      if (Object.keys(set).length) await tx.asset.update({ where: { id: assetId }, data: set as Prisma.AssetUncheckedUpdateInput });
    }
    if (hasMov) return; // la plataforma manda: no toca custodia de equipos con movimientos
    const open = ex?.assignments[0];
    if (userId && open?.userId !== userId) {
      if (open) await tx.assetAssignment.update({ where: { id: open.id }, data: { endedAt: day(p.deliveredAt) ?? new Date() } });
      await tx.assetAssignment.create({ data: { assetId, userId, startedAt: day(p.deliveredAt) ?? new Date() } });
    }
    for (const q of i.prev) {
      if (await tx.assetAssignment.findFirst({ where: { assetId, userId: q.userId }, select: { id: true } })) continue;
      const at = day(q.until) ?? new Date();
      await tx.assetAssignment.create({ data: { assetId, userId: q.userId, startedAt: at, endedAt: at } });
    }
    if (p.recovery && userId) await this.recovery.open(tx, { assetId, userId, reason: p.recovery.reason, source: 'CARGA', actorId: actor.id });
  }
}

@Controller('api/v1/assets/import')
@RequireModule('cargar_inventario')
export class InventarioController {
  constructor(private readonly svc: InventarioService) {}
  /** Multipart "file" (.xlsx, mÃ¡x. 5 MB). ?dryRun=true (por defecto) solo simula. */
  @Post() @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async run(@UploadedFile() f: Express.Multer.File | undefined, @Query('dryRun') dryRun: string | undefined, @CurrentUser() u: AuthUser) {
    if (!f?.buffer?.length) throw new BadRequestException('Adjunte el archivo de inventario (.xlsx)');
    if (f.buffer.subarray(0, 2).toString('latin1') !== 'PK') throw new BadRequestException('El archivo debe ser un Excel .xlsx');
    let grids: SheetGrid[];
    try { grids = await readWorkbook(f.buffer); } catch { throw new BadRequestException('No se pudo leer el Excel'); }
    return this.svc.run(grids, u, dryRun !== 'false');
  }
}

@Module({ controllers: [InventarioController], providers: [InventarioService] })
export class InventarioModule {}
