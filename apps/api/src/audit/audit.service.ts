import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditInput {
  actorId?: string | null;
  action: string;
  entity: string;
  entityId?: string;
  diff?: Prisma.InputJsonValue;
  requestId?: string;
  ip?: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Registra un evento append-only. No incluir secretos ni PII innecesaria en `diff`. */
  async record(e: AuditInput, tx: Prisma.TransactionClient = this.prisma) {
    await tx.auditEvent.create({
      data: {
        actorId: e.actorId ?? null,
        action: e.action,
        entity: e.entity,
        entityId: e.entityId,
        diff: e.diff,
        requestId: e.requestId,
        ip: e.ip,
      },
    });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
