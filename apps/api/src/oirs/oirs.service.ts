/**
 * OIRS: solicitudes, sugerencias, felicitaciones y reclamos o denuncias de la ciudadanía.
 * La persona se identifica con un correo verificado por código; el personal trabaja con su sesión.
 * Reglas en oirs.rules.ts. Diseño y decisiones: docs/oirs.md.
 */
import { createHash } from 'node:crypto';
import { HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { businessDaysLeft, isValidRun, normalizeRun } from '@slep/shared';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth';
import { parse } from '../common/zod';
import { loadEnv } from '../config/env';
import { Notice, NotifyService } from '../notifications/notify.service';
import { sendMail } from '../notifications/mailer';
import { PrismaService } from '../prisma/prisma.service';
import {
  ACTIVE_ASSIGNMENT, AssignmentAction, CATEGORIES, CATEGORY_LABEL, CODE_MAX_ATTEMPTS, CODE_TTL_MS, Category, DEFAULT_POLICY, EMAIL_RE, GROUP_LABEL, OirsError, Policy, TRACKING_RE,
  assertAssignmentAction, assertRequestAction, buildSignature, codeMatches, codeSendDecision, deliveryFor, dueDates, formatTracking, groupKindFor, hashEmailCode, isActive, maskEmail, newEmailCode,
  newTrackingCode, normalizeCategory, normalizeEmail, normalizeTracking, requestStatusFromAssignments, requiredText, signCitizenToken, verifyCitizenToken,
} from './oirs.rules';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dateOnly = (s: string) => new Date(`${s}T00:00:00.000Z`);
const todaySantiago = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const addYear = (s: string, n: number) => `${Number(s.slice(0, 4)) + n}${s.slice(4)}`;
const fail = (status: number, code: string, message: string, extra: object = {}) => new HttpException({ code, message, ...extra }, status);
/** Convierte un error de reglas en una respuesta HTTP estable. */
export const asHttp = (e: unknown): never => {
  if (e instanceof OirsError) throw fail(e.status, e.code, e.message);
  throw e;
};
const guard = <T>(fn: () => T): T => { try { return fn(); } catch (e) { return asHttp(e); } };

export const STATUS_LABEL: Record<string, string> = {
  INGRESADA: 'Ingresada', DERIVADA: 'Derivada', EN_REVISION: 'En revisión de OIRS', CERRADA: 'Cerrada', ERROR_ENVIO: 'Error de envío',
};
const PUBLIC_STATUS: Record<string, string> = { INGRESADA: 'Recibida', DERIVADA: 'En trámite', EN_REVISION: 'En trámite', ERROR_ENVIO: 'En trámite', CERRADA: 'Respondida' };

// ---------- valores de ejemplo (por validar) ----------
export interface Contact { email: string; phone: string; hours: string; address: string; note: string }
const DEFAULT_CONTACT: Contact = { email: 'oirs@slepvalparaiso.cl', phone: '', hours: 'Lunes a viernes, de 9:00 a 14:00 horas', address: 'Blanco 937, Valparaíso', note: '' };
const DEFAULT_TEMPLATES = [
  { code: 'respuesta_general', name: 'Respuesta general', body: 'Junto con saludar, agradecemos que se haya comunicado con el Servicio Local de Educación Pública de Valparaíso.\n\nEn relación con su solicitud, le informamos lo siguiente:\n\n[Escriba aquí la respuesta]\n\nQuedamos atentos a cualquier otra consulta.' },
  { code: 'retiro_presencial', name: 'Retiro presencial del documento', body: 'Junto con saludar, le informamos que la respuesta a su solicitud está disponible para su retiro en forma presencial, en la oficina de la OIRS, presentando su cédula de identidad.' },
  { code: 'sin_competencia', name: 'Sin competencia del Servicio', body: 'Junto con saludar, le informamos que el Servicio Local de Educación Pública de Valparaíso no tiene competencia sobre la materia planteada.\n\n[Indique, si corresponde, la institución a la que puede dirigirse]' },
];
const policyItem = z.object({ days: z.number().int().min(1).max(60), internalDays: z.number().int().min(1).max(30), basis: z.string().trim().max(300) });
const policySchema = z.object({ SOLICITUD: policyItem, SUGERENCIA: policyItem, FELICITACION: policyItem, RECLAMO: policyItem });
const contactSchema = z.object({ email: z.string().trim().max(120), phone: z.string().trim().max(40), hours: z.string().trim().max(160), address: z.string().trim().max(160), note: z.string().trim().max(300) });

// ---------- entradas ----------
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const codeBody = z.object({ email: z.string().trim().max(160) });
const verifyBody = z.object({ email: z.string().trim().max(160), code: z.string().trim().regex(/^\d{6}$/, 'El código son 6 dígitos'), purpose: z.enum(['INGRESO', 'SEGUIMIENTO']).default('INGRESO') });
const createBody = z.object({
  token: z.string().min(20).max(300),
  category: z.string().max(40),
  name: text(3, 120),
  run: z.string().trim().max(14).optional().or(z.literal('')),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  subject: text(5, 150),
  description: text(10, 4000),
  sensitive: z.boolean().default(false),
  consent: z.literal(true, { message: 'Debe aceptar el aviso de privacidad' }),
});
const trackCodeBody = z.object({ trackingCode: z.string().max(40), email: z.string().trim().max(160) });
const trackBody = trackCodeBody.extend({ code: z.string().trim().regex(/^\d{6}$/, 'El código son 6 dígitos') });
const assignBody = z.object({
  assignees: z.array(z.object({ userId: z.string().uuid(), instruction: text(5, 1500), reason: z.string().trim().max(500).optional(), dueAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })).min(1).max(8),
});
const respondBody = z.object({ contribution: text(5, 6000) });
const returnBody = z.object({ reason: text(5, 500) });
const annulBody = z.object({ reason: text(5, 500) });
const finalBody = z.object({ body: text(5, 8000), templateCode: z.string().trim().max(60).optional() });
const observeBody = z.object({ assignmentIds: z.array(z.string().uuid()).min(1), observation: text(5, 1000) });
const deliveredBody = z.object({ note: z.string().trim().max(300).optional() });

interface Ctx { ip?: string }
type Actor = { id: string | null; label: string };

@Injectable()
export class OirsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly notify: NotifyService) {}

  private secret() { return loadEnv().SESSION_SECRET; }
  private isProd() { return loadEnv().DEPLOYMENT_ENV === 'production'; }
  isOirs(u: AuthUser) { return u.roles.includes('OIRS') || u.roles.includes('ADMIN_PLATAFORMA'); }
  private requireOirs(u: AuthUser) { if (!this.isOirs(u)) throw fail(403, 'SOLO_OIRS', 'Solo el equipo de OIRS puede realizar esta acción.'); }
  private async holidays(from: string, to: string) {
    const rows = await this.prisma.holiday.findMany({ where: { date: { gte: dateOnly(from), lte: dateOnly(to) } }, select: { date: true } });
    return new Set(rows.map((r) => iso(r.date)));
  }
  private async ev(tx: Prisma.TransactionClient | PrismaService, requestId: string, actor: Actor, action: string, detail?: string) {
    await tx.oirsEvent.create({ data: { requestId, actorId: actor.id, actorLabel: actor.label, action, detail: detail?.slice(0, 500) } });
  }

  // ---------- valores configurables ----------
  async settings() {
    const rows = await this.prisma.oirsSetting.findMany();
    const get = (k: string) => rows.find((r) => r.key === k);
    let policy = get('policy');
    let contact = get('contact');
    if (!policy) policy = await this.prisma.oirsSetting.create({ data: { key: 'policy', value: DEFAULT_POLICY as unknown as Prisma.InputJsonValue, validated: false } });
    if (!contact) contact = await this.prisma.oirsSetting.create({ data: { key: 'contact', value: DEFAULT_CONTACT as unknown as Prisma.InputJsonValue, validated: false } });
    return { policy: { value: { ...DEFAULT_POLICY, ...(policy.value as object) } as Record<Category, Policy>, validated: policy.validated }, contact: { value: { ...DEFAULT_CONTACT, ...(contact.value as object) } as Contact, validated: contact.validated } };
  }
  async ensureTemplates() {
    if ((await this.prisma.oirsTemplate.count()) > 0) return;
    await this.prisma.oirsTemplate.createMany({ data: DEFAULT_TEMPLATES, skipDuplicates: true });
  }
  async templates() {
    await this.ensureTemplates();
    return this.prisma.oirsTemplate.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { code: true, name: true, body: true, validated: true } });
  }
  /** Qué valores siguen siendo de ejemplo. En QA se muestra en pantalla; en producción esos valores no se publican. */
  async pendingValidation() {
    const s = await this.settings();
    await this.ensureTemplates();
    const pending: string[] = [];
    if (!s.policy.validated) pending.push('Plazos de respuesta y su base normativa');
    if (!s.contact.validated) pending.push('Contacto, horario y dirección de atención');
    const t = await this.prisma.oirsTemplate.count({ where: { active: true, validated: false } });
    if (t) pending.push(`Plantillas de respuesta (${t} de ejemplo)`);
    pending.push('Aviso de privacidad (Jurídica)');
    return pending;
  }
  async updateSetting(u: AuthUser, key: string, body: unknown) {
    if (!u.roles.includes('ADMIN_PLATAFORMA')) throw fail(403, 'SOLO_ADMIN', 'Solo la administración de la plataforma cambia estos valores.');
    const b = parse(z.object({ value: z.unknown(), validated: z.boolean() }), body);
    if (key === 'policy') parse(policySchema, b.value);
    else if (key === 'contact') parse(contactSchema, b.value);
    else throw fail(404, 'AJUSTE_DESCONOCIDO', 'Ajuste desconocido.');
    await this.settings();
    await this.prisma.oirsSetting.update({ where: { key }, data: { value: b.value as Prisma.InputJsonValue, validated: b.validated } });
    await this.audit.record({ actorId: u.id, action: 'oirs.setting', entity: 'OirsSetting', entityId: key, diff: { validated: b.validated } });
    return this.settings();
  }
  /** Valores vigentes, qué falta validar y todas las plantillas, para quien administra (OIRS y la plataforma). */
  async settingsForAdmin(u: AuthUser) {
    this.requireOirs(u);
    await this.ensureTemplates();
    return { ...(await this.settings()), pendingValidation: await this.pendingValidation(), templates: await this.prisma.oirsTemplate.findMany({ orderBy: { name: 'asc' } }) };
  }
  async upsertTemplate(u: AuthUser, code: string, body: unknown) {
    if (!u.roles.includes('ADMIN_PLATAFORMA')) throw fail(403, 'SOLO_ADMIN', 'Solo la administración de la plataforma cambia las plantillas.');
    if (!/^[a-z0-9_]{3,60}$/.test(code)) throw fail(400, 'CODIGO_INVALIDO', 'El código de la plantilla solo usa minúsculas, números y guion bajo.');
    const b = parse(z.object({ name: text(3, 120), body: text(5, 8000), active: z.boolean(), validated: z.boolean() }), body);
    await this.audit.record({ actorId: u.id, action: 'oirs.template', entity: 'OirsTemplate', entityId: code });
    return this.prisma.oirsTemplate.upsert({ where: { code }, create: { code, ...b }, update: b });
  }

  // ---------- público ----------
  async info() {
    const s = await this.settings();
    const demo = !this.isProd();
    const showPolicy = demo || s.policy.validated;
    const showContact = demo || s.contact.validated;
    return {
      demo,
      environment: loadEnv().DEPLOYMENT_ENV,
      pendingValidation: demo ? await this.pendingValidation() : [],
      policy: { validated: s.policy.validated, categories: CATEGORIES.map((c) => ({ code: c, label: CATEGORY_LABEL[c], days: showPolicy ? s.policy.value[c].days : null })) },
      contact: showContact ? { ...s.contact.value, validated: s.contact.validated } : null,
    };
  }

  private ipHash(ip?: string) { return ip ? createHash('sha256').update(`${this.secret()}|${ip}`).digest('hex').slice(0, 32) : null; }

  /** Envía un correo a una persona externa. En QA solo a dominios institucionales; sin SMTP en QA se devuelve el código en pantalla. */
  private async mailCitizen(to: string, name: string, notice: Notice): Promise<{ ok: true } | { ok: false; reason: 'domain' | 'smtp' | 'error' }> {
    if (!this.isProd() && !this.notify.isInstitutional(to)) return { ok: false, reason: 'domain' };
    const cfg = this.notify.config();
    if (!cfg) return { ok: false, reason: 'smtp' };
    try {
      await sendMail(cfg, { to, ...this.notify.render(name, notice) });
      return { ok: true };
    } catch {
      return { ok: false, reason: 'error' };
    }
  }

  /** Genera y envía un código de 6 dígitos al correo. Siempre responde igual, exista o no el caso (consulta). */
  private async issueCode(email: string, purpose: 'INGRESO' | 'SEGUIMIENTO', ctx: Ctx, notice: (code: string) => Notice) {
    if (!EMAIL_RE.test(email)) throw fail(400, 'CORREO_INVALIDO', 'Escriba un correo válido.');
    const now = new Date();
    const hourAgo = new Date(now.getTime() - 3_600_000);
    const ipHash = this.ipHash(ctx.ip);
    const [last, emailCount, ipCount] = await Promise.all([
      this.prisma.oirsEmailCode.findFirst({ where: { email }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
      this.prisma.oirsEmailCode.count({ where: { email, createdAt: { gte: hourAgo } } }),
      ipHash ? this.prisma.oirsEmailCode.count({ where: { ipHash, createdAt: { gte: hourAgo } } }) : Promise.resolve(0),
    ]);
    const d = codeSendDecision({ lastSentAt: last?.createdAt ?? null, emailCountHour: emailCount, ipCountHour: ipCount, now });
    if (!d.ok) throw fail(429, d.code, d.code === 'ESPERE_UN_MINUTO' ? `Espere ${d.retryAfterSec ?? 60} segundos antes de pedir otro código.` : 'Se pidieron demasiados códigos. Intente más tarde.', { retryAfterSec: d.retryAfterSec });
    const code = newEmailCode();
    await this.prisma.oirsEmailCode.create({ data: { email, purpose, codeHash: hashEmailCode(this.secret(), email, purpose, code), expiresAt: new Date(now.getTime() + CODE_TTL_MS), ipHash } });
    const sent = await this.mailCitizen(email, 'persona usuaria', notice(code));
    if (sent.ok) return { sent: true as const, maskedEmail: maskEmail(email) };
    if (!this.isProd() && sent.reason === 'smtp') return { sent: true as const, maskedEmail: maskEmail(email), devCode: code };
    if (sent.reason === 'domain') throw fail(422, 'CORREO_NO_PERMITIDO_EN_QA', 'En el ambiente de pruebas solo se envían correos a direcciones @slepvalparaiso.cl.');
    throw fail(502, 'ENVIO_FALLIDO', 'No pudimos enviar el código. Intente de nuevo en unos minutos.');
  }

  sendEntryCode(body: unknown, ctx: Ctx) {
    const email = normalizeEmail(parse(codeBody, body).email);
    return this.issueCode(email, 'INGRESO', ctx, (code) => ({
      subject: 'Su código para ingresar una solicitud a la OIRS', title: 'Código de verificación', intro: ['Use este código para continuar con su solicitud en la OIRS del Servicio Local de Educación Pública de Valparaíso.'],
      items: [`Código: ${code}`], alert: 'El código vence en 10 minutos. Si usted no lo pidió, ignore este mensaje.', footer: 'Este mensaje fue enviado porque alguien pidió un código con su correo.',
    }));
  }
  async verifyEntryCode(body: unknown) {
    const b = parse(verifyBody, body);
    const email = normalizeEmail(b.email);
    const row = await this.consumeAttempt(email, b.purpose, b.code);
    return { token: signCitizenToken(this.secret(), row.id) };
  }
  /** Cuenta el intento y valida el código más reciente vigente. Tras 5 intentos fallidos el código queda bloqueado. */
  private async consumeAttempt(email: string, purpose: string, code: string) {
    const row = await this.prisma.oirsEmailCode.findFirst({ where: { email, purpose, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
    if (!row) throw fail(400, 'CODIGO_INVALIDO', 'El código no es válido o venció. Pida uno nuevo.');
    if (row.attempts >= CODE_MAX_ATTEMPTS) throw fail(429, 'CODIGO_BLOQUEADO', 'Se superó el máximo de intentos. Pida un código nuevo.');
    const upd = await this.prisma.oirsEmailCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
    if (!codeMatches(upd.codeHash, this.secret(), email, purpose, code)) throw fail(400, 'CODIGO_INVALIDO', 'El código no es correcto.');
    if (purpose === 'INGRESO') await this.prisma.oirsEmailCode.update({ where: { id: row.id }, data: { verifiedAt: new Date() } });
    return upd;
  }

  async createRequest(body: unknown) {
    const b = parse(createBody, body);
    const codeId = verifyCitizenToken(this.secret(), b.token);
    if (!codeId) throw fail(401, 'PERMISO_VENCIDO', 'La verificación del correo venció. Vuelva a verificar su correo.');
    const category = guard(() => normalizeCategory(b.category));
    let run: string | null = null;
    if (b.run) {
      if (!isValidRun(b.run)) throw fail(400, 'RUN_INVALIDO', 'El RUN no es válido.');
      run = normalizeRun(b.run);
    }
    const s = await this.settings();
    const policy = s.policy.value[category];
    const today = todaySantiago();
    const hol = await this.holidays(today, addYear(today, 1));
    const due = dueDates(today, policy, hol);
    const year = Number(today.slice(0, 4));
    const del = deliveryFor(false, b.sensitive);
    const created = await this.prisma.$transaction(async (tx) => {
      // El permiso se usa una sola vez: se reclama de forma atómica.
      const claimed = await tx.oirsEmailCode.updateMany({ where: { id: codeId, purpose: 'INGRESO', verifiedAt: { not: null }, usedAt: null }, data: { usedAt: new Date() } });
      if (!claimed.count) throw fail(409, 'PERMISO_USADO', 'Esta verificación ya se usó. Verifique su correo de nuevo para enviar otra solicitud.');
      const code = await tx.oirsEmailCode.findUniqueOrThrow({ where: { id: codeId }, select: { email: true } });
      for (let attempt = 0; attempt < 5; attempt++) {
        const last = await tx.oirsRequest.findFirst({ where: { year }, orderBy: { seq: 'desc' }, select: { seq: true } });
        const seq = (last?.seq ?? 0) + 1;
        try {
          const r = await tx.oirsRequest.create({
            data: {
              code: `OIRS-${year}-${String(seq).padStart(4, '0')}`, year, seq, trackingCode: newTrackingCode(), category, channel: 'CORREO_VERIFICADO', identityValidated: false,
              name: b.name, run, email: code.email, phone: b.phone || null, subject: b.subject, description: b.description, sensitive: b.sensitive,
              deliveryMode: del.mode, deliveryStatus: del.status, dueAt: dateOnly(due.dueAt), internalDueAt: dateOnly(due.internalDueAt),
            },
          });
          await this.ev(tx, r.id, { id: null, label: 'Persona usuaria' }, 'INGRESO', `${CATEGORY_LABEL[category]} por correo verificado`);
          return r;
        } catch (e) {
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
          throw e;
        }
      }
      throw fail(503, 'SIN_NUMERO', 'No se pudo asignar el número de la solicitud. Intente de nuevo.');
    });
    const tracking = formatTracking(created.trackingCode);
    const showDue = !this.isProd() || s.policy.validated;
    void this.mailCitizen(created.email, created.name, {
      subject: `Recibimos su ${CATEGORY_LABEL[category].toLowerCase()} (${created.code})`, title: 'Su solicitud fue recibida',
      intro: ['La OIRS del Servicio Local de Educación Pública de Valparaíso recibió su solicitud.', 'Guarde el código de seguimiento: lo necesitará para consultar el estado, junto con un código que enviaremos a este correo.'],
      items: [`Número: ${created.code}`, `Código de seguimiento: ${tracking}`, ...(showDue ? [`Plazo máximo de respuesta: ${created.dueAt.toISOString().slice(0, 10).split('-').reverse().join('-')}`] : [])],
      footer: 'Consulte el estado en la página de la OIRS, con su código de seguimiento.',
    });
    void this.notifyOirs('oirs.nueva', (name) => ({ subject: `Nueva solicitud OIRS ${created.code}`, title: 'Nueva solicitud en la OIRS', intro: [`${CATEGORY_LABEL[category]}: ${created.subject}`], steps: ['Revise el caso, clasifíquelo y derívelo a un área o responda directamente.'], button: { label: 'Abrir la bandeja OIRS', to: `/oirs/casos/${created.id}` } }));
    return { code: created.code, trackingCode: tracking, dueAt: showDue ? iso(created.dueAt) : null, deliveryMode: created.deliveryMode };
  }

  /** Avisa al equipo OIRS (perfil OIRS). */
  private async notifyOirs(template: string, build: (name: string) => Notice) {
    const users = await this.prisma.user.findMany({ where: { active: true, roles: { some: { role: 'OIRS' } } }, select: { id: true } });
    this.notify.toUsers(users.map((x) => x.id), template, build);
  }

  async sendTrackingCode(body: unknown, ctx: Ctx) {
    const b = parse(trackCodeBody, body);
    const email = normalizeEmail(b.email);
    const tracking = normalizeTracking(b.trackingCode);
    // La respuesta es la misma exista o no el caso, para no revelar qué códigos existen.
    const generic = { sent: true as const, maskedEmail: maskEmail(email) };
    if (!EMAIL_RE.test(email)) throw fail(400, 'CORREO_INVALIDO', 'Escriba un correo válido.');
    if (!TRACKING_RE.test(tracking)) return generic;
    const r = await this.prisma.oirsRequest.findFirst({ where: { trackingCode: tracking, email }, select: { code: true } });
    if (!r) return generic;
    const out = await this.issueCode(email, 'SEGUIMIENTO', ctx, (code) => ({
      subject: `Su código para consultar la solicitud ${r.code}`, title: 'Código de verificación', intro: ['Use este código para consultar el estado de su solicitud en la OIRS.'],
      items: [`Código: ${code}`], alert: 'El código vence en 10 minutos. Si usted no lo pidió, ignore este mensaje.', footer: 'Este mensaje fue enviado porque alguien pidió consultar una solicitud con su correo.',
    }));
    return out;
  }
  async track(body: unknown) {
    const b = parse(trackBody, body);
    const email = normalizeEmail(b.email);
    const tracking = normalizeTracking(b.trackingCode);
    await this.consumeAttempt(email, 'SEGUIMIENTO', b.code);
    const r = TRACKING_RE.test(tracking) ? await this.prisma.oirsRequest.findFirst({ where: { trackingCode: tracking, email }, include: { responses: { where: { status: 'ENVIADA' }, orderBy: { createdAt: 'desc' }, take: 1 }, events: { orderBy: { at: 'asc' } } } }) : null;
    if (!r) throw fail(404, 'NO_ENCONTRADA', 'No encontramos una solicitud con ese código y correo.');
    const s = await this.settings();
    const showDue = !this.isProd() || s.policy.validated;
    const answered = r.responses[0];
    const timeline = [
      { label: 'Recibida', at: r.createdAt.toISOString() },
      ...r.events.filter((e) => e.action === 'DERIVACION').slice(0, 1).map((e) => ({ label: 'En trámite en el Servicio', at: e.at.toISOString() })),
      ...(r.closedAt ? [{ label: 'Respondida', at: r.closedAt.toISOString() }] : []),
    ];
    return {
      code: r.code, category: CATEGORY_LABEL[r.category as Category], subject: r.subject, status: PUBLIC_STATUS[r.status] ?? 'En trámite', createdAt: r.createdAt.toISOString(),
      dueAt: showDue ? iso(r.dueAt) : null, timeline, deliveryMode: r.deliveryMode, deliveryStatus: r.deliveryStatus,
      response: answered && r.deliveryMode === 'ELECTRONICA' ? { body: answered.body, signature: answered.signature, at: (answered.sentAt ?? answered.createdAt).toISOString() } : null,
      pickupNote: r.deliveryMode === 'PRESENCIAL' && r.status === 'CERRADA' ? 'Su respuesta está disponible para retiro presencial en la OIRS, con su cédula de identidad.' : null,
    };
  }

  // ---------- bandejas del personal ----------
  private async rowsFor(requests: { id: string; code: string; category: string; status: string; subject: string; name: string; dueAt: Date; internalDueAt: Date; createdAt: Date; deliveryMode: string; _count?: { assignments: number } }[], showCitizen: boolean) {
    const today = todaySantiago();
    const hol = await this.holidays(addYear(today, -1), addYear(today, 2));
    return requests.map((r) => ({
      id: r.id, code: r.code, category: r.category, categoryLabel: CATEGORY_LABEL[r.category as Category], status: r.status, statusLabel: STATUS_LABEL[r.status] ?? r.status, subject: r.subject,
      name: showCitizen ? r.name : null, dueAt: iso(r.dueAt), internalDueAt: iso(r.internalDueAt), daysLeft: r.status === 'CERRADA' ? null : businessDaysLeft(today, iso(r.dueAt), hol), createdAt: r.createdAt.toISOString(), deliveryMode: r.deliveryMode,
    }));
  }
  async list(u: AuthUser, q: { scope?: string; status?: string }) {
    if (q.scope === 'mine') {
      const rows = await this.prisma.oirsAssignment.findMany({
        where: { assigneeId: u.id, status: { in: ['PENDIENTE', 'ACEPTADA', 'OBSERVADA', 'RESPONDIDA'] } }, orderBy: { dueAt: 'asc' }, take: 200,
        include: { request: true },
      });
      const base = await this.rowsFor(rows.map((a) => a.request), false);
      return rows.map((a, i) => ({ ...base[i], assignmentId: a.id, assignmentStatus: a.status, assignmentDueAt: iso(a.dueAt) }));
    }
    this.requireOirs(u);
    const status = q.status && q.status !== 'TODAS' ? { status: q.status } : { status: { not: 'CERRADA' } };
    const rows = await this.prisma.oirsRequest.findMany({ where: status, orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }], take: 300 });
    return this.rowsFor(rows, true);
  }

  async detail(u: AuthUser, id: string) {
    const r = await this.prisma.oirsRequest.findUnique({
      where: { id },
      include: { assignments: { orderBy: { seq: 'asc' }, include: { assignee: { select: { id: true, fullName: true, position: true } } } }, responses: { orderBy: { createdAt: 'asc' } }, events: { orderBy: { at: 'asc' } } },
    });
    if (!r) throw fail(404, 'NO_ENCONTRADA', 'No se encontró el caso.');
    const oirs = this.isOirs(u);
    const mine = r.assignments.filter((a) => a.assigneeId === u.id);
    if (!oirs && !mine.length) throw fail(403, 'SIN_ACCESO', 'No tiene acceso a este caso.');
    const today = todaySantiago();
    const hol = await this.holidays(addYear(today, -1), addYear(today, 2));
    return {
      id: r.id, code: r.code, category: r.category, categoryLabel: CATEGORY_LABEL[r.category as Category], status: r.status, statusLabel: STATUS_LABEL[r.status] ?? r.status, channel: r.channel, identityValidated: r.identityValidated,
      subject: r.subject, description: r.description, sensitive: r.sensitive, deliveryMode: r.deliveryMode, deliveryStatus: r.deliveryStatus,
      // La persona de contacto solo la ve OIRS: las áreas responden a través de OIRS.
      citizen: oirs ? { name: r.name, run: r.run, email: r.email, phone: r.phone } : null,
      dueAt: iso(r.dueAt), internalDueAt: iso(r.internalDueAt), daysLeft: r.status === 'CERRADA' ? null : businessDaysLeft(today, iso(r.dueAt), hol), createdAt: r.createdAt.toISOString(), closedAt: r.closedAt?.toISOString() ?? null,
      assignments: r.assignments.filter((a) => oirs || a.assigneeId === u.id).map((a) => ({
        id: a.id, seq: a.seq, assignee: a.assignee, groupKind: a.groupKind, groupLabel: GROUP_LABEL[a.groupKind as keyof typeof GROUP_LABEL], instruction: a.instruction, authorizationReason: a.authorizationReason,
        status: a.status, dueAt: iso(a.dueAt), returnReason: a.returnReason, contribution: a.contribution, contributedAt: a.contributedAt?.toISOString() ?? null, observation: a.observation, mine: a.assigneeId === u.id,
      })),
      responses: oirs ? r.responses.map((x) => ({ id: x.id, kind: x.kind, templateCode: x.templateCode, body: x.body, signature: x.signature, status: x.status, sendError: x.sendError, sentAt: x.sentAt?.toISOString() ?? null, createdAt: x.createdAt.toISOString() })) : [],
      events: r.events.map((e) => ({ at: e.at.toISOString(), actor: e.actorLabel, action: e.action, detail: e.detail })),
      can: { oirs, assignable: oirs && ['INGRESADA', 'DERIVADA', 'EN_REVISION'].includes(r.status) },
    };
  }

  /** Personas a las que se puede derivar un caso: reclamos, solo subdirecciones y jefaturas; lo demás, cualquier persona activa. */
  async responders(u: AuthUser, category: string, query?: string) {
    this.requireOirs(u);
    const cat = guard(() => normalizeCategory(category));
    const s = query?.trim();
    const where: Prisma.UserWhereInput = {
      active: true,
      ...(cat === 'RECLAMO' ? { roles: { some: { role: { in: ['SUBDIRECTOR', 'JEFATURA'] } } } } : {}),
      ...(s ? { OR: [{ fullName: { contains: s, mode: 'insensitive' } }, { position: { contains: s, mode: 'insensitive' } }] } : {}),
    };
    const users = await this.prisma.user.findMany({ where, select: { id: true, fullName: true, position: true, roles: { select: { role: true } } }, orderBy: { fullName: 'asc' }, take: 40 });
    return users.map((x) => {
      const roles = x.roles.map((r) => r.role);
      return { id: x.id, fullName: x.fullName, position: x.position, kind: cat !== 'RECLAMO' ? 'AREA' : roles.includes('SUBDIRECTOR') ? 'SUBDIRECCION' : 'JEFATURA' };
    });
  }

  // ---------- acciones de OIRS ----------
  private async loadRequest(id: string) {
    const r = await this.prisma.oirsRequest.findUnique({ where: { id }, include: { assignments: true } });
    if (!r) throw fail(404, 'NO_ENCONTRADA', 'No se encontró el caso.');
    return r;
  }
  private async recompute(tx: Prisma.TransactionClient, requestId: string) {
    const r = await tx.oirsRequest.findUniqueOrThrow({ where: { id: requestId }, include: { assignments: { select: { status: true } } } });
    const next = requestStatusFromAssignments(r.status, r.assignments.map((a) => a.status));
    if (next !== r.status) await tx.oirsRequest.update({ where: { id: requestId }, data: { status: next } });
    return next;
  }

  async assign(u: AuthUser, id: string, body: unknown) {
    this.requireOirs(u);
    const b = parse(assignBody, body);
    const r = await this.loadRequest(id);
    guard(() => assertRequestAction('derivar', r.status, r.assignments.map((a) => a.status)));
    const category = r.category as Category;
    const people = await this.prisma.user.findMany({ where: { id: { in: b.assignees.map((a) => a.userId) }, active: true }, select: { id: true, fullName: true, roles: { select: { role: true } } } });
    if (people.length !== new Set(b.assignees.map((a) => a.userId)).size) throw fail(400, 'PERSONA_NO_VALIDA', 'Alguna de las personas elegidas no existe o está inactiva.');
    const busy = new Set(r.assignments.filter((a) => isActive(a.status)).map((a) => a.assigneeId));
    if (b.assignees.some((a) => busy.has(a.userId))) throw fail(409, 'ASIGNACION_DUPLICADA', 'Una de las personas ya tiene una derivación vigente en este caso.');
    const plan = b.assignees.map((a) => {
      const p = people.find((x) => x.id === a.userId)!;
      const g = guard(() => groupKindFor(category, p.roles.map((x) => x.role), a.reason));
      return { ...a, person: p, groupKind: g.groupKind, reason: g.reason, dueAt: a.dueAt ? dateOnly(a.dueAt) : r.internalDueAt };
    });
    const last = r.assignments.reduce((m, a) => Math.max(m, a.seq), 0);
    await this.prisma.$transaction(async (tx) => {
      let seq = last;
      for (const p of plan) {
        seq += 1;
        await tx.oirsAssignment.create({ data: { requestId: id, seq, assigneeId: p.userId, groupKind: p.groupKind, instruction: p.instruction, authorizationReason: p.reason, dueAt: p.dueAt, assignedById: u.id } });
        await this.ev(tx, id, { id: u.id, label: u.fullName }, 'DERIVACION', `${p.person.fullName} (${GROUP_LABEL[p.groupKind]})`);
      }
      await tx.oirsRequest.update({ where: { id }, data: { status: 'DERIVADA' } });
    });
    await this.audit.record({ actorId: u.id, action: 'oirs.assign', entity: 'OirsRequest', entityId: id, diff: { personas: plan.length } });
    for (const p of plan) {
      this.notify.toUser(p.userId, 'oirs.derivada', () => ({
        subject: `Solicitud OIRS ${r.code} derivada a usted`, title: 'Tiene una solicitud de la ciudadanía', intro: [`${CATEGORY_LABEL[category]}: ${r.subject}`, `Instrucción de OIRS: ${p.instruction}`],
        items: [`Plazo interno: ${iso(p.dueAt).split('-').reverse().join('-')}`], steps: ['Revise el caso.', 'Acéptelo y escriba su aporte, o devuélvalo a OIRS con el motivo.'], button: { label: 'Abrir el caso', to: `/oirs/casos/${id}` },
      }));
    }
    return this.detail(u, id);
  }

  private async myAssignment(u: AuthUser, assignmentId: string) {
    const a = await this.prisma.oirsAssignment.findUnique({ where: { id: assignmentId }, include: { request: true } });
    if (!a) throw fail(404, 'NO_ENCONTRADA', 'No se encontró la derivación.');
    if (a.assigneeId !== u.id) throw fail(403, 'ACTOR_NO_ASIGNADO', 'Solo la persona a la que se derivó el caso puede realizar esta acción.');
    return a;
  }
  private async assignmentAction(u: AuthUser, assignmentId: string, action: AssignmentAction, data: Prisma.OirsAssignmentUpdateInput, eventLabel: string, detail?: string) {
    const a = await this.myAssignment(u, assignmentId);
    guard(() => assertAssignmentAction(action, a.status));
    await this.prisma.$transaction(async (tx) => {
      await tx.oirsAssignment.update({ where: { id: a.id }, data });
      await this.ev(tx, a.requestId, { id: u.id, label: u.fullName }, eventLabel, detail);
      await this.recompute(tx, a.requestId);
    });
    await this.audit.record({ actorId: u.id, action: `oirs.${eventLabel.toLowerCase()}`, entity: 'OirsAssignment', entityId: a.id });
    return a;
  }
  async accept(u: AuthUser, assignmentId: string) {
    const a = await this.assignmentAction(u, assignmentId, 'aceptar', { status: 'ACEPTADA' }, 'ACEPTACION');
    return this.detail(u, a.requestId);
  }
  async returnToOirs(u: AuthUser, assignmentId: string, body: unknown) {
    const b = parse(returnBody, body);
    const a = await this.assignmentAction(u, assignmentId, 'devolver', { status: 'DEVUELTA', returnReason: b.reason }, 'DEVOLUCION', b.reason);
    void this.notifyOirs('oirs.devuelta', () => ({ subject: `Solicitud OIRS ${a.request.code} devuelta a OIRS`, title: 'Una derivación fue devuelta', intro: [`${u.fullName} devolvió el caso: ${b.reason}`], steps: ['Reasigne el caso a otra área o responda directamente.'], button: { label: 'Abrir el caso', to: `/oirs/casos/${a.requestId}` } }));
    return this.detail(u, a.requestId);
  }
  async respond(u: AuthUser, assignmentId: string, body: unknown) {
    const b = parse(respondBody, body);
    const a = await this.assignmentAction(u, assignmentId, 'responder', { status: 'RESPONDIDA', contribution: b.contribution, contributedAt: new Date(), observation: null }, 'APORTE');
    const now = await this.prisma.oirsRequest.findUniqueOrThrow({ where: { id: a.requestId }, select: { status: true } });
    if (now.status === 'EN_REVISION') {
      void this.notifyOirs('oirs.revision', () => ({ subject: `Solicitud OIRS ${a.request.code} lista para su revisión`, title: 'Todas las áreas respondieron', intro: [`El caso ${a.request.code} tiene todos los aportes.`], steps: ['Revise los aportes, redacte la respuesta final y apruébela para enviarla.'], button: { label: 'Abrir el caso', to: `/oirs/casos/${a.requestId}` } }));
    }
    return this.detail(u, a.requestId);
  }
  async annul(u: AuthUser, assignmentId: string, body: unknown) {
    this.requireOirs(u);
    const b = parse(annulBody, body);
    const a = await this.prisma.oirsAssignment.findUnique({ where: { id: assignmentId }, include: { request: true } });
    if (!a) throw fail(404, 'NO_ENCONTRADA', 'No se encontró la derivación.');
    if (!(ACTIVE_ASSIGNMENT as readonly string[]).includes(a.status) || a.request.status === 'CERRADA') throw fail(409, 'TRANSICION_INVALIDA', 'Esta derivación ya no está vigente.');
    await this.prisma.$transaction(async (tx) => {
      await tx.oirsAssignment.update({ where: { id: a.id }, data: { status: 'ANULADA', returnReason: b.reason } });
      await this.ev(tx, a.requestId, { id: u.id, label: u.fullName }, 'ANULACION', b.reason);
      await this.recompute(tx, a.requestId);
    });
    return this.detail(u, a.requestId);
  }
  async observe(u: AuthUser, id: string, body: unknown) {
    this.requireOirs(u);
    const b = parse(observeBody, body);
    const r = await this.loadRequest(id);
    guard(() => assertRequestAction('observar', r.status, r.assignments.map((a) => a.status)));
    const targets = r.assignments.filter((a) => b.assignmentIds.includes(a.id));
    if (targets.length !== b.assignmentIds.length || targets.some((a) => a.status !== 'RESPONDIDA')) throw fail(409, 'TRANSICION_INVALIDA', 'Solo se puede observar el aporte de una derivación que ya respondió.');
    await this.prisma.$transaction(async (tx) => {
      await tx.oirsAssignment.updateMany({ where: { id: { in: targets.map((t) => t.id) } }, data: { status: 'OBSERVADA', observation: b.observation } });
      await this.ev(tx, id, { id: u.id, label: u.fullName }, 'OBSERVACION', b.observation);
      await this.recompute(tx, id);
    });
    for (const t of targets) this.notify.toUser(t.assigneeId, 'oirs.observada', () => ({ subject: `OIRS observó su aporte en ${r.code}`, title: 'OIRS pide ajustar su aporte', intro: [b.observation], steps: ['Corrija su aporte y vuelva a responder.'], button: { label: 'Abrir el caso', to: `/oirs/casos/${id}` } }));
    return this.detail(u, id);
  }

  // ---------- respuesta al ciudadano ----------
  private async templateOrNull(code?: string) {
    if (!code) return null;
    await this.ensureTemplates();
    const t = await this.prisma.oirsTemplate.findFirst({ where: { code, active: true } });
    if (!t) throw fail(400, 'PLANTILLA_INVALIDA', 'La plantilla elegida no existe o está inactiva.');
    return t.code;
  }
  async directResponse(u: AuthUser, id: string, body: unknown) {
    this.requireOirs(u);
    const b = parse(finalBody, body);
    const r = await this.loadRequest(id);
    guard(() => assertRequestAction('responder_directo', r.status, r.assignments.map((a) => a.status)));
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { fullName: true, position: true } });
    const templateCode = await this.templateOrNull(b.templateCode);
    await this.prisma.oirsResponse.create({ data: { requestId: id, kind: 'DIRECTA', templateCode, body: b.body, signature: buildSignature([{ name: me.fullName, position: me.position }]), authorId: u.id } });
    await this.ev(this.prisma, id, { id: u.id, label: u.fullName }, 'RESPUESTA_DIRECTA');
    await this.audit.record({ actorId: u.id, action: 'oirs.direct', entity: 'OirsRequest', entityId: id });
    await this.dispatch(id, { id: u.id, label: u.fullName });
    return this.detail(u, id);
  }
  async approve(u: AuthUser, id: string, body: unknown) {
    this.requireOirs(u);
    const b = parse(finalBody, body);
    const r = await this.loadRequest(id);
    guard(() => assertRequestAction('aprobar', r.status, r.assignments.map((a) => a.status)));
    const active = await this.prisma.oirsAssignment.findMany({ where: { requestId: id, status: { in: [...ACTIVE_ASSIGNMENT] } }, orderBy: { seq: 'asc' }, include: { assignee: { select: { fullName: true, position: true } } } });
    const templateCode = await this.templateOrNull(b.templateCode);
    await this.prisma.oirsResponse.create({ data: { requestId: id, kind: 'CONSOLIDADA', templateCode, body: b.body, signature: buildSignature(active.map((a) => ({ name: a.assignee.fullName, position: a.assignee.position }))), authorId: u.id } });
    await this.ev(this.prisma, id, { id: u.id, label: u.fullName }, 'APROBACION');
    await this.audit.record({ actorId: u.id, action: 'oirs.approve', entity: 'OirsRequest', entityId: id });
    await this.dispatch(id, { id: u.id, label: u.fullName });
    return this.detail(u, id);
  }
  async retrySend(u: AuthUser, id: string) {
    this.requireOirs(u);
    const r = await this.loadRequest(id);
    guard(() => assertRequestAction('reintentar_envio', r.status, r.assignments.map((a) => a.status)));
    await this.dispatch(id, { id: u.id, label: u.fullName });
    return this.detail(u, id);
  }
  /**
   * Envía la última respuesta al ciudadano. Si el correo falla, el caso queda en ERROR_ENVIO (no se cierra) y se puede reintentar.
   * Con entrega presencial no se envía el contenido: se avisa que el documento está listo para retiro.
   */
  private async dispatch(id: string, actor: Actor) {
    const r = await this.prisma.oirsRequest.findUniqueOrThrow({ where: { id } });
    const resp = await this.prisma.oirsResponse.findFirstOrThrow({ where: { requestId: id, status: { in: ['PREPARADA', 'ERROR_ENVIO'] } }, orderBy: { createdAt: 'desc' } });
    const presencial = r.deliveryMode === 'PRESENCIAL';
    const paragraphs = presencial
      ? ['Su respuesta está lista y se entrega en forma presencial, porque incluye información que requiere verificar su identidad.', 'Puede retirarla en la oficina de la OIRS, presentando su cédula de identidad.']
      : [...resp.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean), ...resp.signature.split('\n')];
    const sent = await this.mailCitizen(r.email, r.name, { subject: `Respuesta a su solicitud ${r.code}`, title: presencial ? 'Su respuesta está lista para retiro' : 'Respuesta a su solicitud', intro: paragraphs, items: [`Número: ${r.code}`], footer: 'Puede consultar el estado de su solicitud en la página de la OIRS, con su código de seguimiento.' });
    if (sent.ok) {
      await this.prisma.$transaction(async (tx) => {
        await tx.oirsResponse.update({ where: { id: resp.id }, data: { status: 'ENVIADA', sentAt: new Date(), sendError: null } });
        await tx.oirsRequest.update({ where: { id }, data: { status: 'CERRADA', closedAt: new Date() } });
        await this.ev(tx, id, actor, 'ENVIO', presencial ? 'Aviso de retiro presencial' : 'Respuesta enviada por correo');
      });
      return;
    }
    const reason = sent.reason === 'domain' ? 'El correo no está permitido en este ambiente.' : sent.reason === 'smtp' ? 'El correo saliente no está configurado.' : 'El servidor de correo no aceptó el mensaje.';
    await this.prisma.$transaction(async (tx) => {
      await tx.oirsResponse.update({ where: { id: resp.id }, data: { status: 'ERROR_ENVIO', sendError: reason } });
      await tx.oirsRequest.update({ where: { id }, data: { status: 'ERROR_ENVIO' } });
      await this.ev(tx, id, actor, 'ERROR_ENVIO', reason);
    });
  }
  async markDelivered(u: AuthUser, id: string, body: unknown) {
    this.requireOirs(u);
    const b = parse(deliveredBody, body);
    const r = await this.loadRequest(id);
    if (r.deliveryMode !== 'PRESENCIAL' || r.deliveryStatus !== 'PENDIENTE_RETIRO') throw fail(409, 'TRANSICION_INVALIDA', 'Este caso no tiene un retiro presencial pendiente.');
    await this.prisma.oirsRequest.update({ where: { id }, data: { deliveryStatus: 'ENTREGADA' } });
    await this.ev(this.prisma, id, { id: u.id, label: u.fullName }, 'ENTREGA_PRESENCIAL', b.note);
    return this.detail(u, id);
  }
}
