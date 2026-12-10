import {
  BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  BALANCE_CSV_COLUMNS, fmtAmount, PERMIT_ACTIVE_STATUSES, PERMIT_KINDS, PERMIT_KIND_LABEL, PERMIT_STATUS_LABEL, PERMIT_UNIT, PermitKind, PermitRequestInput, PermitStatus,
  addDays, evaluatePermit, isIsoDate, isValidRun, normalizeRun, overlaps, parseDecimal,
} from '@slep/shared';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth';
import { loadEnv } from '../config/env';
import { SIGNER_ROLE_LABEL, SigningContext, assertFesAllowed, authMethodLabel, declarationFor, isTestAuth, maskRun } from '../documents/signature-common';
import { appendSignatureRecord } from '../documents/signature-record.pdf';
import { buildVerification, formatVerificationCode, generateVerificationCode } from '../documents/verification';
import { HierarchyService, personLabel } from '../org/hierarchy';
import { SubrogationLookup, actIds, mineIds } from '../org/subrogation';
import { NotifyService } from '../notifications/notify.service';
import { PrismaService } from '../prisma/prisma.service';
import { DOCUMENT_STORAGE, DocumentStorage, sha256 } from '../storage/storage';
import { parseCsv } from '../users/csv';
import { PERMIT_TEMPLATE, renderPermit } from './permit.pdf';

type Tx = Prisma.TransactionClient;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const santiagoToday = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
/** Estado de la solicitud mientras espera la firma de cada calidad. */
const WAITING: Record<string, PermitStatus> = { SOLICITANTE: 'PENDIENTE_SOLICITANTE', JEFATURA: 'PENDIENTE_JEFATURA', RESPONSABLE: 'PENDIENTE_RESPONSABLE', GDP: 'PENDIENTE_GDP' };
const GDP_ROLES = ['GESTION_PERSONAS', 'ADMIN_PLATAFORMA'] as const;
const isGdp = (u: AuthUser) => u.roles.some((r) => (GDP_ROLES as readonly string[]).includes(r));
const leaveInclude = {
  case: { include: { documents: { orderBy: { version: 'desc' as const }, take: 1, include: { signatureRequests: { include: { signers: { orderBy: { seq: 'asc' as const } } } } } } } },
} satisfies Prisma.LeaveRequestInclude;
type LeaveFull = Prisma.LeaveRequestGetPayload<{ include: typeof leaveInclude }>;

@Injectable()
export class PermitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly hierarchy: HierarchyService,
    @Inject(DOCUMENT_STORAGE) private readonly storage: DocumentStorage,
    private readonly notify: NotifyService,
    private readonly subs: SubrogationLookup,
  ) {}

  // ---------- festivos y saldos ----------
  async holidaySet(from: string, to: string) {
    const rows = await this.prisma.holiday.findMany({ where: { date: { gte: new Date(from), lte: new Date(to) } } });
    return new Set(rows.map((h) => iso(h.date)));
  }

  /** Saldo del tipo y año: base informada por GDP menos lo solicitado (en trámite o aprobado) después de la fecha de corte. */
  async balance(userId: string, year: number, kind: PermitKind, tx: Tx | PrismaService = this.prisma) {
    const base = await tx.leaveBalance.findUnique({ where: { userId_year_kind: { userId, year, kind } } });
    if (!base) return { kind, year, unit: PERMIT_UNIT[kind], base: null as number | null, used: 0, available: null as number | null, asOf: null as Date | null };
    const used = await tx.leaveRequest.aggregate({
      _sum: { amount: true },
      where: { requesterId: userId, kind, status: { in: PERMIT_ACTIVE_STATUSES }, createdAt: { gt: base.asOf }, startDate: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } },
    });
    const b = Number(base.base);
    const u = Number(used._sum.amount ?? 0);
    return { kind, year, unit: PERMIT_UNIT[kind], base: b, used: u, available: Math.round((b - u) * 100) / 100, asOf: base.asOf };
  }

  async myBalances(user: AuthUser, year: number) {
    return Promise.all(PERMIT_KINDS.map((k) => this.balance(user.id, year, k)));
  }

  // ---------- creación ----------
  async create(input: PermitRequestInput, actor: AuthUser, idempotencyKey?: string) {
    if (idempotencyKey) {
      const prev = await this.prisma.leaveRequest.findUnique({ where: { idempotencyKey } });
      if (prev) return this.get(prev.id, actor);
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, include: { memberships: { include: { orgUnit: true } } } });
    if (!user.active) throw new ForbiddenException();
    const chain = await this.hierarchy.chainFor(actor.id);
    if (!chain.manager) throw new ConflictException({ code: 'SIN_JEFATURA', message: 'No tiene una jefatura directa registrada. Pida a Gestión de Personas que la registre antes de solicitar.' });
    if (!chain.responsible) throw new ConflictException({ code: 'SIN_RESPONSABLE', message: 'No se encontró al responsable de su centro de responsabilidad (subdirección o Dirección Ejecutiva) en su cadena de jefaturas.' });
    if (!(await this.prisma.user.count({ where: { active: true, roles: { some: { role: 'GESTION_PERSONAS', orgUnitId: null } } } }))) {
      throw new ConflictException({ code: 'SIN_GDP', message: 'No hay usuarios de Gestión de Personas habilitados para registrar la solicitud.' });
    }

    const year = Number(input.startDate.slice(0, 4));
    const horizonEnd = input.kind === 'FERIADO_LEGAL' ? input.endDate : addDays(input.startDate, 60);
    if (horizonEnd < input.startDate || horizonEnd > addDays(input.startDate, 400)) throw new BadRequestException('Rango de fechas inválido');
    const holidays = await this.holidaySet(input.startDate, horizonEnd);
    const bal = await this.balance(actor.id, year, input.kind);
    const fractions = input.kind === 'FERIADO_LEGAL'
      ? (await this.prisma.leaveRequest.findMany({
        where: { requesterId: actor.id, kind: 'FERIADO_LEGAL', status: { in: PERMIT_ACTIVE_STATUSES }, startDate: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } }, select: { amount: true },
      })).map((r) => Number(r.amount))
      : [];
    const now = new Date();
    const { computed, issues } = evaluatePermit(input, { today: santiagoToday(now), nowMs: now.getTime(), holidays, available: bal.available, otherLegalFractions: fractions });
    if (issues.length || !computed) throw new UnprocessableEntityException({ code: 'SOLICITUD_INVALIDA', message: issues[0]?.message ?? 'Solicitud inválida', issues });

    // Superposición con otras solicitudes vigentes del mismo funcionario.
    const active = await this.prisma.leaveRequest.findMany({
      where: { requesterId: actor.id, status: { in: PERMIT_ACTIVE_STATUSES }, startDate: { lte: new Date(computed.endDate) }, endDate: { gte: new Date(computed.startDate) } },
    });
    for (const o of active) {
      const clash = overlaps({ kind: computed.kind, startDate: computed.startDate, endDate: computed.endDate }, { kind: o.kind as PermitKind, startDate: iso(o.startDate), endDate: iso(o.endDate) });
      const sameDayHours = computed.kind === 'PERMISO_COMPENSATORIO' && o.kind === 'PERMISO_COMPENSATORIO' && iso(o.startDate) === computed.startDate
        && input.kind === 'PERMISO_COMPENSATORIO' && input.startTime && input.endTime && o.startTime && o.endTime && input.startTime < o.endTime && o.startTime < input.endTime;
      if (clash || sameDayHours) {
        throw new ConflictException({ code: 'SOLAPAMIENTO', message: `Ya tiene una solicitud de ${PERMIT_KIND_LABEL[o.kind as PermitKind]} vigente que coincide con esas fechas.` });
      }
    }

    const signersPlan = [
      { role: 'SOLICITANTE', userId: actor.id, run: user.run, name: user.fullName },
      { role: 'JEFATURA', userId: chain.manager.id, run: chain.manager.run, name: personLabel(chain.manager) },
      ...(chain.responsible.id !== chain.manager.id ? [{ role: 'RESPONSABLE', userId: chain.responsible.id, run: chain.responsible.run, name: personLabel(chain.responsible) }] : []),
      { role: 'GDP', userId: null as string | null, run: '', name: 'Gestión de Personas' },
    ];
    const reason = 'reason' in input ? input.reason : undefined;
    const code = generateVerificationCode();
    const requestId = (await this.prisma.$queryRaw<{ id: string }[]>`select gen_random_uuid()::text as id`)[0].id;
    const env = loadEnv();
    const pdf = await renderPermit({
      requestId, version: 1, createdAt: now, kind: computed.kind,
      requester: { name: user.fullName, run: user.run, position: user.position, unit: user.memberships[0]?.orgUnit.name },
      startDate: computed.startDate, endDate: computed.endDate, amount: computed.amount, dayPart: computed.dayPart,
      startTime: input.kind === 'PERMISO_COMPENSATORIO' ? input.startTime : null, endTime: input.kind === 'PERMISO_COMPENSATORIO' ? input.endTime : null,
      reason, exceptionReason: input.exceptionReason || null, balanceAtRequest: bal.available,
      signers: signersPlan.map((s) => ({
        role: s.role as 'SOLICITANTE', name: s.userId ? s.name : null,
        title: s.role === 'RESPONSABLE' && chain.responsible!.id ? 'Responsable del centro de responsabilidad' : s.name,
      })),
      watermark: env.DEPLOYMENT_ENV === 'production' ? null : `AMBIENTE ${env.DEPLOYMENT_ENV.toUpperCase()} - SIN VALIDEZ`,
      verification: await buildVerification(env.APP_BASE_URL, code),
    });
    const key = `documentos/permisos/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${requestId}/v1/solicitud-original.pdf`;
    const obj = await this.storage.put(key, pdf, 'application/pdf');

    const created = await this.prisma.$transaction(async (tx) => {
      const c = await tx.case.create({ data: { module: 'PERSONAS', kind: 'SOLICITUD_PERMISO', status: 'PENDIENTE_SOLICITANTE', title: `${PERMIT_KIND_LABEL[computed.kind]} - ${user.fullName}`, reference: requestId } });
      const leave = await tx.leaveRequest.create({
        data: {
          id: requestId, caseId: c.id, kind: computed.kind, requesterId: actor.id, requesterName: user.fullName, requesterRun: user.run,
          requesterPosition: user.position, requesterUnit: user.memberships[0]?.orgUnit.name,
          startDate: new Date(computed.startDate), endDate: new Date(computed.endDate), amount: computed.amount, dayPart: computed.dayPart,
          startTime: input.kind === 'PERMISO_COMPENSATORIO' ? input.startTime : null, endTime: input.kind === 'PERMISO_COMPENSATORIO' ? input.endTime : null,
          reason, exceptionReason: input.exceptionReason || null, balanceAtRequest: bal.available, idempotencyKey: idempotencyKey ?? null,
        },
      });
      const d = await tx.document.create({
        data: {
          caseId: c.id, version: 1, templateName: PERMIT_TEMPLATE.name, templateVersion: PERMIT_TEMPLATE.version, status: 'FINAL',
          originalKey: obj.key, originalSha256: obj.sha256, signatureStatus: 'PENDIENTE_FES', createdById: actor.id, verificationCode: code,
        },
      });
      await tx.signatureRequest.create({
        data: {
          documentId: d.id, provider: 'FES', environment: env.NODE_ENV, idempotencyKey: `fes-${d.id}`,
          signers: { create: signersPlan.map((s, i) => ({ role: s.role, seq: i, userId: s.userId, signerRun: s.run, signerName: s.name })) },
        },
      });
      await this.audit.record({ actorId: actor.id, action: 'permit.create', entity: 'LeaveRequest', entityId: leave.id, diff: { kind: computed.kind, amount: computed.amount, startDate: computed.startDate, endDate: computed.endDate, exception: computed.needsException } }, tx);
      await this.audit.record({ actorId: actor.id, action: 'document.finalize_fes', entity: 'Document', entityId: d.id, diff: { sha256: obj.sha256 } }, tx);
      return leave;
    });
    await this.announce(created.id);
    return this.get(created.id, actor);
  }

  // ---------- consulta ----------
  private async load(id: string): Promise<LeaveFull> {
    const l = await this.prisma.leaveRequest.findUnique({ where: { id }, include: leaveInclude });
    if (!l) throw new NotFoundException();
    return l;
  }

  private signersOf(l: LeaveFull) {
    return l.case.documents[0]?.signatureRequests[0]?.signers ?? [];
  }
  /** Quien debe firmar ahora (el de menor orden pendiente), si la solicitud sigue en trámite. */
  /**
   * Aviso por correo según el estado de la solicitud: a quien le toca firmar (o a todo GDP cuando es su turno),
   * y a quien la pidió cuando se aprueba o se rechaza. Nunca hace fallar la operación.
   */
  private async announce(id: string) {
    try {
      const l = await this.load(id);
      const kind = PERMIT_KIND_LABEL[l.kind as PermitKind];
      const when = l.startDate.getTime() === l.endDate.getTime() ? iso(l.startDate).split('-').reverse().join('-') : `${iso(l.startDate).split('-').reverse().join('-')} al ${iso(l.endDate).split('-').reverse().join('-')}`;
      const detail = [`Tipo: ${kind}`, `Funcionario/a: ${l.requesterName}`, `Fechas: ${when}`, `Cantidad: ${fmtAmount(Number(l.amount))} ${PERMIT_UNIT[l.kind as PermitKind]}`, ...(l.reason ? [`Motivo: ${l.reason}`] : [])];
      if (l.status === 'APROBADA' || l.status === 'RECHAZADA') {
        const ok = l.status === 'APROBADA';
        this.notify.toUser(l.requesterId, ok ? 'permiso_aprobado' : 'permiso_rechazado', () => ({
          subject: `Tu solicitud de ${kind.toLowerCase()} fue ${ok ? 'aprobada' : 'rechazada'}`,
          title: `Solicitud de ${kind.toLowerCase()} ${ok ? 'aprobada' : 'rechazada'}`,
          intro: [ok ? 'Tu solicitud completó todas las firmas y quedó aprobada. El documento firmado está disponible en la plataforma.' : 'Tu solicitud fue rechazada.'],
          items: detail,
          alert: !ok && l.rejectedReason ? `Motivo del rechazo (${SIGNER_ROLE_LABEL[l.rejectedRole ?? ''] ?? l.rejectedRole}): ${l.rejectedReason}` : undefined,
          button: { label: 'Ver mi solicitud', to: `/permisos/${l.id}` },
        }));
        return;
      }
      const next = this.nextSigner(l);
      if (!next || next.role === 'SOLICITANTE') return;
      const to = next.role === 'GDP'
        ? (await this.prisma.user.findMany({ where: { active: true, roles: { some: { role: 'GESTION_PERSONAS' } } }, select: { id: true } })).map((u) => u.id)
        : next.userId ? [(await this.subs.holders([next.userId])).get(next.userId)?.id ?? next.userId] : [];
      const role = SIGNER_ROLE_LABEL[next.role] ?? next.role;
      this.notify.toUsers(to, 'permiso_por_firmar', () => ({
        subject: `Solicitud de ${kind.toLowerCase()} de ${l.requesterName} espera tu firma`,
        title: `Solicitud de ${kind.toLowerCase()} por firmar`,
        intro: [`${l.requesterName} pidió ${kind.toLowerCase()} y la solicitud espera tu firma como ${role.toLowerCase()}.`],
        items: detail,
        steps: [
          'Ingresa a SLEP Digital con tu cuenta institucional @slepvalparaiso.cl o con tu ClaveÚnica.',
          'Presiona el botón de este correo, o la campana arriba a la derecha, y abre la solicitud.',
          'Revisa el documento. Para aprobarla, marca que aceptas su contenido y presiona «Firmar y aprobar».',
          'Si no corresponde, presiona «Rechazar solicitud…», escribe el motivo y confirma: le llegará a la persona.',
        ],
        button: { label: 'Revisar y firmar', to: `/permisos/${l.id}` },
      }));
    } catch {
      /* el aviso nunca bloquea la solicitud */
    }
  }
  private nextSigner(l: LeaveFull) {
    if (!(l.status as string).startsWith('PENDIENTE')) return null;
    return this.signersOf(l).find((s) => s.status === 'PENDIENTE') ?? null;
  }
  private canActAs(s: { role: string; userId: string | null } | null, u: AuthUser) {
    return !!s && (actIds(u).includes(s.userId ?? '') || (s.role === 'GDP' && u.roles.includes('GESTION_PERSONAS')));
  }
  private canRead(l: LeaveFull, u: AuthUser) {
    return l.requesterId === u.id || isGdp(u) || u.roles.includes('AUDITOR') || this.signersOf(l).some((s) => mineIds(u).includes(s.userId ?? ''));
  }

  /** Quién resuelve hoy lo que está a nombre de una persona ausente. Se usa para mostrar al subrogante en lugar de quien está con licencia o feriado. */
  private async holders(ls: LeaveFull[]) {
    const ids = ls.flatMap((l) => this.signersOf(l).filter((s) => s.status === 'PENDIENTE' && s.userId).map((s) => s.userId!));
    return ids.length ? this.subs.holders(ids) : new Map<string, { id: string; fullName: string } | null>();
  }
  private view(l: LeaveFull, u: AuthUser, holders: Map<string, { id: string; fullName: string } | null> = new Map()) {
    const doc = l.case.documents[0];
    const next = this.nextSigner(l);
    const mine = this.canActAs(next, u);
    return {
      id: l.id, kind: l.kind, kindLabel: PERMIT_KIND_LABEL[l.kind as PermitKind], unit: PERMIT_UNIT[l.kind as PermitKind],
      status: l.status, statusLabel: PERMIT_STATUS_LABEL[l.status as PermitStatus],
      requester: { id: l.requesterId, name: l.requesterName, runMasked: maskRun(l.requesterRun), position: l.requesterPosition, unit: l.requesterUnit },
      startDate: iso(l.startDate), endDate: iso(l.endDate), amount: Number(l.amount), dayPart: l.dayPart, startTime: l.startTime, endTime: l.endTime,
      reason: l.reason, exceptionReason: l.exceptionReason, balanceAtRequest: l.balanceAtRequest == null ? null : Number(l.balanceAtRequest),
      rejection: l.status === 'RECHAZADA' ? { role: SIGNER_ROLE_LABEL[l.rejectedRole ?? ''] ?? l.rejectedRole, reason: l.rejectedReason, at: l.decidedAt } : null,
      createdAt: l.createdAt,
      document: doc ? { id: doc.id, sha256: doc.originalSha256, signedSha256: doc.signedSha256, verificationCode: doc.verificationCode ? formatVerificationCode(doc.verificationCode) : null, signatureStatus: doc.signatureStatus } : null,
      signers: this.signersOf(l).map((s) => {
        const h = s.status === 'PENDIENTE' && s.userId ? holders.get(s.userId) : undefined;
        return { role: s.role, roleLabel: SIGNER_ROLE_LABEL[s.role] ?? s.role, name: h ? `${h.fullName} (S)` : s.signerName, status: s.status, signedAt: s.signedAt, current: s.id === next?.id, ...(h ? { onBehalfOf: s.signerName } : {}) };
      }),
      canSign: mine, canReject: mine && next?.role !== 'SOLICITANTE',
      canCancel: l.requesterId === u.id && (l.status as string).startsWith('PENDIENTE'),
    };
  }

  async get(id: string, user: AuthUser) {
    const l = await this.load(id);
    if (!this.canRead(l, user)) throw new NotFoundException();
    return this.view(l, user, await this.holders([l]));
  }

  async listMine(user: AuthUser) {
    const rows = await this.prisma.leaveRequest.findMany({ where: { requesterId: user.id }, include: leaveInclude, orderBy: { createdAt: 'desc' }, take: 100 });
    const h = await this.holders(rows);
    return rows.map((l) => this.view(l, user, h));
  }

  /** Solicitudes que esperan la firma del usuario (como jefatura, responsable o Gestión de Personas) y, para él, la propia pendiente. */
  async inbox(user: AuthUser) {
    const signers = await this.prisma.signatureSigner.findMany({
      where: {
        status: 'PENDIENTE',
        OR: [{ userId: { in: actIds(user) } }, ...(user.roles.includes('GESTION_PERSONAS') ? [{ role: 'GDP' }] : [])],
        request: { provider: 'FES', document: { case: { leave: { status: { in: Object.values(WAITING) } } } } },
      },
      include: { request: { include: { document: { include: { case: { include: { leave: { include: leaveInclude } } } } } } } },
    });
    const out = [];
    for (const s of signers) {
      const l = s.request.document.case.leave;
      if (!l) continue;
      const full = await this.load(l.id);
      if (this.nextSigner(full)?.id === s.id) out.push(this.view(full, user, await this.holders([full])));
    }
    return out.sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
  }

  /** Todas las solicitudes (Gestión de Personas y auditoría). */
  async listAll(user: AuthUser, q: { status?: string; kind?: string; query?: string; page?: number }) {
    if (!isGdp(user) && !user.roles.includes('AUDITOR')) throw new ForbiddenException();
    const where: Prisma.LeaveRequestWhereInput = {};
    if (q.status && q.status in PERMIT_STATUS_LABEL) where.status = q.status;
    if (q.kind && (PERMIT_KINDS as readonly string[]).includes(q.kind)) where.kind = q.kind;
    if (q.query?.trim()) where.OR = [{ requesterName: { contains: q.query.trim(), mode: 'insensitive' } }, { requesterRun: { contains: q.query.trim().replace(/\./g, '').toUpperCase() } }];
    const page = Math.max(1, Number(q.page) || 1);
    const [total, rows] = await Promise.all([
      this.prisma.leaveRequest.count({ where }),
      this.prisma.leaveRequest.findMany({ where, include: leaveInclude, orderBy: { createdAt: 'desc' }, skip: (page - 1) * 25, take: 25 }),
    ]);
    const h = await this.holders(rows);
    return { total, page, pageSize: 25, data: rows.map((l) => this.view(l, user, h)) };
  }

  async download(id: string, user: AuthUser, which: 'original' | 'signed') {
    const l = await this.load(id);
    if (!this.canRead(l, user)) throw new NotFoundException();
    const doc = l.case.documents[0];
    const key = which === 'signed' ? doc?.signedKey : doc?.originalKey;
    const expected = which === 'signed' ? doc?.signedSha256 : doc?.originalSha256;
    if (!doc || !key || !expected) throw new NotFoundException();
    const data = await this.storage.get(key);
    if (sha256(data) !== expected) throw new ConflictException('Integridad del documento no verificada');
    await this.audit.record({ actorId: user.id, action: 'document.download', entity: 'Document', entityId: doc.id, diff: { which } });
    return data;
  }

  // ---------- firma ----------
  async sign(id: string, user: AuthUser, ctx: SigningContext, input: { accept: boolean; documentSha256: string }) {
    if (!input.accept) throw new BadRequestException('Debe aceptar expresamente el contenido del documento para firmar');
    const l = await this.load(id);
    if (!this.canRead(l, user)) throw new NotFoundException();
    const doc = l.case.documents[0];
    const next = this.nextSigner(l);
    if (!doc || !next || doc.signatureStatus !== 'PENDIENTE_FES') throw new ConflictException('No hay una firma pendiente para esta solicitud');
    if (next.userId === user.id && user.replacedBy) throw new ConflictException({ code: 'EN_SUBROGANCIA', message: `Tiene una subrogancia vigente: ${user.replacedBy.fullName} resuelve esta firma mientras usted está ausente. Si ya volvió, termine la subrogancia en «Subrogancias».` });
    if (!this.canActAs(next, user)) {
      const mineLater = this.signersOf(l).some((s) => s.userId === user.id && s.status === 'PENDIENTE');
      if (mineLater) throw new ConflictException({ code: 'NO_ES_SU_TURNO', message: `Aún no es su turno: falta la firma de ${SIGNER_ROLE_LABEL[next.role] ?? next.role}.` });
      if (this.signersOf(l).some((s) => s.userId === user.id && s.status === 'FIRMADO')) throw new ConflictException({ code: 'YA_FIRMO', message: 'Usted ya firmó esta solicitud.' });
      throw new ForbiddenException('Usted no es firmante de esta solicitud');
    }
    if (input.documentSha256 !== doc.originalSha256) {
      throw new ConflictException({ code: 'DOCUMENTO_DISTINTO', message: 'El documento cambió desde que lo revisó. Vuelva a abrirlo antes de firmar.' });
    }
    assertFesAllowed(ctx);
    // Nadie firma dos veces la misma solicitud en calidades distintas salvo que el sistema lo haya designado así (una sola persona por calidad).
    const now = new Date();
    const upd = await this.prisma.signatureSigner.updateMany({
      where: { id: next.id, status: 'PENDIENTE' },
      data: {
        status: 'FIRMADO', signedAt: now, documentSha256: doc.originalSha256, authMethod: ctx.authMethod, authAt: ctx.authAt, ip: ctx.ip,
        userAgent: ctx.userAgent?.slice(0, 300), declaration: declarationFor(ctx.provider),
        ...(next.role === 'GDP' ? { userId: user.id, signerRun: user.run, signerName: user.fullName } : {}),
        // Quien firma en lugar de una persona ausente queda registrado como subrogante.
        ...(next.userId && next.userId !== user.id ? { userId: user.id, signerRun: user.run, signerName: `${user.fullName} (S)` } : {}),
      },
    });
    if (upd.count !== 1) throw new ConflictException('Esta firma ya fue registrada');
    await this.audit.record({ actorId: user.id, action: 'signature.fes.sign', entity: 'Document', entityId: doc.id, diff: { role: next.role, authMethod: ctx.authMethod, ...(next.userId && next.userId !== user.id ? { onBehalfOf: next.userId } : {}) }, ip: ctx.ip });

    const fresh = await this.load(id);
    const following = this.signersOf(fresh).find((s) => s.status === 'PENDIENTE');
    if (following) {
      await this.prisma.leaveRequest.update({ where: { id }, data: { status: WAITING[following.role] } });
      await this.prisma.case.update({ where: { id: l.caseId }, data: { status: WAITING[following.role] } });
    } else {
      await this.complete(fresh);
    }
    await this.announce(id);
    return this.get(id, user);
  }

  /** Con todas las firmas: agrega la constancia, guarda el PDF firmado aparte del original y cierra la solicitud. */
  private async complete(l: LeaveFull) {
    const doc = l.case.documents[0];
    const request = doc.signatureRequests[0];
    const claimed = await this.prisma.signatureRequest.updateMany({ where: { id: request.id, status: 'PENDIENTE' }, data: { status: 'COMPLETANDO' } });
    if (claimed.count !== 1) return;
    try {
      const original = await this.storage.get(doc.originalKey);
      if (sha256(original) !== doc.originalSha256) throw new ConflictException('Integridad del documento original no verificada');
      const env = loadEnv();
      const signers = this.signersOf(l);
      const completedAt = new Date();
      const signedPdf = await appendSignatureRecord(original, {
        documentTitle: `Solicitud de ${PERMIT_KIND_LABEL[l.kind as PermitKind]}`, actaId: l.id, idLabel: 'Identificador de solicitud', version: doc.version,
        generatedAt: doc.createdAt, originalSha256: doc.originalSha256, completedAt,
        signers: signers.map((s) => ({ role: SIGNER_ROLE_LABEL[s.role] ?? s.role, name: s.signerName, runMasked: maskRun(s.signerRun), signedAt: s.signedAt!, authMethod: authMethodLabel(s.authMethod) })),
        verification: await buildVerification(env.APP_BASE_URL, doc.verificationCode!),
        simulatedIdentity: signers.some((s) => s.authMethod?.startsWith('dev')),
        testEnvironmentNote: signers.some((s) => s.authMethod?.startsWith('dev'))
          ? 'AMBIENTE DE PRUEBAS: identidad simulada, sin validez de firma.'
          : signers.some((s) => isTestAuth(s.authMethod))
            ? 'AMBIENTE DE PRUEBAS: ClaveÚnica de pruebas, sin validez de firma.'
            : env.DEPLOYMENT_ENV !== 'production' ? `AMBIENTE DE PRUEBAS (${env.DEPLOYMENT_ENV.toUpperCase()}): sin validez de firma.` : null,
      });
      const key = doc.originalKey.replace('solicitud-original.pdf', 'solicitud-firmada-fes.pdf');
      const signed = await this.storage.put(key, signedPdf, 'application/pdf');
      await this.prisma.$transaction(async (tx) => {
        await tx.document.update({ where: { id: doc.id }, data: { status: 'FIRMADO', signatureStatus: 'FIRMA_ELECTRONICA_SIMPLE', signedKey: signed.key, signedSha256: signed.sha256 } });
        await tx.signatureRequest.update({ where: { id: request.id }, data: { status: 'FIRMADO' } });
        await tx.leaveRequest.update({ where: { id: l.id }, data: { status: 'APROBADA', decidedAt: completedAt } });
        await tx.case.update({ where: { id: l.caseId }, data: { status: 'APROBADA', closedAt: completedAt } });
        await this.audit.record({ action: 'signature.fes.complete', entity: 'Document', entityId: doc.id, diff: { signedSha256: signed.sha256, signers: signers.length } }, tx);
        await this.audit.record({ action: 'permit.approve', entity: 'LeaveRequest', entityId: l.id, diff: { kind: l.kind, amount: Number(l.amount) } }, tx);
      });
    } catch (e) {
      await this.prisma.signatureRequest.update({ where: { id: request.id }, data: { status: 'PENDIENTE' } });
      throw e;
    }
  }

  async reject(id: string, user: AuthUser, reason: string) {
    const l = await this.load(id);
    if (!this.canRead(l, user)) throw new NotFoundException();
    const next = this.nextSigner(l);
    if (next && next.userId === user.id && user.replacedBy) throw new ConflictException({ code: 'EN_SUBROGANCIA', message: ('Tiene una subrogancia vigente: ' + user.replacedBy.fullName + ' resuelve esto mientras usted está ausente.') });
    if (!this.canActAs(next, user) || next!.role === 'SOLICITANTE') throw new ForbiddenException('No le corresponde pronunciarse sobre esta solicitud ahora');
    await this.close(l, 'RECHAZADA', { rejectedById: user.id, rejectedRole: next!.role, rejectedReason: reason }, user, 'permit.reject', { role: next!.role });
    await this.announce(id);
    return this.get(id, user);
  }

  async cancel(id: string, user: AuthUser) {
    const l = await this.load(id);
    if (l.requesterId !== user.id) throw new NotFoundException();
    if (!(l.status as string).startsWith('PENDIENTE')) throw new ConflictException('La solicitud ya no se puede anular');
    await this.close(l, 'ANULADA', {}, user, 'permit.cancel', {});
    return this.get(id, user);
  }

  private async close(l: LeaveFull, status: 'RECHAZADA' | 'ANULADA', extra: Prisma.LeaveRequestUpdateInput, actor: AuthUser, action: string, diff: Prisma.InputJsonValue) {
    const doc = l.case.documents[0];
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.leaveRequest.update({ where: { id: l.id }, data: { ...extra, status, decidedAt: now } });
      await tx.case.update({ where: { id: l.caseId }, data: { status, closedAt: now } });
      await tx.document.update({ where: { id: doc.id }, data: { signatureStatus: 'ANULADO' } });
      await tx.signatureRequest.update({ where: { id: doc.signatureRequests[0].id }, data: { status: status === 'RECHAZADA' ? 'RECHAZADO' : 'ANULADO' } });
      await this.audit.record({ actorId: actor.id, action, entity: 'LeaveRequest', entityId: l.id, diff }, tx);
      await this.audit.record({ actorId: actor.id, action: status === 'RECHAZADA' ? 'document.rejected' : 'document.cancelled', entity: 'Document', entityId: doc.id }, tx);
    });
  }

  // ---------- Gestión de Personas: saldos y festivos ----------
  async listBalances(q: { query?: string; year?: number; page?: number }) {
    const year = Number(q.year) || new Date().getFullYear();
    const where: Prisma.UserWhereInput = { active: true };
    if (q.query?.trim()) {
      const s = q.query.trim();
      where.OR = [{ fullName: { contains: s, mode: 'insensitive' } }, { run: { contains: s.replace(/\./g, '').toUpperCase() } }];
    }
    const page = Math.max(1, Number(q.page) || 1);
    const [total, users] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({ where, orderBy: { fullName: 'asc' }, skip: (page - 1) * 25, take: 25, select: { id: true, run: true, fullName: true } }),
    ]);
    const data = [];
    for (const u of users) data.push({ ...u, balances: await Promise.all(PERMIT_KINDS.map((k) => this.balance(u.id, year, k))) });
    return { total, page, pageSize: 25, year, data };
  }

  /** CSV de GDP: run;anio;feriado_legal;permiso_administrativo;horas_compensatorias[;fecha_corte]. Valida todo antes de guardar. */
  async importBalances(text: string, actor: AuthUser, dryRun: boolean) {
    const { header, rows } = parseCsv(text);
    const missing = ['run', 'anio'].filter((c) => !header.includes(c));
    if (missing.length) throw new BadRequestException(`Faltan columnas obligatorias: ${missing.join(', ')}. Columnas esperadas: ${BALANCE_CSV_COLUMNS.join(', ')}`);
    if (rows.length > 3000) throw new BadRequestException('Máximo 3000 filas por carga');
    const col = (cells: string[], name: string) => { const i = header.indexOf(name); return i >= 0 ? (cells[i] ?? '').trim() : ''; };
    const kindCols: [string, PermitKind][] = [['feriado_legal', 'FERIADO_LEGAL'], ['permiso_administrativo', 'PERMISO_ADMINISTRATIVO'], ['horas_compensatorias', 'PERMISO_COMPENSATORIO']];
    const seen = new Set<string>();
    const out: { line: number; run: string; errors: string[]; set: { kind: PermitKind; value: number }[]; userId?: string; year?: number; asOf?: Date; name?: string }[] = [];
    for (const r of rows) {
      const errors: string[] = [];
      const rawRun = col(r.cells, 'run');
      const run = isValidRun(rawRun) ? normalizeRun(rawRun) : '';
      if (!run) errors.push('RUN inválido');
      const year = Number(col(r.cells, 'anio'));
      if (!Number.isInteger(year) || year < 2000 || year > 2100) errors.push('Año inválido');
      let asOf = new Date();
      const cut = col(r.cells, 'fecha_corte');
      if (cut) {
        const m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(cut) ?? null;
        const isoCut = m ? `${m[3]}-${m[2]}-${m[1]}` : cut;
        if (!isIsoDate(isoCut)) errors.push('fecha_corte inválida (use DD-MM-AAAA)'); else asOf = new Date(`${isoCut}T00:00:00-04:00`);
      }
      const set: { kind: PermitKind; value: number }[] = [];
      for (const [name, kind] of kindCols) {
        if (!header.includes(name)) continue;
        const v = parseDecimal(col(r.cells, name));
        if (v === 'invalid') errors.push(`${name}: número inválido`); else if (v !== null) set.push({ kind, value: v });
      }
      if (!set.length && !errors.length) errors.push('La fila no informa ningún saldo');
      if (run && year && seen.has(`${run}|${year}`)) errors.push('RUN y año repetidos en el archivo');
      seen.add(`${run}|${year}`);
      let userId: string | undefined; let name: string | undefined;
      if (run) {
        const u = await this.prisma.user.findUnique({ where: { run }, select: { id: true, fullName: true } });
        if (!u) errors.push('No existe un usuario con ese RUN (cárguelo primero en Administración → Usuarios)'); else { userId = u.id; name = u.fullName; }
      }
      out.push({ line: r.line, run, errors, set, userId, year, asOf, name });
    }
    const summary = { total: out.length, validas: out.filter((o) => !o.errors.length).length, errores: out.filter((o) => o.errors.length).length, saldos: out.filter((o) => !o.errors.length).reduce((n, o) => n + o.set.length, 0) };
    const result = { dryRun, summary, rows: out.map((o) => ({ line: o.line, run: o.run, fullName: o.name ?? '', errors: o.errors, balances: o.set })) };
    if (dryRun) return { ...result, applied: false };
    if (summary.errores) throw new UnprocessableEntityException({ code: 'IMPORT_HAS_ERRORS', message: 'Corrija los errores antes de importar', ...result, applied: false });
    await this.prisma.$transaction(async (tx) => {
      for (const o of out) for (const s of o.set) {
        await tx.leaveBalance.upsert({
          where: { userId_year_kind: { userId: o.userId!, year: o.year!, kind: s.kind } },
          create: { userId: o.userId!, year: o.year!, kind: s.kind, base: s.value, asOf: o.asOf!, importedById: actor.id },
          update: { base: s.value, asOf: o.asOf!, importedById: actor.id },
        });
      }
      await this.audit.record({ actorId: actor.id, action: 'permit.balances.import', entity: 'LeaveBalance', diff: summary }, tx);
    }, { timeout: 60_000 });
    return { ...result, applied: true };
  }

  async listHolidays(year: number) {
    const rows = await this.prisma.holiday.findMany({ where: { date: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } }, orderBy: { date: 'asc' } });
    return rows.map((h) => ({ date: iso(h.date), name: h.name }));
  }
  async saveHolidays(items: { date: string; name: string }[], actor: AuthUser) {
    for (const i of items) if (!isIsoDate(i.date) || !i.name.trim()) throw new BadRequestException(`Festivo inválido: ${i.date}`);
    await this.prisma.$transaction(async (tx) => {
      for (const i of items) await tx.holiday.upsert({ where: { date: new Date(i.date) }, create: { date: new Date(i.date), name: i.name.trim() }, update: { name: i.name.trim() } });
      await this.audit.record({ actorId: actor.id, action: 'permit.holidays.save', entity: 'Holiday', diff: { count: items.length } }, tx);
    });
    return { saved: items.length };
  }
  async deleteHoliday(date: string, actor: AuthUser) {
    if (!isIsoDate(date)) throw new BadRequestException('Fecha inválida');
    await this.prisma.holiday.deleteMany({ where: { date: new Date(date) } });
    await this.audit.record({ actorId: actor.id, action: 'permit.holidays.delete', entity: 'Holiday', diff: { date } });
    return { deleted: date };
  }

  /** Vista previa del cálculo para el formulario: días, fin, saldo y problemas, sin crear nada. */
  async preview(input: PermitRequestInput, actor: AuthUser) {
    const year = Number(input.startDate.slice(0, 4));
    const horizonEnd = input.kind === 'FERIADO_LEGAL' ? input.endDate : addDays(input.startDate, 60);
    if (horizonEnd < input.startDate || horizonEnd > addDays(input.startDate, 400)) return { computed: null, issues: [{ code: 'FECHAS', message: 'Rango de fechas inválido' }], balance: null };
    const holidays = await this.holidaySet(input.startDate, horizonEnd);
    const bal = await this.balance(actor.id, year, input.kind);
    const fractions = input.kind === 'FERIADO_LEGAL'
      ? (await this.prisma.leaveRequest.findMany({ where: { requesterId: actor.id, kind: 'FERIADO_LEGAL', status: { in: PERMIT_ACTIVE_STATUSES }, startDate: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } }, select: { amount: true } })).map((r) => Number(r.amount))
      : [];
    const now = new Date();
    const r = evaluatePermit(input, { today: santiagoToday(now), nowMs: now.getTime(), holidays, available: bal.available, otherLegalFractions: fractions });
    return { ...r, balance: bal };
  }
}
