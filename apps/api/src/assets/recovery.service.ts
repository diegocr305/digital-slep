import { BadRequestException, Body, ConflictException, Controller, Get, Global, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { parse } from '../common/zod';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser, Roles, TI_STAFF } from '../auth/auth';
import { PrismaService } from '../prisma/prisma.service';

type Tx = Prisma.TransactionClient;
/** Días para recuperar un equipo desde que se detecta; avisos 7, 3 y 1 día antes. */
export const RECOVERY_DAYS = 30;
export const RECOVERY_STATUSES = ['ABIERTO', 'RECUPERADO', 'NO_RECUPERABLE'] as const;

/**
 * Equipos que siguen en poder de personas desvinculadas. Se abre solo cuando se desactiva a una persona con equipos
 * (carga del organigrama, edición de usuario, desvinculación registrada por Gestión de Personas) o al cargar el inventario,
 * y también con una revisión (sweep) que cruza usuarios inactivos con asignaciones vigentes.
 */
@Injectable()
export class RecoveryService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** Abre el caso si no hay uno abierto para ese equipo. Devuelve true si lo creó. */
  async open(tx: Tx, a: { assetId: string; userId: string; reason?: string | null; source: 'CARGA' | 'DESVINCULACION'; actorId?: string | null }) {
    if (await tx.equipmentRecovery.findFirst({ where: { assetId: a.assetId, status: 'ABIERTO' }, select: { id: true } })) return false;
    const [asset, user] = await Promise.all([tx.asset.findUniqueOrThrow({ where: { id: a.assetId } }), tx.user.findUniqueOrThrow({ where: { id: a.userId } })]);
    const dueAt = new Date(Date.now() + RECOVERY_DAYS * 86_400_000);
    const c = await tx.case.create({
      data: { module: 'EQUIPAMIENTO', kind: 'RECUPERACION_EQUIPO', status: 'ABIERTO', title: `Recuperar ${asset.category} ${asset.serial ?? asset.externalKey ?? ''} de ${user.fullName}`.replace(/\s+/g, ' ').trim(), reference: asset.serial ?? asset.externalKey },
    });
    await tx.deadline.create({ data: { caseId: c.id, label: 'Recuperar equipo', dueAt, alertDaysBefore: [7, 3, 1] } });
    const rec = await tx.equipmentRecovery.create({ data: { assetId: a.assetId, userId: a.userId, caseId: c.id, reason: a.reason ?? null, source: a.source, dueAt } });
    await this.audit.record({ actorId: a.actorId ?? null, action: 'recovery.open', entity: 'EquipmentRecovery', entityId: rec.id, diff: { assetId: a.assetId, source: a.source } }, tx);
    return true;
  }

  /** Abre un caso por cada equipo que la persona aún tiene a su nombre. */
  async openForUser(tx: Tx, userId: string, source: 'CARGA' | 'DESVINCULACION', actorId?: string | null) {
    const held = await tx.assetAssignment.findMany({ where: { userId, endedAt: null }, select: { assetId: true } });
    let opened = 0;
    for (const h of held) if (await this.open(tx, { assetId: h.assetId, userId, source, actorId, reason: 'Desvinculación' })) opened++;
    return opened;
  }

  /** Revisión: personas inactivas con equipos a su nombre y sin caso abierto. */
  async sweep(actor?: AuthUser) {
    const rows = await this.prisma.assetAssignment.findMany({ where: { endedAt: null, user: { active: false } }, select: { userId: true } });
    const ids = [...new Set(rows.map((r) => r.userId))];
    let opened = 0;
    await this.prisma.$transaction(async (tx) => { for (const id of ids) opened += await this.openForUser(tx, id, 'DESVINCULACION', actor?.id); });
    return { usuariosRevisados: ids.length, casosAbiertos: opened };
  }

  async summary() {
    const [open, overdue] = await Promise.all([
      this.prisma.equipmentRecovery.count({ where: { status: 'ABIERTO' } }),
      this.prisma.equipmentRecovery.count({ where: { status: 'ABIERTO', dueAt: { lt: new Date() } } }),
    ]);
    return { open, overdue };
  }

  async list(q: { status?: string; query?: string; page?: number }) {
    const where: Prisma.EquipmentRecoveryWhereInput = {};
    where.status = (RECOVERY_STATUSES as readonly string[]).includes(q.status ?? '') ? q.status : 'ABIERTO';
    if (q.query?.trim()) {
      const s = q.query.trim();
      where.OR = [{ user: { fullName: { contains: s, mode: 'insensitive' } } }, { asset: { serial: { contains: s, mode: 'insensitive' } } }, { asset: { hostname: { contains: s, mode: 'insensitive' } } }];
    }
    const page = Math.max(1, Number(q.page) || 1);
    const [total, rows] = await Promise.all([
      this.prisma.equipmentRecovery.count({ where }),
      this.prisma.equipmentRecovery.findMany({
        where, orderBy: { openedAt: 'asc' }, skip: (page - 1) * 25, take: 25,
        include: { asset: { select: { id: true, category: true, brand: true, model: true, serial: true, hostname: true, site: true } }, user: { select: { id: true, fullName: true, email: true, active: true, position: true } } },
      }),
    ]);
    const now = Date.now();
    return {
      total, page, pageSize: 25,
      data: rows.map((r) => ({
        id: r.id, status: r.status, source: r.source, reason: r.reason, openedAt: r.openedAt, dueAt: r.dueAt, resolvedAt: r.resolvedAt, notes: r.notes,
        overdue: r.status === 'ABIERTO' && !!r.dueAt && r.dueAt.getTime() < now, asset: r.asset, user: r.user,
      })),
    };
  }

  async resolve(id: string, status: 'RECUPERADO' | 'NO_RECUPERABLE', notes: string | undefined, actor: AuthUser) {
    const rec = await this.prisma.equipmentRecovery.findUnique({ where: { id } });
    if (!rec) throw new NotFoundException();
    if (rec.status !== 'ABIERTO') throw new ConflictException('El caso ya está cerrado');
    if (status === 'NO_RECUPERABLE' && (notes ?? '').trim().length < 10) throw new BadRequestException('Indique el motivo (mínimo 10 caracteres)');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.equipmentRecovery.update({ where: { id }, data: { status, resolvedAt: now, resolvedById: actor.id, notes: notes?.trim() || null } });
      await tx.assetAssignment.updateMany({ where: { assetId: rec.assetId, userId: rec.userId, endedAt: null }, data: { endedAt: now } });
      await tx.asset.update({ where: { id: rec.assetId }, data: { operationalStatus: status === 'RECUPERADO' ? 'DISPONIBLE' : 'BAJA' } });
      if (rec.caseId) {
        await tx.case.update({ where: { id: rec.caseId }, data: { status: 'CERRADO', closedAt: now } });
        await tx.deadline.updateMany({ where: { caseId: rec.caseId }, data: { status: status === 'RECUPERADO' ? 'CUMPLIDO' : 'CANCELADO' } });
      }
      await this.audit.record({ actorId: actor.id, action: status === 'RECUPERADO' ? 'recovery.recovered' : 'recovery.unrecoverable', entity: 'EquipmentRecovery', entityId: id, diff: { assetId: rec.assetId } }, tx);
    });
    return { id, status };
  }

  /** Desvinculación registrada por Gestión de Personas: desactiva a la persona y abre los casos de sus equipos. */
  async offboard(userId: string, actor: AuthUser) {
    if (userId === actor.id) throw new ConflictException('No puede desvincularse a sí mismo');
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { roles: { where: { orgUnitId: null } } } });
    if (!user) throw new NotFoundException();
    if (user.roles.some((r) => r.role === 'ADMIN_PLATAFORMA')) throw new ConflictException('No se puede desvincular a un administrador de plataforma desde aquí');
    let opened = 0;
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { active: false } });
      opened = await this.openForUser(tx, userId, 'DESVINCULACION', actor.id);
      await this.audit.record({ actorId: actor.id, action: 'user.offboard', entity: 'User', entityId: userId, diff: { equiposPorRecuperar: opened } }, tx);
    });
    return { userId, equiposPorRecuperar: opened };
  }
}

const RECOVERY_ROLES = [...TI_STAFF, 'GESTION_PERSONAS'] as const;
const resolveBody = z.object({ status: z.enum(['RECUPERADO', 'NO_RECUPERABLE']), notes: z.string().trim().max(1000).optional() });
const offboardBody = z.object({ userId: z.string().uuid() });

@Controller('api/v1/recoveries')
@Roles(...RECOVERY_ROLES)
export class RecoveryController {
  constructor(private readonly svc: RecoveryService) {}
  @Get() list(@Query() q: { status?: string; query?: string; page?: number }) { return this.svc.list(q); }
  @Get('summary') summary() { return this.svc.summary(); }
  @Post('sweep') @HttpCode(200) sweep(@CurrentUser() u: AuthUser) { return this.svc.sweep(u); }
  @Post('offboard') @HttpCode(200) offboard(@Body() body: unknown, @CurrentUser() u: AuthUser) { return this.svc.offboard(parse(offboardBody, body).userId, u); }
  @Post(':id/resolve') @HttpCode(200)
  resolve(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = parse(resolveBody, body);
    return this.svc.resolve(id, b.status, b.notes, u);
  }
}
@Global()
@Module({ controllers: [RecoveryController], providers: [RecoveryService], exports: [RecoveryService] })
export class RecoveryModule {}
