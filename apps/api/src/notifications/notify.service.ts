import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { loadEnv } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { MailConfig, MailSpacing, sendMailSpaced } from './mailer';
import { openSecret } from './secretbox';

/** Contenido de un aviso. Se arma con el diseño institucional en HTML y en texto plano. */
export interface Notice {
  subject: string;
  title: string;
  /** Párrafos introductorios. */
  intro: string[];
  /** Texto citado del mensaje (por ejemplo, la respuesta de la mesa de ayuda). Respeta los saltos de línea. */
  quote?: string;
  /** Lista destacada (días, solicitudes...). */
  items?: string[];
  /** Pasos a seguir, numerados. */
  steps?: string[];
  button?: { label: string; to: string };
  /** Texto destacado en rojo (observación de un rechazo, plazo vencido). */
  alert?: string;
  /** Pie del aviso. Por defecto remite a la Mesa de ayuda (personal del Servicio); para la ciudadanía se indica otro. */
  footer?: string;
}

const NAVY = '#232d6b';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? full;

/**
 * Avisos por correo con el formato institucional. Nunca hacen fallar la operación que los origina:
 * se encolan, se envían de a uno y cada resultado queda en la auditoría (mail.sent, mail.skipped, mail.failed).
 * Solo se envían a correos de los dominios institucionales (MAIL_ALLOWED_DOMAINS, por defecto slepvalparaiso.cl).
 */
@Injectable()
export class NotifyService {
  private readonly log = new Logger('Correo');
  /** Una cola por casilla de envío: los avisos de una misma casilla salen de a uno; las sedes con casilla propia envían en paralelo. */
  private queues = new Map<string, Promise<void>>();
  constructor(private readonly prisma: PrismaService) {}

  config(): MailConfig | null {
    const env = loadEnv();
    if (!env.SMTP_HOST?.trim() || !env.SMTP_USER || !env.SMTP_PASS) return null;
    return { host: env.SMTP_HOST.trim(), port: env.SMTP_PORT, user: env.SMTP_USER, pass: env.SMTP_PASS, from: env.MAIL_FROM?.trim() || env.SMTP_USER };
  }
  /** Casilla propia de una sede (clave de aplicación descifrada), o null si no tiene o no se puede abrir. Usa el mismo servidor SMTP que la casilla general. */
  async siteConfig(siteId: string): Promise<MailConfig | null> {
    const env = loadEnv();
    const host = env.SMTP_HOST?.trim();
    if (!host) return null;
    const s = await this.prisma.attendanceSite.findUnique({ where: { id: siteId }, select: { mailUser: true, mailPassEnc: true, mailFromName: true } });
    if (!s?.mailUser || !s.mailPassEnc) return null;
    try {
      const from = s.mailFromName ? `${s.mailFromName} <${s.mailUser}>` : s.mailUser;
      return { host, port: env.SMTP_PORT, user: s.mailUser, pass: openSecret(s.mailPassEnc), from };
    } catch {
      this.log.warn(`La clave de la casilla de la sede ${siteId} no se pudo abrir (¿cambió MAIL_SECRET_KEY?): se usa la casilla general.`);
      return null;
    }
  }
  /** Espera aleatoria entre avisos (MAIL_SPACING_MIN_S y MAIL_SPACING_MAX_S). */
  spacing(): MailSpacing {
    const env = loadEnv();
    const min = Math.min(env.MAIL_SPACING_MIN_S, env.MAIL_SPACING_MAX_S);
    return { minMs: min * 1000, maxMs: Math.max(env.MAIL_SPACING_MIN_S, env.MAIL_SPACING_MAX_S) * 1000 };
  }
  /** Solo correos de los dominios institucionales (MAIL_ALLOWED_DOMAINS). */
  isInstitutional(email: string) {
    const domains = (loadEnv().MAIL_ALLOWED_DOMAINS ?? ['slepvalparaiso.cl']);
    const d = email.split('@')[1]?.toLowerCase() ?? '';
    return domains.some((x) => d === x || d.endsWith(`.${x}`));
  }

  /** Diseño institucional: franja azul y roja, encabezado azul con el logo, cuerpo, pasos, botón y pie del Servicio. */
  render(name: string, n: Notice) {
    const env = loadEnv();
    const base = env.APP_BASE_URL.replace(/\/$/, '');
    const qa = env.DEPLOYMENT_ENV !== 'production';
    const subject = `${qa ? '[QA] ' : ''}${n.subject}`;
    const link = (to: string) => (to.startsWith('http') ? to : `${base}${to}`);
    const text = [
      `${n.title}`, '', `Hola ${firstName(name)}:`, '', ...n.intro, '',
      ...(n.quote ? [...n.quote.split('\n').map((l) => `  > ${l}`), ''] : []),
      ...(n.items?.length ? [...n.items.map((i) => `  - ${i}`), ''] : []),
      ...(n.alert ? [n.alert, ''] : []),
      ...(n.steps?.length ? ['Qué debes hacer:', ...n.steps.map((s, i) => `  ${i + 1}. ${s}`), ''] : []),
      ...(n.button ? [`${n.button.label}: ${link(n.button.to)}`, ''] : []),
      ...(qa ? ['Ambiente de pruebas (QA): los datos de este aviso no tienen validez.', ''] : []),
      'Servicio Local de Educación Pública Valparaíso · SLEP Digital',
      `Aviso automático: no respondas este correo. ${n.footer ?? 'Si tienes dudas, usa la Mesa de ayuda de la plataforma.'}`,
    ].join('\n');
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef1f5;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f5"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden">
<tr><td style="height:4px;line-height:4px;font-size:0;background:#0f69b4;width:50%">&nbsp;</td><td style="height:4px;line-height:4px;font-size:0;background:#eb3c46;width:50%">&nbsp;</td></tr>
<tr><td colspan="2" style="background:${NAVY};padding:18px 24px">
<img src="${esc(base)}/logos/slep-valparaiso-blanco.png" alt="Servicio Local de Educación Pública Valparaíso" height="40" style="display:block;height:40px;border:0">
<div style="color:#ffffff;font-size:13px;margin-top:8px">SLEP Digital · Plataforma institucional de gestión</div></td></tr>
${qa ? `<tr><td colspan="2" style="background:#fff4e5;color:#9a3412;font-size:13px;text-align:center;padding:8px">Ambiente de pruebas (QA): datos sin validez.</td></tr>` : ''}
<tr><td colspan="2" style="padding:24px">
<h1 style="margin:0 0 16px;font-size:20px;color:${NAVY}">${esc(n.title)}</h1>
<p style="margin:0 0 12px;font-size:15px">Hola ${esc(firstName(name))}:</p>
${n.intro.map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.5">${esc(p)}</p>`).join('')}
${n.quote ? `<div style="margin:8px 0 16px;padding:12px 16px;background:#f4f6fa;border-left:4px solid #0f69b4;font-size:14px;line-height:1.6;white-space:pre-line">${esc(n.quote)}</div>` : ''}
${n.items?.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 16px;background:#f4f6fa;border-left:4px solid ${NAVY}"><tr><td style="padding:12px 16px;font-size:14px;line-height:1.6">${n.items.map((i) => `&bull; ${esc(i)}`).join('<br>')}</td></tr></table>` : ''}
${n.alert ? `<p style="margin:0 0 16px;padding:10px 14px;background:#fdecee;border-left:4px solid #eb3c46;font-size:14px">${esc(n.alert)}</p>` : ''}
${n.steps?.length ? `<p style="margin:16px 0 6px;font-size:15px;font-weight:bold;color:${NAVY}">Qué debes hacer</p><ol style="margin:0 0 16px 20px;padding:0;font-size:14px;line-height:1.6">${n.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
${n.button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 8px"><tr><td style="background:${NAVY};border-radius:6px"><a href="${esc(link(n.button.to))}" style="display:inline-block;padding:12px 22px;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px">${esc(n.button.label)}</a></td></tr></table>
<p style="margin:8px 0 0;font-size:12px;color:#6b7280">Si el botón no funciona, copia esta dirección en tu navegador: ${esc(link(n.button.to))}</p>` : ''}
</td></tr>
<tr><td colspan="2" style="background:#f4f6fa;padding:16px 24px;font-size:12px;color:#6b7280;line-height:1.5">
<strong style="color:${NAVY}">Servicio Local de Educación Pública Valparaíso</strong> · Valparaíso | Juan Fernández<br>
Aviso automático de SLEP Digital. No respondas este correo. ${esc(n.footer ?? 'Si tienes dudas, usa la Mesa de ayuda de la plataforma.')}<br>
Ingresa siempre con tu cuenta institucional @slepvalparaiso.cl o con tu ClaveÚnica.</td></tr>
</table></td></tr></table></body></html>`;
    return { subject, text, html };
  }

  /** Encola un aviso a una persona. No espera el envío ni lanza errores. */
  toUser(userId: string, template: string, build: (name: string) => Notice, opts: { spaced?: boolean; siteId?: string } = {}) {
    const k = opts.siteId ?? 'general';
    const prev = this.queues.get(k) ?? Promise.resolve();
    this.queues.set(k, prev.then(() => this.deliver(userId, template, build, opts.spaced !== false, opts.siteId)).catch((e) => this.log.warn(`${template}: ${(e as Error).message}`)));
  }
  toUsers(ids: string[], template: string, build: (name: string) => Notice) { for (const id of [...new Set(ids)]) this.toUser(id, template, build); }
  /** Espera a que se envíe lo encolado (pruebas y scripts). */
  async flush() { await Promise.all([...this.queues.values()]); }

  private async deliver(userId: string, template: string, build: (name: string) => Notice, spaced = true, siteId?: string): Promise<void> {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, fullName: true, email: true, active: true } });
    const record = async (action: 'mail.sent' | 'mail.skipped' | 'mail.failed', extra: Record<string, string> = {}): Promise<void> => {
      await this.prisma.auditEvent.create({ data: { action, entity: 'User', entityId: userId, diff: { template, ...extra } as Prisma.InputJsonValue } });
    };
    if (!u || !u.active) return record('mail.skipped', { reason: 'inactive' });
    if (!u.email) return record('mail.skipped', { reason: 'no_email' });
    if (!this.isInstitutional(u.email)) return record('mail.skipped', { reason: 'domain' });
    const cfg = (siteId ? await this.siteConfig(siteId) : null) ?? this.config();
    if (!cfg) return record('mail.skipped', { reason: 'smtp_not_configured' });
    try {
      await sendMailSpaced(cfg, { to: u.email, ...this.render(u.fullName, build(u.fullName)) }, spaced ? this.spacing() : { minMs: 0, maxMs: 0 });
      await record('mail.sent', { sender: cfg.user });
    } catch (e) {
      await record('mail.failed', { sender: cfg.user, error: (e as Error).message.slice(0, 160) });
    }
  }
}

@Global()
@Module({ providers: [NotifyService], exports: [NotifyService] })
export class MailModule {}
