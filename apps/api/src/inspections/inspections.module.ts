import { Body, ConflictException, Controller, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { TECH_CLASSIFICATIONS, TechClassification } from '@slep/shared';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser, Roles, TI_STAFF } from '../auth/auth';
import { parse } from '../common/zod';
import { PrismaService } from '../prisma/prisma.service';

const inspectionSchema = z.object({
  classification: z.enum(TECH_CLASSIFICATIONS),
  checklist: z.record(z.boolean()).default({}),
  observations: z.string().trim().optional(),
});

/** Estado operacional resultante según la clasificación de la REX 5339/2026, punto 5.4. */
const NEXT_STATUS: Record<TechClassification, string> = {
  OPERATIVO: 'DISPONIBLE', // apto para ser preparado y reasignado
  OPERATIVO_CON_OBSERVACIONES: 'EN_REPARACION', // requiere mantención menor antes de reutilizar
  NO_OPERATIVO: 'NO_OPERATIVO',
  NO_RECUPERABLE_BAJA: 'BAJA',
};

@Injectable()
export class InspectionsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async create(assetId: string, input: z.infer<typeof inspectionSchema>, actor: AuthUser) {
    const asset = await this.prisma.asset.findUnique({ where: { id: assetId } });
    if (!asset) throw new NotFoundException();
    if (asset.operationalStatus !== 'EN_REVISION') {
      throw new ConflictException('La revisión técnica posterior aplica a equipos recibidos en estado EN_REVISION');
    }
    return this.prisma.$transaction(async (tx) => {
      const i = await tx.technicalInspection.create({
        data: { assetId, classification: input.classification, checklist: input.checklist, observations: input.observations, inspectorId: actor.id },
      });
      await tx.asset.update({ where: { id: assetId }, data: { operationalStatus: NEXT_STATUS[input.classification] } });
      await this.audit.record({ actorId: actor.id, action: 'inspection.create', entity: 'Asset', entityId: assetId, diff: { classification: input.classification } }, tx);
      return i;
    });
  }
}

@Controller('api/v1/assets')
export class InspectionsController {
  constructor(private readonly svc: InspectionsService) {}

  @Post(':id/technical-inspections') @Roles(...TI_STAFF)
  create(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.svc.create(id, parse(inspectionSchema, body), u);
  }
}

@Module({ controllers: [InspectionsController], providers: [InspectionsService] })
export class InspectionsModule {}
