import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { AuthUser, CurrentUser, READ_ALL, hasAny } from '../auth/auth';
import { PrismaService } from '../prisma/prisma.service';

const PENDING_MOVEMENT = ['BORRADOR', 'OBSERVADO', 'EN_REVISION', 'LISTO_PARA_FIRMA', 'FIRMA_EN_PROCESO', 'INCIDENCIA_FIRMA'];

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async forUser(user: AuthUser) {
    const now = new Date();
    const in7 = new Date(now.getTime() + 7 * 864e5);

    // Lo propio de cada funcionario: equipos bajo su custodia y sus actas.
    const [myAssets, myMovements, pendingSignatures] = await Promise.all([
      this.prisma.asset.findMany({
        where: { assignments: { some: { endedAt: null, userId: user.id } } },
        select: { id: true, category: true, brand: true, model: true, serial: true, inventoryNumber: true },
        orderBy: { category: 'asc' },
      }),
      this.prisma.movement.findMany({
        where: { recipientId: user.id }, orderBy: { createdAt: 'desc' }, take: 10,
        select: { id: true, type: true, status: true, createdAt: true },
      }),
      // Actas que esperan la firma electrónica simple de este usuario.
      this.prisma.signatureSigner.findMany({
        where: { userId: user.id, status: 'PENDIENTE', request: { provider: 'FES', status: 'PENDIENTE' } },
        select: { id: true, role: true, request: { select: { document: { select: { createdAt: true, case: { select: { movement: { select: { id: true, type: true, recipientName: true } } } } } } } } },
      }),
    ]);
    const mine = {
      assets: myAssets,
      movements: myMovements,
      pendingSignatures: pendingSignatures.map((s) => ({ id: s.id, role: s.role, since: s.request.document.createdAt, movement: s.request.document.case.movement })),
    };
    if (!hasAny(user, READ_ALL)) return { scope: 'personal' as const, mine };

    const [byStatus, byReconciliation, pendingMovements, loansDueSoon, loansOverdue, openTasks] = await Promise.all([
      this.prisma.asset.groupBy({ by: ['operationalStatus'], _count: { _all: true } }),
      this.prisma.asset.groupBy({ by: ['reconciliation'], _count: { _all: true } }),
      this.prisma.movement.groupBy({ by: ['status'], where: { status: { in: PENDING_MOVEMENT } }, _count: { _all: true } }),
      this.prisma.deadline.findMany({
        where: { status: 'VIGENTE', dueAt: { gte: now, lte: in7 }, case: { module: 'EQUIPAMIENTO' } },
        include: { case: { select: { movement: { select: { id: true, recipientName: true } } } } }, orderBy: { dueAt: 'asc' }, take: 20,
      }),
      this.prisma.deadline.findMany({
        where: { status: 'VIGENTE', dueAt: { lt: now }, case: { module: 'EQUIPAMIENTO' } },
        include: { case: { select: { movement: { select: { id: true, recipientName: true } } } } }, orderBy: { dueAt: 'asc' }, take: 20,
      }),
      this.prisma.caseTask.findMany({
        where: { status: { in: ['PENDIENTE', 'EN_CURSO'] }, case: { module: 'EQUIPAMIENTO' } },
        include: { case: { select: { movement: { select: { id: true, recipientName: true } } } } }, orderBy: { createdAt: 'asc' }, take: 20,
      }),
    ]);
    const count = <K extends string>(rows: ({ _count: { _all: number } } & Record<K, string>)[], key: K) =>
      Object.fromEntries(rows.map((r) => [r[key], r._count._all])) as Record<string, number>;
    const deadline = (d: (typeof loansDueSoon)[number]) => ({ id: d.id, label: d.label, dueAt: d.dueAt, movementId: d.case.movement?.id, recipientName: d.case.movement?.recipientName });

    return {
      scope: 'institucional' as const,
      mine,
      assets: { byStatus: count(byStatus, 'operationalStatus'), byReconciliation: count(byReconciliation, 'reconciliation') },
      movements: { pendingByStatus: count(pendingMovements, 'status') },
      loans: { dueSoon: loansDueSoon.map(deadline), overdue: loansOverdue.map(deadline) },
      tasks: openTasks.map((t) => ({ id: t.id, title: t.title, createdAt: t.createdAt, movementId: t.case.movement?.id, recipientName: t.case.movement?.recipientName })),
    };
  }
}

@Controller('api/v1/dashboard')
export class DashboardController {
  constructor(private readonly svc: DashboardService) {}
  @Get()
  get(@CurrentUser() u: AuthUser) {
    return this.svc.forUser(u);
  }
}

@Module({ controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
