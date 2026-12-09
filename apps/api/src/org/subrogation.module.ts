import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser } from '../auth/auth';
import { RequireModule } from '../catalog/modules.module';
import { parse } from '../common/zod';
import { Notice, NotifyService } from '../notifications/notify.service';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_DEPTH } from './hierarchy';
import { SUBROGATION_REASONS, SUBROGATION_REASON_LABEL, SubrogationLookup, SubrogationReason, dateOnly, santiagoToday } from './subrogation';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida').refine((s) => !Number.isNaN(Date.parse(s)), 'Fecha inválida');
const createBody = z.object({
  absentId: z.string().uuid(),
  /** null: sin subrogante, las solicitudes suben al siguiente nivel. */
  substituteId: z.string().uuid().nullable(),
  fromDate: ymd,
  toDate: ymd.nullable(),
  reason: z.enum(SUBROGATION_REASONS),
  note: z.string().trim().max(500).optional().transform((v) => v || undefined),
  document: z.string().trim().max(200).optional().transform((v) => v || undefined),
});
const fmt = (iso: string) => iso.split('-').reverse().join('-');
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Quién puede registrar o terminar una subrogancia: Gestión de Personas, la administración, la propia persona o alguien sobre ella en la cadena. */
@Injectable()
export class SubrogationService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly notify: NotifyService, private readonly lookup: SubrogationLookup) {}

  private manageAll(u: AuthUser) { return u.roles.includes('GESTION_PERSONAS') || u.roles.includes('ADMIN_PLATAFORMA'); }

  /** ¿`superiorId` está sobre `userId` en la cadena de jefaturas? */
  private async isSuperior(superiorId: string, userId: string) {
    let cur: string | null = userId;
    for (let i = 0; cur && i < MAX_DEPTH; i++) {
      const row: { managerId: string | null } | null = await this.prisma.user.findUnique({ where: { id: cur }, select: { managerId: true } });
      cur = row?.managerId ?? null;
      if (cur === superiorId) return true;
    }
    return false;
  }
  private async canManage(u: AuthUser, absentId: string) { return this.manageAll(u) || u.id === absentId || (await this.isSuperior(u.id, absentId)); }

  private status(r: { revokedAt: Date | null; fromDate: Date; toDate: Date | null }, today: string) {
    if (r.revokedAt) return 'TERMINADA';
    if (iso(r.fromDate) > today) return 'PROGRAMADA';
    if (r.toDate && iso(r.toDate) < today) return 'FINALIZADA';
    return 'VIGENTE';
  }

  async list(u: AuthUser) {
    const all = this.manageAll(u);
    const rows = await this.prisma.subrogation.findMany({
      where: all ? {} : { OR: [{ absentId: u.id }, { substituteId: u.id }, { createdById: u.id }, { absent: { managerId: u.id } }] },
      orderBy: [{ fromDate: 'desc' }, { createdAt: 'desc' }], take: 300,
      include: { absent: { select: { id: true, fullName: true, position: true } }, substitute: { select: { id: true, fullName: true, position: true } } },
    });
    const today = santiagoToday();
    const eff = await this.lookup.effective();
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set([...rows.map((r) => r.createdById), ...[...eff.values()].filter((x): x is string => !!x)])] } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const out = [];
    for (const r of rows) {
      const status = this.status(r, today);
      out.push({
        id: r.id, status, absent: r.absent, substitute: r.substitute, reason: r.reason, reasonLabel: SUBROGATION_REASON_LABEL[r.reason as SubrogationReason] ?? r.reason,
        fromDate: iso(r.fromDate), toDate: r.toDate ? iso(r.toDate) : null, note: r.note, document: r.document, createdBy: names.get(r.createdById) ?? '—', createdAt: r.createdAt,
        // Hoy: quién ocupa realmente su lugar (si no hay subrogante, el siguiente nivel).
        actingNow: status === 'VIGENTE' ? (names.get(eff.get(r.absentId) ?? '') ?? null) : null,
        canEnd: ['VIGENTE', 'PROGRAMADA'].includes(status) && (all || r.absentId === u.id || r.createdById === u.id),
      });
    }
    return { canManageAll: all, today, items: out };
  }

  /** Personas activas para elegir a quien se ausenta o a su subrogante. */
  async people(u: AuthUser, query?: string) {
    const q = query?.trim();
    if (!q || q.length < 2) return [];
    return this.prisma.user.findMany({
      where: { active: true, source: { not: 'establecimiento' }, roles: { none: { role: 'ESTABLECIMIENTO' } }, OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { run: { contains: q.replace(/\./g, '').toUpperCase() } }] },
      select: { id: true, run: true, fullName: true, position: true }, orderBy: { fullName: 'asc' }, take: 20,
    });
  }

  async create(u: AuthUser, raw: unknown) {
    const b = parse(createBody, raw);
    if (!(await this.canManage(u, b.absentId))) throw new ForbiddenException('Solo la propia persona, su jefatura, Gestión de Personas o la administración registran una subrogancia');
    const absent = await this.prisma.user.findUnique({ where: { id: b.absentId }, select: { id: true, fullName: true, active: true } });
    if (!absent) throw new NotFoundException('La persona que se ausenta no existe');
    if (b.substituteId === b.absentId) throw new BadRequestException('Una persona no puede subrogarse a sí misma');
    const sub = b.substituteId ? await this.prisma.user.findUnique({ where: { id: b.substituteId }, include: { roles: true } }) : null;
    if (b.substituteId && (!sub || !sub.active)) throw new BadRequestException('El subrogante no existe o está inactivo');
    if (sub?.roles.some((r) => r.role === 'ESTABLECIMIENTO')) throw new BadRequestException('El personal de establecimientos no puede subrogar');
    const today = santiagoToday();
    const oldest = iso(new Date(dateOnly(today).getTime() - 30 * 86_400_000));
    if (b.fromDate < oldest) throw new BadRequestException('La fecha de inicio no puede ser anterior a 30 días');
    if (b.toDate && b.toDate < b.fromDate) throw new BadRequestException('La fecha de término no puede ser anterior a la de inicio');
    if (b.toDate && b.toDate < today && !this.manageAll(u)) throw new BadRequestException('La fecha de término ya pasó');
    // No se superponen dos subrogancias de la misma persona: se termina la anterior y se registra la nueva.
    const clash = await this.prisma.subrogation.findFirst({
      where: { absentId: b.absentId, revokedAt: null, fromDate: b.toDate ? { lte: dateOnly(b.toDate) } : undefined, OR: [{ toDate: null }, { toDate: { gte: dateOnly(b.fromDate) } }] },
    });
    if (clash) throw new ConflictException(`${absent.fullName} ya tiene una subrogancia del ${fmt(iso(clash.fromDate))} ${clash.toDate ? `al ${fmt(iso(clash.toDate))}` : 'sin fecha de término'}. Termínela antes de registrar otra.`);
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.subrogation.create({
        data: { absentId: b.absentId, substituteId: b.substituteId, fromDate: dateOnly(b.fromDate), toDate: b.toDate ? dateOnly(b.toDate) : null, reason: b.reason, note: b.note, document: b.document, createdById: u.id },
      });
      await this.audit.record({ actorId: u.id, action: 'subrogation.create', entity: 'Subrogation', entityId: r.id, diff: { absentId: b.absentId, substituteId: b.substituteId, from: b.fromDate, to: b.toDate, reason: b.reason } }, tx);
      return r;
    });
    const reports = await this.prisma.user.count({ where: { managerId: b.absentId, active: true } });
    const effective = (await this.lookup.effective()).get(b.absentId);
    const who = effective ? (await this.prisma.user.findUnique({ where: { id: effective }, select: { fullName: true } }))?.fullName ?? null : null;
    const period = `desde el ${fmt(b.fromDate)}${b.toDate ? ` hasta el ${fmt(b.toDate)}` : ' hasta nuevo aviso'}`;
    if (sub) this.notify.toUser(sub.id, 'subrogancia_designada', () => this.notice('Fue designado/a como subrogante', `Usted subroga a ${absent.fullName} ${period}.`, [
      'Mientras dure la subrogancia recibirá las solicitudes y justificaciones que le llegarían a esa jefatura.', 'Lo que ya estaba pendiente a su nombre también lo podrá resolver. En los documentos quedará como «subrogante».',
    ]));
    if (b.absentId !== u.id) this.notify.toUser(b.absentId, 'subrogancia_registrada', () => this.notice('Se registró su ausencia', `Se registró una subrogancia ${period}${sub ? `, a cargo de ${sub.fullName}` : ' sin subrogante: sus solicitudes pasan al siguiente nivel'}.`, []));
    return { id: row.id, reports, actingNow: who, startsToday: b.fromDate <= today };
  }

  async end(u: AuthUser, id: string) {
    const r = await this.prisma.subrogation.findUnique({ where: { id } });
    if (!r) throw new NotFoundException();
    if (!(await this.canManage(u, r.absentId)) && r.createdById !== u.id) throw new ForbiddenException();
    if (r.revokedAt) throw new ConflictException('La subrogancia ya estaba terminada');
    await this.prisma.subrogation.update({ where: { id }, data: { revokedAt: new Date(), revokedById: u.id } });
    await this.audit.record({ actorId: u.id, action: 'subrogation.end', entity: 'Subrogation', entityId: id, diff: { absentId: r.absentId } });
    if (r.substituteId) this.notify.toUser(r.substituteId, 'subrogancia_terminada', () => this.notice('Terminó su subrogancia', 'Ya no subroga. Las solicitudes vuelven a la jefatura titular.', []));
    return { id };
  }

  private notice(title: string, intro: string, steps: string[]): Notice {
    return { subject: title, title, intro: [intro], steps: steps.length ? steps : undefined, button: { label: 'Ver subrogancias', to: '/subrogancias' } };
  }
}

/** Subrogancias: quién reemplaza a una jefatura mientras está ausente. */
@Controller('api/v1/subrogations')
@RequireModule('subrogancias')
export class SubrogationController {
  constructor(private readonly svc: SubrogationService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.svc.list(u); }
  @Get('people') people(@CurrentUser() u: AuthUser, @Query('query') query?: string) { return this.svc.people(u, query); }
  @Post() @HttpCode(200) create(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.create(u, b); }
  @Post(':id/end') @HttpCode(200) end(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.end(u, id); }
}

@Module({ controllers: [SubrogationController], providers: [SubrogationService] })
export class SubrogationModule {}
