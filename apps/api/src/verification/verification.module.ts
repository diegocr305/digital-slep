import { Controller, Get, Injectable, Module, NotFoundException, Param } from '@nestjs/common';
import { CDP_CERT_STATUS_LABEL, MOVEMENT_TYPE_LABEL, MovementType, PERMIT_KIND_LABEL, PERMIT_STATUS_LABEL, PERMIT_UNIT, PermitKind, PermitStatus, fmtAmount } from '@slep/shared';
import { Public } from '../auth/auth';
import { loadEnv } from '../config/env';
import { SIGNER_ROLE_LABEL, authMethodLabel, isTestAuth, maskRun } from '../documents/signature-common';
import { formatVerificationCode, normalizeVerificationCode } from '../documents/verification';
import { SubrogationLookup } from '../org/subrogation';
import { PrismaService } from '../prisma/prisma.service';

/** Eventos del documento que se muestran públicamente (sin IP, sin descargas, sin datos internos). */
const EVENT_LABEL: Record<string, string> = {
  'document.finalize_fes': 'Acta final generada para firma electrónica simple',
  'document.cdp_void': 'Certificado anulado por Presupuesto: sin efecto',
  'document.cdp_replaced': 'Certificado reemplazado por otro posterior: sin efecto',
  'document.finalize_manual': 'Acta final generada para firma manuscrita',
  'signature.fes.sign': 'Firma electrónica simple registrada',
  'signature.fes.complete': 'Firmas completas: documento firmado',
  'signature.manual_upload': 'Acta firmada en papel digitalizada y registrada',
  'document.rejected': 'Solicitud rechazada: documento sin efecto',
  'document.cancelled': 'Solicitud anulada por el solicitante: documento sin efecto',
};

const SIGNATURE_TYPE: Record<string, { label: string; state: 'firmado' | 'pendiente' | 'anulado' | 'otro' }> = {
  FIRMA_ELECTRONICA_SIMPLE: { label: 'Firma electrónica simple', state: 'firmado' },
  FIRMA_MANUSCRITA: { label: 'Firma manuscrita digitalizada', state: 'firmado' },
  FIRMADO: { label: 'Firma electrónica avanzada', state: 'firmado' },
  PENDIENTE_FES: { label: 'Firma electrónica simple en curso', state: 'pendiente' },
  PENDIENTE_FIRMA_MANUSCRITA: { label: 'Pendiente de firma manuscrita', state: 'pendiente' },
  ANULADO: { label: 'Documento anulado', state: 'anulado' },
  SIMULADO: { label: 'Simulación sin validez', state: 'otro' },
};

@Injectable()
export class VerificationService {
  constructor(private readonly prisma: PrismaService, private readonly subs: SubrogationLookup) {}

  /**
   * Datos verificables de un documento a partir de su código público.
   * Minimización: nombres de firmantes, RUN enmascarado, sin series ni datos de contacto, sin IP.
   */
  async verify(raw: string) {
    const code = normalizeVerificationCode(raw);
    if (!code) throw new NotFoundException({ valid: false, message: 'Código de verificación inválido' });
    const doc = await this.prisma.document.findUnique({
      where: { verificationCode: code },
      include: {
        case: { include: { movement: { include: { items: { select: { description: true, missing: true } } } }, leave: true, cdp: true } },
        signatureRequests: { include: { signers: { orderBy: { role: 'asc' } } } },
      },
    });
    const m = doc?.case.movement;
    const leave = doc?.case.leave;
    const cdp = doc?.case.cdp;
    if (!doc || (!m && !leave && !cdp)) throw new NotFoundException({ valid: false, message: 'No existe un documento con ese código' });

    const events = await this.prisma.auditEvent.findMany({
      where: { entity: 'Document', entityId: doc.id, action: { in: Object.keys(EVENT_LABEL) } },
      orderBy: { at: 'asc' }, select: { at: true, action: true, diff: true },
    });
    const env = loadEnv();
    const type = SIGNATURE_TYPE[doc.signatureStatus] ?? { label: doc.signatureStatus, state: 'otro' as const };
    const signers = doc.signatureRequests.flatMap((r) => r.signers);
    const held = await this.subs.holders(signers.filter((s) => s.status === 'PENDIENTE' && s.userId).map((s) => s.userId!));
    const simulated = signers.some((s) => s.authMethod?.startsWith('dev')) || doc.signatureStatus === 'SIMULADO';

    return {
      valid: true,
      code: formatVerificationCode(code),
      environment: {
        production: env.DEPLOYMENT_ENV === 'production' && !simulated && !signers.some((s) => isTestAuth(s.authMethod)),
        note: simulated
          ? 'Documento de ambiente de pruebas con identidad simulada: sin validez de firma.'
          : env.DEPLOYMENT_ENV !== 'production' || signers.some((s) => isTestAuth(s.authMethod))
            ? `Documento de ambiente de pruebas (${env.DEPLOYMENT_ENV === 'production' ? 'ClaveÚnica de pruebas' : env.DEPLOYMENT_ENV.toUpperCase()}): sin validez de firma.`
            : null,
      },
      institution: 'Servicio Local de Educación Pública de Valparaíso',
      document: cdp ? {
        kind: 'CDP',
        title: `Certificado de Disponibilidad Presupuestaria N° ${cdp.number}`,
        version: doc.version,
        template: `${doc.templateName} v${doc.templateVersion}`,
        generatedAt: doc.createdAt,
        cdpStatus: CDP_CERT_STATUS_LABEL[cdp.status] ?? cdp.status,
        cdp: { number: cdp.number, year: cdp.year, program: cdp.program, issuedOn: cdp.issuedAt ? cdp.issuedAt.toISOString().slice(0, 10) : null, amount: Number(cdp.actAmount) },
      } : leave ? {
        kind: 'PERMISO',
        title: `Solicitud de ${PERMIT_KIND_LABEL[leave.kind as PermitKind]}`,
        requestId: leave.id,
        version: doc.version,
        template: `${doc.templateName} v${doc.templateVersion}`,
        generatedAt: doc.createdAt,
        permitStatus: PERMIT_STATUS_LABEL[leave.status as PermitStatus] ?? leave.status,
        permit: {
          kind: PERMIT_KIND_LABEL[leave.kind as PermitKind],
          amount: `${fmtAmount(Number(leave.amount))} ${PERMIT_UNIT[leave.kind as PermitKind]}`,
          startDate: leave.startDate.toISOString().slice(0, 10),
          endDate: leave.endDate.toISOString().slice(0, 10),
        },
        requester: { name: leave.requesterName, runMasked: maskRun(leave.requesterRun), unit: leave.requesterUnit },
      } : {
        kind: 'MOVIMIENTO',
        title: 'Formulario Único Entrega - Recepción Equipamiento Tecnológico',
        movementType: MOVEMENT_TYPE_LABEL[m!.type as MovementType] ?? m!.type,
        actaId: m!.id,
        version: doc.version,
        template: `${doc.templateName} v${doc.templateVersion}`,
        generatedAt: doc.createdAt,
        movementStatus: m!.status,
        items: { total: m!.items.length, descriptions: m!.items.map((i) => i.description), pendingReturn: m!.items.filter((i) => i.missing).length },
        recipient: { name: m!.recipientName, runMasked: maskRun(m!.recipientRun), unit: m!.recipientUnit },
      },
      signature: {
        type: type.label,
        state: type.state,
        status: doc.signatureStatus,
        originalSha256: doc.originalSha256,
        signedSha256: doc.signedSha256,
        signers: signers.map((s) => ({
          role: s.capacity ?? SIGNER_ROLE_LABEL[s.role] ?? s.role,
          // Si quien debe firmar está ausente con subrogante, se muestra quien resuelve en su lugar.
          name: s.status === 'PENDIENTE' && s.userId && held.get(s.userId) ? `${held.get(s.userId)!.fullName} (S)` : s.signerName,
          runMasked: maskRun(s.status === 'PENDIENTE' && s.userId && held.get(s.userId) ? held.get(s.userId)!.run : s.signerRun),
          status: s.status,
          signedAt: s.signedAt,
          authMethod: s.signedAt ? authMethodLabel(s.authMethod) : null,
        })),
      },
      events: events.map((e) => ({
        at: e.at,
        label: (cdp && e.action === 'document.finalize_fes' ? 'Certificado final generado para firma electrónica simple' : EVENT_LABEL[e.action]) + (e.action === 'signature.fes.sign' && (e.diff as { role?: string })?.role ? `: ${SIGNER_ROLE_LABEL[(e.diff as { role: string }).role] ?? ''}` : ''),
      })),
    };
  }
}

@Controller('api/v1/public/verify')
export class VerificationController {
  constructor(private readonly svc: VerificationService) {}

  /** Público (sin sesión): lo abre el QR del acta. Limitado por IP en Nginx. */
  @Public() @Get(':code')
  verify(@Param('code') code: string) {
    return this.svc.verify(code);
  }
}

@Module({ controllers: [VerificationController], providers: [VerificationService] })
export class VerificationModule {}
