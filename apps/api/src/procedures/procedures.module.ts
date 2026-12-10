import { Body, Controller, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../auth/auth';
import { RequireModule } from '../catalog/modules.module';
import { parse } from '../common/zod';
import { PrismaService } from '../prisma/prisma.service';

export const WAVES = ['HECHO', 'V1', 'V2', 'V3', 'EXTERNO'] as const;
export const PATTERNS = ['SOLICITUD_APROBACION', 'SOLICITUD_ESTABLECIMIENTO', 'TICKETS', 'EXPEDIENTE_JURIDICO', 'PLANIFICACION', 'INTERNO', 'ORGANO_COLEGIADO', 'CIUDADANIA', 'EXTERNO'] as const;
export const STATUSES = ['PENDIENTE', 'EN_CURSO', 'LISTO'] as const;
export const KINDS = ['FUNCION_COMUN', 'FUNCION_ESPECIFICA', 'OTRA_TRAMITACION'] as const;

const row = z.object({
  code: z.string().trim().min(3).max(60),
  name: z.string().trim().min(3).max(300),
  kind: z.enum(KINDS),
  area: z.string().trim().min(1).max(120),
  dimensions: z.record(z.string(), z.unknown()).default({}),
  volume: z.number().int().min(0).default(0),
  pattern: z.enum(PATTERNS),
  wave: z.enum(WAVES),
  system: z.string().trim().max(200).nullish().transform((v) => v || null),
  note: z.string().trim().max(600).nullish().transform((v) => v || null),
  /** Solo se usa al crear; un registro existente conserva su estado. */
  status: z.enum(STATUSES).default('PENDIENTE'),
});
const importBody = z.object({ items: z.array(row).min(1).max(500) });
const updateBody = z.object({
  wave: z.enum(WAVES).optional(),
  pattern: z.enum(PATTERNS).optional(),
  status: z.enum(STATUSES).optional(),
  system: z.string().trim().max(200).nullable().optional(),
  note: z.string().trim().max(600).nullable().optional(),
}).refine((b) => Object.keys(b).length > 0, 'Nada que actualizar');

/** Catálogo de procedimientos del Servicio y su avance de digitalización. Se importa desde el diagnóstico CPAT; la clasificación la ajusta la administración. */
@Injectable()
export class ProceduresService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}
  private canEdit(u: AuthUser) { return u.roles.includes('ADMIN_PLATAFORMA'); }

  async list(u: AuthUser, q: { wave?: string; area?: string; pattern?: string; query?: string }) {
    const all = await this.prisma.procedure.findMany({ orderBy: [{ volume: 'desc' }, { name: 'asc' }] });
    const needle = q.query?.trim().toLowerCase();
    const items = all.filter((p) => (!q.wave || p.wave === q.wave) && (!q.area || p.area === q.area) && (!q.pattern || p.pattern === q.pattern) && (!needle || p.name.toLowerCase().includes(needle) || p.code.toLowerCase().includes(needle)));
    const count = (key: 'wave' | 'pattern' | 'area') => Object.entries(all.reduce<Record<string, number>>((m, p) => ({ ...m, [p[key]]: (m[p[key]] ?? 0) + 1 }), {})).map(([value, n]) => ({ value, count: n }));
    const waves = WAVES.map((w) => {
      const g = all.filter((p) => p.wave === w);
      return { wave: w, procedures: g.length, volume: g.reduce((s, p) => s + p.volume, 0), ready: g.filter((p) => p.status === 'LISTO').length };
    });
    return {
      canEdit: this.canEdit(u),
      total: all.length,
      waves,
      areas: count('area').sort((a, b) => b.count - a.count),
      patterns: count('pattern').sort((a, b) => b.count - a.count),
      items: items.map((p) => ({ id: p.id, code: p.code, name: p.name, kind: p.kind, area: p.area, volume: p.volume, pattern: p.pattern, wave: p.wave, system: p.system, note: p.note, status: p.status, dimensions: p.dimensions })),
    };
  }

  /** Carga o actualiza el catálogo por código. Lo que se editó a mano (ola, patrón, estado, sistema, nota) no se pisa si el registro ya existe. */
  async import(u: AuthUser, body: unknown) {
    if (!this.canEdit(u)) throw new ForbiddenException('Solo la administración de la plataforma carga el catálogo.');
    const { items } = parse(importBody, body);
    let created = 0;
    let updated = 0;
    await this.prisma.$transaction(async (tx) => {
      for (const it of items) {
        const dims = it.dimensions as Prisma.InputJsonValue;
        const found = await tx.procedure.findUnique({ where: { code: it.code } });
        if (found) {
          await tx.procedure.update({ where: { id: found.id }, data: { name: it.name, kind: it.kind, area: it.area, dimensions: dims, volume: it.volume } });
          updated++;
        } else {
          await tx.procedure.create({ data: { code: it.code, name: it.name, kind: it.kind, area: it.area, dimensions: dims, volume: it.volume, pattern: it.pattern, wave: it.wave, system: it.system, note: it.note, status: it.status } });
          created++;
        }
      }
      await this.audit.record({ actorId: u.id, action: 'procedure.import', entity: 'Procedure', entityId: 'catalogo', diff: { created, updated } }, tx);
    });
    return { created, updated };
  }

  async update(u: AuthUser, id: string, body: unknown) {
    if (!this.canEdit(u)) throw new ForbiddenException('Solo la administración de la plataforma cambia la clasificación.');
    const b = parse(updateBody, body);
    const p = await this.prisma.procedure.findUnique({ where: { id } });
    if (!p) throw new NotFoundException();
    await this.prisma.procedure.update({ where: { id }, data: { ...b, system: b.system === undefined ? undefined : b.system || null, note: b.note === undefined ? undefined : b.note || null } });
    await this.audit.record({ actorId: u.id, action: 'procedure.update', entity: 'Procedure', entityId: id, diff: { code: p.code, before: { wave: p.wave, pattern: p.pattern, status: p.status }, after: b } });
    return { id };
  }
}

@Controller('api/v1/procedures')
@RequireModule('procedimientos')
export class ProceduresController {
  constructor(private readonly svc: ProceduresService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query('wave') wave?: string, @Query('area') area?: string, @Query('pattern') pattern?: string, @Query('query') query?: string) { return this.svc.list(u, { wave, area, pattern, query }); }
  @Post('import') @HttpCode(200) import(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.import(u, b); }
  @Post(':id') @HttpCode(200) update(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.update(u, id, b); }
}

@Module({ controllers: [ProceduresController], providers: [ProceduresService] })
export class ProceduresModule {}
