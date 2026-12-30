import { Controller, Get, Injectable, Logger, Module, NotFoundException, Param, Res } from '@nestjs/common';
import { RoleName } from '@slep/shared';
import type { Response } from 'express';
import { AttendanceModule, AttendanceService } from '../attendance/attendance.module';
import { RecoveryService } from '../assets/recovery.service';
import { AuthUser, CurrentUser } from '../auth/auth';
import { ModuleAccessService, RequireModule } from '../catalog/modules.module';
import { CdcModule, CdcService } from '../planning/cdc.module';
import { subrogationState } from '../org/subrogation';
import { LegalModule } from '../legal/legal.module';
import { LegalService } from '../legal/legal.service';
import { PermitsModule } from '../permits/permits.module';
import { PermitsService } from '../permits/permits.service';
import { PrismaService } from '../prisma/prisma.service';
import { TicketsModule } from '../tickets/tickets.module';
import { TicketsService } from '../tickets/tickets.service';
import { MonitoringModule, MonitoringService } from '../planning/monitoring.module';
import { CdpModule } from '../presupuesto/cdp.module';
import { CdpService } from '../presupuesto/cdp.service';
import { sendMailSpaced } from './mailer';
import { Notice, NotifyService } from './notify.service';

export interface PendingItem { code: string; label: string; count: number; to: string; entries?: { label: string; to: string }[] }

/**
 * Lo que una persona tiene pendiente en toda la plataforma: la campana del encabezado, la página «Pendientes» y el correo diario
 * usan este mismo cálculo. Respeta los módulos apagados y los perfiles de cada persona.
 */
@Injectable()
export class PendingService {
  private readonly log = new Logger('Pendientes');
  constructor(
    private readonly prisma: PrismaService, private readonly modules: ModuleAccessService, private readonly permits: PermitsService,
    private readonly attendance: AttendanceService, private readonly tickets: TicketsService, private readonly recovery: RecoveryService,
    private readonly notify: NotifyService, private readonly monitoring: MonitoringService, private readonly cdp: CdpService, private readonly legal: LegalService,
    private readonly cdc: CdcService,
  ) {}

  /** Cada fuente se calcula por separado: si una falla, las demás se informan igual. */
  private async safe<T>(name: string, f: () => Promise<T>, fallback: T): Promise<T> {
    try { return await f(); } catch (e) { this.log.warn(`${name}: ${(e as Error).message}`); return fallback; }
  }

  async forUser(u: AuthUser): Promise<{ total: number; items: PendingItem[] }> {
    const can = (code: string) => this.modules.canUse(u, code);
    const items: PendingItem[] = [];
    if (await can('permisos')) {
      const inbox = await this.safe('permisos', () => this.permits.inbox(u), [] as Awaited<ReturnType<PermitsService['inbox']>>);
      if (inbox.length) items.push({
        code: 'permisos_firma', label: 'Solicitudes de permisos esperan tu firma', count: inbox.length, to: '/inicio',
        entries: inbox.slice(0, 10).map((p) => ({ label: `${p.kindLabel} · ${p.requester.name}`, to: `/permisos/${p.id}` })),
      });
    }
    // Actas de equipos: la persona solo las ve cuando debe firmarlas, aunque no tenga el módulo de movimientos.
    const actas = await this.safe('actas', () => this.prisma.signatureSigner.findMany({
      where: { userId: u.id, status: 'PENDIENTE', request: { provider: 'FES', status: 'PENDIENTE', document: { case: { movement: { isNot: null } } } } },
      select: { request: { select: { document: { select: { case: { select: { movement: { select: { id: true, recipientName: true } } } } } } } } },
    }), []);
    if (actas.length) items.push({
      code: 'actas_firma', label: 'Actas de equipos esperan tu firma', count: actas.length, to: '/inicio',
      entries: actas.map((a) => a.request.document.case.movement).filter((m): m is { id: string; recipientName: string } => !!m)
        .map((m) => ({ label: `Acta de ${m.recipientName}`, to: `/equipamiento/movimientos/${m.id}` })),
    });
    if (await can('asistencia')) {
      const s = await this.safe('asistencia', () => this.attendance.summary(u), { mine: 0, toReview: 0 });
      if (s.mine) items.push({ code: 'asistencia_justificar', label: 'Días de asistencia por justificar', count: s.mine, to: '/asistencia' });
      if (s.toReview) items.push({ code: 'asistencia_autorizar', label: 'Justificaciones de tu equipo por autorizar', count: s.toReview, to: '/asistencia' });
    }
    if (await can('mesa_ayuda')) {
      const t = await this.safe('mesa_ayuda', () => this.tickets.summary(u), {} as Record<string, number | boolean>);
      if (Number(t.waitingOnMe)) items.push({ code: 'tickets_respuesta', label: 'Solicitudes de mesa de ayuda esperan tu respuesta o confirmación', count: Number(t.waitingOnMe), to: '/mesa-ayuda' });
      if (t.agent && Number(t.queueNew)) items.push({ code: 'tickets_nuevos', label: 'Solicitudes nuevas en tu cola de atención', count: Number(t.queueNew), to: '/mesa-ayuda' });
      if (t.agent && Number(t.overdue)) items.push({ code: 'tickets_vencidos', label: 'Solicitudes de tu cola con plazo vencido', count: Number(t.overdue), to: '/mesa-ayuda' });
    }
    if (await can('recuperacion')) {
      const r = await this.safe('recuperacion', () => this.recovery.summary(), { open: 0, overdue: 0 });
      if (r.open) items.push({ code: 'recuperacion', label: `Equipos por recuperar de personas desvinculadas${r.overdue ? ` (${r.overdue} vencidos)` : ''}`, count: r.open, to: '/equipamiento/recuperacion' });
    }
    // Planificación: indicadores por reportar, observados por corregir y reportes por revisar.
    const m = !(await can('planificacion')) ? { toReport: [], observed: [], toReview: [] } as Awaited<ReturnType<MonitoringService['pendingFor']>> : await this.safe('monitoreo', () => this.monitoring.pendingFor(u), { toReport: [], observed: [], toReview: [] } as Awaited<ReturnType<MonitoringService['pendingFor']>>);
    // CDC: reportes mensuales y medios por cargar, devueltos por corregir y entregas por revisar (con su propio flujo).
    const cd = !(await can('planificacion')) ? m : await this.safe('cdc', () => this.cdc.pendingFor(u), m);
    if (cd !== m) { m.toReport.push(...cd.toReport); m.observed.push(...cd.observed); m.toReview.push(...cd.toReview); }
    if (m.toReport.length) items.push({ code: 'monitoreo_reportar', label: 'Indicadores de planificación por reportar', count: m.toReport.length, to: m.toReport[0].to, entries: m.toReport.slice(0, 10) });
    if (m.observed.length) items.push({ code: 'monitoreo_observado', label: 'Reportes de indicadores observados por corregir', count: m.observed.length, to: m.observed[0].to, entries: m.observed.slice(0, 10) });
    if (m.toReview.length) items.push({ code: 'monitoreo_revisar', label: 'Reportes de indicadores por revisar', count: m.toReview.length, to: m.toReview[0].to, entries: m.toReview.slice(0, 10) });
    // Presupuesto: solicitudes de CDP por visar, devueltas, por firmar y (en el área) por revisar.
    if (await can('cdp')) {
      const c = await this.safe('cdp', () => this.cdp.pendingFor(u), { toApprove: [], toSign: [], returned: [], tray: [] } as Awaited<ReturnType<CdpService['pendingFor']>>);
      if (c.toApprove.length) items.push({ code: 'cdp_visar', label: 'Solicitudes de CDP esperan tu visación', count: c.toApprove.length, to: c.toApprove[0].to, entries: c.toApprove.slice(0, 10) });
      if (c.toSign.length) items.push({ code: 'cdp_firmar', label: 'Certificados de disponibilidad esperan tu firma', count: c.toSign.length, to: c.toSign[0].to, entries: c.toSign.slice(0, 10) });
      if (c.returned.length) items.push({ code: 'cdp_devueltas', label: 'Solicitudes de CDP devueltas para corregir', count: c.returned.length, to: c.returned[0].to, entries: c.returned.slice(0, 10) });
      if (c.tray.length && (await can('cdp_bandeja'))) items.push({ code: 'cdp_revisar', label: 'Solicitudes de CDP por revisar en Presupuesto', count: c.tray.length, to: c.tray[0].to, entries: c.tray.slice(0, 10) });
    }
    // Jurídica: plazos por vencer o vencidos y diligencias de hoy y mañana, solo de los expedientes en que interviene.
    const legalOn = (await Promise.all(['juridica_sumarios', 'juridica_recursos', 'juridica_judicial'].map((k) => can(k)))).some(Boolean);
    const j = !legalOn ? { deadlines: [], hearings: [] } as Awaited<ReturnType<LegalService['pendingFor']>> : await this.safe('juridica', () => this.legal.pendingFor(u), { deadlines: [], hearings: [] });
    if (j.deadlines.length) items.push({ code: 'juridica_plazos', label: 'Plazos de expedientes jurídicos por vencer o vencidos', count: j.deadlines.length, to: j.deadlines[0].to, entries: j.deadlines.slice(0, 10) });
    if (j.hearings.length) items.push({ code: 'juridica_diligencias', label: 'Diligencias de hoy y mañana en expedientes jurídicos', count: j.hearings.length, to: j.hearings[0].to, entries: j.hearings.slice(0, 10) });
    return { total: items.reduce((n, i) => n + i.count, 0), items };
  }

  /** Correo con el resumen de pendientes de una persona, con el diseño institucional. */
  digestFor(name: string, items: PendingItem[]) {
    const total = items.reduce((n, i) => n + i.count, 0);
    return this.notify.render(name, {
      subject: `SLEP Digital: tienes ${total} pendiente${total === 1 ? '' : 's'}`,
      title: 'Tienes pendientes en SLEP Digital',
      intro: ['Este es tu resumen diario. Estas tareas esperan una acción tuya:'],
      items: items.flatMap((i) => [`${i.label}: ${i.count}`, ...(i.entries ?? []).map((e) => `   ${e.label}`)]),
      steps: [
        'Ingresa a SLEP Digital con tu cuenta institucional @slepvalparaiso.cl o con tu ClaveÚnica.',
        'Haz clic en la campana, arriba a la derecha: ahí están todos tus pendientes.',
        'Abre cada uno y complétalo (firmar, justificar o autorizar). Al terminar, deja de aparecer.',
      ],
      button: { label: 'Ver mis pendientes', to: '/pendientes' },
    });
  }

  /** Recorre a las personas activas con correo y envía el resumen a quien tenga pendientes. dryRun: solo cuenta. */
  async sendDigests(opts: { dryRun: boolean; only?: string }) {
    const cfg = this.notify.config();
    const users = await this.prisma.user.findMany({
      where: { active: true, email: { not: null }, ...(opts.only ? { email: { equals: opts.only, mode: 'insensitive' } } : {}) },
      include: { roles: true }, orderBy: { fullName: 'asc' },
    });
    const out = { people: users.length, withPending: 0, sent: 0, failed: 0, mailConfigured: !!cfg, errors: [] as string[] };
    for (const u of users) {
      const auth: AuthUser = { id: u.id, run: u.run, fullName: u.fullName, roles: u.roles.map((r) => r.role as RoleName), ...(await subrogationState(this.prisma, u.id)), authMethod: 'claveunica' };
      const p = await this.forUser(auth);
      if (!p.total) continue;
      out.withPending++;
      if (opts.dryRun || !cfg) continue;
      if (!this.notify.isInstitutional(u.email!)) continue;
      try {
        await sendMailSpaced(cfg, { to: u.email!, ...this.digestFor(u.fullName, p.items) }, this.notify.spacing());
        out.sent++;
      } catch (e) {
        out.failed++;
        out.errors.push(`${u.email!.replace(/^(.).*(@.*)$/, '$1***$2')}: ${(e as Error).message}`);
      }
    }
    await this.prisma.auditEvent.create({ data: { action: 'notifications.digest', entity: 'User', diff: { ...out, errors: out.errors.length, dryRun: opts.dryRun } } });
    return out;
  }
}

@Controller('api/v1/me/pending')
export class PendingController {
  constructor(private readonly svc: PendingService) {}
  @Get() mine(@CurrentUser() u: AuthUser) { return this.svc.forUser(u); }
}

const ENTER = 'Ingresa a SLEP Digital con tu cuenta institucional @slepvalparaiso.cl o con tu ClaveÚnica.';
/** Ejemplos de cada aviso, con datos ficticios, para revisar el formato sin enviar correos. */
const SAMPLES: Record<string, { name: string; label: string; notice: Notice }> = {
  asistencia_por_justificar: {
    name: 'Ana Pérez Soto', label: 'Funcionario: días por justificar',
    notice: {
      subject: 'Tienes 3 día(s) de asistencia por justificar', title: 'Días de asistencia por justificar',
      intro: ['Gestión de Personas cargó el libro de asistencia del período 01-10-2026 al 31-10-2026. Tienes 3 día(s) con diferencias entre tu jornada y tus marcas del reloj control.'],
      steps: [
        ENTER,
        'Abre «Asistencia: justificar horas» (o la campana, arriba a la derecha).',
        'En cada día elige el motivo y explica lo ocurrido. Si te falta la marca de entrada o de salida, indica la hora en que llegaste o te fuiste.',
        'Marca los días y presiona «Enviar a mi jefatura». Te avisaremos cuando tu jefatura los revise.',
      ],
      button: { label: 'Justificar mis días', to: '/asistencia' },
    },
  },
  asistencia_por_autorizar: {
    name: 'Jefatura de Ejemplo', label: 'Jefatura: justificaciones por autorizar',
    notice: {
      subject: 'Ana Pérez Soto envió 2 justificación(es) de asistencia', title: 'Justificaciones de asistencia por autorizar',
      intro: ['Ana Pérez Soto justificó 2 día(s) de asistencia y espera tu autorización como su jefatura directa.'],
      items: [
        '06-10 · Falta marca de salida · Olvido de marcar (declara: se fue 17:35): Salí a la hora habitual y olvidé marcar.',
        '09-10 · Sin marcas (inasistencia) · Cometido o comisión de servicio: Reunión en el Liceo Barón todo el día.',
      ],
      steps: [
        ENTER,
        'Abre «Asistencia: justificar horas» y elige la pestaña «Mi equipo».',
        'Revisa cada día: el motivo, la explicación y la hora que declara la persona.',
        'Marca los días y presiona «Aprobar». Si no corresponde, escribe una observación y presiona «Rechazar»: la persona podrá corregir.',
      ],
      button: { label: 'Revisar justificaciones', to: '/asistencia' },
    },
  },
  asistencia_rechazada: {
    name: 'Ana Pérez Soto', label: 'Funcionario: justificación rechazada',
    notice: {
      subject: 'Tu jefatura rechazó 1 justificación(es) de asistencia', title: 'Justificación de asistencia rechazada',
      intro: ['Jefatura de Ejemplo rechazó la justificación de estos días.'], items: ['09-10 · Sin marcas (inasistencia)'],
      alert: 'Observación de tu jefatura: Adjunta el correo de citación a la reunión.',
      steps: ['Ingresa a SLEP Digital y abre «Asistencia: justificar horas».', 'Lee la observación de tu jefatura en cada día rechazado.', 'Corrige el motivo, la explicación o la hora y vuelve a enviar los días a tu jefatura.'],
      button: { label: 'Corregir mis días', to: '/asistencia' },
    },
  },
  permiso_por_firmar: {
    name: 'Jefatura de Ejemplo', label: 'Firmante: permiso por firmar',
    notice: {
      subject: 'Solicitud de permiso administrativo de Ana Pérez Soto espera tu firma', title: 'Solicitud de permiso administrativo por firmar',
      intro: ['Ana Pérez Soto pidió permiso administrativo y la solicitud espera tu firma como jefatura directa.'],
      items: ['Tipo: Permiso administrativo', 'Funcionario/a: Ana Pérez Soto', 'Fechas: 15-12-2026', 'Cantidad: 1 días'],
      steps: [
        ENTER,
        'Presiona el botón de este correo, o la campana arriba a la derecha, y abre la solicitud.',
        'Revisa el documento. Para aprobarla, marca que aceptas su contenido y presiona «Firmar y aprobar».',
        'Si no corresponde, presiona «Rechazar solicitud…», escribe el motivo y confirma: le llegará a la persona.',
      ],
      button: { label: 'Revisar y firmar', to: '/pendientes' },
    },
  },
  acta_por_firmar: {
    name: 'Ana Pérez Soto', label: 'Funcionario: acta de equipos por firmar',
    notice: {
      subject: 'Acta de entrega de equipos por firmar', title: 'Acta de equipos por firmar',
      intro: ['El Área de Tecnología e Informática preparó un acta de entrega de equipos a nombre de Ana Pérez Soto y espera tu firma electrónica simple.'],
      steps: [
        ENTER,
        'Presiona el botón de este correo, o la campana arriba a la derecha, y abre el acta.',
        'Revisa los equipos y el documento. Si está correcto, marca que aceptas su contenido y presiona «Firmar con firma electrónica simple».',
        'Si algo no coincide (equipo, serie o accesorios), no firmes: avisa al Área de Tecnología e Informática por la Mesa de ayuda.',
      ],
      button: { label: 'Revisar y firmar el acta', to: '/pendientes' },
    },
  },
};

@Controller('api/v1/admin/mail-preview')
@RequireModule('modulos')
export class MailPreviewController {
  constructor(private readonly notify: NotifyService, private readonly pending: PendingService) {}
  @Get() list() {
    return [...Object.entries(SAMPLES).map(([code, s]) => ({ code, label: s.label })), { code: 'resumen_diario', label: 'Resumen diario de pendientes' }];
  }
  /** Descarga el ejemplo como archivo .html para abrirlo en el navegador. */
  @Get(':code')
  sample(@Param('code') code: string, @Res() res: Response) {
    const s = SAMPLES[code];
    const mail = code === 'resumen_diario'
      ? this.pending.digestFor('Ana Pérez Soto', [
        { code: 'asistencia_justificar', label: 'Días de asistencia por justificar', count: 3, to: '/asistencia' },
        { code: 'permisos_firma', label: 'Solicitudes de permisos esperan tu firma', count: 1, to: '/inicio', entries: [{ label: 'Feriado legal · Luis Soto', to: '/pendientes' }] },
      ])
      : s ? this.notify.render(s.name, s.notice) : null;
    if (!mail) throw new NotFoundException();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="ejemplo-${code}.html"`);
    res.send(mail.html);
  }
}

@Module({ imports: [PermitsModule, AttendanceModule, TicketsModule, MonitoringModule, CdcModule, CdpModule, LegalModule], controllers: [PendingController, MailPreviewController], providers: [PendingService], exports: [PendingService] })
export class NotificationsModule {}
