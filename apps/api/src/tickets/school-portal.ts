import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isValidRun, normalizeRun } from '@slep/shared';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../auth/auth';
import { RequireModule } from '../catalog/modules.module';
import { parse } from '../common/zod';
import { PrismaService } from '../prisma/prisma.service';
import { parseCsv } from '../users/csv';

/** Cargos que se ofrecen al identificarse. Es una lista de apoyo: el campo acepta otro texto breve. */
export const SCHOOL_ROLE_LABELS = ['Director/a', 'Jefe/a de UTP', 'Inspector/a general', 'Encargado/a de informática', 'Secretaría', 'Docente', 'Educadora o técnico de párvulos', 'Otro'] as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const contactBody = z.object({
  roleLabel: z.string().trim().min(2, 'Indique su cargo').max(60),
  phone: z.string().trim().regex(/^[0-9+()\s-]{7,20}$/, 'Indique un teléfono válido (solo números, +, espacios o guiones)'),
});
const optionalText = (max: number) => z.string().trim().max(max).optional().transform((v) => v || undefined);
const optionalInt = (max: number) => z.union([z.literal('').transform(() => undefined), z.coerce.number().int().min(0).max(max)]).optional();
/** Caracterización informática del establecimiento. Todo es opcional: se completa de a poco y se puede corregir. */
export const techProfileBody = z.object({
  conectividad: z.enum(['Fibra óptica', 'Cobre o ADSL', 'Radioenlace', 'Satelital', 'Sin conexión', 'No lo sé']).optional(),
  proveedor: optionalText(100),
  velocidadMbps: optionalInt(10000),
  computadores: optionalInt(5000),
  notebooks: optionalInt(5000),
  impresoras: optionalInt(500),
  laboratorio: z.enum(['Sí', 'No']).optional(),
  encargadoTi: optionalText(150),
  observaciones: optionalText(1000),
});
export type TechProfile = z.infer<typeof techProfileBody>;

export interface StaffInput { run: string; fullName: string; email?: string; rbd: string; roleLabel: string; phone?: string }
export type EnrollResult = { status: 'creada' | 'actualizada' | 'sin_cambios'; userId: string } | { status: 'error'; message: string };

/** Personal de establecimientos: alta, ficha del establecimiento y datos de contacto. */
@Injectable()
export class SchoolPortalService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** Vínculo de la persona con su establecimiento; si no lo tiene, no puede usar el portal. */
  private async staffOf(u: AuthUser) {
    const s = await this.prisma.schoolStaff.findUnique({ where: { userId: u.id }, include: { school: true, user: { select: { fullName: true, email: true, run: true } } } });
    if (!s) throw new ForbiddenException('Su cuenta no está asociada a un establecimiento. Pida a TI que la vincule.');
    return s;
  }

  async me(u: AuthUser) {
    const s = await this.staffOf(u);
    const colleagues = await this.prisma.schoolStaff.count({ where: { schoolId: s.schoolId, user: { active: true } } });
    return {
      person: { fullName: s.user.fullName, run: s.user.run, email: s.user.email, roleLabel: s.roleLabel, phone: s.phone, confirmed: !!s.confirmedAt },
      school: { rbd: s.school.rbd, name: s.school.name, address: s.school.address, colleagues },
      techProfile: (s.school.techProfile ?? {}) as TechProfile, techUpdatedAt: s.school.techUpdatedAt, roleLabels: SCHOOL_ROLE_LABELS,
    };
  }

  /** La persona confirma cómo contactarla. Sin esto no puede crear solicitudes. */
  async saveContact(u: AuthUser, raw: unknown) {
    const b = parse(contactBody, raw);
    const s = await this.staffOf(u);
    await this.prisma.schoolStaff.update({ where: { id: s.id }, data: { roleLabel: b.roleLabel, phone: b.phone, confirmedAt: new Date() } });
    await this.audit.record({ actorId: u.id, action: 'school.contact.confirm', entity: 'SchoolStaff', entityId: s.id });
    return { ok: true };
  }

  async saveProfile(u: AuthUser, raw: unknown) {
    const b = parse(techProfileBody, raw);
    const s = await this.staffOf(u);
    await this.prisma.school.update({ where: { id: s.schoolId }, data: { techProfile: b as Prisma.InputJsonValue, techUpdatedAt: new Date() } });
    await this.audit.record({ actorId: u.id, action: 'school.profile.update', entity: 'School', entityId: s.schoolId, diff: Object.keys(b) });
    return { ok: true };
  }

  // ---------- administración (TI) ----------
  async listStaff(query?: string) {
    const q = query?.trim();
    const rows = await this.prisma.schoolStaff.findMany({
      where: q ? { OR: [{ user: { fullName: { contains: q, mode: 'insensitive' } } }, { user: { run: { contains: q.replace(/\./g, '').toUpperCase() } } }, { school: { name: { contains: q, mode: 'insensitive' } } }, { school: { rbd: q } }] } : {},
      include: { user: { select: { id: true, run: true, fullName: true, email: true, active: true } }, school: { select: { rbd: true, name: true } } },
      orderBy: [{ school: { name: 'asc' } }, { user: { fullName: 'asc' } }], take: 300,
    });
    return rows.map((r) => ({ id: r.id, userId: r.userId, run: r.user.run, fullName: r.user.fullName, email: r.user.email, active: r.user.active, rbd: r.school.rbd, school: r.school.name, roleLabel: r.roleLabel, phone: r.phone, confirmed: !!r.confirmedAt }));
  }

  async setActive(actor: AuthUser, id: string, active: boolean) {
    const s = await this.prisma.schoolStaff.findUnique({ where: { id } });
    if (!s) throw new NotFoundException();
    await this.prisma.user.update({ where: { id: s.userId }, data: { active } });
    await this.audit.record({ actorId: actor.id, action: active ? 'school.staff.enable' : 'school.staff.disable', entity: 'SchoolStaff', entityId: id });
    return { id, active };
  }

  /**
   * Habilita a una persona de establecimiento. No convierte a quien ya es funcionario o tiene otro perfil: un perfil de establecimiento
   * restringe el acceso y mezclarlo con otros dejaría a la persona sin sus módulos.
   */
  async enroll(tx: Prisma.TransactionClient, i: StaffInput): Promise<EnrollResult> {
    const school = await tx.school.findFirst({ where: { rbd: i.rbd, active: true }, select: { id: true } });
    if (!school) return { status: 'error', message: `No existe el establecimiento con RBD ${i.rbd}` };
    const user = await tx.user.findUnique({ where: { run: i.run }, include: { roles: true } });
    if (user && user.roles.some((r) => r.role !== 'ESTABLECIMIENTO')) return { status: 'error', message: 'Ya es funcionario/a o tiene otro perfil: no se convierte en personal de establecimiento' };
    let changed = false;
    let userId: string;
    if (!user) {
      const c = await tx.user.create({ data: { run: i.run, fullName: i.fullName, email: i.email, position: i.roleLabel, source: 'establecimiento', active: true, roles: { create: [{ role: 'ESTABLECIMIENTO' }] } } });
      userId = c.id; changed = true;
    } else {
      userId = user.id;
      const data: Prisma.UserUpdateInput = {};
      if (!user.active) data.active = true;
      if (!user.email && i.email) data.email = i.email;
      if (Object.keys(data).length) { await tx.user.update({ where: { id: user.id }, data }); changed = true; }
      if (!user.roles.length) { await tx.userRole.create({ data: { userId: user.id, role: 'ESTABLECIMIENTO' } }); changed = true; }
    }
    const staff = await tx.schoolStaff.findUnique({ where: { userId } });
    if (!staff) { await tx.schoolStaff.create({ data: { userId, schoolId: school.id, roleLabel: i.roleLabel, phone: i.phone ?? null } }); changed = true; }
    else if (staff.schoolId !== school.id) { await tx.schoolStaff.update({ where: { id: staff.id }, data: { schoolId: school.id, roleLabel: i.roleLabel, phone: i.phone ?? staff.phone, confirmedAt: null } }); changed = true; }
    return { status: !user || !staff ? 'creada' : changed ? 'actualizada' : 'sin_cambios', userId };
  }

  /** Carga por CSV (run;nombre;correo;rbd;cargo;telefono). Con apply=false solo revisa. */
  async importStaff(actor: AuthUser, raw: unknown) {
    const b = parse(z.object({ csv: z.string().min(5).max(500_000), apply: z.boolean().default(false) }), raw);
    const { header, rows } = parseCsv(b.csv);
    const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    const col = (names: string[]) => header.findIndex((h) => names.includes(norm(h)));
    const idx = { run: col(['run', 'rut']), name: col(['nombre', 'nombre completo']), email: col(['correo', 'email']), rbd: col(['rbd']), role: col(['cargo']), phone: col(['telefono', 'fono']) };
    if (idx.run < 0 || idx.name < 0 || idx.rbd < 0) throw new BadRequestException('El archivo necesita al menos las columnas run, nombre y rbd (opcionales: correo, cargo, telefono)');
    const out: { line: number; run: string; status: string; message?: string }[] = [];
    const ok: StaffInput[] = [];
    for (const r of rows.slice(0, 2000)) {
      const get = (i: number) => (i >= 0 ? (r.cells[i] ?? '').trim() : '');
      if (!r.cells.some((c) => c.trim())) continue;
      const run = get(idx.run);
      if (!isValidRun(run)) { out.push({ line: r.line, run, status: 'error', message: 'RUN inválido' }); continue; }
      const email = get(idx.email).toLowerCase();
      const fullName = get(idx.name);
      if (fullName.length < 3) { out.push({ line: r.line, run: normalizeRun(run), status: 'error', message: 'Falta el nombre' }); continue; }
      if (email && !EMAIL.test(email)) { out.push({ line: r.line, run: normalizeRun(run), status: 'error', message: 'Correo inválido' }); continue; }
      const phone = get(idx.phone);
      if (phone && !/^[0-9+()\s-]{7,20}$/.test(phone)) { out.push({ line: r.line, run: normalizeRun(run), status: 'error', message: 'Teléfono inválido' }); continue; }
      ok.push({ run: normalizeRun(run), fullName, email: email || undefined, rbd: get(idx.rbd), roleLabel: get(idx.role).slice(0, 60) || 'Otro', phone: phone || undefined });
      out.push({ line: r.line, run: normalizeRun(run), status: 'pendiente' });
    }
    // Cada fila se evalúa y, si se pide, se aplica en su propia transacción: una fila con error no frena las demás.
    const counts = { creada: 0, actualizada: 0, sin_cambios: 0, error: out.filter((o) => o.status === 'error').length };
    for (const item of ok) {
      const line = out.find((o) => o.status === 'pendiente' && o.run === item.run)!;
      const res = await this.prisma.$transaction(async (tx) => {
        const r = await this.enroll(tx, item);
        if (!b.apply) throw new RollbackPreview(r);
        return r;
      }).catch((e) => { if (e instanceof RollbackPreview) return e.result; throw e; });
      line.status = res.status; if (res.status === 'error') line.message = res.message;
      counts[res.status]++;
    }
    if (b.apply) await this.audit.record({ actorId: actor.id, action: 'school.staff.import', entity: 'SchoolStaff', diff: counts });
    return { applied: b.apply, counts, rows: out };
  }

  /** Habilita a los directores vigentes que ya figuran en el directorio de establecimientos. */
  async enableDirectors(actor: AuthUser, raw: unknown) {
    const b = parse(z.object({ apply: z.boolean().default(false) }), raw);
    const dirs = await this.prisma.schoolDirector.findMany({ where: { endedAt: null, school: { active: true } }, include: { user: true, school: true } });
    const counts = { creada: 0, actualizada: 0, sin_cambios: 0, error: 0 };
    const problems: { rbd: string; school: string; message: string }[] = [];
    for (const d of dirs) {
      const res = await this.prisma.$transaction(async (tx) => {
        const r = await this.enroll(tx, { run: d.user.run, fullName: d.user.fullName, email: d.user.email ?? undefined, rbd: d.school.rbd, roleLabel: 'Director/a', phone: d.phone ?? undefined });
        if (!b.apply) throw new RollbackPreview(r);
        return r;
      }).catch((e) => { if (e instanceof RollbackPreview) return e.result; throw e; });
      counts[res.status]++;
      if (res.status === 'error') problems.push({ rbd: d.school.rbd, school: d.school.name, message: res.message });
    }
    if (b.apply) await this.audit.record({ actorId: actor.id, action: 'school.directors.enable', entity: 'SchoolStaff', diff: counts });
    return { applied: b.apply, total: dirs.length, counts, problems };
  }
}

class RollbackPreview extends Error {
  constructor(public readonly result: EnrollResult) { super('preview'); }
}

/** Ficha del establecimiento y datos de contacto de quien trabaja en él. */
@Controller('api/v1/school-portal')
@RequireModule('establecimiento')
export class SchoolPortalController {
  constructor(private readonly svc: SchoolPortalService) {}
  @Get() me(@CurrentUser() u: AuthUser) { return this.svc.me(u); }
  @Post('contact') @HttpCode(200) contact(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.saveContact(u, b); }
  @Post('profile') @HttpCode(200) profile(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.saveProfile(u, b); }
}

/** Altas y bajas del personal de establecimientos, desde la administración de la mesa de ayuda. */
@Controller('api/v1/ticket-admin/school-staff')
@RequireModule('mesa_ayuda_admin')
export class SchoolStaffAdminController {
  constructor(private readonly svc: SchoolPortalService) {}
  @Get() list(@Query('query') query?: string) { return this.svc.listStaff(query); }
  @Post('import') @HttpCode(200) import(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.importStaff(u, b); }
  @Post('directors') @HttpCode(200) directors(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.enableDirectors(u, b); }
  @Post(':id/active') @HttpCode(200) active(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) {
    return this.svc.setActive(u, id, parse(z.object({ active: z.boolean() }), b).active);
  }
}
