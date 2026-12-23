import { RecoveryService } from '../assets/recovery.service';
import {
  BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe,
  Patch, Post, Query, Res, UnprocessableEntityException, UploadedFile, UseInterceptors, ForbiddenException } from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { ROLES, RoleName, USER_CSV_COLUMNS, UserUpdateInput, UserUpsertInput, userUpdateSchema, userUpsertSchema } from '@slep/shared';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser, Roles } from '../auth/auth';
import { parse } from '../common/zod';
import { findCycle } from '../org/hierarchy';
import { PrismaService } from '../prisma/prisma.service';
import { parseCsv } from './csv';

type Tx = Prisma.TransactionClient;

/** UTF-8 si es válido; si no, Windows-1252 (CSV guardado por Excel en español). */
export function decodeCsv(buf: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}
const MAX_ROWS = 6000;
const userInclude = { roles: true, memberships: { include: { orgUnit: true } }, manager: { select: { run: true, fullName: true } } } as const;
type UserFull = Prisma.UserGetPayload<{ include: typeof userInclude }>;

export interface ImportRow {
  line: number;
  run: string;
  fullName: string;
  action: 'crear' | 'actualizar' | 'sin_cambios' | 'error';
  errors: string[];
}

function view(u: UserFull) {
  return {
    id: u.id, run: u.run, fullName: u.fullName, email: u.email, position: u.position, active: u.active, source: u.source,
    unitName: u.memberships[0]?.orgUnit.name ?? null,
    managerRun: u.manager?.run ?? null,
    managerName: u.manager?.fullName ?? null,
    roles: u.roles.filter((r) => !r.orgUnitId).map((r) => r.role as RoleName).sort(),
    updatedAt: u.updatedAt,
  };
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly recovery: RecoveryService) {}

  async list(q: { query?: string; page?: number; pageSize?: number; active?: string }) {
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 25));
    const where: Prisma.UserWhereInput = {};
    if (q.active === 'true' || q.active === 'false') where.active = q.active === 'true';
    if (q.query) {
      const s = q.query.trim();
      where.OR = [
        { fullName: { contains: s, mode: 'insensitive' } },
        { run: { contains: s.replace(/\./g, '').toUpperCase() } },
        { email: { contains: s, mode: 'insensitive' } },
      ];
    }
    const [total, rows] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({ where, include: userInclude, orderBy: { fullName: 'asc' }, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    return { total, page, pageSize, data: rows.map(view) };
  }

  async get(id: string) {
    const u = await this.prisma.user.findUnique({ where: { id }, include: userInclude });
    if (!u) throw new NotFoundException();
    return view(u);
  }

  listUnits() {
    return this.prisma.orgUnit.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, kind: true } });
  }

  /** TI administra personas y perfiles, pero no puede crear ni tocar administradores de la plataforma ni cambiar sus propios perfiles. */
  private async assertDelegation(actor: AuthUser, targetId: string | null, roles?: RoleName[]) {
    if (actor.roles.includes('ADMIN_PLATAFORMA')) return;
    if (roles?.includes('ADMIN_PLATAFORMA')) throw new ForbiddenException('Solo la administración de la plataforma asigna ese perfil');
    if (!targetId) return;
    if (roles && actor.id === targetId) throw new ForbiddenException('No puede cambiar sus propios perfiles');
    if (await this.prisma.userRole.findFirst({ where: { userId: targetId, role: 'ADMIN_PLATAFORMA' }, select: { id: true } })) throw new ForbiddenException('Solo la administración de la plataforma modifica a un administrador de la plataforma');
  }
  private assertNotSelfLockout(actor: AuthUser, targetId: string, next: { active?: boolean; roles?: RoleName[] }) {
    if (actor.id !== targetId) return;
    if (next.active === false) throw new ConflictException('No puede desactivar su propio usuario');
    if (next.roles && actor.roles.includes('ADMIN_PLATAFORMA') && !next.roles.includes('ADMIN_PLATAFORMA')) {
      throw new ConflictException('No puede quitarse su propio rol de Administrador de Plataforma');
    }
  }

  /** Aplica datos, unidad principal y roles globales. Devuelve true si hubo cambios. */
  /** Asigna la jefatura directa validando que exista, no sea la misma persona y no forme un ciclo. */
  private async setManager(tx: Tx, userId: string, userRun: string, managerRun: string | null) {
    if (!managerRun) {
      await tx.user.update({ where: { id: userId }, data: { managerId: null } });
      return;
    }
    if (managerRun === userRun) throw new BadRequestException('Una persona no puede ser su propia jefatura');
    const manager = await tx.user.findUnique({ where: { run: managerRun }, select: { id: true } });
    if (!manager) throw new BadRequestException(`No existe un usuario con el RUN de jefatura ${managerRun}`);
    // Subir desde la nueva jefatura: si se llega al usuario, se formaría un ciclo.
    let cur: string | null = manager.id;
    for (let i = 0; cur && i < 50; i++) {
      if (cur === userId) throw new BadRequestException('La jefatura indicada depende de esta persona: se formaría un ciclo');
      cur = (await tx.user.findUnique({ where: { id: cur }, select: { managerId: true } }))?.managerId ?? null;
    }
    await tx.user.update({ where: { id: userId }, data: { managerId: manager.id } });
  }

  private async apply(
    tx: Tx, userId: string | null, input: UserUpsertInput | (UserUpdateInput & { run?: string }), source: string, opts = { withManager: true },
  ): Promise<{ id: string; changed: boolean }> {
    let user: UserFull | null = userId ? await tx.user.findUnique({ where: { id: userId }, include: userInclude }) : null;
    let changed = false;
    if (!user) {
      const c = input as UserUpsertInput;
      const created = await tx.user.create({ data: { run: c.run, fullName: c.fullName, email: c.email, position: c.position, active: c.active, source } });
      user = await tx.user.findUniqueOrThrow({ where: { id: created.id }, include: userInclude });
      changed = true;
    } else {
      const data: Prisma.UserUpdateInput = {};
      if (input.fullName !== undefined && input.fullName !== user.fullName) data.fullName = input.fullName;
      if ('email' in input && (input.email ?? null) !== user.email) data.email = input.email ?? null;
      if ('position' in input && (input.position ?? null) !== user.position) data.position = input.position ?? null;
      if (input.active !== undefined && input.active !== user.active) data.active = input.active;
      if (Object.keys(data).length) { await tx.user.update({ where: { id: user.id }, data }); changed = true; }
    }

    if ('unitName' in input) {
      const current = user.memberships[0]?.orgUnit.name ?? undefined;
      if (input.unitName !== current) {
        await tx.orgMembership.deleteMany({ where: { userId: user.id } });
        if (input.unitName) {
          // La unidad se busca por nombre en todo el organigrama (no solo entre las de primer nivel); si hay varias iguales, se prefiere la de primer nivel.
          const sameName = await tx.orgUnit.findMany({ where: { name: input.unitName }, orderBy: { id: 'asc' } });
          const unit = sameName.find((x) => !x.parentId) ?? sameName[0] ?? (await tx.orgUnit.create({ data: { name: input.unitName } }));
          await tx.orgMembership.create({ data: { userId: user.id, orgUnitId: unit.id } });
        }
        changed = true;
      }
    }

    if (opts.withManager && input.managerRun !== undefined && (input.managerRun ?? null) !== (user.manager?.run ?? null)) {
      await this.setManager(tx, user.id, user.run, input.managerRun ?? null);
      changed = true;
    }

    if (input.roles) {
      const current = user.roles.filter((r) => !r.orgUnitId).map((r) => r.role).sort();
      const next = [...new Set(input.roles)].sort();
      if (current.join() !== next.join()) {
        await tx.userRole.deleteMany({ where: { userId: user.id, orgUnitId: null } });
        await tx.userRole.createMany({ data: next.map((role) => ({ userId: user!.id, role })) });
        changed = true;
      }
    }
    return { id: user.id, changed };
  }

  async create(input: UserUpsertInput, actor: AuthUser) {
    await this.assertDelegation(actor, null, input.roles);
    if (await this.prisma.user.findUnique({ where: { run: input.run } })) throw new ConflictException('Ya existe un usuario con ese RUN');
    const { id } = await this.prisma.$transaction(async (tx) => {
      const r = await this.apply(tx, null, input, 'manual');
      await this.audit.record({ actorId: actor.id, action: 'user.create', entity: 'User', entityId: r.id, diff: { roles: input.roles, active: input.active } }, tx);
      return r;
    });
    return this.get(id);
  }

  async update(id: string, input: UserUpdateInput, actor: AuthUser) {
    const before = await this.get(id);
    await this.assertDelegation(actor, id, input.roles);
    this.assertNotSelfLockout(actor, id, input);
    await this.prisma.$transaction(async (tx) => {
      const r = await this.apply(tx, id, input, 'manual');
      if (before.active && input.active === false) await this.recovery.openForUser(tx, id, 'DESVINCULACION', actor.id);
      if (r.changed) await this.audit.record({ actorId: actor.id, action: 'user.update', entity: 'User', entityId: id, diff: { fields: Object.keys(input) } }, tx);
    });
    return this.get(id);
  }

  /** Exporta los usuarios en el formato de la carga masiva. Por defecto no incluye las cuentas de prueba «(prueba QA)». */
  async exportCsv(actor: AuthUser, withTest: boolean) {
    if (!actor.roles.includes('ADMIN_PLATAFORMA')) throw new ForbiddenException('La exportación de usuarios la hace la administración de la plataforma');
    const users = await this.prisma.user.findMany({ include: userInclude, orderBy: { fullName: 'asc' } });
    const rows = users.filter((x) => withTest || !/\(prueba QA\)/i.test(x.fullName));
    const cell = (v: string) => {
      const safe = /^[=+@]/.test(v) ? `'${v}` : v; // evita que Excel lo trate como fórmula
      return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const lines = [USER_CSV_COLUMNS.join(';')];
    for (const x of rows) {
      lines.push([x.run, x.fullName, x.email ?? '', x.position ?? '', x.memberships[0]?.orgUnit.name ?? '', x.roles.filter((r) => !r.orgUnitId).map((r) => r.role).sort().join('|'), x.active ? 'si' : 'no', x.manager?.run ?? ''].map(cell).join(';'));
    }
    await this.audit.record({ actorId: actor.id, action: 'user.export', entity: 'User', diff: { rows: rows.length, withTest } });
    return `\uFEFF${lines.join('\r\n')}\r\n`;
  }
  /** Carga masiva desde CSV. Con dryRun solo valida y muestra qué haría. Sin dryRun, todo o nada. */
  async importCsv(text: string, actor: AuthUser, dryRun: boolean) {
    if (!actor.roles.includes('ADMIN_PLATAFORMA')) throw new ForbiddenException('La carga masiva la hace la administración de la plataforma');
    const { header, rows } = parseCsv(text);
    const missing = ['run', 'nombre', 'roles'].filter((c) => !header.includes(c));
    if (missing.length) throw new BadRequestException(`Faltan columnas obligatorias: ${missing.join(', ')}. Columnas esperadas: ${USER_CSV_COLUMNS.join(', ')}`);
    if (rows.length > MAX_ROWS) throw new BadRequestException(`Máximo ${MAX_ROWS} filas por carga`);
    const col = (cells: string[], name: string) => {
      const i = header.indexOf(name);
      return i >= 0 ? (cells[i] ?? '').trim() : undefined;
    };

    const seen = new Set<string>();
    const results: ImportRow[] = [];
    const valid: { row: ImportRow; input: UserUpsertInput; existingId: string | null }[] = [];

    for (const r of rows) {
      const activoRaw = (col(r.cells, 'activo') ?? '').toLowerCase();
      const rolesRaw = col(r.cells, 'roles') ?? '';
      const errors: string[] = [];
      if (activoRaw && !['si', 'sí', 'no', 'true', 'false', '1', '0'].includes(activoRaw)) errors.push('activo debe ser si/no');
      const unknownRoles = rolesRaw.split('|').map((x) => x.trim().toUpperCase()).filter((x) => x && !(ROLES as readonly string[]).includes(x));
      if (unknownRoles.length) errors.push(`Roles desconocidos: ${unknownRoles.join(', ')}`);

      const parsed = userUpsertSchema.safeParse({
        run: col(r.cells, 'run') ?? '',
        fullName: col(r.cells, 'nombre') ?? '',
        email: col(r.cells, 'correo') || undefined,
        position: col(r.cells, 'cargo') || undefined,
        unitName: col(r.cells, 'unidad') || undefined,
        // Columna ausente = sin cambios; vacía = sin jefatura.
        managerRun: header.includes('jefatura_run') ? (col(r.cells, 'jefatura_run') ?? '') : undefined,
        roles: rolesRaw.split('|').map((x) => x.trim().toUpperCase()).filter((x) => (ROLES as readonly string[]).includes(x)),
        active: !['no', 'false', '0'].includes(activoRaw),
      });
      if (!parsed.success) errors.push(...parsed.error.issues.map((i) => i.message));
      const run = parsed.success ? parsed.data.run : (col(r.cells, 'run') ?? '');
      const row: ImportRow = { line: r.line, run, fullName: col(r.cells, 'nombre') ?? '', action: 'error', errors };
      if (parsed.success && seen.has(run)) errors.push('RUN repetido en el archivo');
      if (parsed.success) seen.add(run);

      if (!errors.length && parsed.success) {
        const existing = await this.prisma.user.findUnique({ where: { run }, include: userInclude });
        try {
          if (existing) this.assertNotSelfLockout(actor, existing.id, parsed.data);
          valid.push({ row, input: parsed.data, existingId: existing?.id ?? null });
          row.action = existing ? 'actualizar' : 'crear';
          if (existing) {
            const v = view(existing);
            const same = v.fullName === parsed.data.fullName && (v.email ?? undefined) === parsed.data.email && (v.position ?? undefined) === parsed.data.position
              && (v.unitName ?? undefined) === parsed.data.unitName && v.active === parsed.data.active && v.roles.join() === [...new Set(parsed.data.roles)].sort().join()
              && (parsed.data.managerRun === undefined || (parsed.data.managerRun ?? null) === v.managerRun);
            if (same) row.action = 'sin_cambios';
          }
        } catch (e) {
          errors.push((e as Error).message);
        }
      }
      results.push(row);
    }

    // Jefaturas: deben existir (en la base o en el archivo) y no formar ciclos con el estado resultante.
    if (valid.some((v) => v.input.managerRun !== undefined)) {
      const managerOf = new Map<string, string | null>();
      for (const u of await this.prisma.user.findMany({ select: { run: true, manager: { select: { run: true } } } })) managerOf.set(u.run, u.manager?.run ?? null);
      const known = new Set([...managerOf.keys(), ...seen]);
      const reject = (v: (typeof valid)[number], msg: string) => { v.row.errors.push(msg); v.row.action = 'error'; };
      for (const v of valid) {
        const m = v.input.managerRun;
        if (m === undefined) continue;
        if (m === v.input.run) reject(v, 'Una persona no puede ser su propia jefatura');
        else if (m && !known.has(m)) reject(v, `jefatura_run ${m} no existe en la base ni en el archivo`);
        else managerOf.set(v.input.run, m);
      }
      const cycle = findCycle(managerOf);
      if (cycle) for (const v of valid.filter((x) => x.input.run === cycle)) reject(v, 'Las jefaturas del archivo forman un ciclo');
      valid.splice(0, valid.length, ...valid.filter((v) => v.row.action !== 'error'));
    }

    const summary = {
      total: results.length,
      crear: results.filter((r) => r.action === 'crear').length,
      actualizar: results.filter((r) => r.action === 'actualizar').length,
      sin_cambios: results.filter((r) => r.action === 'sin_cambios').length,
      errores: results.filter((r) => r.action === 'error').length,
    };
    if (dryRun) return { dryRun: true, applied: false, summary, rows: results };
    if (summary.errores) throw new UnprocessableEntityException({ code: 'IMPORT_HAS_ERRORS', message: 'Corrija los errores antes de importar', summary, rows: results });

    await this.prisma.$transaction(async (tx) => {
      // Dos pasadas: primero todas las personas, luego las jefaturas (una fila puede apuntar a otra posterior).
      const ids = new Map<string, string>();
      for (const v of valid) {
        if (v.row.action !== 'sin_cambios') ids.set(v.input.run, (await this.apply(tx, v.existingId, v.input, 'import', { withManager: false })).id);
      }
      for (const v of valid) {
        if (v.row.action === 'sin_cambios' || v.input.managerRun === undefined) continue;
        const u = await tx.user.findUniqueOrThrow({ where: { id: ids.get(v.input.run)! }, select: { id: true, run: true, manager: { select: { run: true } } } });
        if ((u.manager?.run ?? null) !== (v.input.managerRun ?? null)) await this.setManager(tx, u.id, u.run, v.input.managerRun ?? null);
      }
      await this.audit.record({ actorId: actor.id, action: 'user.import', entity: 'User', diff: summary }, tx);
    }, { timeout: 60_000 });
    return { dryRun: false, applied: true, summary, rows: results };
  }
}

@Controller('api/v1/admin')
@Roles('ADMIN_PLATAFORMA', 'ADMIN_TI')
export class UsersController {
  constructor(private readonly svc: UsersService) {}

  @Get('users')
  list(@Query() q: { query?: string; page?: number; pageSize?: number; active?: string }) {
    return this.svc.list(q);
  }

  /** CSV con todos los usuarios, en el mismo formato de la carga masiva (para pasarlos a otro ambiente). */
  @Get('users/export')
  async exportCsv(@CurrentUser() u: AuthUser, @Res() res: Response, @Query('pruebas') pruebas?: string) {
    const csv = await this.svc.exportCsv(u, pruebas === 'true');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="usuarios-slep-digital.csv"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(csv);
  }
  @Get('users/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(id);
  }

  @Post('users')
  create(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.svc.create(parse(userUpsertSchema, body), u);
  }

  @Patch('users/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.svc.update(id, parse(userUpdateSchema, body), u);
  }

  /** CSV en el campo multipart "file". ?dryRun=true (por defecto) solo valida. */
  @Post('users/import') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024, files: 1 } }))
  import(@UploadedFile() file: Express.Multer.File | undefined, @Query('dryRun') dryRun: string | undefined, @CurrentUser() u: AuthUser) {
    if (!file?.buffer?.length) throw new BadRequestException('Adjunte el archivo CSV');
    return this.svc.importCsv(decodeCsv(file.buffer), u, dryRun !== 'false');
  }

  @Get('org-units')
  units() {
    return this.svc.listUnits();
  }
}

@Module({ controllers: [UsersController], providers: [UsersService] })
export class UsersModule {}
