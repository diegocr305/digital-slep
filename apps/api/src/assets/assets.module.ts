import { Body, ConflictException, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { RequireModule } from '../catalog/modules.module';
import { AuthUser, CurrentUser, READ_ALL, Roles, TI_STAFF } from '../auth/auth';
import { PrismaService } from '../prisma/prisma.service';
import { parse } from '../common/zod';

const assetBase = z.object({
  category: z.string().trim().min(1),
  isAccessory: z.boolean().default(false),
  brand: z.string().trim().optional(),
  model: z.string().trim().optional(),
  serial: z.string().trim().optional(),
  inventoryNumber: z.string().trim().min(1).optional(),
  physicalStatus: z.enum(['N', 'U', 'R', 'D']).default('U'),
  location: z.string().trim().optional(),
});
const createAsset = assetBase;
const updateAsset = assetBase.partial();

@Injectable()
export class AssetsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list(q: { query?: string; status?: string; custodianId?: string; page?: number; pageSize?: number }) {
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 25));
    const where: Prisma.AssetWhereInput = {};
    if (q.status) where.operationalStatus = q.status;
    if (q.custodianId) where.assignments = { some: { endedAt: null, userId: q.custodianId } };
    if (q.query) {
      where.OR = [
        { serial: { contains: q.query, mode: 'insensitive' } },
        { inventoryNumber: { contains: q.query, mode: 'insensitive' } },
        { brand: { contains: q.query, mode: 'insensitive' } },
        { model: { contains: q.query, mode: 'insensitive' } },
        { assignments: { some: { endedAt: null, user: { fullName: { contains: q.query, mode: 'insensitive' } } } } },
      ];
    }
    const [total, data] = await Promise.all([
      this.prisma.asset.count({ where }),
      this.prisma.asset.findMany({
        where, skip: (page - 1) * pageSize, take: pageSize, orderBy: { createdAt: 'desc' },
        include: { assignments: { where: { endedAt: null }, include: { user: { select: { id: true, fullName: true } } } } },
      }),
    ]);
    return { total, page, pageSize, data };
  }

  async get(id: string) {
    const a = await this.prisma.asset.findUnique({ where: { id }, include: { assignments: { include: { user: { select: { id: true, fullName: true } } }, orderBy: { startedAt: 'desc' } }, inspections: true } });
    if (!a) throw new NotFoundException();
    return a;
  }

  async create(input: z.infer<typeof createAsset>, actor: AuthUser) {
    try {
      const a = await this.prisma.asset.create({ data: input });
      await this.audit.record({ actorId: actor.id, action: 'asset.create', entity: 'Asset', entityId: a.id });
      return a;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Número de inventario ya existe');
      throw e;
    }
  }

  async update(id: string, input: z.infer<typeof updateAsset>, actor: AuthUser) {
    await this.get(id);
    try {
      const a = await this.prisma.asset.update({ where: { id }, data: input });
      await this.audit.record({ actorId: actor.id, action: 'asset.update', entity: 'Asset', entityId: id, diff: Object.keys(input) });
      return a;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Número de inventario ya existe');
      throw e;
    }
  }

  async history(id: string) {
    await this.get(id);
    const [assignments, inspections, items] = await Promise.all([
      this.prisma.assetAssignment.findMany({ where: { assetId: id }, orderBy: { startedAt: 'asc' }, include: { user: { select: { fullName: true } } } }),
      this.prisma.technicalInspection.findMany({ where: { assetId: id }, orderBy: { at: 'asc' } }),
      this.prisma.movementItem.findMany({ where: { assetId: id }, include: { movement: { select: { id: true, type: true, status: true, createdAt: true } } } }),
    ]);
    return { assignments, inspections, movements: items.map((i) => i.movement) };
  }
}

@Controller('api/v1/assets')
export class AssetsController {
  constructor(private readonly svc: AssetsService) {}

  @Get() @RequireModule('activos')
  list(@Query() q: { query?: string; status?: string; custodianId?: string; page?: number; pageSize?: number }) {
    return this.svc.list(q);
  }
  @Post() @Roles(...TI_STAFF)
  create(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.svc.create(parse(createAsset, body), u);
  }
  @Get(':id') @RequireModule('activos')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(id);
  }
  @Patch(':id') @Roles(...TI_STAFF)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.svc.update(id, parse(updateAsset, body), u);
  }
  @Get(':id/history') @RequireModule('activos')
  history(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.history(id);
  }
}

@Module({ controllers: [AssetsController], providers: [AssetsService], exports: [AssetsService] })
export class AssetsModule {}

