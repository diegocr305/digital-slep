import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post,
  Query, UnprocessableEntityException, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { isValidRun, normalizeRun } from '@slep/shared';
import { z } from 'zod';
import { decodeBook } from '../attendance/libro-asistencia';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../auth/auth';
import { parse } from '../common/zod';
import { maskRun } from '../documents/signature-common';
import { PrismaService } from '../prisma/prisma.service';
import { planDirectorio } from './etl/directorio-etl';
import { GRANT_ROLES, INSTRUMENT_LABEL, INSTRUMENTS, PlanningAccess } from './planning-access';

type Tx = Prisma.TransactionClient;
const slugName = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const today = () => new Date(new Date().toISOString().slice(0, 10));

@Injectable()
export class SchoolsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly access: PlanningAccess) {}

  async list(user: AuthUser, query?: string) {
    const admin = await this.access.isAdmin(user);
    if (!admin && !(await this.access.visibleInstruments(user)).length) throw new ForbiddenException();
    const where: Prisma.SchoolWhereInput = query?.trim() ? { OR: [{ name: { contains: query.trim(), mode: 'insensitive' } }, { rbd: { contains: query.trim() } }] } : {};
    const rows = await this.prisma.school.findMany({
      where, orderBy: { name: 'asc' },
      include: {
        directors: { where: { endedAt: null }, include: { user: { select: { fullName: true, email: true } } }, take: 1 },
        _count: { select: { agreements: true } },
      },
    });
    return rows.map((s) => ({
      id: s.id, rbd: s.rbd, name: s.name, active: s.active, agreements: s._count.agreements, hasAdp: s._count.agreements > 0,
      address: admin ? s.address : null,
      director: s.directors[0] ? { name: s.directors[0].user.fullName, email: admin ? s.directors[0].user.email : null, phone: admin ? s.directors[0].phone : null } : null,
    }));
  }

  /** Vista previa o carga del directorio. Crea o actualiza establecimientos y deja el historial de directores. */
  async importDirectorio(csv: string, actor: AuthUser, dryRun: boolean) {
    const plan = planDirectorio(csv);
    const findings = [...plan.findings];
    const schools = new Map((await this.prisma.school.findMany({ include: { directors: { where: { endedAt: null }, include: { user: true } } } })).map((s) => [s.rbd, s]));
    const users = new Map((await this.prisma.user.findMany({ where: { run: { in: plan.directors.map((d) => d.run) } } })).map((u) => [u.run, u]));
    const directors = new Map(plan.directors.map((d) => [d.rbd, d]));
    type Row = { rbd: string; name: string; school: 'crear' | 'actualizar' | 'sin_cambios'; director: string; directorAction: 'nuevo' | 'cambio' | 'igual' | 'sin_director' };
    const rows: Row[] = plan.schools.map((p) => {
      const ex = schools.get(p.rbd);
      const d = directors.get(p.rbd);
      const cur = ex?.directors[0];
      const school = !ex ? 'crear' : ex.name !== p.name || (p.address && ex.address !== p.address) ? 'actualizar' : 'sin_cambios';
      const directorAction = !d ? 'sin_director' : !cur ? 'nuevo' : cur.user.run === d.run ? 'igual' : 'cambio';
      if (directorAction === 'cambio') findings.push({ severity: 'warning', code: 'CAMBIO_DE_DIRECTOR', message: `${p.name}: el director cambia de ${cur!.user.fullName} a ${d!.name}; el anterior queda en el historial.`, ref: `RBD ${p.rbd}` });
      if (d && users.has(d.run) && slugName(users.get(d.run)!.fullName) !== slugName(d.name)) findings.push({ severity: 'info', code: 'NOMBRE_DISTINTO_EN_FICHA', message: `${p.name}: el nombre del directorio difiere del de la ficha del funcionario (${maskRun(d.run)}). Se conserva la ficha.`, ref: `RBD ${p.rbd}` });
      return { rbd: p.rbd, name: p.name, school, director: d?.name ?? '—', directorAction };
    });
    const count = <K extends keyof Row>(k: K, v: Row[K]) => rows.filter((r) => r[k] === v).length;
    const summary = {
      ...plan.summary, errors: findings.filter((f) => f.severity === 'error').length, warnings: findings.filter((f) => f.severity === 'warning').length,
      crear: count('school', 'crear'), actualizar: count('school', 'actualizar'), sin_cambios: count('school', 'sin_cambios'),
      directoresNuevos: count('directorAction', 'nuevo'), cambiosDeDirector: count('directorAction', 'cambio'), usuariosNuevos: plan.directors.filter((d) => !users.has(d.run)).length,
    };
    const result = { dryRun, applied: false, summary, findings, rows };
    if (dryRun) return result;
    if (summary.errors) throw new UnprocessableEntityException({ code: 'ETL_HAS_ERRORS', message: 'Corrija los errores antes de importar', ...result });
    await this.prisma.$transaction(async (tx) => {
      for (const p of plan.schools) {
        const school = await tx.school.upsert({ where: { rbd: p.rbd }, create: { rbd: p.rbd, name: p.name, address: p.address }, update: { name: p.name, ...(p.address ? { address: p.address } : {}) } });
        const d = directors.get(p.rbd);
        if (d) await this.setDirector(tx, school.id, d);
      }
      await this.audit.record({ actorId: actor.id, action: 'planning.schools.import', entity: 'School', diff: summary as unknown as Prisma.InputJsonValue }, tx);
    }, { timeout: 60_000 });
    return { ...result, applied: true };
  }

  private async setDirector(tx: Tx, schoolId: string, d: { run: string; name: string; email: string | null; phone: string | null }) {
    let user = await tx.user.findUnique({ where: { run: d.run } });
    // Los directores que no son funcionarios del Servicio central quedan registrados SIN acceso a la plataforma (active: false).
    // Si más adelante deben ingresar (por ejemplo, a ver su convenio ADP), TI o la administración los activa en Usuarios.
    if (!user) user = await tx.user.create({ data: { run: d.run, fullName: d.name, email: d.email, position: 'Director/a de establecimiento', source: 'directorio', active: false } });
    else if (!user.email && d.email) user = await tx.user.update({ where: { id: user.id }, data: { email: d.email } });
    const cur = await tx.schoolDirector.findFirst({ where: { schoolId, endedAt: null } });
    if (cur?.userId === user.id) {
      if (d.phone && cur.phone !== d.phone) await tx.schoolDirector.update({ where: { id: cur.id }, data: { phone: d.phone } });
      return;
    }
    if (cur) await tx.schoolDirector.update({ where: { id: cur.id }, data: { endedAt: today() } });
    await tx.schoolDirector.create({ data: { schoolId, userId: user.id, phone: d.phone, startedAt: today() } });
  }

  /** Corrige los datos de un establecimiento (nombre, dirección, vigencia). */
  async updateSchool(user: AuthUser, id: string, raw: unknown) {
    await this.access.requireAdmin(user);
    const b = parse(z.object({ name: z.string().trim().min(3).max(200).optional(), address: z.string().trim().max(200).nullable().optional(), active: z.boolean().optional() }), raw);
    const s = await this.prisma.school.findUnique({ where: { id } });
    if (!s) throw new NotFoundException();
    await this.prisma.school.update({ where: { id }, data: b });
    await this.audit.record({ actorId: user.id, action: 'planning.school.update', entity: 'School', entityId: id, diff: { before: { name: s.name, address: s.address, active: s.active }, after: b } as Prisma.InputJsonValue });
    return { id };
  }

  /** Cambia el director vigente (el anterior queda en el historial) o corrige el celular del actual. */
  async setSchoolDirector(user: AuthUser, id: string, raw: unknown) {
    await this.access.requireAdmin(user);
    const b = parse(z.object({
      userId: z.string().uuid().optional(), run: z.string().trim().optional(), name: z.string().trim().min(5).max(150).optional(),
      phone: z.string().trim().regex(/^(\+?56)?9\d{8}$/, 'Celular inválido (9 dígitos, empieza con 9)').optional().or(z.literal('')),
      startedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }), raw);
    const school = await this.prisma.school.findUnique({ where: { id } });
    if (!school) throw new NotFoundException();
    const phone = b.phone ? b.phone.slice(-9) : null;
    await this.prisma.$transaction(async (tx) => {
      const cur = await tx.schoolDirector.findFirst({ where: { schoolId: id, endedAt: null } });
      let target = b.userId ? await tx.user.findUnique({ where: { id: b.userId } }) : null;
      if (!target && b.run) {
        if (!isValidRun(b.run)) throw new BadRequestException('RUN inválido');
        target = await tx.user.findUnique({ where: { run: normalizeRun(b.run) } });
        if (!target) {
          if (!b.name) throw new BadRequestException('La persona no está en la plataforma: indique su nombre completo');
          target = await tx.user.create({ data: { run: normalizeRun(b.run), fullName: b.name, position: 'Director/a de establecimiento', source: 'directorio', active: false } });
        }
      }
      if (!target) {
        // Solo celular del director vigente
        if (!cur) throw new BadRequestException('El establecimiento no tiene director: indique a la persona');
        await tx.schoolDirector.update({ where: { id: cur.id }, data: { phone } });
      } else if (cur?.userId === target.id) {
        await tx.schoolDirector.update({ where: { id: cur.id }, data: { phone: phone ?? cur.phone } });
      } else {
        const start = b.startedAt ? new Date(`${b.startedAt}T00:00:00Z`) : today();
        if (cur) await tx.schoolDirector.update({ where: { id: cur.id }, data: { endedAt: start } });
        await tx.schoolDirector.create({ data: { schoolId: id, userId: target.id, phone, startedAt: start } });
      }
      await this.audit.record({ actorId: user.id, action: 'planning.school.director', entity: 'School', entityId: id, diff: { changed: !!target && cur?.userId !== target.id } }, tx);
    });
    return { id };
  }
  async history(user: AuthUser, id: string) {
    await this.access.requireAdmin(user);
    const s = await this.prisma.school.findUnique({ where: { id }, include: { directors: { orderBy: { startedAt: 'desc' }, include: { user: { select: { fullName: true } } } } } });
    if (!s) throw new NotFoundException();
    return { rbd: s.rbd, name: s.name, directors: s.directors.map((d) => ({ name: d.user.fullName, from: d.startedAt, to: d.endedAt })) };
  }
}

const grantBody = z.object({
  /** La persona se indica por su id (buscador) o por RUN. */
  userId: z.string().uuid().optional(),
  run: z.string().trim().min(3).optional(),
  instrument: z.enum(['PLANIFICACION', ...INSTRUMENTS]),
  role: z.string().trim(),
  resources: z.array(z.string().trim().min(1).max(40)).max(200).default([]),
  canEvaluate: z.boolean().default(false),
  reference: z.object({ number: z.string().trim().min(1).max(60), year: z.number().int().min(2000).max(2200) }).optional(),
});

@Injectable()
export class GrantsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly access: PlanningAccess) {}

  async list(user: AuthUser) {
    await this.access.requireAdmin(user);
    const rows = await this.prisma.instrumentGrant.findMany({ include: { user: { select: { fullName: true, run: true, email: true } } }, orderBy: [{ instrument: 'asc' }, { createdAt: 'asc' }] });
    return rows.map((g) => ({
      id: g.id, instrument: g.instrument, instrumentLabel: INSTRUMENT_LABEL[g.instrument as keyof typeof INSTRUMENT_LABEL] ?? g.instrument, role: g.role, resources: g.resources,
      canEvaluate: g.canEvaluate, reference: g.reference, person: { name: g.user.fullName, run: maskRun(g.user.run), email: g.user.email },
    }));
  }

  async create(user: AuthUser, body: z.infer<typeof grantBody>) {
    await this.access.requireAdmin(user);
    if (!GRANT_ROLES[body.instrument]?.includes(body.role)) throw new BadRequestException('Ese perfil no existe en el instrumento');
    if (!body.userId && (!body.run || !isValidRun(body.run))) throw new BadRequestException('Elija a la persona o indique un RUN válido');
    const target = body.userId
      ? await this.prisma.user.findUnique({ where: { id: body.userId } })
      : await this.prisma.user.findUnique({ where: { run: normalizeRun(body.run!) } });
    if (!target || !target.active) throw new NotFoundException('La persona no existe o está inactiva en la plataforma');
    const resources = body.role === 'administrador' ? ['*'] : body.resources;
    if (!resources.length) throw new BadRequestException('Indique los establecimientos o indicadores del perfil, o «*» para todos');
    if (body.role === 'comision' && !body.reference) throw new BadRequestException('La comisión requiere el número y año de la resolución que la designa');
    const data = { resources, canEvaluate: body.role === 'comision' ? body.canEvaluate : false, reference: body.role === 'comision' ? body.reference : Prisma.JsonNull, createdById: user.id };
    const g = await this.prisma.instrumentGrant.upsert({
      where: { userId_instrument_role: { userId: target.id, instrument: body.instrument, role: body.role } },
      create: { userId: target.id, instrument: body.instrument, role: body.role, ...data } as Prisma.InstrumentGrantUncheckedCreateInput,
      update: data as Prisma.InstrumentGrantUncheckedUpdateInput,
    });
    await this.audit.record({ actorId: user.id, action: 'planning.grant.set', entity: 'InstrumentGrant', entityId: g.id, diff: { instrument: body.instrument, role: body.role, resources: resources.length } });
    return { id: g.id };
  }

  async remove(user: AuthUser, id: string) {
    await this.access.requireAdmin(user);
    const g = await this.prisma.instrumentGrant.findUnique({ where: { id } });
    if (!g) throw new NotFoundException();
    if (g.instrument === 'PLANIFICACION' && g.role === 'administrador' && g.userId === user.id && !user.roles.includes('ADMIN_PLATAFORMA')) throw new ConflictException('No puede quitarse su propia administración');
    await this.prisma.instrumentGrant.delete({ where: { id } });
    await this.audit.record({ actorId: user.id, action: 'planning.grant.remove', entity: 'InstrumentGrant', entityId: id, diff: { instrument: g.instrument, role: g.role } });
    return { id };
  }
}

@Controller('api/v1/planning')
export class PlanningController {
  constructor(private readonly schools: SchoolsService, private readonly grants: GrantsService, private readonly access: PlanningAccess, private readonly prisma: PrismaService) {}

  /** Qué ve la persona en la portada: si administra y qué instrumentos puede abrir. */
  @Get('me')
  async me(@CurrentUser() u: AuthUser) {
    const instruments = await this.access.visibleInstruments(u);
    // Instrumentos con datos cargados: los demás se muestran «en construcción».
    const loaded = new Set((await this.prisma.monitoringPlan.findMany({ select: { instrument: true }, distinct: ['instrument'] })).map((p) => p.instrument));
    if (await this.prisma.adpAgreement.count()) loaded.add('ADP_EE');
    return { admin: await this.access.isAdmin(u), instruments: instruments.map((i) => ({ code: i, label: INSTRUMENT_LABEL[i as keyof typeof INSTRUMENT_LABEL], loaded: loaded.has(i) })) };
  }

  @Get('schools') listSchools(@CurrentUser() u: AuthUser, @Query('query') query?: string) { return this.schools.list(u, query); }
  @Get('schools/:id/directors') history(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.schools.history(u, id); }

  /** CSV del directorio (campo "file"). ?dryRun=true (por defecto) solo simula. */
  @Post('schools/import') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }))
  async importSchools(@UploadedFile() f: Express.Multer.File | undefined, @Query('dryRun') dryRun: string | undefined, @CurrentUser() u: AuthUser) {
    await this.access.requireAdmin(u);
    if (!f?.buffer?.length) throw new BadRequestException('Adjunte el archivo CSV del directorio');
    return this.schools.importDirectorio(decodeBook(f.buffer), u, dryRun !== 'false');
  }

  @Post('schools/:id') @HttpCode(200) updateSchool(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentUser() u: AuthUser) { return this.schools.updateSchool(u, id, b); }
  @Post('schools/:id/director') @HttpCode(200) setDirector(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentUser() u: AuthUser) { return this.schools.setSchoolDirector(u, id, b); }

  /** Buscador de personas activas para asignar accesos (solo administración de Planificación). */
  @Get('people')
  async people(@CurrentUser() u: AuthUser, @Query('query') query?: string) {
    await this.access.requireAdmin(u);
    const s = (query ?? '').trim();
    if (s.length < 2) return [];
    const words = s.split(/\s+/).slice(0, 4);
    const rows = await this.prisma.user.findMany({
      where: { active: true, AND: words.map((w) => ({ OR: [{ fullName: { contains: w, mode: 'insensitive' as const } }, { run: { contains: w.replace(/\./g, '') } }, { email: { contains: w, mode: 'insensitive' as const } }] })) },
      select: { id: true, fullName: true, position: true, run: true, memberships: { select: { orgUnit: { select: { name: true } } }, take: 1 } }, orderBy: { fullName: 'asc' }, take: 20,
    });
    return rows.map((r) => ({ id: r.id, name: r.fullName, position: r.position, unit: r.memberships[0]?.orgUnit.name ?? null, run: maskRun(r.run) }));
  }

  /** Qué se puede asignar en cada instrumento: establecimientos con convenio (ADP EE) o indicadores cargados. */
  @Get('grants/options')
  async grantOptions(@CurrentUser() u: AuthUser, @Query('instrument') instrument?: string) {
    await this.access.requireAdmin(u);
    if (instrument === 'ADP_EE') {
      const s = await this.prisma.school.findMany({ where: { agreements: { some: {} } }, orderBy: { name: 'asc' }, select: { rbd: true, name: true } });
      return s.map((x) => ({ id: x.rbd, label: `${x.name} (RBD ${x.rbd})`, group: null }));
    }
    const ind = await this.prisma.monitoringIndicator.findMany({
      where: { plan: { instrument: instrument ?? '' } }, orderBy: [{ plan: { code: 'asc' } }, { position: 'asc' }],
      select: { code: true, name: true, shortName: true, group: true, responsibleUnit: true, plan: { select: { code: true } } },
    });
    const seen = new Set<string>();
    return ind.filter((i) => (seen.has(i.code) ? false : (seen.add(i.code), true))).map((i) => ({ id: i.code, label: `${i.code} · ${i.shortName ?? i.name}`, group: (instrument === 'CDC' ? i.group : null) ?? i.responsibleUnit ?? i.plan.code }));
  }

  @Get('grants') listGrants(@CurrentUser() u: AuthUser) { return this.grants.list(u); }
  @Post('grants') @HttpCode(200) setGrant(@Body() body: unknown, @CurrentUser() u: AuthUser) { return this.grants.create(u, parse(grantBody, body)); }
  @Delete('grants/:id') removeGrant(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.grants.remove(u, id); }
}

@Module({ controllers: [PlanningController], providers: [SchoolsService, GrantsService], exports: [SchoolsService] })
export class SchoolsModule {}
