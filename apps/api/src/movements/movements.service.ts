import {
  BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CreateMovementInput } from '@slep/shared';
import { AuditService } from '../audit/audit.service';
import { AuthUser, READ_ALL, hasAny } from '../auth/auth';
import { NotifyService } from '../notifications/notify.service';
import { PrismaService } from '../prisma/prisma.service';
import { ACTA_TEMPLATE, renderActa } from '../documents/acta.pdf';
import { appendSignatureRecord } from '../documents/signature-record.pdf';
import { SIGNER_ROLE_LABEL, SigningContext, authMethodLabel, declarationFor, isTestAuth, maskRun } from '../documents/signature-common';
import { buildVerification, formatVerificationCode, generateVerificationCode } from '../documents/verification';
import { loadEnv } from '../config/env';
import { DOCUMENT_STORAGE, DocumentStorage, sha256 } from '../storage/storage';
import { SIGNATURE_PROVIDER, SignatureProvider } from '../signatures/signature.provider';

const OUTGOING = ['ENTREGA_INICIAL', 'REPOSICION', 'PRESTAMO_TEMPORAL'];

type Tx = Prisma.TransactionClient;

@Injectable()
export class MovementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(DOCUMENT_STORAGE) private readonly storage: DocumentStorage,
    @Inject(SIGNATURE_PROVIDER) private readonly signer: SignatureProvider,
    private readonly notify: NotifyService,
  ) {}

  // ---------- consultas ----------

  async list(user: AuthUser, q: { status?: string; page?: number; pageSize?: number }) {
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 25));
    const where: Prisma.MovementWhereInput = {};
    if (q.status) where.status = q.status;
    if (!hasAny(user, READ_ALL)) where.recipientId = user.id;
    const [total, data] = await Promise.all([
      this.prisma.movement.count({ where }),
      this.prisma.movement.findMany({ where, skip: (page - 1) * pageSize, take: pageSize, orderBy: { createdAt: 'desc' }, include: { items: true } }),
    ]);
    return { total, page, pageSize, data };
  }

  async get(id: string, user: AuthUser) {
    const m = await this.prisma.movement.findUnique({
      where: { id },
      include: { items: { orderBy: { position: 'asc' } }, case: { include: { documents: { orderBy: { version: 'asc' }, select: { id: true, version: true, status: true, signatureStatus: true, originalSha256: true, signedSha256: true, createdAt: true, verificationCode: true, signatureRequests: { select: { provider: true, status: true, signers: { select: { id: true, role: true, signerName: true, userId: true, status: true, signedAt: true, authMethod: true } } } } } }, deadlines: true, tasks: true } } },
    });
    if (!m) throw new NotFoundException();
    this.assertCanRead(m.recipientId, user);
    return m;
  }

  private assertCanRead(recipientId: string, user: AuthUser) {
    if (!hasAny(user, READ_ALL) && recipientId !== user.id) throw new ForbiddenException();
  }

  // ---------- creación ----------

  async createDraft(input: CreateMovementInput, actor: AuthUser, idempotencyKey?: string) {
    if (idempotencyKey) {
      const existing = await this.prisma.movement.findUnique({ where: { idempotencyKey } });
      if (existing) return existing;
    }
    const recipient = await this.prisma.user.findUnique({
      where: { run: input.recipientRun.replace(/\./g, '').toUpperCase() },
      include: { memberships: { include: { orgUnit: true } } },
    });
    if (!recipient || !recipient.active) throw new BadRequestException('El funcionario no existe o está inactivo');

    return this.prisma.$transaction(async (tx) => {
      await this.validateItems(tx, input, recipient.id);
      const kase = await tx.case.create({
        data: { module: 'EQUIPAMIENTO', kind: 'MOVIMIENTO_EQUIPO', status: 'BORRADOR', title: `${input.type} - ${recipient.fullName}` },
      });
      const m = await tx.movement.create({
        data: {
          caseId: kase.id, type: input.type, recipientId: recipient.id, operatorId: actor.id,
          recipientName: recipient.fullName, recipientRun: recipient.run, recipientPosition: recipient.position,
          recipientUnit: recipient.memberships[0]?.orgUnit.name ?? null, recipientEmail: recipient.email,
          observations: input.observations, expectedReturnDate: input.expectedReturnDate, idempotencyKey,
          items: {
            create: input.items.map((i, idx) => ({
              position: idx + 1, assetId: i.assetId, description: i.description, brandModel: i.brandModel,
              serialOrInventory: i.serialOrInventory, condition: i.condition, conditionDetail: i.conditionDetail,
              missing: i.missing ?? false,
            })),
          },
        },
        include: { items: true },
      });
      await this.audit.record({ actorId: actor.id, action: 'movement.create', entity: 'Movement', entityId: m.id, diff: { type: m.type, items: m.items.length } }, tx);
      return m;
    });
  }

  private async validateItems(tx: Tx, input: CreateMovementInput, recipientId: string) {
    const ids = input.items.map((i) => i.assetId).filter((x): x is string => !!x);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Activo repetido en el movimiento');
    for (const i of input.items) {
      if (!i.assetId) continue;
      const asset = await tx.asset.findUnique({ where: { id: i.assetId }, include: { assignments: { where: { endedAt: null } } } });
      if (!asset) throw new BadRequestException(`Activo ${i.assetId} no existe`);
      if (OUTGOING.includes(input.type)) {
        if (asset.assignments.length) throw new ConflictException(`El activo ${asset.serial ?? asset.id} ya tiene custodia vigente`);
        if (asset.operationalStatus !== 'DISPONIBLE') throw new ConflictException(`El activo ${asset.serial ?? asset.id} no está disponible (${asset.operationalStatus})`);
      } else if (input.type === 'DEVOLUCION' && !i.missing) {
        if (!asset.assignments.some((a) => a.userId === recipientId)) throw new ConflictException(`El activo ${asset.serial ?? asset.id} no está asignado a este funcionario`);
      }
    }
  }

  // ---------- flujo ----------

  private async transition(id: string, from: string[], to: string, actor: AuthUser, action: string) {
    const m = await this.prisma.movement.findUnique({ where: { id } });
    if (!m) throw new NotFoundException();
    if (!from.includes(m.status)) throw new ConflictException(`Transición no permitida desde ${m.status}`);
    await this.prisma.$transaction(async (tx) => {
      await tx.movement.update({ where: { id }, data: { status: to } });
      await tx.case.update({ where: { id: m.caseId }, data: { status: to } });
      await this.audit.record({ actorId: actor.id, action, entity: 'Movement', entityId: id, diff: { from: m.status, to } }, tx);
    });
    return this.prisma.movement.findUnique({ where: { id } });
  }

  submit(id: string, actor: AuthUser) {
    return this.transition(id, ['BORRADOR', 'OBSERVADO'], 'EN_REVISION', actor, 'movement.submit');
  }
  approve(id: string, actor: AuthUser) {
    return this.transition(id, ['EN_REVISION'], 'LISTO_PARA_FIRMA', actor, 'movement.approve');
  }
  observe(id: string, actor: AuthUser) {
    return this.transition(id, ['EN_REVISION', 'LISTO_PARA_FIRMA'], 'OBSERVADO', actor, 'movement.observe');
  }
  async cancel(id: string, actor: AuthUser) {
    const m = await this.prisma.movement.findUnique({ where: { id } });
    if (m?.status === 'FIRMA_EN_PROCESO') {
      // Solo se puede anular si espera una firma manuscrita (no hay solicitud abierta con un proveedor de firma).
      const doc = await this.prisma.document.findFirst({ where: { caseId: m.caseId }, orderBy: { version: 'desc' } });
      if (!doc || !['PENDIENTE_FIRMA_MANUSCRITA', 'PENDIENTE_FES'].includes(doc.signatureStatus)) throw new ConflictException('Hay una firma electrónica avanzada en curso; no se puede anular');
      await this.prisma.document.update({ where: { id: doc.id }, data: { signatureStatus: 'ANULADO' } });
      await this.prisma.signatureRequest.updateMany({ where: { documentId: doc.id, status: 'PENDIENTE' }, data: { status: 'ANULADO' } });
      return this.transition(id, ['FIRMA_EN_PROCESO'], 'ANULADO', actor, 'movement.cancel');
    }
    return this.transition(id, ['BORRADOR', 'EN_REVISION', 'LISTO_PARA_FIRMA', 'OBSERVADO', 'INCIDENCIA_FIRMA'], 'ANULADO', actor, 'movement.cancel');
  }
  close(id: string, actor: AuthUser) {
    return this.transition(id, ['FIRMADO'], 'CERRADO', actor, 'movement.close');
  }

  // ---------- documentos ----------

  private async nextVersion(caseId: string) {
    const last = await this.prisma.document.findFirst({ where: { caseId }, orderBy: { version: 'desc' } });
    return (last?.version ?? 0) + 1;
  }

  private async buildPdf(id: string, watermark: string | null, version: number, verification?: { code: string; url: string; qrPng: Buffer }) {
    const m = await this.prisma.movement.findUniqueOrThrow({ where: { id }, include: { items: { orderBy: { position: 'asc' } }, operator: true } });
    return {
      m,
      pdf: await renderActa({
        actaId: m.id, version, createdAt: new Date(), type: m.type as never,
        recipient: { name: m.recipientName, run: m.recipientRun, position: m.recipientPosition, unit: m.recipientUnit, email: m.recipientEmail },
        operatorName: m.operator.fullName, items: m.items, observations: m.observations, expectedReturnDate: m.expectedReturnDate, watermark, verification,
      }),
    };
  }

  private keyFor(m: { id: string; createdAt: Date }, version: number, file: string) {
    const d = m.createdAt;
    return `documentos/actas/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${m.id}/v${version}/${file}`;
  }

  async preview(id: string, actor: AuthUser) {
    const m0 = await this.prisma.movement.findUnique({ where: { id } });
    if (!m0) throw new NotFoundException();
    if (['FIRMA_EN_PROCESO', 'FIRMADO', 'CERRADO', 'ANULADO'].includes(m0.status)) throw new ConflictException('El documento ya no admite nuevas versiones preliminares');
    const version = await this.nextVersion(m0.caseId);
    const { m, pdf } = await this.buildPdf(id, 'BORRADOR - SIN VALIDEZ DE FIRMA', version);
    const obj = await this.storage.put(this.keyFor(m, version, 'acta-original.pdf'), pdf, 'application/pdf');
    const doc = await this.prisma.document.create({
      data: {
        caseId: m.caseId, version, templateName: ACTA_TEMPLATE.name, templateVersion: ACTA_TEMPLATE.version,
        originalKey: obj.key, originalSha256: obj.sha256, createdById: actor.id,
      },
    });
    await this.audit.record({ actorId: actor.id, action: 'document.preview', entity: 'Document', entityId: doc.id, diff: { sha256: obj.sha256 } });
    return { id: doc.id, version, sha256: obj.sha256 };
  }

  async download(documentId: string, user: AuthUser, which: 'original' | 'signed' = 'original') {
    const doc = await this.prisma.document.findUnique({ where: { id: documentId }, include: { case: { include: { movement: true } } } });
    const mov = doc?.case.movement;
    if (!doc || !mov) throw new NotFoundException();
    this.assertCanRead(mov.recipientId, user);
    const key = which === 'signed' ? doc.signedKey : doc.originalKey;
    const expected = which === 'signed' ? doc.signedSha256 : doc.originalSha256;
    if (!key || !expected) throw new NotFoundException();
    const data = await this.storage.get(key);
    if (sha256(data) !== expected) throw new ConflictException('Integridad del documento no verificada');
    await this.audit.record({ actorId: user.id, action: 'document.download', entity: 'Document', entityId: doc.id, diff: { which } });
    return data;
  }

  // ---------- firma ----------

  /** Inicia la firma. Con el proveedor mock (solo dev/test) el resultado es una SIMULACIÓN sin validez. */
  async sign(id: string, actor: AuthUser, idempotencyKey: string) {
    const m0 = await this.prisma.movement.findUnique({ where: { id }, include: { operator: true } });
    if (!m0) throw new NotFoundException();
    if (!this.signer.enabled) {
      throw new ConflictException({ code: 'FIRMA_ELECTRONICA_NO_HABILITADA', message: 'La firma electrónica está pendiente de integración. Use el flujo de firma manuscrita.' });
    }
    const prior = await this.prisma.signatureRequest.findUnique({ where: { idempotencyKey } });
    if (prior) return prior;
    if (m0.status !== 'LISTO_PARA_FIRMA') throw new ConflictException(`El movimiento debe estar LISTO_PARA_FIRMA (actual: ${m0.status})`);

    const version = await this.nextVersion(m0.caseId);
    const watermark = this.signer.legallyValid ? null : 'SIMULACIÓN - SIN VALIDEZ DE FIRMA';
    const { m, pdf } = await this.buildPdf(id, watermark, version);
    const obj = await this.storage.put(this.keyFor(m, version, 'acta-original.pdf'), pdf, 'application/pdf');
    const doc = await this.prisma.document.create({
      data: { caseId: m.caseId, version, templateName: ACTA_TEMPLATE.name, templateVersion: ACTA_TEMPLATE.version, status: 'FINAL', originalKey: obj.key, originalSha256: obj.sha256, signatureStatus: 'EN_PROCESO', createdById: actor.id },
    });
    const request = await this.prisma.signatureRequest.create({
      data: {
        documentId: doc.id, provider: this.signer.name, environment: process.env.NODE_ENV ?? 'development', idempotencyKey,
        signers: { create: [
          { role: 'FUNCIONARIO', signerRun: m.recipientRun, signerName: m.recipientName },
          { role: 'TI', signerRun: m0.operator.run, signerName: m0.operator.fullName },
        ] },
      },
    });
    await this.prisma.movement.update({ where: { id }, data: { status: 'FIRMA_EN_PROCESO' } });
    await this.prisma.case.update({ where: { id: m.caseId }, data: { status: 'FIRMA_EN_PROCESO' } });

    let outcome;
    try {
      outcome = await this.signer.requestSignature({
        documentId: doc.id, pdf, idempotencyKey,
        signers: [{ role: 'FUNCIONARIO', run: m.recipientRun, name: m.recipientName }, { role: 'TI', run: m0.operator.run, name: m0.operator.fullName }],
      });
    } catch (e) {
      await this.prisma.signatureRequest.update({ where: { id: request.id }, data: { status: 'ERROR', errorCode: 'PROVIDER_ERROR' } });
      await this.prisma.document.update({ where: { id: doc.id }, data: { signatureStatus: 'ERROR' } });
      await this.prisma.movement.update({ where: { id }, data: { status: 'INCIDENCIA_FIRMA' } });
      await this.prisma.case.update({ where: { id: m.caseId }, data: { status: 'INCIDENCIA_FIRMA' } });
      await this.audit.record({ actorId: actor.id, action: 'signature.error', entity: 'Document', entityId: doc.id });
      throw new ConflictException('El proveedor de firma no confirmó la firma');
    }

    if (outcome.status !== 'FIRMADO' || !outcome.signedPdf) return this.prisma.signatureRequest.update({ where: { id: request.id }, data: { status: outcome.status, externalId: outcome.externalId } });

    // Estado de firma: solo FIRMADO si el proveedor tiene validez; en simulación queda SIMULADO.
    const sigStatus = this.signer.legallyValid ? 'FIRMADO' : 'SIMULADO';
    const signed = await this.storage.put(this.keyFor(m, version, 'acta-firmada.pdf'), outcome.signedPdf, 'application/pdf');
    await this.prisma.$transaction(async (tx) => {
      await tx.document.update({ where: { id: doc.id }, data: { signatureStatus: sigStatus, status: 'FIRMADO', signedKey: signed.key, signedSha256: signed.sha256 } });
      await tx.signatureRequest.update({ where: { id: request.id }, data: { status: sigStatus, externalId: outcome.externalId } });
      await tx.signatureSigner.updateMany({ where: { requestId: request.id }, data: { status: sigStatus, signedAt: new Date() } });
      await this.applySignedMovement(tx, id);
      await this.audit.record({ actorId: actor.id, action: 'signature.complete', entity: 'Document', entityId: doc.id, diff: { provider: this.signer.name, status: sigStatus } }, tx);
    });
    return this.prisma.signatureRequest.findUnique({ where: { id: request.id } });
  }

  // ---------- firma manuscrita digitalizada ----------

  /**
   * Paso 1: genera el acta FINAL (sin marca de agua) para imprimir y firmar a mano.
   * El documento queda congelado: cambios posteriores exigen anular y crear un nuevo movimiento.
   */
  async finalizeForManualSignature(id: string, actor: AuthUser) {
    const m0 = await this.prisma.movement.findUnique({ where: { id } });
    if (!m0) throw new NotFoundException();
    if (m0.status !== 'LISTO_PARA_FIRMA') throw new ConflictException(`El movimiento debe estar LISTO_PARA_FIRMA (actual: ${m0.status})`);
    const version = await this.nextVersion(m0.caseId);
    const code = generateVerificationCode();
    const { m, pdf } = await this.buildPdf(id, null, version, await buildVerification(loadEnv().APP_BASE_URL, code));
    const obj = await this.storage.put(this.keyFor(m, version, 'acta-original.pdf'), pdf, 'application/pdf');
    const doc = await this.prisma.$transaction(async (tx) => {
      const d = await tx.document.create({
        data: {
          caseId: m.caseId, version, templateName: ACTA_TEMPLATE.name, templateVersion: ACTA_TEMPLATE.version, status: 'FINAL',
          originalKey: obj.key, originalSha256: obj.sha256, signatureStatus: 'PENDIENTE_FIRMA_MANUSCRITA', createdById: actor.id, verificationCode: code,
        },
      });
      await tx.movement.update({ where: { id }, data: { status: 'FIRMA_EN_PROCESO' } });
      await tx.case.update({ where: { id: m.caseId }, data: { status: 'FIRMA_EN_PROCESO' } });
      await this.audit.record({ actorId: actor.id, action: 'document.finalize_manual', entity: 'Document', entityId: d.id, diff: { sha256: obj.sha256 } }, tx);
      return d;
    });
    return { id: doc.id, version, sha256: obj.sha256, verificationCode: formatVerificationCode(code) };
  }

  /** Paso 2: recibe el PDF escaneado con las firmas manuscritas y aplica los efectos de custodia. */
  async uploadManualSignature(id: string, actor: AuthUser, file: Buffer | undefined) {
    if (!file?.length) throw new BadRequestException('Adjunte el PDF escaneado del acta firmada');
    if (file.subarray(0, 5).toString('latin1') !== '%PDF-') throw new BadRequestException('El archivo debe ser un PDF');
    const m = await this.prisma.movement.findUnique({ where: { id } });
    if (!m) throw new NotFoundException();
    if (m.status !== 'FIRMA_EN_PROCESO') throw new ConflictException(`El movimiento debe estar FIRMA_EN_PROCESO (actual: ${m.status})`);
    const doc = await this.prisma.document.findFirst({ where: { caseId: m.caseId }, orderBy: { version: 'desc' } });
    if (!doc || doc.signatureStatus !== 'PENDIENTE_FIRMA_MANUSCRITA') throw new ConflictException('No hay un acta final pendiente de firma manuscrita');

    const signed = await this.storage.put(this.keyFor(m, doc.version, 'acta-firmada-manuscrita.pdf'), file, 'application/pdf');
    await this.prisma.$transaction(async (tx) => {
      await tx.document.update({ where: { id: doc.id }, data: { status: 'FIRMADO', signatureStatus: 'FIRMA_MANUSCRITA', signedKey: signed.key, signedSha256: signed.sha256 } });
      await this.applySignedMovement(tx, id);
      await this.audit.record({ actorId: actor.id, action: 'signature.manual_upload', entity: 'Document', entityId: doc.id, diff: { sha256: signed.sha256, bytes: file.length } }, tx);
    });
    return this.prisma.document.findUnique({ where: { id: doc.id }, select: { id: true, version: true, status: true, signatureStatus: true, signedSha256: true } });
  }

  // ---------- firma electrónica simple (Ley 19.799 art. 2 f) ----------

  /**
   * Inicia la firma electrónica simple: genera el acta FINAL (con QR de verificación) y designa a los firmantes:
   * el funcionario que recibe/devuelve y el integrante de TI que inicia. Cada uno firma con su propia sesión ClaveÚnica.
   */
  async initiateSimpleSignature(id: string, actor: AuthUser) {
    const m0 = await this.prisma.movement.findUnique({ where: { id }, include: { recipient: true } });
    if (!m0) throw new NotFoundException();
    if (m0.status !== 'LISTO_PARA_FIRMA') throw new ConflictException(`El movimiento debe estar LISTO_PARA_FIRMA (actual: ${m0.status})`);
    if (m0.recipientId === actor.id) throw new ConflictException('Otro integrante de TI debe iniciar la firma: usted es el funcionario del acta');
    if (!m0.recipient.active) {
      throw new ConflictException({ code: 'FIRMANTE_INACTIVO', message: 'El funcionario no está habilitado para ingresar a SLEP Digital. Use la firma manuscrita.' });
    }

    const version = await this.nextVersion(m0.caseId);
    const code = generateVerificationCode();
    const { m, pdf } = await this.buildPdf(id, null, version, await buildVerification(loadEnv().APP_BASE_URL, code));
    const obj = await this.storage.put(this.keyFor(m, version, 'acta-original.pdf'), pdf, 'application/pdf');
    const doc = await this.prisma.$transaction(async (tx) => {
      const d = await tx.document.create({
        data: {
          caseId: m.caseId, version, templateName: ACTA_TEMPLATE.name, templateVersion: ACTA_TEMPLATE.version, status: 'FINAL',
          originalKey: obj.key, originalSha256: obj.sha256, signatureStatus: 'PENDIENTE_FES', createdById: actor.id, verificationCode: code,
        },
      });
      await tx.signatureRequest.create({
        data: {
          documentId: d.id, provider: 'FES', environment: loadEnv().NODE_ENV, idempotencyKey: `fes-${d.id}`,
          signers: {
            create: [
              { role: 'FUNCIONARIO', userId: m0.recipientId, signerRun: m0.recipientRun, signerName: m0.recipientName },
              { role: 'TI', userId: actor.id, signerRun: actor.run, signerName: actor.fullName },
            ],
          },
        },
      });
      await tx.movement.update({ where: { id }, data: { status: 'FIRMA_EN_PROCESO' } });
      await tx.case.update({ where: { id: m.caseId }, data: { status: 'FIRMA_EN_PROCESO' } });
      await this.audit.record({ actorId: actor.id, action: 'document.finalize_fes', entity: 'Document', entityId: d.id, diff: { sha256: obj.sha256 } }, tx);
      return d;
    });
    // Aviso a quienes deben firmar el acta (excepto quien inició la firma).
    const pending = await this.prisma.signatureSigner.findMany({ where: { status: 'PENDIENTE', request: { documentId: doc.id } }, select: { userId: true } });
    const TYPE: Record<string, string> = { ENTREGA_INICIAL: 'entrega', REPOSICION: 'reposición', PRESTAMO_TEMPORAL: 'préstamo temporal', DEVOLUCION: 'devolución', OTRO: 'movimiento' };
    this.notify.toUsers(pending.map((s) => s.userId).filter((x): x is string => !!x && x !== actor.id), 'acta_por_firmar', () => ({
      subject: `Acta de ${TYPE[m0.type] ?? 'movimiento'} de equipos por firmar`,
      title: 'Acta de equipos por firmar',
      intro: [`El Área de Tecnología e Informática preparó un acta de ${TYPE[m0.type] ?? 'movimiento'} de equipos a nombre de ${m0.recipientName} y espera tu firma electrónica simple.`],
      steps: [
        'Ingresa a SLEP Digital con tu cuenta institucional @slepvalparaiso.cl o con tu ClaveÚnica.',
        'Presiona el botón de este correo, o la campana arriba a la derecha, y abre el acta.',
        'Revisa los equipos y el documento. Si está correcto, marca que aceptas su contenido y presiona «Firmar con firma electrónica simple».',
        'Si algo no coincide (equipo, serie o accesorios), no firmes: avisa al Área de Tecnología e Informática por la Mesa de ayuda.',
      ],
      button: { label: 'Revisar y firmar el acta', to: `/equipamiento/movimientos/${id}` },
    }));
    return { id: doc.id, version, sha256: obj.sha256, verificationCode: formatVerificationCode(code) };
  }

  /** Un firmante acepta el documento. Solo puede firmar su propio espacio, sobre el hash exacto que revisó. */
  async signSimple(id: string, user: AuthUser, ctx: SigningContext, input: { accept: boolean; documentSha256: string }) {
    if (!input.accept) throw new BadRequestException('Debe aceptar expresamente el contenido del documento para firmar');
    const m = await this.prisma.movement.findUnique({ where: { id } });
    if (!m) throw new NotFoundException();
    const doc = await this.prisma.document.findFirst({ where: { caseId: m.caseId }, orderBy: { version: 'desc' } });
    if (m.status !== 'FIRMA_EN_PROCESO' || doc?.signatureStatus !== 'PENDIENTE_FES') throw new ConflictException('No hay una firma electrónica simple en curso para este movimiento');
    const request = await this.prisma.signatureRequest.findFirst({ where: { documentId: doc.id, provider: 'FES' }, include: { signers: true } });
    if (!request) throw new ConflictException('Solicitud de firma no encontrada');

    const mine = request.signers.filter((s) => s.userId === user.id);
    if (!mine.length) throw new ForbiddenException('Usted no es firmante de este documento');
    const slot = mine.find((s) => s.status === 'PENDIENTE');
    if (!slot) throw new ConflictException('Usted ya firmó este documento');
    if (input.documentSha256 !== doc.originalSha256) {
      throw new ConflictException({ code: 'DOCUMENTO_DISTINTO', message: 'El documento cambió desde que lo revisó. Vuelva a abrirlo antes de firmar.' });
    }
    if (!ctx.simulated && !loadEnv().FES_ALLOWED_METHODS.includes(ctx.provider)) {
      throw new ForbiddenException({ code: 'METODO_NO_PERMITIDO_PARA_FIRMA', message: 'Su método de ingreso no está habilitado para firmar. Ingrese con ClaveÚnica.' });
    }
    if (!ctx.simulated) {
      const maxAge = loadEnv().FES_MAX_AUTH_AGE_MINUTES * 60_000;
      if (!ctx.authAt || Date.now() - ctx.authAt.getTime() > maxAge) {
        throw new UnauthorizedException({ code: 'REAUTH_REQUIRED', message: 'Para firmar debe volver a ingresar.' });
      }
    }

    const now = new Date();
    const updated = await this.prisma.signatureSigner.updateMany({
      where: { id: slot.id, status: 'PENDIENTE' },
      data: {
        status: 'FIRMADO', signedAt: now, documentSha256: doc.originalSha256, authMethod: ctx.authMethod, authAt: ctx.authAt,
        ip: ctx.ip, userAgent: ctx.userAgent?.slice(0, 300), declaration: declarationFor(ctx.provider),
      },
    });
    if (updated.count !== 1) throw new ConflictException('Usted ya firmó este documento');
    await this.audit.record({ actorId: user.id, action: 'signature.fes.sign', entity: 'Document', entityId: doc.id, diff: { role: slot.role, authMethod: ctx.authMethod }, ip: ctx.ip });

    const pending = await this.prisma.signatureSigner.count({ where: { requestId: request.id, status: 'PENDIENTE' } });
    if (pending === 0) await this.completeSimpleSignature(request.id, doc.id, id);
    return this.prisma.document.findUnique({ where: { id: doc.id }, select: { id: true, version: true, status: true, signatureStatus: true, signedSha256: true } });
  }

  /** Con todas las firmas: agrega la constancia al PDF, lo guarda aparte del original y aplica la custodia. */
  private async completeSimpleSignature(requestId: string, documentId: string, movementId: string) {
    // Reclamo atómico: solo una ejecución completa la firma aunque dos firmantes terminen al mismo tiempo.
    const claimed = await this.prisma.signatureRequest.updateMany({ where: { id: requestId, status: 'PENDIENTE' }, data: { status: 'COMPLETANDO' } });
    if (claimed.count !== 1) return;
    try {
      const doc = await this.prisma.document.findUniqueOrThrow({ where: { id: documentId } });
      const m = await this.prisma.movement.findUniqueOrThrow({ where: { id: movementId } });
      const signers = await this.prisma.signatureSigner.findMany({ where: { requestId }, orderBy: { signedAt: 'asc' } });
      const original = await this.storage.get(doc.originalKey);
      if (sha256(original) !== doc.originalSha256) throw new ConflictException('Integridad del documento original no verificada');

      const env = loadEnv();
      const completedAt = new Date();
      const signedPdf = await appendSignatureRecord(original, {
        documentTitle: 'Formulario Único Entrega - Recepción Equipamiento Tecnológico',
        actaId: m.id, version: doc.version, generatedAt: doc.createdAt, originalSha256: doc.originalSha256, completedAt,
        signers: signers.map((s) => ({ role: SIGNER_ROLE_LABEL[s.role] ?? s.role, name: s.signerName, runMasked: maskRun(s.signerRun), signedAt: s.signedAt!, authMethod: authMethodLabel(s.authMethod) })),
        verification: await buildVerification(env.APP_BASE_URL, doc.verificationCode!),
        simulatedIdentity: signers.some((s) => s.authMethod?.startsWith('dev')),
        testEnvironmentNote: signers.some((s) => s.authMethod?.startsWith('dev'))
          ? 'AMBIENTE DE PRUEBAS: identidad simulada, sin validez de firma.'
          : signers.some((s) => isTestAuth(s.authMethod))
            ? 'AMBIENTE DE PRUEBAS: ClaveÚnica de pruebas, sin validez de firma.'
            : env.DEPLOYMENT_ENV !== 'production' ? `AMBIENTE DE PRUEBAS (${env.DEPLOYMENT_ENV.toUpperCase()}): sin validez de firma.` : null,
      });
      const signed = await this.storage.put(this.keyFor(m, doc.version, 'acta-firmada-fes.pdf'), signedPdf, 'application/pdf');
      await this.prisma.$transaction(async (tx) => {
        await tx.document.update({ where: { id: doc.id }, data: { status: 'FIRMADO', signatureStatus: 'FIRMA_ELECTRONICA_SIMPLE', signedKey: signed.key, signedSha256: signed.sha256 } });
        await tx.signatureRequest.update({ where: { id: requestId }, data: { status: 'FIRMADO' } });
        await this.applySignedMovement(tx, movementId);
        await this.audit.record({ action: 'signature.fes.complete', entity: 'Document', entityId: doc.id, diff: { signedSha256: signed.sha256, signers: signers.length } }, tx);
      });
    } catch (e) {
      await this.prisma.signatureRequest.update({ where: { id: requestId }, data: { status: 'PENDIENTE' } });
      throw e;
    }
  }

  /** Efectos de custodia tras la firma. Reutiliza el índice único parcial como defensa ante concurrencia. */
  private async applySignedMovement(tx: Tx, id: string) {
    const m = await tx.movement.findUniqueOrThrow({ where: { id }, include: { items: true } });
    const now = new Date();
    for (const item of m.items) {
      if (!item.assetId) continue;
      if (OUTGOING.includes(m.type)) {
        try {
          await tx.assetAssignment.create({ data: { assetId: item.assetId, userId: m.recipientId, movementId: m.id } });
        } catch (e) {
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('El activo ya tiene una custodia vigente');
          throw e;
        }
        await tx.asset.update({ where: { id: item.assetId }, data: { operationalStatus: 'ASIGNADO', reconciliation: 'PENDIENTE_CONCILIACION' } });
      } else if (m.type === 'DEVOLUCION' && !item.missing) {
        await tx.assetAssignment.updateMany({ where: { assetId: item.assetId, userId: m.recipientId, endedAt: null }, data: { endedAt: now } });
        // Queda en revisión técnica: no se puede reasignar hasta clasificarlo.
        await tx.asset.update({ where: { id: item.assetId }, data: { operationalStatus: 'EN_REVISION', reconciliation: 'PENDIENTE_CONCILIACION' } });
      }
    }
    if (m.type === 'DEVOLUCION') {
      for (const item of m.items.filter((i) => i.missing)) {
        await tx.caseTask.create({
          data: { caseId: m.caseId, title: `Gestionar bien pendiente de devolución: ${item.description} ${item.serialOrInventory}`.trim(), description: 'REX 5339/2026 punto 6: registrar, informar a jefatura y Personas, gestionar fecha y mecanismo de devolución.' },
        });
      }
    }
    if (m.type === 'PRESTAMO_TEMPORAL' && m.expectedReturnDate) {
      await tx.deadline.create({ data: { caseId: m.caseId, label: 'Devolución de préstamo temporal', dueAt: m.expectedReturnDate, alertDaysBefore: [3, 1, 0] } });
    }
    await tx.movement.update({ where: { id }, data: { status: 'FIRMADO', effectiveAt: now } });
    await tx.case.update({ where: { id: m.caseId }, data: { status: 'FIRMADO' } });
  }
}

