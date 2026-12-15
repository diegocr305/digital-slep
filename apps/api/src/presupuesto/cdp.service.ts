import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CDP_ATTACHMENT_KINDS, CDP_ATTACHMENT_LABEL, CDP_CERT_STATUS_LABEL, CDP_EDITABLE, CDP_OPEN, CDP_SLOTS, CDP_SLOT_LABEL, CDP_STATUS_LABEL,
  CdpAttachmentKind, CdpSlot, CdpStatus,
} from '@slep/shared';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth';
import { MAX_EVIDENCE, safeName, sniffEvidence } from '../common/evidence';
import { parse } from '../common/zod';
import { loadEnv } from '../config/env';
import { SIGNER_ROLE_LABEL, SigningContext, assertFesAllowed, authMethodLabel, declarationFor, isTestAuth, maskRun } from '../documents/signature-common';
import { appendSignatureRecord } from '../documents/signature-record.pdf';
import { buildVerification, formatVerificationCode, generateVerificationCode } from '../documents/verification';
import { Notice, NotifyService } from '../notifications/notify.service';
import { HierarchyService, personLabel } from '../org/hierarchy';
import { SubrogationLookup, actIds, mineIds } from '../org/subrogation';
import { PrismaService } from '../prisma/prisma.service';
import { DOCUMENT_STORAGE, DocumentStorage, sha256 } from '../storage/storage';
import { CDP_TEMPLATE, renderCdp } from './cdp.pdf';
import { PREVIEW_MARK, cdpPreviewBody, CdpPreviewBody, renderRequestPreview, requestPreviewBody } from './cdp.preview';
import {
  CdpBody, CdpForm, cdpBody, cdpProblems, checkRequest, computeTotals, csvCell, draftSchema, finalBalance, imputationCode, parseCatalog, submitSchema, substantiveHash,
} from './cdp.rules';

const requestInclude = {
  attachments: { where: { removedAt: null }, orderBy: { createdAt: 'asc' } },
  approvals: { orderBy: { at: 'asc' } },
  events: { orderBy: { at: 'asc' } },
  cdps: { orderBy: { createdAt: 'asc' }, include: { lines: { orderBy: { position: 'asc' } } } },
} satisfies Prisma.CdpRequestInclude;
type Full = Prisma.CdpRequestGetPayload<{ include: typeof requestInclude }>;
type CdpFull = Full['cdps'][number];
/** Nombre con que queda en el registro: indica si actuó en lugar de otra persona. */
const actorName = (u: AuthUser, approverId: string) => (approverId === u.id ? u.fullName : `${u.fullName} (S)`);
interface RouteItem { stage: 'JEFATURA' | 'SUBDIRECCION'; approverId: string; approverName: string; label: string }
type Tx = Prisma.TransactionClient;

const num = (d: Prisma.Decimal | number | null | undefined) => Number(d ?? 0);
export const requestCode = (r: { year: number; seq: number }) => `SC-${r.year}-${String(r.seq).padStart(4, '0')}`;
const STAGE_LABEL: Record<string, string> = { JEFATURA: 'Jefatura directa', SUBDIRECCION: 'Subdirección o responsable del centro de responsabilidad' };
const BOTH_LABEL = 'Jefatura directa y responsable del centro de responsabilidad';
const isPresupuesto = (u: AuthUser) => u.roles.includes('PRESUPUESTO') || u.roles.includes('ADMIN_PLATAFORMA');
const isAuditor = (u: AuthUser) => u.roles.includes('AUDITOR');
const dayStart = (d = new Date()) => new Date(`${d.toISOString().slice(0, 10)}T00:00:00Z`);
const link = (id: string) => `/presupuesto/solicitudes/${id}`;
const reasonSchema = z.object({ reason: z.string().trim().min(10, 'Explique el motivo (mínimo 10 caracteres)').max(1000) });
const fieldsSchema = z.object({
  reason: z.string().trim().min(10, 'Explique qué debe corregir (mínimo 10 caracteres)').max(1000),
  fields: z.array(z.object({ field: z.string().trim().min(1).max(60), message: z.string().trim().min(3).max(300) })).max(20).optional().default([]),
});

@Injectable()
export class CdpService {
  constructor(
    private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly hierarchy: HierarchyService, private readonly subs: SubrogationLookup,
    private readonly notify: NotifyService, @Inject(DOCUMENT_STORAGE) private readonly storage: DocumentStorage,
  ) {}

  // ---------- utilidades ----------
  private async load(id: string): Promise<Full> {
    const r = await this.prisma.cdpRequest.findUnique({ where: { id }, include: requestInclude });
    if (!r) throw new NotFoundException();
    return r;
  }
  private route(r: Full) { return (r.route as unknown as RouteItem[]) ?? []; }
  private form(r: Full): CdpForm { return draftSchema.parse(r.data); }
  private lastCdp(r: Full): CdpFull | null { return r.cdps.length ? r.cdps[r.cdps.length - 1] : null; }
  private async basesHashes(requestId: string) {
    const rows = await this.prisma.cdpAttachment.findMany({ where: { requestId, kind: 'BASES', removedAt: null }, select: { evidenceId: true } });
    const files = await this.prisma.evidenceFile.findMany({ where: { id: { in: rows.map((x) => x.evidenceId) } }, select: { sha256: true } });
    return files.map((f) => f.sha256);
  }
  private async presupuestoUsers() {
    return (await this.prisma.userRole.findMany({ where: { role: 'PRESUPUESTO', user: { active: true } }, select: { userId: true } })).map((x) => x.userId);
  }
  /** Valida que haya un usuario activo con perfil de Presupuesto (o administración) para asignar. */
  private async isPresupuestoUser(userId: string) {
    const u = await this.prisma.user.findFirst({ where: { id: userId, active: true, roles: { some: { role: { in: ['PRESUPUESTO', 'ADMIN_PLATAFORMA'] } } } }, select: { id: true } });
    return !!u;
  }
  private async event(tx: Tx, r: { id: string; version: number }, actor: { id?: string | null; name: string }, capacity: string, action: string, extra: { reason?: string | null; from?: string | null; to?: string | null; next?: string | null } = {}) {
    await tx.cdpEvent.create({
      data: { requestId: r.id, version: r.version, actorId: actor.id ?? null, actorName: actor.name, capacity, action, reason: extra.reason ?? null, fromStatus: extra.from ?? null, toStatus: extra.to ?? null, nextResponsible: extra.next ?? null },
    });
  }
  private async access(r: Full, u: AuthUser) {
    const presupuesto = isPresupuesto(u);
    const requester = r.requesterId === u.id;
    const routeMember = this.route(r).some((x) => mineIds(u).includes(x.approverId));
    const signer = (await this.prisma.signatureSigner.count({ where: { userId: u.id, request: { document: { case: { cdp: { requestId: r.id } } } } } })) > 0;
    const read = presupuesto || requester || routeMember || signer || isAuditor(u) || r.assigneeId === u.id;
    return { read, presupuesto, requester, routeMember, signer, auditor: isAuditor(u) };
  }
  private async mustRead(id: string, u: AuthUser) {
    const r = await this.load(id);
    const a = await this.access(r, u);
    if (!a.read) throw new NotFoundException();
    return { r, a };
  }
  private async mustPresupuesto(id: string, u: AuthUser, statuses: CdpStatus[]) {
    const r = await this.load(id);
    if (!isPresupuesto(u)) throw new ForbiddenException();
    if (r.requesterId === u.id) throw new ConflictException({ code: 'SOLICITUD_PROPIA', message: 'No puede revisar ni emitir el CDP de su propia solicitud: lo hace otra persona de Presupuesto.' });
    if (!statuses.includes(r.status as CdpStatus)) throw new ConflictException({ code: 'ESTADO', message: `La solicitud está «${CDP_STATUS_LABEL[r.status as CdpStatus] ?? r.status}»: no admite esta acción.` });
    return r;
  }
  /** A quién le toca ahora, para la bitácora y los avisos. */
  private nextOf(r: { status: string; requesterName: string; assigneeName: string | null; route: unknown }, signerName?: string | null) {
    const route = (r.route as unknown as RouteItem[]) ?? [];
    switch (r.status) {
      case 'JEFATURA': return route[0]?.approverName ?? null;
      case 'SUBDIRECCION': return route[1]?.approverName ?? route[0]?.approverName ?? null;
      case 'PRESUPUESTO': return r.assigneeName ?? 'Área de Presupuesto';
      case 'DEVUELTA': return r.requesterName;
      case 'EN_FIRMA': return signerName ?? null;
      default: return null;
    }
  }
  /** Quién debe visar ahora: la primera etapa de la ruta sin visación vigente para esta versión. */
  private pendingStage(r: Full, hash: string | null) {
    const route = this.route(r);
    for (let i = 0; i < route.length; i++) {
      const ok = hash && r.approvals.some((a) => a.stage === route[i].stage && a.approverId === route[i].approverId && a.decision === 'VISADO' && a.substantiveHash === hash);
      if (!ok) return i;
    }
    return -1;
  }
  private async currentHash(r: Full) {
    const v = await this.prisma.cdpVersion.findUnique({ where: { requestId_version: { requestId: r.id, version: r.version } }, select: { substantiveHash: true } });
    return v?.substantiveHash ?? null;
  }
  private notice(r: Full | { id: string; year: number; seq: number; title: string; requesterName: string }, subject: string, title: string, intro: string[], extra: Partial<Notice> = {}): Notice {
    return {
      subject: `${requestCode(r)}: ${subject}`, title, intro, items: [`Solicitud ${requestCode(r)}`, r.title, `Solicitante: ${r.requesterName}`],
      steps: ['Ingresa a SLEP Digital con tu cuenta institucional o tu ClaveÚnica.', 'Abre la solicitud desde el botón o desde la campanita.'],
      button: { label: 'Abrir la solicitud', to: link(r.id) }, ...extra,
    };
  }
  private toPresupuesto(r: Full, build: Notice) {
    this.presupuestoUsers().then((ids) => this.notify.toUsers(r.assigneeId ? [r.assigneeId] : ids, 'cdp_presupuesto', () => build)).catch(() => undefined);
  }

  // ---------- opciones ----------
  async options() {
    const pac = await this.prisma.cdpCatalog.findMany({ where: { kind: 'PAC', active: true }, orderBy: { code: 'asc' }, select: { code: true, label: true } });
    return { pac, rules: { sepRequiresPme: true, outOfPacRequiresJustification: true, basesRequired: true, taxRate: 0.19 } };
  }

  // ---------- solicitud del requirente ----------
  private async nextSeq(year: number, tx: Tx) {
    const m = await tx.cdpRequest.aggregate({ where: { year }, _max: { seq: true } });
    return (m._max.seq ?? 0) + 1;
  }
  async create(u: AuthUser, raw: unknown) {
    const f = parse(draftSchema, raw);
    const totals = computeTotals(f.items, f.taxExempt);
    const me = await this.prisma.user.findUnique({ where: { id: u.id }, select: { fullName: true, memberships: { take: 1, select: { orgUnit: { select: { name: true } } } } } });
    const year = new Date().getUTCFullYear();
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const r = await this.prisma.$transaction(async (tx) => {
          const created = await tx.cdpRequest.create({
            data: {
              year, seq: await this.nextSeq(year, tx), program: f.program, title: f.title, subsidy: f.subsidy, requesterId: u.id, requesterName: me?.fullName ?? u.fullName,
              requesterUnit: me?.memberships[0]?.orgUnit.name ?? null, data: f as unknown as Prisma.InputJsonValue, netAmount: totals.net, taxAmount: totals.tax, totalAmount: totals.total,
            },
          });
          await this.event(tx, created, { id: u.id, name: created.requesterName }, 'Solicitante', 'CREADA', { to: 'BORRADOR' });
          await this.audit.record({ actorId: u.id, action: 'cdp.request.create', entity: 'CdpRequest', entityId: created.id, diff: { code: requestCode(created), program: f.program } }, tx);
          return created;
        });
        return { id: r.id, code: requestCode(r) };
      } catch (e) {
        if ((e as { code?: string }).code === 'P2002') continue;
        throw e;
      }
    }
    throw new ConflictException('No se pudo numerar la solicitud. Intente de nuevo.');
  }
  async update(u: AuthUser, id: string, raw: unknown) {
    const r = await this.load(id);
    if (r.requesterId !== u.id) throw new ForbiddenException();
    if (!(CDP_EDITABLE as readonly string[]).includes(r.status)) throw new ConflictException({ code: 'ESTADO', message: 'La solicitud ya no se puede modificar.' });
    const f = parse(draftSchema, raw);
    const totals = computeTotals(f.items, f.taxExempt);
    await this.prisma.cdpRequest.update({
      where: { id }, data: { program: f.program, title: f.title, subsidy: f.subsidy, data: f as unknown as Prisma.InputJsonValue, netAmount: totals.net, taxAmount: totals.tax, totalAmount: totals.total },
    });
    await this.audit.record({ actorId: u.id, action: 'cdp.request.update', entity: 'CdpRequest', entityId: id, diff: { total: totals.total } });
    return { id };
  }

  async addAttachment(u: AuthUser, id: string, kindRaw: string, file: Express.Multer.File | undefined) {
    const r = await this.load(id);
    const kind = z.enum(CDP_ATTACHMENT_KINDS).safeParse(kindRaw);
    if (!kind.success) throw new BadRequestException('Tipo de adjunto inválido');
    if (!file?.buffer?.length) throw new BadRequestException('Adjunte el archivo');
    if (kind.data === 'SALDO') {
      await this.mustPresupuesto(id, u, ['PRESUPUESTO', 'EN_FIRMA']);
    } else {
      if (r.requesterId !== u.id) throw new ForbiddenException();
      if (!(CDP_EDITABLE as readonly string[]).includes(r.status)) throw new ConflictException({ code: 'ESTADO', message: 'La solicitud ya no admite adjuntos nuevos.' });
    }
    if (file.size > MAX_EVIDENCE) throw new BadRequestException('El archivo supera 10 MB');
    const type = sniffEvidence(file.buffer);
    if (!type) throw new BadRequestException('Formato no permitido. Use PDF, Word, Excel, PowerPoint, PNG o JPG');
    const name = safeName(file.originalname ?? 'archivo');
    const key = `presupuesto/cdp/${id}/${randomUUID()}-${name.replace(/ /g, '_')}`;
    await this.storage.put(key, file.buffer, type);
    const ev = await this.prisma.evidenceFile.create({ data: { key, filename: name, contentType: type, size: file.size, sha256: sha256(file.buffer), uploadedById: u.id } });
    const a = await this.prisma.$transaction(async (tx) => {
      const att = await tx.cdpAttachment.create({ data: { requestId: id, kind: kind.data, evidenceId: ev.id, filename: name, addedById: u.id, addedInVersion: r.version + (r.status === 'PRESUPUESTO' ? 0 : 1) } });
      await this.event(tx, r, { id: u.id, name: u.fullName }, r.requesterId === u.id ? 'Solicitante' : 'Presupuesto', 'ADJUNTO_AGREGADO', { reason: `${CDP_ATTACHMENT_LABEL[kind.data]}: ${name}` });
      await this.audit.record({ actorId: u.id, action: 'cdp.attachment.add', entity: 'CdpRequest', entityId: id, diff: { kind: kind.data, sha256: ev.sha256 } }, tx);
      return att;
    });
    return { id: a.id };
  }
  async removeAttachment(u: AuthUser, id: string, attId: string) {
    const r = await this.load(id);
    const a = await this.prisma.cdpAttachment.findFirst({ where: { id: attId, requestId: id, removedAt: null } });
    if (!a) throw new NotFoundException();
    if (a.kind === 'SALDO') await this.mustPresupuesto(id, u, ['PRESUPUESTO']);
    else {
      if (r.requesterId !== u.id) throw new ForbiddenException();
      if (!(CDP_EDITABLE as readonly string[]).includes(r.status)) throw new ConflictException({ code: 'ESTADO', message: 'La solicitud ya no se puede modificar.' });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.cdpAttachment.update({ where: { id: attId }, data: { removedAt: new Date() } });
      await this.event(tx, r, { id: u.id, name: u.fullName }, a.kind === 'SALDO' ? 'Presupuesto' : 'Solicitante', 'ADJUNTO_QUITADO', { reason: a.filename });
      await this.audit.record({ actorId: u.id, action: 'cdp.attachment.remove', entity: 'CdpRequest', entityId: id, diff: { kind: a.kind } }, tx);
    });
    return { id: attId };
  }
  async downloadAttachment(u: AuthUser, id: string, attId: string) {
    const { r, a } = await this.mustRead(id, u);
    const att = await this.prisma.cdpAttachment.findFirst({ where: { id: attId, requestId: id } });
    if (!att) throw new NotFoundException();
    if (att.kind === 'SALDO' && !(a.presupuesto || a.auditor)) throw new NotFoundException();
    const ev = await this.prisma.evidenceFile.findUnique({ where: { id: att.evidenceId } });
    if (!ev) throw new NotFoundException();
    const data = await this.storage.get(ev.key);
    if (sha256(data) !== ev.sha256) throw new ConflictException('Integridad del archivo no verificada');
    await this.audit.record({ actorId: u.id, action: 'cdp.attachment.download', entity: 'CdpRequest', entityId: r.id, diff: { kind: att.kind } });
    return { file: ev, data };
  }

  /** Revisión de la solicitud con los adjuntos y el catálogo PAC vigentes. */
  private async review(r: Full) {
    const f = this.form(r);
    const pac = new Set((await this.prisma.cdpCatalog.findMany({ where: { kind: 'PAC', active: true }, select: { code: true } })).map((x) => x.code));
    return { form: f, checks: checkRequest({ form: f, attached: new Set(r.attachments.map((a) => a.kind as CdpAttachmentKind)), pacCodes: pac }) };
  }

  async submit(u: AuthUser, id: string) {
    const r = await this.load(id);
    if (r.requesterId !== u.id) throw new ForbiddenException();
    if (!(CDP_EDITABLE as readonly string[]).includes(r.status)) throw new ConflictException({ code: 'ESTADO', message: 'La solicitud ya fue enviada.' });
    const strict = submitSchema.safeParse(r.data);
    if (!strict.success) throw new BadRequestException({ code: 'SOLICITUD_INCOMPLETA', message: strict.error.issues[0].message, issues: strict.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })) });
    const { checks } = await this.review(r);
    const missing = checks.filter((c) => c.blocking && !c.ok);
    if (missing.length) throw new BadRequestException({ code: 'SOLICITUD_INCOMPLETA', message: `Falta: ${missing.map((m) => m.label).join('; ')}.`, issues: missing.map((m) => ({ field: m.code, message: m.label })) });
    const chain = await this.hierarchy.chainFor(u.id);
    if (!chain.manager) throw new ConflictException({ code: 'SIN_JEFATURA', message: 'No tiene una jefatura directa registrada. Pida a Gestión de Personas que la registre antes de solicitar.' });
    if (!chain.responsible) throw new ConflictException({ code: 'SIN_RESPONSABLE', message: 'No se encontró al responsable de su centro de responsabilidad (subdirección o Dirección Ejecutiva).' });
    const route: RouteItem[] = chain.responsible.id === chain.manager.id
      ? [{ stage: 'JEFATURA', approverId: chain.manager.id, approverName: personLabel(chain.manager), label: BOTH_LABEL }]
      : [
        { stage: 'JEFATURA', approverId: chain.manager.id, approverName: personLabel(chain.manager), label: STAGE_LABEL.JEFATURA },
        { stage: 'SUBDIRECCION', approverId: chain.responsible.id, approverName: personLabel(chain.responsible), label: STAGE_LABEL.SUBDIRECCION },
      ];
    const f = strict.data;
    const totals = computeTotals(f.items, f.taxExempt);
    const hash = substantiveHash(f, await this.basesHashes(id));
    const version = r.version + 1;
    const draft: Full = { ...r, route: route as unknown as Prisma.JsonValue, version };
    const first = (() => {
      for (let i = 0; i < route.length; i++) {
        if (!draft.approvals.some((a) => a.stage === route[i].stage && a.approverId === route[i].approverId && a.decision === 'VISADO' && a.substantiveHash === hash)) return i;
      }
      return -1;
    })();
    const kept = first === -1 ? route.length : first;
    const status: CdpStatus = first === -1 ? 'PRESUPUESTO' : route[first].stage;
    const resubmitted = r.version > 0;
    await this.prisma.$transaction(async (tx) => {
      await tx.cdpVersion.create({ data: { requestId: id, version, data: r.data as Prisma.InputJsonValue, totalAmount: totals.total, substantiveHash: hash, createdById: u.id } });
      const upd = await tx.cdpRequest.update({
        where: { id }, data: { version, route: route as unknown as Prisma.InputJsonValue, status, submittedAt: new Date(), returnedFrom: null, returnedReason: null, returnedFields: Prisma.DbNull, netAmount: totals.net, taxAmount: totals.tax, totalAmount: totals.total },
      });
      await this.event(tx, upd, { id: u.id, name: r.requesterName }, 'Solicitante', resubmitted ? 'REENVIADA' : 'ENVIADA', {
        from: r.status, to: status, next: this.nextOf({ ...upd, route }),
        reason: resubmitted && kept > 0 ? `Se mantienen ${kept} visación(es): lo sustantivo no cambió.` : resubmitted ? 'Cambió lo sustantivo: se piden de nuevo las visaciones.' : null,
      });
      await this.audit.record({ actorId: u.id, action: 'cdp.request.submit', entity: 'CdpRequest', entityId: id, diff: { version, total: totals.total, keptApprovals: kept } }, tx);
    }).catch((e: unknown) => {
      // Dos envíos a la vez: el segundo choca con la versión ya creada.
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException({ code: 'YA_ENVIADA', message: 'La solicitud ya fue enviada.' });
      throw e;
    });
    const fresh = await this.load(id);
    this.announceNext(fresh, 'enviada');
    return this.detail(id, u);
  }
  /** Avisa a quien le toca (aprobador o Presupuesto) y, si corresponde, al requirente. */
  private async announceNext(r: Full, why: 'enviada' | 'visada') {
    const route = this.route(r);
    if (r.status === 'JEFATURA' || r.status === 'SUBDIRECCION') {
      const who = route[r.status === 'JEFATURA' ? 0 : route.length > 1 ? 1 : 0];
      const to = (await this.subs.holders([who.approverId]).catch(() => new Map<string, { id: string } | null>())).get(who.approverId)?.id ?? who.approverId;
      this.notify.toUser(to, 'cdp_por_visar', () => this.notice(r, 'espera tu visación', 'Solicitud de CDP por visar', [`${r.requesterName} envió una solicitud de compra que necesita tu visación como ${who.label.toLowerCase()}.`], {
        steps: ['Ingresa a SLEP Digital.', 'Abre la solicitud y revisa el detalle y los adjuntos.', 'Visa si corresponde, o devuélvela con la observación para que la corrijan.'],
      }));
    } else if (r.status === 'PRESUPUESTO') {
      this.toPresupuesto(r, this.notice(r, why === 'visada' ? 'llegó a Presupuesto con las visaciones completas' : 'llegó a Presupuesto', 'Solicitud de CDP en Presupuesto', ['Una solicitud de CDP completó sus visaciones y espera revisión de Presupuesto.']));
    }
  }

  private async stageActor(r: Full, u: AuthUser): Promise<{ kind: 'approver'; index: number; item: RouteItem } | { kind: 'presupuesto' } | null> {
    if (r.status === 'JEFATURA' || r.status === 'SUBDIRECCION') {
      const idx = this.pendingStage(r, await this.currentHash(r));
      const item = this.route(r)[idx];
      if (idx >= 0 && item && actIds(u).includes(item.approverId)) return { kind: 'approver', index: idx, item };
    }
    if (r.status === 'PRESUPUESTO' && isPresupuesto(u) && r.requesterId !== u.id) return { kind: 'presupuesto' };
    return null;
  }

  async visar(u: AuthUser, id: string) {
    const r = await this.load(id);
    const actor = await this.stageActor(r, u);
    if (!actor || actor.kind !== 'approver') throw new ForbiddenException('No le corresponde visar esta solicitud ahora');
    if (r.requesterId === u.id) throw new ConflictException('No puede visar su propia solicitud');
    const hash = (await this.currentHash(r))!;
    await this.prisma.$transaction(async (tx) => {
      await tx.cdpApproval.create({ data: { requestId: id, version: r.version, stage: actor.item.stage, approverId: actor.item.approverId, approverName: actorName(u, actor.item.approverId), decision: 'VISADO', substantiveHash: hash } });
      const after = [...r.approvals, { stage: actor.item.stage, approverId: actor.item.approverId, decision: 'VISADO', substantiveHash: hash }];
      const route = this.route(r);
      const nextIdx = route.findIndex((x) => !after.some((a) => a.stage === x.stage && a.approverId === x.approverId && a.decision === 'VISADO' && a.substantiveHash === hash));
      const status: CdpStatus = nextIdx === -1 ? 'PRESUPUESTO' : route[nextIdx].stage;
      const upd = await tx.cdpRequest.update({ where: { id }, data: { status } });
      await this.event(tx, upd, { id: u.id, name: u.fullName }, actor.item.label, 'VISADA', { from: r.status, to: status, next: this.nextOf({ ...upd, route }) });
      await this.audit.record({ actorId: u.id, action: 'cdp.request.approve', entity: 'CdpRequest', entityId: id, diff: { stage: actor.item.stage, version: r.version } }, tx);
    });
    const fresh = await this.load(id);
    this.announceNext(fresh, 'visada');
    return this.detail(id, u);
  }

  async returnBack(u: AuthUser, id: string, raw: unknown) {
    const b = parse(fieldsSchema, raw);
    const r = await this.load(id);
    const actor = await this.stageActor(r, u);
    if (!actor) throw new ForbiddenException('No le corresponde pronunciarse sobre esta solicitud ahora');
    const capacity = actor.kind === 'approver' ? actor.item.label : 'Analista de Presupuesto';
    const hash = await this.currentHash(r);
    await this.prisma.$transaction(async (tx) => {
      if (actor.kind === 'approver') await tx.cdpApproval.create({ data: { requestId: id, version: r.version, stage: actor.item.stage, approverId: actor.item.approverId, approverName: actorName(u, actor.item.approverId), decision: 'DEVUELTO', reason: b.reason, substantiveHash: hash ?? '' } });
      const upd = await tx.cdpRequest.update({ where: { id }, data: { status: 'DEVUELTA', returnedFrom: capacity, returnedReason: b.reason, returnedFields: b.fields as unknown as Prisma.InputJsonValue } });
      await this.event(tx, upd, { id: u.id, name: u.fullName }, capacity, 'DEVUELTA', { reason: b.reason, from: r.status, to: 'DEVUELTA', next: r.requesterName });
      await this.audit.record({ actorId: u.id, action: 'cdp.request.return', entity: 'CdpRequest', entityId: id, diff: { by: capacity } }, tx);
    });
    this.notify.toUser(r.requesterId, 'cdp_devuelta', () => this.notice(r, 'devuelta para corregir', 'Tu solicitud de CDP fue devuelta', [`${capacity} devolvió tu solicitud con una observación.`], {
      alert: b.reason, steps: ['Abre la solicitud y revisa la observación.', 'Corrige lo indicado, agrega lo que falte y vuelve a enviarla.'],
    }));
    return this.detail(id, u);
  }

  async reject(u: AuthUser, id: string, raw: unknown) {
    const b = parse(reasonSchema, raw);
    const r = await this.load(id);
    const actor = await this.stageActor(r, u);
    if (!actor) throw new ForbiddenException('No le corresponde pronunciarse sobre esta solicitud ahora');
    const capacity = actor.kind === 'approver' ? actor.item.label : 'Analista de Presupuesto';
    const hash = await this.currentHash(r);
    await this.prisma.$transaction(async (tx) => {
      if (actor.kind === 'approver') await tx.cdpApproval.create({ data: { requestId: id, version: r.version, stage: actor.item.stage, approverId: actor.item.approverId, approverName: actorName(u, actor.item.approverId), decision: 'RECHAZADO', reason: b.reason, substantiveHash: hash ?? '' } });
      const upd = await tx.cdpRequest.update({ where: { id }, data: { status: 'RECHAZADA', closedAt: new Date() } });
      await this.event(tx, upd, { id: u.id, name: u.fullName }, capacity, 'RECHAZADA', { reason: b.reason, from: r.status, to: 'RECHAZADA' });
      await this.audit.record({ actorId: u.id, action: 'cdp.request.reject', entity: 'CdpRequest', entityId: id, diff: { by: capacity } }, tx);
    });
    this.notify.toUser(r.requesterId, 'cdp_rechazada', () => this.notice(r, 'rechazada', 'Tu solicitud de CDP fue rechazada', [`${capacity} rechazó la solicitud.`], { alert: b.reason, steps: ['Revisa el motivo en la solicitud.', 'Si corresponde, crea una solicitud nueva con las correcciones.'] }));
    return this.detail(id, u);
  }

  async desist(u: AuthUser, id: string, raw: unknown) {
    const b = z.object({ reason: z.string().trim().max(1000).optional().default('') }).parse(raw ?? {});
    const r = await this.load(id);
    if (r.requesterId !== u.id) throw new ForbiddenException();
    if (r.status === 'EN_FIRMA') throw new ConflictException({ code: 'EN_FIRMA', message: 'El CDP ya está en firma: pida a Presupuesto que lo cancele antes de desistir.' });
    if (!(['BORRADOR', 'JEFATURA', 'SUBDIRECCION', 'PRESUPUESTO', 'DEVUELTA'] as string[]).includes(r.status)) throw new ConflictException({ code: 'ESTADO', message: 'La solicitud ya no admite desistir.' });
    await this.prisma.$transaction(async (tx) => {
      const upd = await tx.cdpRequest.update({ where: { id }, data: { status: 'DESISTIDA', closedAt: new Date() } });
      await this.event(tx, upd, { id: u.id, name: r.requesterName }, 'Solicitante', 'DESISTIDA', { reason: b.reason || null, from: r.status, to: 'DESISTIDA' });
      await this.audit.record({ actorId: u.id, action: 'cdp.request.desist', entity: 'CdpRequest', entityId: id }, tx);
    });
    return this.detail(id, u);
  }

  // ---------- Presupuesto ----------
  async take(u: AuthUser, id: string) {
    const r = await this.mustPresupuesto(id, u, ['PRESUPUESTO']);
    if (r.assigneeId && r.assigneeId !== u.id) throw new ConflictException({ code: 'YA_ASIGNADA', message: `La solicitud ya está asignada a ${r.assigneeName}. Use «Reasignar».` });
    return this.assign(u, id, { userId: u.id });
  }
  async assign(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({ userId: z.string().uuid() }), raw);
    const r = await this.mustPresupuesto(id, u, ['PRESUPUESTO']);
    if (!(await this.isPresupuestoUser(b.userId))) throw new BadRequestException('La persona debe tener el perfil de Presupuesto');
    if (b.userId === r.requesterId) throw new ConflictException({ code: 'SOLICITUD_PROPIA', message: 'No se puede asignar a quien hizo la solicitud.' });
    const target = await this.prisma.user.findUnique({ where: { id: b.userId }, select: { id: true, fullName: true } });
    await this.prisma.$transaction(async (tx) => {
      const upd = await tx.cdpRequest.update({ where: { id }, data: { assigneeId: b.userId, assigneeName: target!.fullName } });
      await this.event(tx, upd, { id: u.id, name: u.fullName }, 'Presupuesto', 'ASIGNADA', { reason: `Analista: ${target!.fullName}`, next: target!.fullName });
      await this.audit.record({ actorId: u.id, action: 'cdp.request.assign', entity: 'CdpRequest', entityId: id, diff: { assignee: b.userId } }, tx);
    });
    if (b.userId !== u.id) this.notify.toUser(b.userId, 'cdp_asignada', () => this.notice(r, 'te la asignaron', 'Solicitud de CDP asignada', ['Te asignaron una solicitud de CDP para revisar.']));
    return this.detail(id, u);
  }
  async setFormNumber(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({ formNumber: z.string().trim().max(40) }), raw);
    await this.mustPresupuesto(id, u, ['PRESUPUESTO', 'EN_FIRMA', 'EMITIDA']);
    await this.prisma.cdpRequest.update({ where: { id }, data: { formNumber: b.formNumber || null } });
    await this.audit.record({ actorId: u.id, action: 'cdp.request.form_number', entity: 'CdpRequest', entityId: id, diff: { formNumber: b.formNumber || null } });
    return this.detail(id, u);
  }

  private async cdpContext(r: Full, body: CdpBody) {
    const [imps, law, balanceEv] = await Promise.all([
      this.prisma.cdpCatalog.findMany({ where: { kind: 'IMPUTACION', active: true }, select: { code: true, label: true } }),
      this.prisma.cdpCatalog.findFirst({ where: { kind: 'LEY', code: String(body.exerciseYear), active: true } }),
      this.prisma.cdpAttachment.findFirst({ where: { requestId: r.id, kind: 'SALDO', removedAt: null }, orderBy: { createdAt: 'desc' } }),
    ]);
    const imputations = new Map(imps.map((x) => [x.code, x.label]));
    return { imputations, lawName: law?.label ?? null, balanceEvidenceId: balanceEv?.evidenceId ?? null, requestTotal: num(r.totalAmount) };
  }
  /** Guarda el borrador del CDP (datos presupuestarios y distribución). El saldo lo acredita Presupuesto. */
  async saveCdp(u: AuthUser, id: string, raw: unknown) {
    const r = await this.mustPresupuesto(id, u, ['PRESUPUESTO']);
    const body = parse(cdpBody, raw);
    const cur = this.lastCdp(r);
    if (cur && cur.status !== 'BORRADOR') throw new ConflictException({ code: 'CDP_NO_EDITABLE', message: `El CDP está «${CDP_CERT_STATUS_LABEL[cur.status] ?? cur.status}»: no se puede editar.` });
    const ctx = await this.cdpContext(r, body);
    const glosa = ctx.imputations.get(imputationCode(body)) ?? '';
    const data = {
      year: r.year, program: r.program, activity: body.activity, financing: body.financing, budgetFolio: body.budgetFolio, projectCode: body.projectCode || '0',
      subtitle: body.subtitle, item: body.item, assignment: body.assignment, glosa, exerciseYear: body.exerciseYear, totalBudget: body.totalBudget, committed: body.committed,
      actAmount: body.actAmount, finalBalance: finalBalance(body), balanceSource: body.balanceSource, balanceDate: new Date(`${body.balanceDate}T00:00:00Z`),
      balanceEvidenceId: ctx.balanceEvidenceId, observations: body.observations || null,
    };
    await this.prisma.$transaction(async (tx) => {
      const saved = cur
        ? await tx.cdp.update({ where: { id: cur.id }, data })
        : await tx.cdp.create({ data: { ...data, requestId: id, createdById: u.id } });
      await tx.cdpLine.deleteMany({ where: { cdpId: saved.id } });
      await tx.cdpLine.createMany({ data: body.lines.map((l, i) => ({ cdpId: saved.id, position: i + 1, rbd: l.rbd, subsidy: l.subsidy, name: l.name, amount: l.amount })) });
      await this.event(tx, r, { id: u.id, name: u.fullName }, 'Analista de Presupuesto', 'CDP_BORRADOR', { reason: `Saldo final $ ${finalBalance(body).toLocaleString('es-CL')}` });
      await this.audit.record({ actorId: u.id, action: 'cdp.draft.save', entity: 'Cdp', entityId: saved.id, diff: { act: body.actAmount, balance: finalBalance(body) } }, tx);
    });
    return { ...(await this.detail(id, u)), problems: cdpProblems(body, { requestTotal: ctx.requestTotal, imputations: ctx.imputations, lawName: ctx.lawName, hasBalanceEvidence: !!ctx.balanceEvidenceId }) };
  }

  async eligibleSigners() {
    const today = dayStart();
    const rows = await this.prisma.cdpSigner.findMany({
      where: { active: true, OR: [{ validFrom: null }, { validFrom: { lte: today } }], AND: [{ OR: [{ validTo: null }, { validTo: { gte: today } }] }] },
      orderBy: [{ slot: 'asc' }, { createdAt: 'asc' }],
    });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((x) => x.userId) }, active: true }, select: { id: true, fullName: true } });
    const name = new Map(users.map((x) => [x.id, x.fullName]));
    return rows.filter((x) => name.has(x.userId)).map((x) => ({ id: x.id, slot: x.slot as CdpSlot, userId: x.userId, name: name.get(x.userId)!, capacity: x.capacity, validTo: x.validTo?.toISOString().slice(0, 10) ?? null }));
  }
  async suggestedNumber(program: string, year: number) {
    const m = await this.prisma.cdp.aggregate({ where: { year, program }, _max: { number: true } });
    return (m._max.number ?? 0) + 1;
  }

  /** Asigna el número y la fecha, genera el PDF y lo deja en firma. Si algo no cuadra, bloquea y lo registra. */
  async sendToSign(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({
      number: z.number().int().min(1).max(999999).optional(),
      signers: z.object({ PRESUPUESTO: z.string().uuid(), SUBDIRECCION: z.string().uuid() }),
    }), raw);
    const r = await this.mustPresupuesto(id, u, ['PRESUPUESTO']);
    const cdp = this.lastCdp(r);
    if (!cdp || cdp.status !== 'BORRADOR') throw new ConflictException({ code: 'SIN_BORRADOR', message: 'Primero guarde el borrador del CDP.' });
    const body = cdpBody.parse({
      activity: cdp.activity, financing: cdp.financing, budgetFolio: cdp.budgetFolio, projectCode: cdp.projectCode, subtitle: cdp.subtitle, item: cdp.item, assignment: cdp.assignment,
      exerciseYear: cdp.exerciseYear, totalBudget: num(cdp.totalBudget), committed: num(cdp.committed), actAmount: num(cdp.actAmount), balanceSource: cdp.balanceSource,
      balanceDate: cdp.balanceDate.toISOString().slice(0, 10), observations: cdp.observations ?? '', lines: cdp.lines.map((l) => ({ rbd: l.rbd, subsidy: l.subsidy, name: l.name, amount: num(l.amount) })),
    });
    const ctx = await this.cdpContext(r, body);
    const problems = cdpProblems(body, { requestTotal: ctx.requestTotal, imputations: ctx.imputations, lawName: ctx.lawName, hasBalanceEvidence: !!ctx.balanceEvidenceId }).filter((p) => p.blocking);
    // Firmantes designados: vigentes, activos y distintos de quien hizo la solicitud.
    const eligible = await this.eligibleSigners();
    const picked = {} as Record<CdpSlot, (typeof eligible)[number]>;
    for (const slot of CDP_SLOTS) {
      const s = eligible.find((x) => x.id === b.signers[slot] && x.slot === slot);
      if (!s) problems.push({ code: 'FIRMANTE_INVALIDO', blocking: true, message: `El firmante elegido para «${CDP_SLOT_LABEL[slot]}» no está vigente. Revise Administrar Presupuesto > Firmantes.` });
      else if (s.userId === r.requesterId) problems.push({ code: 'FIRMANTE_ES_REQUIRENTE', blocking: true, message: `${s.name} hizo esta solicitud y no puede firmar su certificado.` });
      else picked[slot] = s;
    }
    const number = b.number ?? cdp.number ?? (await this.suggestedNumber(cdp.program, cdp.year));
    if (!cdp.number || b.number) {
      const dup = await this.prisma.cdp.findFirst({ where: { year: cdp.year, program: cdp.program, number, NOT: { id: cdp.id } }, select: { id: true } });
      if (dup) problems.push({ code: 'NUMERO_REPETIDO', blocking: true, message: `El CDP N.º ${number} del programa ${cdp.program} ya existe en ${cdp.year}.` });
    }
    if (problems.length) {
      await this.prisma.$transaction(async (tx) => {
        await this.event(tx, r, { id: u.id, name: u.fullName }, 'Analista de Presupuesto', 'CDP_BLOQUEADO', { reason: problems.map((p) => p.code).join(', ') });
        await this.audit.record({ actorId: u.id, action: 'cdp.blocked', entity: 'Cdp', entityId: cdp.id, diff: { problems: problems.map((p) => p.code) } }, tx);
      });
      throw new ConflictException({ code: 'CDP_BLOQUEADO', message: problems.map((p) => p.message).join(' '), issues: problems });
    }
    const users = await this.prisma.user.findMany({ where: { id: { in: [picked.PRESUPUESTO.userId, picked.SUBDIRECCION.userId] } }, select: { id: true, run: true, fullName: true } });
    const byId = new Map(users.map((x) => [x.id, x]));
    const env = loadEnv();
    const now = new Date();
    const issuedOn = now.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
    const lastDoc = cdp.caseId ? await this.prisma.document.findFirst({ where: { caseId: cdp.caseId }, orderBy: { version: 'desc' }, select: { version: true } }) : null;
    const docVersion = (lastDoc?.version ?? 0) + 1;
    const code = generateVerificationCode();
    const signerPlan = CDP_SLOTS.map((slot, i) => ({ slot, seq: i, user: byId.get(picked[slot].userId)!, capacity: picked[slot].capacity }));
    const pdf = await renderCdp({
      number, issuedOn, lawName: ctx.lawName!, activity: body.activity, program: cdp.program, financing: body.financing, budgetFolio: body.budgetFolio, projectCode: body.projectCode || '0',
      imputation: { subtitle: body.subtitle, item: body.item, assignment: body.assignment, glosa: ctx.imputations.get(imputationCode(body)) ?? cdp.glosa }, exerciseYear: body.exerciseYear,
      totalBudget: body.totalBudget, committed: body.committed, actAmount: body.actAmount, finalBalance: finalBalance(body), observations: body.observations,
      lines: body.lines, signers: signerPlan.map((s) => ({ slotLabel: CDP_SLOT_LABEL[s.slot], name: s.user.fullName, capacity: s.capacity })),
      requestCode: requestCode(r), documentVersion: docVersion, createdAt: now,
      watermark: env.DEPLOYMENT_ENV === 'production' ? null : `AMBIENTE ${env.DEPLOYMENT_ENV.toUpperCase()} - SIN VALIDEZ`,
      verification: await buildVerification(env.APP_BASE_URL, code),
    });
    const key = `documentos/presupuesto/${cdp.year}/${r.id}/cdp-${number}-v${docVersion}/cdp-original.pdf`;
    const obj = await this.storage.put(key, pdf, 'application/pdf');
    // Un segundo clic (o dos personas a la vez) no puede enviar dos veces el mismo CDP a firma.
    await this.prisma.$transaction(async (tx) => {
      const claim = await tx.cdp.updateMany({ where: { id: cdp.id, status: 'BORRADOR' }, data: { status: 'EN_FIRMA' } });
      if (claim.count !== 1) throw new ConflictException({ code: 'YA_ENVIADO', message: 'El CDP ya fue enviado a firma.' });
      const c = cdp.caseId ? { id: cdp.caseId } : await tx.case.create({ data: { module: 'PRESUPUESTO', kind: 'CDP', status: 'EN_FIRMA', title: `CDP N° ${number}-${cdp.year}: ${body.activity}`.slice(0, 250), reference: `CDP ${number}-${cdp.year}` } });
      await tx.case.update({ where: { id: c.id }, data: { status: 'EN_FIRMA' } });
      const d = await tx.document.create({
        data: { caseId: c.id, version: docVersion, templateName: CDP_TEMPLATE.name, templateVersion: CDP_TEMPLATE.version, status: 'FINAL', originalKey: obj.key, originalSha256: obj.sha256, signatureStatus: 'PENDIENTE_FES', createdById: u.id, verificationCode: code },
      });
      await tx.signatureRequest.create({
        data: { documentId: d.id, provider: 'FES', environment: env.NODE_ENV, idempotencyKey: `fes-${d.id}`, signers: { create: signerPlan.map((s) => ({ role: `CDP_${s.slot}`, seq: s.seq, userId: s.user.id, signerRun: s.user.run, signerName: s.user.fullName, capacity: s.capacity })) } },
      });
      await tx.cdp.update({ where: { id: cdp.id }, data: { number, status: 'EN_FIRMA', caseId: c.id, issuedAt: now } });
      const upd = await tx.cdpRequest.update({ where: { id }, data: { status: 'EN_FIRMA' } });
      await this.event(tx, upd, { id: u.id, name: u.fullName }, 'Analista de Presupuesto', 'ENVIADA_A_FIRMA', {
        reason: `CDP N° ${number}. Firman: ${signerPlan.map((s) => `${s.user.fullName} (${s.capacity})`).join(' y ')}.`, from: r.status, to: 'EN_FIRMA', next: signerPlan[0].user.fullName,
      });
      await this.audit.record({ actorId: u.id, action: 'document.finalize_fes', entity: 'Document', entityId: d.id, diff: { sha256: obj.sha256 } }, tx);
      await this.audit.record({ actorId: u.id, action: 'cdp.send_to_sign', entity: 'Cdp', entityId: cdp.id, diff: { number, sameSigner: signerPlan[0].user.id === signerPlan[1].user.id } }, tx);
    }).catch((e: unknown) => {
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException({ code: 'NUMERO_REPETIDO', message: `El CDP N.º ${number} del programa ${cdp.program} ya existe en ${cdp.year}.` });
      throw e;
    });
    this.announceSigner(r, number, signerPlan[0].user.id, signerPlan[0].capacity, 1, 2);
    return this.detail(id, u);
  }
  private announceSigner(r: { id: string; year: number; seq: number; title: string; requesterName: string }, number: number, userId: string, capacity: string, pos: number, total: number) {
    this.notify.toUser(userId, 'cdp_por_firmar', () => this.notice(r, `CDP N° ${number} espera tu firma`, 'Certificado de disponibilidad por firmar', [`Debes firmar el CDP N° ${number} como ${capacity} (firma ${pos} de ${total}).`], {
      steps: ['Ingresa a SLEP Digital con ClaveÚnica.', 'Abre la solicitud y revisa el certificado.', 'Verifica la calidad con la que firmas y presiona «Firmar».'],
    }));
  }

  // ---------- firma ----------
  private async signingState(r: Full) {
    const cdp = this.lastCdp(r);
    if (!cdp?.caseId) return null;
    const doc = await this.prisma.document.findFirst({ where: { caseId: cdp.caseId }, orderBy: { version: 'desc' }, include: { signatureRequests: { include: { signers: { orderBy: { seq: 'asc' } } } } } });
    if (!doc) return null;
    return { cdp, doc, request: doc.signatureRequests[0], signers: doc.signatureRequests[0]?.signers ?? [] };
  }
  async sign(u: AuthUser, id: string, ctx: SigningContext, input: { accept: boolean; documentSha256: string }) {
    if (!input.accept) throw new BadRequestException('Debe aceptar expresamente el contenido del documento para firmar');
    const { r } = await this.mustRead(id, u);
    const st = await this.signingState(r);
    if (!st || st.cdp.status !== 'EN_FIRMA' || st.doc.signatureStatus !== 'PENDIENTE_FES') throw new ConflictException('No hay una firma pendiente para esta solicitud');
    const next = st.signers.find((s) => s.status === 'PENDIENTE');
    if (!next) throw new ConflictException('No hay una firma pendiente para esta solicitud');
    if (next.userId !== u.id) {
      if (st.signers.some((s) => s.userId === u.id && s.status === 'PENDIENTE')) throw new ConflictException({ code: 'NO_ES_SU_TURNO', message: `Aún no es su turno: falta la firma de ${next.capacity ?? next.signerName}.` });
      if (st.signers.some((s) => s.userId === u.id && s.status === 'FIRMADO')) throw new ConflictException({ code: 'YA_FIRMO', message: 'Usted ya firmó este certificado.' });
      throw new ForbiddenException('Usted no es firmante de este certificado');
    }
    if (input.documentSha256 !== st.doc.originalSha256) throw new ConflictException({ code: 'DOCUMENTO_DISTINTO', message: 'El documento cambió desde que lo revisó. Vuelva a abrirlo antes de firmar.' });
    assertFesAllowed(ctx);
    const capacity = next.capacity ?? SIGNER_ROLE_LABEL[next.role] ?? next.role;
    const sameSigner = st.signers.filter((s) => s.userId === u.id).length > 1;
    const now = new Date();
    const upd = await this.prisma.signatureSigner.updateMany({
      where: { id: next.id, status: 'PENDIENTE' },
      data: { status: 'FIRMADO', signedAt: now, documentSha256: st.doc.originalSha256, authMethod: ctx.authMethod, authAt: ctx.authAt, ip: ctx.ip, userAgent: ctx.userAgent?.slice(0, 300), declaration: `${declarationFor(ctx.provider)} Firmo en calidad de ${capacity}.` },
    });
    if (upd.count !== 1) throw new ConflictException('Esta firma ya fue registrada');
    const pos = st.signers.findIndex((s) => s.id === next.id) + 1;
    await this.prisma.$transaction(async (tx) => {
      await this.event(tx, r, { id: u.id, name: u.fullName }, `Firma como ${capacity}`, 'FIRMA', { reason: `Firma ${pos} de ${st.signers.length}${sameSigner ? ' (la misma persona firma en otra calidad)' : ''}` });
      await this.audit.record({ actorId: u.id, action: 'signature.fes.sign', entity: 'Document', entityId: st.doc.id, diff: { role: next.role, capacity, authMethod: ctx.authMethod, sameSigner } , ip: ctx.ip }, tx);
    });
    const following = st.signers.find((s) => s.seq > next.seq && s.status === 'PENDIENTE');
    if (following) {
      await this.prisma.cdpRequest.update({ where: { id }, data: { updatedAt: new Date() } });
      if (following.userId) this.announceSigner(r, st.cdp.number!, following.userId, following.capacity ?? following.role, pos + 1, st.signers.length);
    } else await this.complete(r, st, now);
    return this.detail(id, u);
  }
  private async complete(r: Full, st: NonNullable<Awaited<ReturnType<CdpService['signingState']>>>, completedAt: Date) {
    const claimed = await this.prisma.signatureRequest.updateMany({ where: { id: st.request.id, status: 'PENDIENTE' }, data: { status: 'COMPLETANDO' } });
    if (claimed.count !== 1) return;
    try {
      const original = await this.storage.get(st.doc.originalKey);
      if (sha256(original) !== st.doc.originalSha256) throw new ConflictException('Integridad del documento original no verificada');
      const env = loadEnv();
      const signers = (await this.prisma.signatureSigner.findMany({ where: { requestId: st.request.id }, orderBy: { seq: 'asc' } }));
      const signedPdf = await appendSignatureRecord(original, {
        documentTitle: `Certificado de Disponibilidad Presupuestaria N° ${st.cdp.number}`, actaId: r.id, idLabel: 'Identificador de solicitud', version: st.doc.version, generatedAt: st.doc.createdAt,
        originalSha256: st.doc.originalSha256, completedAt,
        signers: signers.map((s) => ({ role: s.capacity ?? SIGNER_ROLE_LABEL[s.role] ?? s.role, name: s.signerName, runMasked: maskRun(s.signerRun), signedAt: s.signedAt!, authMethod: authMethodLabel(s.authMethod) })),
        verification: await buildVerification(env.APP_BASE_URL, st.doc.verificationCode!),
        simulatedIdentity: signers.some((s) => s.authMethod?.startsWith('dev')),
        testEnvironmentNote: signers.some((s) => s.authMethod?.startsWith('dev')) ? 'AMBIENTE DE PRUEBAS: identidad simulada, sin validez de firma.'
          : signers.some((s) => isTestAuth(s.authMethod)) ? 'AMBIENTE DE PRUEBAS: ClaveÚnica de pruebas, sin validez de firma.'
            : env.DEPLOYMENT_ENV !== 'production' ? `AMBIENTE DE PRUEBAS (${env.DEPLOYMENT_ENV.toUpperCase()}): sin validez de firma.` : null,
      });
      const signed = await this.storage.put(st.doc.originalKey.replace('cdp-original.pdf', 'cdp-firmada-fes.pdf'), signedPdf, 'application/pdf');
      await this.prisma.$transaction(async (tx) => {
        await tx.document.update({ where: { id: st.doc.id }, data: { status: 'FIRMADO', signatureStatus: 'FIRMA_ELECTRONICA_SIMPLE', signedKey: signed.key, signedSha256: signed.sha256 } });
        await tx.signatureRequest.update({ where: { id: st.request.id }, data: { status: 'FIRMADO' } });
        await tx.cdp.update({ where: { id: st.cdp.id }, data: { status: 'EMITIDO', issuedAt: completedAt } });
        await tx.case.update({ where: { id: st.cdp.caseId! }, data: { status: 'EMITIDO', closedAt: completedAt } });
        if (st.cdp.replacesId) {
          const old = await tx.cdp.update({ where: { id: st.cdp.replacesId }, data: { status: 'REEMPLAZADO' } });
          if (old.caseId) {
            const od = await tx.document.findFirst({ where: { caseId: old.caseId }, orderBy: { version: 'desc' } });
            if (od) await tx.document.update({ where: { id: od.id }, data: { signatureStatus: 'ANULADO' } });
            await this.audit.record({ action: 'document.cdp_replaced', entity: 'Document', entityId: od?.id, diff: { by: st.cdp.number } }, tx);
          }
        }
        const upd = await tx.cdpRequest.update({ where: { id: r.id }, data: { status: 'EMITIDA', closedAt: completedAt } });
        await this.event(tx, upd, { id: null, name: 'Sistema' }, 'Sistema', 'CDP_EMITIDO', { reason: `CDP N° ${st.cdp.number} con todas sus firmas`, from: 'EN_FIRMA', to: 'EMITIDA' });
        await this.audit.record({ action: 'signature.fes.complete', entity: 'Document', entityId: st.doc.id, diff: { signedSha256: signed.sha256, signers: signers.length } }, tx);
        await this.audit.record({ action: 'cdp.issued', entity: 'Cdp', entityId: st.cdp.id, diff: { number: st.cdp.number, amount: num(st.cdp.actAmount) } }, tx);
      });
      const ids = [r.requesterId, ...(r.assigneeId ? [r.assigneeId] : []), ...this.route(r).map((x) => x.approverId)];
      this.notify.toUsers(ids, 'cdp_emitido', () => this.notice(r, `CDP N° ${st.cdp.number} emitido`, 'Tu certificado de disponibilidad fue emitido', [`El CDP N° ${st.cdp.number} de esta solicitud fue firmado y quedó emitido.`], {
        steps: ['Abre la solicitud y descarga el certificado firmado.', 'Envía el formulario, el CDP y las bases técnicas a Compras por correo para continuar con la compra.'],
      }));
    } catch (e) {
      await this.prisma.signatureRequest.update({ where: { id: st.request.id }, data: { status: 'PENDIENTE' } });
      throw e;
    }
  }
  /** El firmante designado devuelve el certificado a Presupuesto sin firmarlo (o con la firma ya dada, que queda sin efecto). */
  async decline(u: AuthUser, id: string, raw: unknown) {
    const b = parse(reasonSchema, raw);
    const { r } = await this.mustRead(id, u);
    const st = await this.signingState(r);
    if (!st || st.cdp.status !== 'EN_FIRMA') throw new ConflictException('No hay una firma pendiente para esta solicitud');
    const mine = st.signers.find((s) => s.userId === u.id && s.status === 'PENDIENTE');
    if (!mine) throw new ForbiddenException('Usted no tiene una firma pendiente en este certificado');
    await this.prisma.$transaction(async (tx) => {
      await tx.signatureRequest.update({ where: { id: st.request.id }, data: { status: 'ANULADO' } });
      await tx.signatureSigner.updateMany({ where: { requestId: st.request.id, status: 'PENDIENTE' }, data: { status: 'RECHAZADO' } });
      await tx.document.update({ where: { id: st.doc.id }, data: { signatureStatus: 'ANULADO' } });
      await tx.cdp.update({ where: { id: st.cdp.id }, data: { status: 'BORRADOR' } });
      const upd = await tx.cdpRequest.update({ where: { id }, data: { status: 'PRESUPUESTO' } });
      await this.event(tx, upd, { id: u.id, name: u.fullName }, `Firma como ${mine.capacity ?? mine.role}`, 'FIRMA_RECHAZADA', { reason: b.reason, from: 'EN_FIRMA', to: 'PRESUPUESTO', next: r.assigneeName ?? 'Área de Presupuesto' });
      await this.audit.record({ actorId: u.id, action: 'document.rejected', entity: 'Document', entityId: st.doc.id, diff: { capacity: mine.capacity } }, tx);
    });
    this.toPresupuesto(r, this.notice(r, 'firma rechazada', 'Un firmante devolvió el CDP', [`${u.fullName} devolvió el CDP N° ${st.cdp.number} sin firmarlo.`], { alert: b.reason, steps: ['Abre la solicitud y revisa el motivo.', 'Corrige el borrador y vuelve a enviarlo a firma.'] }));
    return this.detail(id, u);
  }
  async voidCdp(u: AuthUser, id: string, raw: unknown) {
    const b = parse(reasonSchema, raw);
    const r = await this.mustPresupuesto(id, u, ['EMITIDA', 'EN_FIRMA']);
    const cdp = this.lastCdp(r);
    if (!cdp || !(['EMITIDO', 'EN_FIRMA'] as string[]).includes(cdp.status)) throw new ConflictException('No hay un CDP para anular');
    const st = await this.signingState(r);
    await this.prisma.$transaction(async (tx) => {
      await tx.cdp.update({ where: { id: cdp.id }, data: { status: 'ANULADO', voidReason: b.reason, voidedAt: new Date(), voidedById: u.id } });
      if (st) {
        await tx.document.update({ where: { id: st.doc.id }, data: { signatureStatus: 'ANULADO' } });
        await tx.signatureRequest.update({ where: { id: st.request.id }, data: { status: 'ANULADO' } });
        await tx.signatureSigner.updateMany({ where: { requestId: st.request.id, status: 'PENDIENTE' }, data: { status: 'ANULADO' } });
        await this.audit.record({ actorId: u.id, action: 'document.cdp_void', entity: 'Document', entityId: st.doc.id, diff: { number: cdp.number } }, tx);
      }
      const upd = await tx.cdpRequest.update({ where: { id }, data: { status: 'ANULADA', closedAt: new Date() } });
      await this.event(tx, upd, { id: u.id, name: u.fullName }, 'Analista de Presupuesto', 'CDP_ANULADO', { reason: b.reason, from: r.status, to: 'ANULADA' });
      await this.audit.record({ actorId: u.id, action: 'cdp.void', entity: 'Cdp', entityId: cdp.id, diff: { number: cdp.number } }, tx);
    });
    this.notify.toUser(r.requesterId, 'cdp_anulado', () => this.notice(r, `CDP N° ${cdp.number} anulado`, 'Un CDP fue anulado', [`Presupuesto anuló el CDP N° ${cdp.number}.`], { alert: b.reason }));
    return this.detail(id, u);
  }
  /** Rectificación: crea un CDP nuevo (borrador) que reemplaza al emitido. El anterior se conserva con su historial hasta que el nuevo se emita. */
  async replaceCdp(u: AuthUser, id: string, raw: unknown) {
    const b = parse(reasonSchema, raw);
    const r = await this.mustPresupuesto(id, u, ['EMITIDA']);
    const cdp = this.lastCdp(r);
    if (!cdp || cdp.status !== 'EMITIDO') throw new ConflictException('Solo se puede rectificar un CDP emitido');
    await this.prisma.$transaction(async (tx) => {
      const copy = await tx.cdp.create({
        data: {
          requestId: id, year: cdp.year, program: cdp.program, activity: cdp.activity, financing: cdp.financing, budgetFolio: cdp.budgetFolio, projectCode: cdp.projectCode, subtitle: cdp.subtitle, item: cdp.item,
          assignment: cdp.assignment, glosa: cdp.glosa, exerciseYear: cdp.exerciseYear, totalBudget: cdp.totalBudget, committed: cdp.committed, actAmount: cdp.actAmount, finalBalance: cdp.finalBalance,
          balanceSource: cdp.balanceSource, balanceDate: cdp.balanceDate, balanceEvidenceId: cdp.balanceEvidenceId, observations: cdp.observations, replacesId: cdp.id, createdById: u.id,
        },
      });
      await tx.cdpLine.createMany({ data: cdp.lines.map((l) => ({ cdpId: copy.id, position: l.position, rbd: l.rbd, subsidy: l.subsidy, name: l.name, amount: l.amount })) });
      const upd = await tx.cdpRequest.update({ where: { id }, data: { status: 'PRESUPUESTO', closedAt: null } });
      await this.event(tx, upd, { id: u.id, name: u.fullName }, 'Analista de Presupuesto', 'CDP_RECTIFICACION', { reason: b.reason, from: 'EMITIDA', to: 'PRESUPUESTO' });
      await this.audit.record({ actorId: u.id, action: 'cdp.replace', entity: 'Cdp', entityId: cdp.id, diff: { newCdp: copy.id } }, tx);
    });
    return this.detail(id, u);
  }

  async downloadCertificate(u: AuthUser, id: string, cdpId: string, which: 'original' | 'signed') {
    const { r, a } = await this.mustRead(id, u);
    const cdp = r.cdps.find((c) => c.id === cdpId);
    if (!cdp?.caseId) throw new NotFoundException();
    const doc = await this.prisma.document.findFirst({ where: { caseId: cdp.caseId }, orderBy: { version: 'desc' } });
    if (!doc) throw new NotFoundException();
    // Quien solicitó o visó solo ve el certificado ya firmado; Presupuesto, los firmantes y auditoría ven también el que está en firma.
    const internal = a.presupuesto || a.signer || a.auditor;
    if (!internal && !(which === 'signed' && doc.signedKey && cdp.status !== 'BORRADOR')) throw new NotFoundException();
    const key = which === 'signed' && doc.signedKey ? doc.signedKey : doc.originalKey;
    if (which === 'signed' && !doc.signedKey) throw new NotFoundException();
    const data = await this.storage.get(key);
    const expected = which === 'signed' ? doc.signedSha256 : doc.originalSha256;
    if (sha256(data) !== expected) throw new ConflictException('Integridad del documento no verificada');
    await this.audit.record({ actorId: u.id, action: 'document.download', entity: 'Document', entityId: doc.id, diff: { which } });
    return { data, name: `cdp-${cdp.number ?? 'borrador'}-${cdp.year}${which === 'signed' ? '-firmado' : ''}.pdf` };
  }

  // ---------- vista previa (en cualquier momento; no son documentos oficiales) ----------
  /** Solicitud de CDP de la solicitud guardada, en el estado en que está. La ve quien puede ver la solicitud. */
  async previewRequest(u: AuthUser, id: string) {
    const { r } = await this.mustRead(id, u);
    const d = await this.detail(id, u);
    const data = await renderRequestPreview({
      code: d.code, program: d.program, subsidy: d.subsidy, title: d.title, statusLabel: d.statusLabel, requester: d.requester, formNumber: d.formNumber, form: d.form, totals: d.totals,
      route: d.route.map((x) => ({ label: x.label, approverName: x.approverName, state: x.state })), attachments: d.attachments.map((x) => ({ kindLabel: x.kindLabel, filename: x.filename })),
      cdpNumber: d.cdp?.number ?? null, createdAt: r.createdAt,
    });
    return { data, name: `solicitud-${d.code}-vista-previa.pdf` };
  }
  /** Solicitud todavía sin guardar (o con cambios sin guardar): se dibuja con lo que lleva el formulario. */
  async previewRequestDraft(u: AuthUser, raw: unknown) {
    const f = requestPreviewBody.parse(raw ?? {});
    const totals = computeTotals(f.items, f.taxExempt);
    const me = await this.prisma.user.findUnique({ where: { id: u.id }, select: { fullName: true, memberships: { take: 1, select: { orgUnit: { select: { name: true } } } } } });
    const data = await renderRequestPreview({
      code: null, program: f.program, subsidy: f.subsidy, title: f.title, statusLabel: 'Borrador sin guardar', requester: { name: me?.fullName ?? u.fullName, unit: me?.memberships[0]?.orgUnit.name ?? null }, formNumber: null,
      form: f, totals, route: [], attachments: [], cdpNumber: null, createdAt: new Date(),
    });
    return { data, name: 'solicitud-vista-previa.pdf' };
  }
  private async renderCdpPreview(r: Full, b: CdpPreviewBody) {
    const cur = this.lastCdp(r);
    const ctx = await this.cdpContext(r, b as unknown as CdpBody);
    const eligible = await this.eligibleSigners();
    const signers = CDP_SLOTS.map((slot) => {
      const s = eligible.find((x) => x.id === b.signers[slot] && x.slot === slot);
      return { slotLabel: CDP_SLOT_LABEL[slot], name: s?.name ?? 'Por designar', capacity: s?.capacity ?? CDP_SLOT_LABEL[slot] };
    });
    const number = b.number ?? cur?.number ?? (await this.suggestedNumber(r.program, r.year));
    const now = new Date();
    return renderCdp({
      number, issuedOn: now.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }), lawName: ctx.lawName ?? `la Ley de Presupuestos ${b.exerciseYear} (aún no cargada en el catálogo)`,
      activity: b.activity, program: r.program, financing: b.financing, budgetFolio: b.budgetFolio, projectCode: b.projectCode || '0',
      imputation: { subtitle: b.subtitle, item: b.item, assignment: b.assignment, glosa: ctx.imputations.get(imputationCode(b)) ?? '' }, exerciseYear: b.exerciseYear,
      totalBudget: b.totalBudget, committed: b.committed, actAmount: b.actAmount, finalBalance: finalBalance(b), observations: b.observations, lines: b.lines, signers,
      requestCode: requestCode(r), documentVersion: 0, createdAt: now, watermark: PREVIEW_MARK,
    });
  }
  private async mustSeeCdp(id: string, u: AuthUser) {
    const { r, a } = await this.mustRead(id, u);
    if (!(a.presupuesto || a.signer || a.auditor)) throw new ForbiddenException();
    return r;
  }
  /** Certificado con los datos que lleva el formulario de Presupuesto (aunque falten datos). */
  async previewCdpBody(u: AuthUser, id: string, raw: unknown) {
    const r = await this.mustSeeCdp(id, u);
    const data = await this.renderCdpPreview(r, cdpPreviewBody.parse(raw ?? {}));
    return { data, name: `cdp-${requestCode(r)}-vista-previa.pdf` };
  }
  /** Certificado con el borrador guardado. */
  async previewCdpSaved(u: AuthUser, id: string) {
    const r = await this.mustSeeCdp(id, u);
    const cur = this.lastCdp(r);
    if (!cur) throw new NotFoundException({ code: 'SIN_CDP', message: 'Todavía no hay un CDP en preparación para esta solicitud.' });
    const data = await this.renderCdpPreview(r, cdpPreviewBody.parse({
      activity: cur.activity, financing: cur.financing, budgetFolio: cur.budgetFolio, projectCode: cur.projectCode, subtitle: cur.subtitle, item: cur.item, assignment: cur.assignment,
      exerciseYear: cur.exerciseYear, totalBudget: num(cur.totalBudget), committed: num(cur.committed), actAmount: num(cur.actAmount), observations: cur.observations ?? '', number: cur.number ?? undefined,
      lines: cur.lines.map((l) => ({ rbd: l.rbd, subsidy: l.subsidy, name: l.name, amount: num(l.amount) })),
    }));
    return { data, name: `cdp-${requestCode(r)}-vista-previa.pdf` };
  }
  // ---------- consulta ----------
  private summary(r: Prisma.CdpRequestGetPayload<{ include: { cdps: { select: { number: true; status: true } } } }>) {
    const last = r.cdps[r.cdps.length - 1];
    return {
      id: r.id, code: requestCode(r), year: r.year, program: r.program, title: r.title, subsidy: r.subsidy, status: r.status, statusLabel: CDP_STATUS_LABEL[r.status as CdpStatus] ?? r.status,
      requester: r.requesterName, unit: r.requesterUnit, total: num(r.totalAmount), assignee: r.assigneeName, updatedAt: r.updatedAt, cdpNumber: last?.number ?? null, cdpStatus: last?.status ?? null,
    };
  }
  private readonly listInclude = { cdps: { select: { number: true, status: true }, orderBy: { createdAt: 'asc' } } } as const;
  async listMine(u: AuthUser) {
    const rows = await this.prisma.cdpRequest.findMany({ where: { requesterId: u.id }, orderBy: { updatedAt: 'desc' }, take: 200, include: this.listInclude });
    return rows.map((r) => this.summary(r));
  }
  async listToApprove(u: AuthUser) {
    const rows = await this.prisma.cdpRequest.findMany({ where: { status: { in: ['JEFATURA', 'SUBDIRECCION'] } }, orderBy: { submittedAt: 'asc' }, take: 300, include: this.listInclude });
    const out = [];
    for (const r of rows) {
      const full = await this.load(r.id);
      const i = this.pendingStage(full, await this.currentHash(full));
      if (i >= 0 && actIds(u).includes(this.route(full)[i]?.approverId)) out.push(this.summary(r));
    }
    return out;
  }
  async listToSign(u: AuthUser) {
    const rows = await this.prisma.signatureSigner.findMany({
      where: { userId: u.id, status: 'PENDIENTE', request: { status: 'PENDIENTE', document: { case: { cdp: { isNot: null } } } } },
      select: { seq: true, capacity: true, request: { select: { signers: { select: { seq: true, status: true } }, document: { select: { case: { select: { cdp: { select: { requestId: true } } } } } } } } },
    });
    const ids = rows.map((x) => x.request.document.case.cdp!.requestId);
    const reqs = await this.prisma.cdpRequest.findMany({ where: { id: { in: ids } }, include: this.listInclude });
    return reqs.map((r) => {
      const mine = rows.find((x) => x.request.document.case.cdp!.requestId === r.id)!;
      const myTurn = !mine.request.signers.some((s) => s.status === 'PENDIENTE' && s.seq < mine.seq);
      return { ...this.summary(r), signAs: mine.capacity, myTurn };
    });
  }
  async tray(u: AuthUser, q: { status?: string; assignee?: string; program?: string; query?: string; page?: number }) {
    if (!isPresupuesto(u)) throw new ForbiddenException();
    const page = Math.max(1, Number(q.page) || 1);
    const where: Prisma.CdpRequestWhereInput = {
      status: q.status === undefined ? 'PRESUPUESTO' : q.status === 'TODAS' ? { notIn: ['BORRADOR'] } : q.status,
      ...(q.assignee === 'me' ? { assigneeId: u.id } : q.assignee === 'none' ? { assigneeId: null } : {}),
      ...(q.program ? { program: q.program } : {}),
      ...(q.query?.trim() ? { OR: [{ title: { contains: q.query.trim(), mode: 'insensitive' } }, { requesterName: { contains: q.query.trim(), mode: 'insensitive' } }, { requesterUnit: { contains: q.query.trim(), mode: 'insensitive' } }] } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.cdpRequest.count({ where }),
      this.prisma.cdpRequest.findMany({ where, orderBy: { submittedAt: 'asc' }, skip: (page - 1) * 25, take: 25, include: this.listInclude }),
    ]);
    return { total, page, pageSize: 25, rows: rows.map((r) => ({ ...this.summary(r), submittedAt: r.submittedAt })) };
  }

  private bookWhere(q: { year?: string; program?: string; status?: string; query?: string }): Prisma.CdpWhereInput {
    const s = q.query?.trim();
    return {
      number: { not: null },
      ...(q.year ? { year: Number(q.year) } : {}), ...(q.program ? { program: q.program } : {}), ...(q.status ? { status: q.status } : {}),
      ...(s ? { OR: [{ activity: { contains: s, mode: 'insensitive' } }, { budgetFolio: { contains: s } }, ...(Number(s) ? [{ number: Number(s) }] : [])] } : {}),
    };
  }
  /** Libro de CDP: todos los certificados numerados, con filtros. */
  async book(u: AuthUser, q: { year?: string; program?: string; status?: string; query?: string; page?: number }) {
    if (!isPresupuesto(u) && !isAuditor(u)) throw new ForbiddenException();
    const page = Math.max(1, Number(q.page) || 1);
    const where = this.bookWhere(q);
    const [total, rows] = await Promise.all([
      this.prisma.cdp.count({ where }),
      this.prisma.cdp.findMany({ where, orderBy: [{ year: 'desc' }, { number: 'desc' }], skip: (page - 1) * 25, take: 25, include: { request: { select: { id: true, year: true, seq: true, requesterName: true, requesterUnit: true } } } }),
    ]);
    return { total, page, pageSize: 25, rows: rows.map((c) => this.bookRow(c)) };
  }
  private bookRow(c: Prisma.CdpGetPayload<{ include: { request: { select: { id: true; year: true; seq: true; requesterName: true; requesterUnit: true } } } }>) {
    return {
      id: c.id, requestId: c.requestId, requestCode: requestCode(c.request), number: c.number, year: c.year, program: c.program, status: c.status, statusLabel: CDP_CERT_STATUS_LABEL[c.status] ?? c.status,
      issuedAt: c.issuedAt, activity: c.activity, financing: c.financing, budgetFolio: c.budgetFolio, imputation: `${c.subtitle} ${c.item} ${c.assignment}`, actAmount: num(c.actAmount),
      finalBalance: num(c.finalBalance), requester: c.request.requesterName, unit: c.request.requesterUnit,
    };
  }
  async exportBook(u: AuthUser, q: { year?: string; program?: string; status?: string; query?: string }) {
    if (!isPresupuesto(u) && !isAuditor(u)) throw new ForbiddenException();
    const rows = await this.prisma.cdp.findMany({
      where: this.bookWhere(q), orderBy: [{ year: 'desc' }, { number: 'desc' }], take: 5000,
      include: { lines: { orderBy: { position: 'asc' } }, request: { select: { id: true, year: true, seq: true, requesterName: true, requesterUnit: true, formNumber: true } } },
    });
    const head = ['CDP N°', 'Año', 'Programa', 'Estado', 'Fecha de emisión', 'Actividad', 'Financiamiento', 'Folio presupuestario', 'Subtítulo', 'Ítem', 'Asignación', 'Total presupuestado', 'Comprometido a la fecha', 'Monto del acto', 'Saldo final', 'Solicitud', 'N° formulario', 'Unidad solicitante', 'Distribución (RBD: monto)', 'Observaciones'];
    const lines = rows.map((c) => [
      c.number, c.year, c.program, CDP_CERT_STATUS_LABEL[c.status] ?? c.status, c.issuedAt ? c.issuedAt.toISOString().slice(0, 10) : '', c.activity, c.financing, c.budgetFolio, c.subtitle, c.item, c.assignment,
      num(c.totalBudget), num(c.committed), num(c.actAmount), num(c.finalBalance), requestCode(c.request), c.request.formNumber ?? '', c.request.requesterUnit ?? '', c.lines.map((l) => `${l.rbd}: ${num(l.amount)}`).join(' | '), c.observations ?? '',
    ].map(csvCell).join(';'));
    await this.audit.record({ actorId: u.id, action: 'cdp.book.export', entity: 'Cdp', diff: { rows: rows.length } });
    return `\uFEFF${[head.map(csvCell).join(';'), ...lines].join('\r\n')}\r\n`;
  }

  /** Pendientes de una persona: por visar, devueltas, por firmar (su turno) y, en Presupuesto, las que esperan revisión. */
  async pendingFor(u: AuthUser) {
    const [toApprove, toSign, returned, tray] = await Promise.all([
      this.listToApprove(u), this.listToSign(u),
      this.prisma.cdpRequest.findMany({ where: { requesterId: u.id, status: 'DEVUELTA' }, select: { id: true, year: true, seq: true, title: true } }),
      isPresupuesto(u) ? this.prisma.cdpRequest.findMany({ where: { status: 'PRESUPUESTO', OR: [{ assigneeId: null }, { assigneeId: u.id }], NOT: { requesterId: u.id } }, select: { id: true, year: true, seq: true, title: true } }) : Promise.resolve([]),
    ]);
    const e = (x: { id: string; year: number; seq: number; title: string }) => ({ label: `${requestCode(x)} · ${x.title}`, to: link(x.id) });
    return {
      toApprove: toApprove.map((x) => ({ label: `${x.code} · ${x.title}`, to: link(x.id) })), toSign: toSign.filter((x) => x.myTurn).map((x) => ({ label: `${x.code} · firmar como ${x.signAs}`, to: link(x.id) })),
      returned: returned.map(e), tray: tray.map(e),
    };
  }

  async detail(id: string, u: AuthUser) {
    const { r, a } = await this.mustRead(id, u);
    const f = this.form(r);
    const hash = await this.currentHash(r);
    const route = this.route(r);
    const pending = ['JEFATURA', 'SUBDIRECCION'].includes(r.status) ? this.pendingStage(r, hash) : -1;
    const held = await this.subs.holders(route.map((x) => x.approverId));
    const routeView = route.map((x, i) => ({
      ...x, approverName: held.get(x.approverId) ? `${held.get(x.approverId)!.fullName} (S)` : x.approverName, state: hash && r.approvals.some((ap) => ap.stage === x.stage && ap.approverId === x.approverId && ap.decision === 'VISADO' && ap.substantiveHash === hash) ? 'VISADO' : i === pending ? 'PENDIENTE' : 'ESPERA',
    }));
    const st = a.presupuesto || a.signer || a.auditor || a.requester || a.routeMember ? await this.signingState(r) : null;
    const cdp = this.lastCdp(r);
    const nextSigner = st?.signers.find((s) => s.status === 'PENDIENTE') ?? null;
    const myTurn = !!nextSigner && nextSigner.userId === u.id && st?.cdp.status === 'EN_FIRMA';
    const isOpen = (CDP_OPEN as readonly string[]).includes(r.status);
    const actor = await this.stageActor(r, u);
    const totals = computeTotals(f.items, f.taxExempt);
    const showCdpDraft = a.presupuesto || a.auditor;
    const showCdpIssued = !!cdp && (cdp.status === 'EMITIDO' || cdp.status === 'ANULADO' || cdp.status === 'REEMPLAZADO' || a.signer);
    const { checks } = a.presupuesto || a.requester || a.routeMember || a.auditor ? await this.review(r) : { checks: [] };
    const cdpView = cdp && (showCdpDraft || showCdpIssued) ? {
      id: cdp.id, number: cdp.number, status: cdp.status, statusLabel: CDP_CERT_STATUS_LABEL[cdp.status] ?? cdp.status, replacesId: cdp.replacesId, voidReason: cdp.voidReason,
      issuedAt: cdp.issuedAt, activity: cdp.activity, financing: cdp.financing, budgetFolio: cdp.budgetFolio, projectCode: cdp.projectCode, subtitle: cdp.subtitle, item: cdp.item, assignment: cdp.assignment, glosa: cdp.glosa,
      exerciseYear: cdp.exerciseYear, totalBudget: num(cdp.totalBudget), committed: num(cdp.committed), actAmount: num(cdp.actAmount), finalBalance: num(cdp.finalBalance),
      balanceSource: showCdpDraft ? cdp.balanceSource : null, balanceDate: showCdpDraft ? cdp.balanceDate.toISOString().slice(0, 10) : null, observations: cdp.observations,
      lines: cdp.lines.map((l) => ({ rbd: l.rbd, subsidy: l.subsidy, name: l.name, amount: num(l.amount) })),
    } : null;
    return {
      id: r.id, code: requestCode(r), year: r.year, program: r.program, status: r.status, statusLabel: CDP_STATUS_LABEL[r.status as CdpStatus] ?? r.status, title: r.title, subsidy: r.subsidy,
      requester: { id: r.requesterId, name: r.requesterName, unit: r.requesterUnit }, form: f, totals: { net: totals.net, tax: totals.tax, total: totals.total, lines: totals.lines },
      version: r.version, formNumber: r.formNumber, assignee: r.assigneeId ? { id: r.assigneeId, name: r.assigneeName } : null, submittedAt: r.submittedAt,
      returned: r.status === 'DEVUELTA' ? { by: r.returnedFrom, reason: r.returnedReason, fields: (r.returnedFields as { field: string; message: string }[] | null) ?? [] } : null,
      route: routeView,
      attachments: r.attachments.filter((x) => x.kind !== 'SALDO' || a.presupuesto || a.auditor).map((x) => ({ id: x.id, kind: x.kind, kindLabel: CDP_ATTACHMENT_LABEL[x.kind as CdpAttachmentKind] ?? x.kind, filename: x.filename, at: x.createdAt })),
      events: r.events.map((e) => ({ id: e.id, at: e.at, actor: e.actorName, capacity: e.capacity, action: e.action, reason: e.reason, from: e.fromStatus, to: e.toStatus, next: e.nextResponsible, version: e.version })),
      checks,
      cdp: cdpView,
      signing: st && st.cdp.status !== 'BORRADOR' ? {
        cdpId: st.cdp.id, documentSha256: st.doc.originalSha256, status: st.doc.signatureStatus, verificationCode: st.doc.verificationCode ? formatVerificationCode(st.doc.verificationCode) : null,
        signers: st.signers.map((s) => ({ seq: s.seq, name: s.signerName, capacity: s.capacity, status: s.status, signedAt: s.signedAt, mine: s.userId === u.id })),
        myTurn, signAs: myTurn ? nextSigner!.capacity : null, position: myTurn ? nextSigner!.seq + 1 : null, total: st.signers.length,
        declaration: myTurn ? 'Declaro haber revisado el documento identificado por su hash SHA-256 y lo firmo con firma electrónica simple, aceptando su contenido.' : null,
      } : null,
      abilities: {
        edit: a.requester && (CDP_EDITABLE as readonly string[]).includes(r.status),
        submit: a.requester && (CDP_EDITABLE as readonly string[]).includes(r.status),
        desist: a.requester && ['BORRADOR', 'JEFATURA', 'SUBDIRECCION', 'PRESUPUESTO', 'DEVUELTA'].includes(r.status),
        visar: actor?.kind === 'approver', pronounce: !!actor, pronounceAs: actor ? (actor.kind === 'approver' ? actor.item.label : 'Analista de Presupuesto') : null,
        presupuesto: a.presupuesto && r.requesterId !== u.id, own: a.requester,
        prepareCdp: a.presupuesto && r.requesterId !== u.id && r.status === 'PRESUPUESTO' && (!cdp || cdp.status === 'BORRADOR'),
        takeable: a.presupuesto && r.requesterId !== u.id && r.status === 'PRESUPUESTO' && !r.assigneeId,
        sign: myTurn, decline: !!st && st.cdp.status === 'EN_FIRMA' && st.signers.some((s) => s.userId === u.id && s.status === 'PENDIENTE'),
        voidCdp: a.presupuesto && r.requesterId !== u.id && !!cdp && ['EMITIDO', 'EN_FIRMA'].includes(cdp.status),
        replaceCdp: a.presupuesto && r.requesterId !== u.id && r.status === 'EMITIDA' && cdp?.status === 'EMITIDO',
        downloadSigned: !!st?.doc.signedKey && cdp?.status !== 'BORRADOR',
        downloadOriginal: !!st && (a.presupuesto || a.signer || a.auditor),
        open: isOpen,
      },
    };
  }

  // ---------- administración ----------
  async listSigners() {
    const rows = await this.prisma.cdpSigner.findMany({ orderBy: [{ slot: 'asc' }, { createdAt: 'asc' }] });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((x) => x.userId) } }, select: { id: true, fullName: true, active: true } });
    const name = new Map(users.map((x) => [x.id, x]));
    return rows.map((x) => ({ id: x.id, slot: x.slot, slotLabel: CDP_SLOT_LABEL[x.slot as CdpSlot] ?? x.slot, userId: x.userId, name: name.get(x.userId)?.fullName ?? '—', userActive: name.get(x.userId)?.active ?? false, capacity: x.capacity, active: x.active, validFrom: x.validFrom?.toISOString().slice(0, 10) ?? null, validTo: x.validTo?.toISOString().slice(0, 10) ?? null }));
  }
  async addSigner(u: AuthUser, raw: unknown) {
    const b = parse(z.object({
      userId: z.string().uuid(), slot: z.enum(CDP_SLOTS), capacity: z.string().trim().min(5, 'Indique la calidad con que firma (por ejemplo, Encargada de Presupuesto)').max(120),
      validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')), validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
    }), raw);
    const target = await this.prisma.user.findFirst({ where: { id: b.userId, active: true }, select: { id: true } });
    if (!target) throw new NotFoundException('La persona no existe o está inactiva');
    if (b.validFrom && b.validTo && b.validTo < b.validFrom) throw new BadRequestException('La vigencia termina antes de empezar');
    const s = await this.prisma.cdpSigner.create({ data: { userId: b.userId, slot: b.slot, capacity: b.capacity, validFrom: b.validFrom ? new Date(`${b.validFrom}T00:00:00Z`) : null, validTo: b.validTo ? new Date(`${b.validTo}T00:00:00Z`) : null } });
    await this.audit.record({ actorId: u.id, action: 'cdp.signer.add', entity: 'CdpSigner', entityId: s.id, diff: { slot: b.slot, capacity: b.capacity, userId: b.userId } });
    return { id: s.id };
  }
  async setSignerActive(u: AuthUser, id: string, active: boolean) {
    const s = await this.prisma.cdpSigner.findUnique({ where: { id } });
    if (!s) throw new NotFoundException();
    await this.prisma.cdpSigner.update({ where: { id }, data: { active } });
    await this.audit.record({ actorId: u.id, action: active ? 'cdp.signer.enable' : 'cdp.signer.disable', entity: 'CdpSigner', entityId: id });
    return { id };
  }
  async people(query: string | undefined) {
    const s = (query ?? '').trim();
    if (s.length < 2) return [];
    const words = s.split(/\s+/).slice(0, 4);
    const rows = await this.prisma.user.findMany({
      where: { active: true, AND: words.map((w) => ({ OR: [{ fullName: { contains: w, mode: 'insensitive' as const } }, { email: { contains: w, mode: 'insensitive' as const } }] })) },
      select: { id: true, fullName: true, position: true, memberships: { select: { orgUnit: { select: { name: true } } }, take: 1 } }, orderBy: { fullName: 'asc' }, take: 20,
    });
    return rows.map((x) => ({ id: x.id, name: x.fullName, position: x.position, unit: x.memberships[0]?.orgUnit.name ?? null }));
  }
  async presupuestoStaff() {
    const rows = await this.prisma.user.findMany({ where: { active: true, roles: { some: { role: { in: ['PRESUPUESTO', 'ADMIN_PLATAFORMA'] } } } }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } });
    return rows.map((x) => ({ id: x.id, name: x.fullName }));
  }
  async listCatalog(kind: string) {
    if (!(['PAC', 'IMPUTACION', 'LEY'] as string[]).includes(kind)) throw new BadRequestException('Catálogo desconocido');
    return this.prisma.cdpCatalog.findMany({ where: { kind }, orderBy: { code: 'asc' }, select: { id: true, code: true, label: true, active: true } });
  }
  /** Carga o actualiza un catálogo desde texto. Con `replace`, lo que no venga en el texto queda inactivo. */
  async importCatalog(u: AuthUser, raw: unknown) {
    const b = parse(z.object({ kind: z.enum(['PAC', 'IMPUTACION', 'LEY']), text: z.string().max(200_000), replace: z.boolean().default(false), dryRun: z.boolean().default(true) }), raw);
    const { entries, errors } = parseCatalog(b.kind, b.text);
    const current = await this.prisma.cdpCatalog.findMany({ where: { kind: b.kind } });
    const have = new Map(current.map((x) => [x.code, x]));
    const summary = { entries: entries.length, crear: entries.filter((e) => !have.has(e.code)).length, actualizar: entries.filter((e) => have.has(e.code)).length, desactivar: b.replace ? current.filter((x) => x.active && !entries.some((e) => e.code === x.code)).length : 0, errors: errors.length };
    if (b.dryRun || errors.length) return { applied: false, summary, errors };
    await this.prisma.$transaction(async (tx) => {
      for (const e of entries) await tx.cdpCatalog.upsert({ where: { kind_code: { kind: b.kind, code: e.code } }, update: { label: e.label, active: true }, create: { kind: b.kind, code: e.code, label: e.label } });
      if (b.replace) await tx.cdpCatalog.updateMany({ where: { kind: b.kind, code: { notIn: entries.map((e) => e.code) } }, data: { active: false } });
      await this.audit.record({ actorId: u.id, action: 'cdp.catalog.import', entity: 'CdpCatalog', diff: { kind: b.kind, ...summary } }, tx);
    });
    return { applied: true, summary, errors };
  }
  async setCatalogActive(u: AuthUser, id: string, active: boolean) {
    const c = await this.prisma.cdpCatalog.findUnique({ where: { id } });
    if (!c) throw new NotFoundException();
    await this.prisma.cdpCatalog.update({ where: { id }, data: { active } });
    await this.audit.record({ actorId: u.id, action: 'cdp.catalog.toggle', entity: 'CdpCatalog', entityId: id, diff: { active } });
    return { id };
  }
}
