/**
 * Marcaje de asistencia de la administración central: entradas y salidas que elige la persona (varias al día), desde las tabletas de la oficina
 * (RUN y PIN) o desde el celular (QR dinámico de la tableta, sesión iniciada y geocerca de la sede).
 * Las marcas no se editan ni se borran; se encadenan con una huella. Ver docs/marcaje-asistencia.md.
 */
import {
  BadRequestException, Body, Controller, Get, Headers, HttpCode, HttpException, Injectable, Logger, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, Res, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { isSchoolOnly, isValidRun, normalizeRun } from '@slep/shared';
import type { Request, Response } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser, CurrentUser, Public } from '../auth/auth';
import { RequireModule } from '../catalog/modules.module';
import { parse } from '../common/zod';
import { loadEnv } from '../config/env';
import { maskRun } from '../documents/signature-common';
import { NotifyService } from '../notifications/notify.service';
import { receiptNotice } from './marcaje.receipt';
import { phoneCode } from './marcaje.rules';
import { Prisma } from '@prisma/client';
import { sendMail } from '../notifications/mailer';
import { sealSecret } from '../notifications/secretbox';
import { PrismaService } from '../prisma/prisma.service';
import { parseCsv } from '../users/csv';
import {
  Kind, repeatMessage, PIN_LOCK_MINUTES, bulkPinProblem, initialPinFromRun, pinAuthMethod, runPinAllowed, PIN_MAX_FAILS, QR_ROTATE_SECONDS, checkPin, checkSequence, clientKey, csvCell, evaluateGeofence, formatDeviceCode, hashDeviceToken, hashPhoneKey, hashPin, MAX_PHONES, markHash, newDeviceToken, normalizeDeviceCode, phoneDecision, PHONE_KEY_RE, nextKind, pinProblem, santiagoDay, santiagoTime, santiagoToDate, signQr, verifyQr,
} from './marcaje.rules';

/** Sede inicial: Blanco 937, Valparaíso. La administración puede ajustar el punto central y los radios. */
export const DEFAULT_SITE = { name: 'Blanco 937, Valparaíso', lat: -33.040410790736296, lng: -71.62572358824164, radiusM: 100, accuracyTolM: 50, maxAccuracyM: 150, minIntervalMin: 5 };
const dateOnly = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const kindEnum = z.enum(['ENTRADA', 'SALIDA']);
const MESSAGES: Record<string, string> = {
  YA_TIENE_ENTRADA: 'Ya registró su entrada de hoy.', YA_TIENE_SALIDA: 'Ya registró su entrada y su salida de hoy.', SALIDA_SIN_ENTRADA: 'Primero debe registrar su entrada.',
  INTERVALO_MINIMO: 'Es muy pronto para registrar esta marca.', QR_INVALIDO: 'El código QR no es válido. Escanee el que muestra la tableta.', QR_VENCIDO: 'El código QR venció. Escanee de nuevo el que muestra la tableta.',
  FUERA_DEL_AREA: 'Está fuera del área del Servicio: no se puede registrar la marca desde el celular.', PRECISION_INSUFICIENTE: 'El celular no logra ubicarlo con suficiente precisión. Intente de nuevo, salga a un lugar abierto o use la tableta.',
};
const fail = (status: number, code: string, message?: string, extra: object = {}) => new HttpException({ code, message: message ?? MESSAGES[code] ?? code, ...extra }, status);

const pinBody = z.object({ pin: z.string() });
const kioskMark = z.object({ run: z.string().trim().min(3).max(14), pin: z.string().regex(/^\d{6}$/, 'El PIN son 6 dígitos'), kind: kindEnum });
const qrMark = z.object({ token: z.string().min(10).max(600), kind: kindEnum, lat: z.number(), lng: z.number(), accuracy: z.number().nullable().optional(), phoneKey: z.string().max(80).optional() });
const phoneBody = z.object({ key: z.string().regex(PHONE_KEY_RE, 'Clave de celular no válida'), name: z.string().trim().min(2, 'Escriba un nombre para este celular').max(40) });
const phoneDay = (d: Date) => d.toLocaleDateString('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-');
/** Casilla propia de la sede: correo, nombre visible y clave de aplicación (vacía = no cambiarla; null en el correo = quitar la casilla). */
const siteMail = {
  mailUser: z.string().trim().toLowerCase().email('El correo de la casilla no es válido').max(120).nullable().optional(),
  mailFromName: z.string().trim().max(80).regex(/^[^<>"\r\n]*$/, 'El nombre visible no puede llevar < > ni comillas').nullable().optional(),
  mailPass: z.string().max(80).nullable().optional(),
};
const siteBody = z.object({ ...siteMail, receiptEmail: z.boolean().optional(),
  name: z.string().trim().min(3).max(120), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), radiusM: z.number().int().min(20).max(1000), accuracyTolM: z.number().int().min(0).max(200),
  maxAccuracyM: z.number().int().min(20).max(1000), minIntervalMin: z.number().int().min(0).max(240), active: z.boolean(), kioskPinEnabled: z.boolean().optional(),
});
/** Alta de una sede: solo nombre y ubicación son obligatorios; el resto toma los valores por defecto. */
const siteCreate = siteBody.partial({ radiusM: true, accuracyTolM: true, maxAccuracyM: true, minIntervalMin: true, active: true });
const reviewBody = z.object({ result: z.enum(['CONFORME', 'OBJETADA']), reason: z.string().trim().min(5, 'Explique el motivo (mínimo 5 caracteres)').max(500) });
const deviceBody = z.object({ siteId: z.string().uuid(), name: z.string().trim().min(3).max(80) });
const manualBody = z.object({ userId: z.string().uuid(), kind: kindEnum, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/), reason: z.string().trim().min(10, 'Explique el motivo (mínimo 10 caracteres)').max(500) });
export const EXPORT_COLUMNS = ['run', 'nombre', 'fecha', 'entrada', 'salida', 'minutos', 'estado', 'via_entrada', 'via_salida', 'celular_entrada', 'celular_salida'] as const;
/** Minutos de diferencia dentro de los cuales un mismo celular marcando por dos personas es una alerta. */
const SHARED_PHONE_ALERT_MIN = 10;
const EXPORT_LABEL: Record<(typeof EXPORT_COLUMNS)[number], string> = { run: 'RUN', nombre: 'Nombre', fecha: 'Fecha', entrada: 'Entrada', salida: 'Salida', minutos: 'Minutos', estado: 'Estado', via_entrada: 'Vía de entrada', via_salida: 'Vía de salida', celular_entrada: 'Celular de entrada', celular_salida: 'Celular de salida' };

interface Ctx { ip?: string; userAgent?: string }

@Injectable()
export class MarcajeService {
  private readonly failures = new Map<string, { n: number; reset: number }>();
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly notify: NotifyService) {}
  private isAdmin(u: AuthUser) { return u.roles.includes('GESTION_PERSONAS') || u.roles.includes('ADMIN_PLATAFORMA'); }
  private secret() { return loadEnv().SESSION_SECRET; }

  // ---------- Registro de una marca ----------
  /** Aplica la secuencia del día, encadena la huella y guarda. Nada se edita después. */
  private async register(p: { userId: string; kind: Kind; channel: 'TABLETA' | 'QR' | 'MANUAL'; deviceId?: string; siteId?: string; authMethod: string; status?: string; geo?: string; distanceM?: number | null; accuracyM?: number | null; clientKey?: string; phoneKeyHash?: string | null; note?: string; at?: Date; minIntervalMin: number }) {
    const at = p.at ?? new Date();
    const day = santiagoDay(at);
    const marks = await this.prisma.attendanceMark.findMany({ where: { userId: p.userId, day: dateOnly(day) }, select: { kind: true, at: true } });
    const seq = checkSequence(p.kind, marks, at, p.minIntervalMin);
    if (!seq.ok) throw fail(409, seq.code, seq.code === 'INTERVALO_MINIMO' ? `Es muy pronto para registrar esta marca: espere ${seq.minutesLeft} minuto(s) desde la anterior.` : undefined);
    const repeatText = seq.repeat ? repeatMessage(p.kind, seq.repeat) : null;
    const note = [p.note, repeatText ? `Repetida: ${repeatText}` : null].filter(Boolean).join(' · ') || undefined;
    const last = await this.prisma.attendanceMark.findFirst({ where: { userId: p.userId }, orderBy: { at: 'desc' }, select: { hash: true } });
    const status = p.status ?? 'VALIDA';
    const hash = markHash({ prevHash: last?.hash ?? null, userId: p.userId, kind: p.kind, at, channel: p.channel, deviceId: p.deviceId ?? null, siteId: p.siteId ?? null, authMethod: p.authMethod, status });
    const created = await this.prisma.attendanceMark.create({
      data: { userId: p.userId, kind: p.kind, at, day: dateOnly(day), channel: p.channel, deviceId: p.deviceId, siteId: p.siteId, authMethod: p.authMethod, status, geo: p.geo, distanceM: p.distanceM ?? null, accuracyM: p.accuracyM ?? null, clientKey: p.clientKey, phoneKeyHash: p.phoneKeyHash ?? null, note, prevHash: last?.hash ?? null, hash },
    });
    void this.sendReceipt(created, repeatText).catch((e) => new Logger('Marcaje').warn(`comprobante: ${(e as Error).message}`)); // el comprobante nunca frena ni hace fallar la marca
    return { ...created, repeatText };

  }
  /**
   * Comprobante por correo de una marca automática (celular o tableta; no las de contingencia). Lo activa o apaga Gestión de Personas en la sede.
   * Tiene un tope en 24 horas: la casilla de Google permite 2.000 correos por día y los comprobantes no deben dejar sin cupo a los demás avisos.
   */
  private async sendReceipt(m: { userId: string; kind: string; at: Date; hash: string; channel: string; status: string; siteId: string | null; authMethod: string; note: string | null }, repeatText: string | null = null) {
    if (m.channel === 'MANUAL' || !m.siteId) return;
    const site = await this.prisma.attendanceSite.findUnique({ where: { id: m.siteId }, select: { name: true, receiptEmail: true, mailUser: true } });
    if (!site || (!site.receiptEmail && !repeatText)) return; // una marca repetida se avisa siempre, aunque la sede no envíe comprobantes
    const cap = loadEnv().MARCAJE_RECEIPT_MAX_24H;
    // El tope es por casilla: la de la sede (si tiene) o la general. Los envíos anteriores sin casilla registrada se cuentan en la general.
    const own = site.mailUser ? await this.notify.siteConfig(m.siteId) : null;
    const sender = own?.user ?? this.notify.config()?.user ?? '';
    const since = new Date(Date.now() - 24 * 3_600_000);
    const [row] = await this.prisma.$queryRaw<{ n: bigint }[]>(Prisma.sql`SELECT count(*)::bigint AS n FROM "AuditEvent" WHERE action = 'mail.sent' AND "at" >= ${since} AND diff->>'template' = 'marca_comprobante' AND (diff->>'sender' = ${sender}${own ? Prisma.empty : Prisma.sql` OR diff->>'sender' IS NULL`})`);
    const sent = Number(row?.n ?? 0);
    if (sent >= cap) {
      await this.prisma.auditEvent.create({ data: { action: 'mail.skipped', entity: 'User', entityId: m.userId, diff: { template: 'marca_comprobante', reason: 'tope_diario' } } });
      return;
    }
    this.notify.toUser(m.userId, 'marca_comprobante', () => receiptNotice(m, site.name, repeatText), { spaced: false, siteId: m.siteId });
  }
  /** geo: DENTRO (celular dentro de la geocerca) | NA (tableta, punto fijo). distanceM y accuracyM son aproximados; nunca hay coordenadas. */
  private markView(m: { kind: string; at: Date; channel: string; status: string; geo?: string | null; distanceM?: number | null; accuracyM?: number | null }) {
    return { kind: m.kind, at: m.at.toISOString(), time: santiagoTime(m.at), channel: m.channel, status: m.status, geo: m.geo ?? null, distanceM: m.distanceM ?? null, accuracyM: m.accuracyM ?? null };
  }

  // ---------- Tableta ----------
  private async deviceOf(token: string | undefined) {
    if (!token) throw fail(401, 'TABLETA_NO_AUTORIZADA', 'Esta tableta no está inscrita.');
    const find = (t: string) => this.prisma.attendanceDevice.findUnique({ where: { tokenHash: hashDeviceToken(t) }, include: { site: true } });
    // Primero tal cual (códigos antiguos); si no, como se escribe a mano: sin guiones ni espacios y en mayúsculas.
    const d = (await find(token.trim())) ?? (await find(normalizeDeviceCode(token)));
    if (!d || !d.active || !d.site.active) throw fail(401, 'TABLETA_NO_AUTORIZADA', 'Esta tableta no está inscrita o fue desactivada.');
    if (!d.lastSeenAt || Date.now() - d.lastSeenAt.getTime() > 60_000) await this.prisma.attendanceDevice.update({ where: { id: d.id }, data: { lastSeenAt: new Date() } });
    return d;
  }
  async kioskQr(token: string | undefined) {
    const d = await this.deviceOf(token);
    const url = `${loadEnv().APP_BASE_URL.replace(/\/$/, '')}/marcar?t=${encodeURIComponent(signQr(this.secret(), d.id))}`;
    return { url, image: await QRCode.toDataURL(url, { margin: 1, width: 420, errorCorrectionLevel: 'M' }), rotateSeconds: QR_ROTATE_SECONDS, serverNow: new Date().toISOString(), siteName: d.site.name, deviceName: d.name, pinEnabled: d.site.kioskPinEnabled };
  }
  private throttle(deviceId: string) {
    const now = Date.now();
    const f = this.failures.get(deviceId);
    if (f && f.reset > now && f.n >= 20) throw fail(429, 'DEMASIADOS_INTENTOS', 'Demasiados intentos fallidos en esta tableta. Espere un minuto.');
  }
  private noteFailure(deviceId: string) {
    const now = Date.now();
    const f = this.failures.get(deviceId);
    this.failures.set(deviceId, f && f.reset > now ? { n: f.n + 1, reset: f.reset } : { n: 1, reset: now + 60_000 });
  }
  async kioskMark(token: string | undefined, raw: unknown) {
    const d = await this.deviceOf(token);
    this.throttle(d.id);
    if (!d.site.kioskPinEnabled) throw fail(403, 'PIN_DESACTIVADO', 'En esta tableta el marcaje con PIN está desactivado. Marque con el código QR desde su celular, con ClaveÚnica.');
    const b = parse(kioskMark, raw);
    const generic = () => fail(401, 'CREDENCIALES', 'RUN o PIN incorrectos. Si aún no creó su PIN, créelo en «Marcar asistencia» desde su computador o celular.');
    const run = isValidRun(b.run) ? normalizeRun(b.run) : null;
    const user = run ? await this.prisma.user.findUnique({ where: { run }, include: { attendancePin: true, roles: true } }) : null;
    const pin = user?.attendancePin ?? null;
    if (pin?.lockedUntil && pin.lockedUntil > new Date()) throw fail(429, 'PIN_BLOQUEADO', `Su PIN está bloqueado por intentos fallidos. Intente de nuevo en unos minutos o pida a Gestión de Personas que lo restablezca.`);
    const ok = await checkPin(b.pin, pin?.pinHash ?? null);
    const allowed = !!user && user.active && !isSchoolOnly(user.roles.map((r) => r.role));
    if (!ok || !user || !allowed) {
      this.noteFailure(d.id);
      if (user && pin) {
        const fails = pin.failedCount + 1;
        if (!ok) await this.audit.record({ actorId: user.id, action: 'marcaje.pin.failed', entity: 'AttendancePin', entityId: pin.id, diff: { deviceId: d.id } });
        await this.prisma.attendancePin.update({ where: { id: pin.id }, data: fails >= PIN_MAX_FAILS ? { failedCount: 0, lockedUntil: new Date(Date.now() + PIN_LOCK_MINUTES * 60_000) } : { failedCount: fails } });
        if (fails >= PIN_MAX_FAILS) await this.audit.record({ actorId: user.id, action: 'marcaje.pin.locked', entity: 'AttendancePin', entityId: pin.id, diff: { deviceId: d.id } });
      }
      throw generic();
    }
    if (pin!.failedCount || pin!.lockedUntil) await this.prisma.attendancePin.update({ where: { id: pin!.id }, data: { failedCount: 0, lockedUntil: null } });
    const m = await this.register({ userId: user.id, kind: b.kind, channel: 'TABLETA', deviceId: d.id, siteId: d.siteId, authMethod: pinAuthMethod(pin!.initial), geo: 'NA', minIntervalMin: d.site.minIntervalMin });
    return { name: user.fullName, kind: m.kind, at: m.at.toISOString(), time: santiagoTime(m.at), message: `${m.kind === 'ENTRADA' ? 'Entrada' : 'Salida'} registrada a las ${santiagoTime(m.at)}.`, repeatNotice: m.repeatText, notice: pin!.initial ? 'Su PIN es inicial. Cree el suyo en «Marcar asistencia», desde su computador o celular.' : null };
  }

  // ---------- Celular ----------
  private authLabel(u: AuthUser) { return u.authMethod === 'claveunica' ? `claveunica:${loadEnv().CLAVEUNICA_ENV}` : u.authMethod === 'google' ? 'google:workspace' : 'dev-simulado'; }
  async markByQr(u: AuthUser, ctx: Ctx, raw: unknown) {
    const b = parse(qrMark, raw);
    if (u.authMethod !== 'dev' && !loadEnv().MARCAJE_ALLOWED_METHODS.includes(u.authMethod)) throw fail(403, 'METODO_NO_PERMITIDO', 'Para marcar use su ClaveÚnica. Cierre esta sesión e ingrese con ClaveÚnica.');
    const reject = async (code: string, extra: object = {}, status = 422) => {
      await this.audit.record({ actorId: u.id, action: 'marcaje.rejected', entity: 'AttendanceMark', diff: { code, ...extra } });
      return fail(status, code, undefined, extra);
    };
    const q = verifyQr(this.secret(), b.token, Date.now(), loadEnv().MARCAJE_QR_TTL_SECONDS * 1000);
    if (!q.ok) throw await reject(q.code);
    const device = await this.prisma.attendanceDevice.findUnique({ where: { id: q.payload.d }, include: { site: true } });
    if (!device || !device.active || !device.site.active) throw await reject('QR_INVALIDO');
    const geo = evaluateGeofence(device.site, { lat: b.lat, lng: b.lng, accuracy: b.accuracy ?? null });
    if (geo.result === 'SIN_PRECISION') throw await reject('PRECISION_INSUFICIENTE', { accuracyM: geo.accuracyM });
    if (geo.result === 'FUERA') throw await reject('FUERA_DEL_AREA', { distanceM: geo.distanceM, accuracyM: geo.accuracyM });
    const kind = b.kind;
    // Celular de confianza: no bloquea; si no coincide, la marca queda observada y se le avisa a la persona.
    const key = b.phoneKey && PHONE_KEY_RE.test(b.phoneKey) ? b.phoneKey : null;
    const keyHash = key ? hashPhoneKey(key) : null;
    const mine = await this.prisma.attendancePhone.findMany({ where: { userId: u.id, active: true }, select: { id: true, keyHash: true } });
    const usedByOthers = !!keyHash && (await this.prisma.attendancePhone.count({ where: { keyHash, active: true, userId: { not: u.id } } })) > 0;
    const phone = phoneDecision({ hasKey: !!keyHash, mineActive: mine.length, matchesMine: !!keyHash && mine.some((x) => x.keyHash === keyHash), usedByOthers });
    const m = await this.register({
      userId: u.id, kind, channel: 'QR', deviceId: device.id, siteId: device.siteId, authMethod: this.authLabel(u), geo: 'DENTRO', distanceM: geo.distanceM, accuracyM: geo.accuracyM,
      clientKey: clientKey(ctx.ip, ctx.userAgent), phoneKeyHash: keyHash, minIntervalMin: device.site.minIntervalMin, ...(phone.observed ? { status: 'OBSERVADA', note: `Observada: ${phone.observed}` } : {}),
    });
    // El primer celular con que marca la persona queda registrado como su celular (se puede renombrar o quitar en «Marcar asistencia»).
    let registered = false;
    if (phone.check === 'PRIMERO' && keyHash) {
      const p = await this.prisma.attendancePhone.upsert({ where: { userId_keyHash: { userId: u.id, keyHash } }, update: { active: true, lastUsedAt: m.at }, create: { userId: u.id, keyHash, name: `Celular registrado el ${phoneDay(m.at)}`, lastUsedAt: m.at } });
      await this.audit.record({ actorId: u.id, action: 'marcaje.phone.register', entity: 'AttendancePhone', entityId: p.id, diff: { automatic: true } });
      registered = true;
    } else if (phone.check === 'COINCIDE' && keyHash) {
      await this.prisma.attendancePhone.updateMany({ where: { userId: u.id, keyHash }, data: { lastUsedAt: m.at } });
    }
    const label = `${m.kind === 'ENTRADA' ? 'Entrada' : 'Salida'} registrada a las ${santiagoTime(m.at)}.`;
    return {
      kind: m.kind, at: m.at.toISOString(), time: santiagoTime(m.at), message: label, repeatNotice: m.repeatText, phoneRegistered: registered,
      observation: phone.observed ? `Su marca quedó observada: ${phone.observed}. Gestión de Personas la revisará. Si cambió de celular, regístrelo en «Marcar asistencia».` : null,
    };
  }
  /**
   * Marca con ClaveÚnica desde la tableta de la oficina (para quien olvidó el celular). La persona ingresó con su ClaveÚnica en la tableta;
   * el código secreto del equipo reemplaza a la ubicación (la tableta está dentro de la sede). La pantalla cierra la sesión apenas termina.
   */
  async markFromTablet(u: AuthUser, token: string | undefined, raw: unknown) {
    const b = parse(z.object({ kind: kindEnum }), raw);
    if (u.authMethod !== 'dev' && !loadEnv().MARCAJE_ALLOWED_METHODS.includes(u.authMethod)) throw fail(403, 'METODO_NO_PERMITIDO', 'Para marcar use su ClaveÚnica. Cierre esta sesión e ingrese con ClaveÚnica.');
    const d = await this.deviceOf(token).catch(() => { throw fail(403, 'TABLETA_NO_AUTORIZADA', 'Esta tableta no está inscrita o fue desactivada.'); });
    const m = await this.register({ userId: u.id, kind: b.kind, channel: 'TABLETA', deviceId: d.id, siteId: d.siteId, authMethod: this.authLabel(u), geo: 'NA', minIntervalMin: d.site.minIntervalMin });
    return { name: u.fullName, kind: m.kind, at: m.at.toISOString(), time: santiagoTime(m.at), message: `${m.kind === 'ENTRADA' ? 'Entrada' : 'Salida'} registrada a las ${santiagoTime(m.at)}.`, repeatNotice: m.repeatText };
  }
  // ---------- Celulares de confianza ----------
  private phoneView(p: { id: string; name: string; createdAt: Date; lastUsedAt: Date | null; keyHash: string }, currentHash: string | null) {
    return { id: p.id, name: p.name, createdAt: p.createdAt.toISOString(), lastUsedAt: p.lastUsedAt?.toISOString() ?? null, current: !!currentHash && p.keyHash === currentHash };
  }
  async myPhones(u: AuthUser, key?: string) {
    const currentHash = key && PHONE_KEY_RE.test(key) ? hashPhoneKey(key) : null;
    const rows = await this.prisma.attendancePhone.findMany({ where: { userId: u.id, active: true }, orderBy: { createdAt: 'asc' } });
    return { phones: rows.map((p) => this.phoneView(p, currentHash)), max: MAX_PHONES, currentRegistered: rows.some((p) => p.keyHash === currentHash) };
  }
  /** Registra (o renombra) este celular. Hasta MAX_PHONES activos; cada alta queda en la auditoría. */
  async registerPhone(u: AuthUser, raw: unknown) {
    const b = parse(phoneBody, raw);
    const keyHash = hashPhoneKey(b.key);
    const existing = await this.prisma.attendancePhone.findUnique({ where: { userId_keyHash: { userId: u.id, keyHash } } });
    if (!existing?.active) {
      const count = await this.prisma.attendancePhone.count({ where: { userId: u.id, active: true } });
      if (count >= MAX_PHONES) throw fail(409, 'MAXIMO_CELULARES', `Ya tiene ${MAX_PHONES} celulares registrados. Quite uno para registrar este.`);
    }
    const p = await this.prisma.attendancePhone.upsert({ where: { userId_keyHash: { userId: u.id, keyHash } }, update: { name: b.name, active: true }, create: { userId: u.id, keyHash, name: b.name } });
    await this.audit.record({ actorId: u.id, action: existing?.active ? 'marcaje.phone.rename' : 'marcaje.phone.register', entity: 'AttendancePhone', entityId: p.id, diff: { name: b.name } });
    return this.myPhones(u, b.key);
  }
  async removeMyPhone(u: AuthUser, id: string, key?: string) {
    const p = await this.prisma.attendancePhone.findFirst({ where: { id, userId: u.id, active: true } });
    if (!p) throw new NotFoundException();
    await this.prisma.attendancePhone.update({ where: { id }, data: { active: false } });
    await this.audit.record({ actorId: u.id, action: 'marcaje.phone.remove', entity: 'AttendancePhone', entityId: id });
    return this.myPhones(u, key);
  }
  async userPhones(userId: string) {
    const rows = await this.prisma.attendancePhone.findMany({ where: { userId, active: true }, orderBy: { createdAt: 'asc' } });
    return rows.map((p) => this.phoneView(p, null));
  }
  async removePhone(u: AuthUser, id: string) {
    const p = await this.prisma.attendancePhone.findFirst({ where: { id, active: true } });
    if (!p) throw new NotFoundException();
    await this.prisma.attendancePhone.update({ where: { id }, data: { active: false } });
    await this.audit.record({ actorId: u.id, action: 'marcaje.phone.remove', entity: 'AttendancePhone', entityId: id, diff: { by: 'gestion_personas', userId: p.userId } });
    return this.userPhones(p.userId);
  }
  async today(u: AuthUser) {
    const day = santiagoDay(new Date());
    const [marks, pin] = await Promise.all([
      this.prisma.attendanceMark.findMany({ where: { userId: u.id, day: dateOnly(day) }, orderBy: { at: 'asc' } }),
      this.prisma.attendancePin.findUnique({ where: { userId: u.id }, select: { updatedAt: true } }),
    ]);
    return { day, serverNow: new Date().toISOString(), marks: marks.map((m) => this.markView(m)), next: nextKind(marks), hasPin: !!pin, pinUpdatedAt: pin?.updatedAt.toISOString() ?? null };
  }
  async myMarks(u: AuthUser, month?: string) {
    const ym = /^\d{4}-\d{2}$/.test(month ?? '') ? month! : santiagoDay(new Date()).slice(0, 7);
    const from = dateOnly(`${ym}-01`);
    const to = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 1));
    const rows = await this.prisma.attendanceMark.findMany({ where: { userId: u.id, day: { gte: from, lt: to } }, orderBy: { at: 'asc' } });
    const days = new Map<string, { day: string; entry?: ReturnType<MarcajeService['markView']>; exit?: ReturnType<MarcajeService['markView']> }>();
    for (const r of rows) {
      const k = r.day.toISOString().slice(0, 10);
      const e = days.get(k) ?? { day: k };
      if (r.kind === 'ENTRADA') { e.entry ??= this.markView(r); } else e.exit = this.markView(r); // el día vale por la primera entrada y la última salida
      days.set(k, e);
    }
    return { month: ym, days: [...days.values()] };
  }
  async setPin(u: AuthUser, raw: unknown) {
    const b = parse(pinBody, raw);
    const problem = pinProblem(b.pin, u.run);
    if (problem) throw new BadRequestException(problem);
    const pinHash = await hashPin(b.pin);
    await this.prisma.attendancePin.upsert({ where: { userId: u.id }, create: { userId: u.id, pinHash, initial: false }, update: { pinHash, initial: false, failedCount: 0, lockedUntil: null } });
    await this.audit.record({ actorId: u.id, action: 'marcaje.pin.set', entity: 'AttendancePin', entityId: u.id });
    return { ok: true };
  }

  // ---------- Administración ----------
  async defaults(u: AuthUser) {
    if ((await this.prisma.attendanceSite.count()) > 0) return { created: 0 };
    const s = await this.prisma.attendanceSite.create({ data: DEFAULT_SITE });
    await this.audit.record({ actorId: u.id, action: 'marcaje.site.create', entity: 'AttendanceSite', entityId: s.id, diff: { name: s.name } });
    return { created: 1 };
  }
  /** Las sedes, sin la clave de aplicación (ni siquiera cifrada): solo se informa si la casilla está configurada. */
  async sites() {
    const rows = await this.prisma.attendanceSite.findMany({ orderBy: { name: 'asc' } });
    return rows.map(({ mailPassEnc, ...s }) => ({ ...s, mailConfigured: !!(s.mailUser && mailPassEnc) }));
  }
  /** Traduce los campos de la casilla del formulario a datos de la sede. La clave se cifra; vacía, se conserva la que hay. */
  private mailData(b: { mailUser?: string | null; mailFromName?: string | null; mailPass?: string | null }, existing: { mailUser: string | null } | null) {
    const data: { mailUser?: string | null; mailFromName?: string | null; mailPassEnc?: string | null } = {};
    if (b.mailUser !== undefined) {
      if (!b.mailUser) Object.assign(data, { mailUser: null, mailFromName: null, mailPassEnc: null });
      else {
        if (!this.notify.isInstitutional(b.mailUser)) throw new BadRequestException('La casilla debe ser del dominio institucional (@slepvalparaiso.cl)');
        data.mailUser = b.mailUser;
        if (b.mailFromName !== undefined) data.mailFromName = b.mailFromName || null;
      }
    } else if (b.mailFromName !== undefined) data.mailFromName = b.mailFromName || null;
    const pass = b.mailPass?.replace(/\s+/g, '') ?? '';
    if (pass) {
      if (pass.length < 8 || pass.length > 64) throw new BadRequestException('La clave de aplicación no es válida (se copia tal cual la entrega Google)');
      if (!(data.mailUser ?? existing?.mailUser)) throw new BadRequestException('Indique el correo de la casilla junto con su clave');
      data.mailPassEnc = sealSecret(pass);
    }
    return data;
  }
  async createSite(u: AuthUser, raw: unknown) {
    const { mailUser, mailFromName, mailPass, ...b } = parse(siteCreate, raw);
    const data = this.mailData({ mailUser, mailFromName, mailPass }, null);
    const s = await this.prisma.attendanceSite.create({ data: { ...b, ...data } });
    await this.audit.record({ actorId: u.id, action: 'marcaje.site.create', entity: 'AttendanceSite', entityId: s.id, diff: { name: s.name, mailUser: data.mailUser ?? null, mailPassSet: !!data.mailPassEnc } });
    return { id: s.id };
  }
  async updateSite(u: AuthUser, id: string, raw: unknown) {
    const { mailUser, mailFromName, mailPass, ...b } = parse(siteBody, raw);
    const existing = await this.prisma.attendanceSite.findUnique({ where: { id }, select: { mailUser: true } });
    if (!existing) throw new NotFoundException();
    const data = this.mailData({ mailUser, mailFromName, mailPass }, existing);
    await this.prisma.attendanceSite.update({ where: { id }, data: { ...b, ...data } });
    await this.audit.record({ actorId: u.id, action: 'marcaje.site.update', entity: 'AttendanceSite', entityId: id, diff: { ...b, ...(mailUser !== undefined ? { mailUser: data.mailUser ?? null } : {}), ...(data.mailPassEnc !== undefined ? { mailPass: data.mailPassEnc ? 'cambiada' : 'quitada' } : {}) } });
    return { id };
  }
  /** Envía un correo de prueba a quien lo pide, desde la casilla de la sede: comprueba que la clave de aplicación funciona. */
  async mailTest(u: AuthUser, id: string) {
    const site = await this.prisma.attendanceSite.findUnique({ where: { id }, select: { name: true } });
    if (!site) throw new NotFoundException();
    const cfg = await this.notify.siteConfig(id);
    if (!cfg) throw new BadRequestException('La sede no tiene casilla propia configurada, o el servidor de correo (SMTP_HOST) no está configurado');
    const me = await this.prisma.user.findUnique({ where: { id: u.id }, select: { email: true } });
    if (!me?.email || !this.notify.isInstitutional(me.email)) throw new BadRequestException('Su usuario no tiene un correo institucional para recibir la prueba');
    try {
      await sendMail(cfg, { to: me.email, subject: `Prueba de la casilla de la sede ${site.name}`, text: `Este es un correo de prueba enviado desde ${cfg.user} para la sede ${site.name}. Si lo recibe, la clave de aplicación funciona.` });
    } catch (e) {
      await this.audit.record({ actorId: u.id, action: 'marcaje.site.mailtest', entity: 'AttendanceSite', entityId: id, diff: { ok: false } });
      throw new BadRequestException(`No se pudo enviar desde ${cfg.user}: ${(e as Error).message.slice(0, 160)}`);
    }
    await this.audit.record({ actorId: u.id, action: 'marcaje.site.mailtest', entity: 'AttendanceSite', entityId: id, diff: { ok: true } });
    return { ok: true, to: me.email, from: cfg.user };
  }
  async devices() {
    const rows = await this.prisma.attendanceDevice.findMany({ include: { site: { select: { name: true } } }, orderBy: { createdAt: 'asc' } });
    return rows.map((d) => ({ id: d.id, name: d.name, site: d.site.name, siteId: d.siteId, active: d.active, lastSeenAt: d.lastSeenAt?.toISOString() ?? null }));
  }
  async createDevice(u: AuthUser, raw: unknown) {
    const b = parse(deviceBody, raw);
    if (!(await this.prisma.attendanceSite.findUnique({ where: { id: b.siteId } }))) throw new BadRequestException('La sede no existe');
    const token = newDeviceToken();
    const d = await this.prisma.attendanceDevice.create({ data: { siteId: b.siteId, name: b.name, tokenHash: hashDeviceToken(token) } });
    await this.audit.record({ actorId: u.id, action: 'marcaje.device.create', entity: 'AttendanceDevice', entityId: d.id, diff: { name: b.name } });
    return { id: d.id, token: formatDeviceCode(token) };
  }
  async rotateDevice(u: AuthUser, id: string) {
    if (!(await this.prisma.attendanceDevice.findUnique({ where: { id } }))) throw new NotFoundException();
    const token = newDeviceToken();
    await this.prisma.attendanceDevice.update({ where: { id }, data: { tokenHash: hashDeviceToken(token) } });
    await this.audit.record({ actorId: u.id, action: 'marcaje.device.rotate', entity: 'AttendanceDevice', entityId: id });
    return { id, token: formatDeviceCode(token) };
  }
  async setDeviceActive(u: AuthUser, id: string, raw: unknown) {
    const b = parse(z.object({ active: z.boolean() }), raw);
    if (!(await this.prisma.attendanceDevice.findUnique({ where: { id } }))) throw new NotFoundException();
    await this.prisma.attendanceDevice.update({ where: { id }, data: { active: b.active } });
    await this.audit.record({ actorId: u.id, action: 'marcaje.device.active', entity: 'AttendanceDevice', entityId: id, diff: b });
    return { id };
  }
  /** Elimina una tableta creada por error: solo si está desactivada y nunca registró marcas (las marcas son evidencia y no se borran). */
  async deleteDevice(u: AuthUser, id: string) {
    const d = await this.prisma.attendanceDevice.findUnique({ where: { id } });
    if (!d) throw new NotFoundException();
    if (d.active) throw fail(409, 'TABLETA_ACTIVA', 'Desactive la tableta antes de eliminarla.');
    if (await this.prisma.attendanceMark.count({ where: { deviceId: id } })) throw fail(409, 'TABLETA_CON_MARCAS', 'La tableta tiene marcas registradas y no se puede eliminar. Déjela desactivada.');
    await this.prisma.attendanceDevice.delete({ where: { id } });
    await this.audit.record({ actorId: u.id, action: 'marcaje.device.delete', entity: 'AttendanceDevice', entityId: id, diff: { name: d.name } });
    return { id };
  }
  // ---------- Carga masiva de PIN (Gestión de Personas) ----------
  /** Planilla con las personas que pueden marcar: RUN, nombre y estado del PIN, más la columna `pin` para completar. */
  async pinTemplate(u: AuthUser) {
    const users = await this.prisma.user.findMany({ where: { active: true }, select: { run: true, fullName: true, attendancePin: { select: { initial: true } }, roles: { select: { role: true } } }, orderBy: { fullName: 'asc' } });
    const eligible = users.filter((x) => !isSchoolOnly(x.roles.map((r) => r.role)));
    const state = (x: (typeof users)[number]) => (!x.attendancePin ? 'sin PIN' : x.attendancePin.initial ? 'PIN inicial' : 'PIN propio');
    const text = ['run;nombre;estado_pin;pin', ...eligible.map((x) => [x.run, x.fullName, state(x), ''].map((c) => csvCell(c)).join(';'))].join('\r\n');
    await this.audit.record({ actorId: u.id, action: 'marcaje.pin.template', entity: 'AttendancePin', diff: { personas: eligible.length } });
    return { name: `plantilla-pin-${santiagoDay(new Date())}.csv`, text: `\uFEFF${text}\r\n` };
  }
  /**
   * Carga los PIN que deja Gestión de Personas. Con `dryRun` solo revisa. Un PIN cargado queda como «inicial» hasta que la persona cree el suyo.
   * Si la columna `pin` va vacía y se pide `useRunPin`, el PIN son los 6 primeros dígitos del RUN (solo fuera de producción).
   * Quien ya creó su propio PIN no se pisa, salvo que se pida `replaceOwn`. El PIN nunca se devuelve ni se registra.
   */
  async importPins(u: AuthUser, buf: Buffer, q: { dryRun: boolean; useRunPin: boolean; replaceOwn: boolean }) {
    const env = loadEnv().DEPLOYMENT_ENV;
    if (q.useRunPin && !runPinAllowed(env)) throw new BadRequestException('El PIN inicial armado con el RUN solo se permite en el ambiente de pruebas. En producción, cargue un PIN en la planilla.');
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1252').decode(buf); }
    const { header, rows } = parseCsv(text);
    if (!header.includes('run')) throw new BadRequestException('Falta la columna run. Descargue la planilla y úsela tal cual.');
    if (rows.length > 600) throw new BadRequestException('Máximo 600 filas por carga.');
    const col = (cells: string[], name: string) => { const i = header.indexOf(name); return i >= 0 ? (cells[i] ?? '').trim() : ''; };
    const runs = rows.map((r) => col(r.cells, 'run')).filter((x) => isValidRun(x)).map((x) => normalizeRun(x));
    const users = await this.prisma.user.findMany({ where: { run: { in: runs } }, include: { attendancePin: true, roles: true } });
    const byRun = new Map(users.map((x) => [x.run, x]));
    type Action = 'crear' | 'reemplazar' | 'sin_cambios' | 'omitida' | 'error';
    const out: { line: number; run: string; name: string; action: Action; note: string }[] = [];
    const todo: { userId: string; pin: string; derived: boolean }[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      const raw = col(r.cells, 'run');
      const row = { line: r.line, run: raw, name: '', action: 'error' as Action, note: '' };
      out.push(row);
      if (!isValidRun(raw)) { row.note = 'RUN no válido'; continue; }
      const run = normalizeRun(raw);
      row.run = maskRun(run);
      if (seen.has(run)) { row.note = 'RUN repetido en el archivo'; continue; }
      seen.add(run);
      const user = byRun.get(run);
      if (!user || !user.active) { row.note = 'No existe en la plataforma o está inactiva'; continue; }
      row.name = user.fullName;
      if (isSchoolOnly(user.roles.map((x) => x.role))) { row.note = 'Personal de establecimientos: no marca en la administración central'; continue; }
      const typed = col(r.cells, 'pin');
      const existing = user.attendancePin;
      if (existing && !existing.initial && !q.replaceOwn) { row.action = 'omitida'; row.note = 'Ya creó su propio PIN'; continue; }
      if (!typed && !q.useRunPin) { row.action = 'sin_cambios'; row.note = 'Sin PIN en la planilla'; continue; }
      let pin = typed;
      if (typed) {
        const problem = bulkPinProblem(typed, run, env);
        if (problem) { row.note = problem; continue; }
      } else {
        const derived = initialPinFromRun(run);
        if (!derived) { row.note = 'El RUN es demasiado corto para armar el PIN'; continue; }
        pin = derived;
      }
      row.action = existing ? 'reemplazar' : 'crear';
      todo.push({ userId: user.id, pin, derived: !typed });
    }
    if (!q.dryRun) {
      for (let i = 0; i < todo.length; i += 8) {
        await Promise.all(todo.slice(i, i + 8).map(async (t) => {
          const pinHash = await hashPin(t.pin);
          await this.prisma.attendancePin.upsert({ where: { userId: t.userId }, create: { userId: t.userId, pinHash, initial: true }, update: { pinHash, initial: true, failedCount: 0, lockedUntil: null } });
        }));
      }
      for (const t of todo) await this.audit.record({ actorId: u.id, action: 'marcaje.pin.load', entity: 'AttendancePin', entityId: t.userId, diff: { via: 'carga', derivadoDelRun: t.derived } });
    }
    const totals = { crear: 0, reemplazar: 0, sin_cambios: 0, omitida: 0, error: 0 };
    for (const r of out) totals[r.action] += 1;
    return { dryRun: q.dryRun, applied: !q.dryRun, rows: out, totals };
  }
  async resetPin(u: AuthUser, userId: string) {
    const pin = await this.prisma.attendancePin.findUnique({ where: { userId } });
    if (!pin) throw new NotFoundException('La persona no tiene PIN');
    await this.prisma.attendancePin.delete({ where: { userId } });
    await this.audit.record({ actorId: u.id, action: 'marcaje.pin.reset', entity: 'AttendancePin', entityId: userId });
    return { ok: true };
  }
  /** Marcas de un día por persona, con avisos: marca observada o en contingencia, y equipos de celular que marcaron por más de una persona. */
  async summary(rawDate?: string) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate ?? '') ? rawDate! : santiagoDay(new Date());
    const marks = await this.prisma.attendanceMark.findMany({ where: { day: dateOnly(date) }, include: { user: { select: { fullName: true, run: true } } }, orderBy: { at: 'asc' } });
    // Último recurso débil: misma red y navegador. Solo se usa para marcas sin clave de celular.
    const shared = new Set<string>();
    const byKey = new Map<string, Set<string>>();
    for (const m of marks) if (m.clientKey) { const s = byKey.get(m.clientKey) ?? new Set<string>(); s.add(m.userId); byKey.set(m.clientKey, s); }
    for (const [k, s] of byKey) if (s.size > 1) shared.add(k);
    // Celulares: con quién se comparte cada uno y qué revisiones tienen las marcas observadas (esto solo lo ve Gestión de Personas).
    const hashes = [...new Set(marks.map((m) => m.phoneKeyHash).filter((h): h is string => !!h))];
    const registered = hashes.length ? await this.prisma.attendancePhone.findMany({ where: { keyHash: { in: hashes }, active: true }, select: { keyHash: true, userId: true, user: { select: { fullName: true } } } }) : [];
    const reviewRows = marks.length ? await this.prisma.attendanceMarkReview.findMany({ where: { markId: { in: marks.map((m) => m.id) } }, include: { reviewer: { select: { fullName: true } } }, orderBy: { createdAt: 'desc' } }) : [];
    const lastReview = new Map<string, (typeof reviewRows)[number]>();
    for (const rv of reviewRows) if (!lastReview.has(rv.markId)) lastReview.set(rv.markId, rv);
    const what = (k: string) => (k === 'ENTRADA' ? 'entrada' : 'salida');
    const sharing = (m: (typeof marks)[number]) => {
      if (!m.phoneKeyHash) return { text: null as string | null, alert: null as string | null };
      const code = phoneCode(m.phoneKeyHash);
      const others = new Map<string, string>();
      let alert: string | null = null;
      for (const o of marks) {
        if (o.phoneKeyHash !== m.phoneKeyHash || o.userId === m.userId) continue;
        others.set(o.userId, `${o.user.fullName} (${what(o.kind)} ${santiagoTime(o.at)})`);
        const min = Math.round(Math.abs(o.at.getTime() - m.at.getTime()) / 60_000);
        if (min <= SHARED_PHONE_ALERT_MIN && !alert) alert = `ALERTA: el celular ${code} marcó por ${o.user.fullName} a las ${santiagoTime(o.at)} y por ${m.user.fullName} a las ${santiagoTime(m.at)} (${min} min de diferencia)`;
      }
      for (const r of registered) if (r.keyHash === m.phoneKeyHash && r.userId !== m.userId && !others.has(r.userId)) others.set(r.userId, `${r.user.fullName} (lo tiene registrado)`);
      return { text: others.size ? `Celular ${code} también usado por ${[...others.values()].join(', ')}` : null, alert };
    };
    type AdminMarkView = ReturnType<MarcajeService['markView']> & { id: string; phone: string | null; review: { by: string; at: string; result: string; reason: string } | null };
    const adminView = (m: (typeof marks)[number]): AdminMarkView => {
      const rv = lastReview.get(m.id);
      return { ...this.markView(m), id: m.id, phone: m.phoneKeyHash ? phoneCode(m.phoneKeyHash) : null, review: rv ? { by: rv.reviewer.fullName, at: rv.createdAt.toISOString(), result: rv.result, reason: rv.reason } : null };
    };
    const rows = new Map<string, { userId: string; name: string; run: string; entry?: AdminMarkView; exit?: AdminMarkView; all: AdminMarkView[]; minutes: number | null; flags: string[] }>();
    for (const m of marks) {
      const r = rows.get(m.userId) ?? { userId: m.userId, name: m.user.fullName, run: maskRun(m.user.run), all: [], minutes: null, flags: [] };
      const view = adminView(m);
      r.all.push(view); // todas las marcas del día, en orden
      if (m.kind === 'ENTRADA') r.entry ??= view; else r.exit = view; // primera entrada y última salida del día
      if (m.note?.includes('Repetida:')) r.flags.push(`Marca repetida (${m.kind === 'ENTRADA' ? 'entrada' : 'salida'} ${santiagoTime(m.at)}): ${m.note.slice(m.note.indexOf('Repetida:') + 10)}`);
      const rv = lastReview.get(m.id);
      if (m.status === 'CONTINGENCIA') r.flags.push('Marca de contingencia');
      if (m.authMethod === 'pin-inicial') r.flags.push('PIN inicial sin cambiar');
      if (m.status === 'OBSERVADA') r.flags.push(rv ? `Observada, revisada por ${rv.reviewer.fullName}: ${rv.result === 'CONFORME' ? 'conforme' : 'objetada'} (${rv.reason})` : m.note ? `Marca observada (${m.note.replace(/^Observada: /, '').split(' · ')[0]})` : 'Marca observada');
      const sh = sharing(m);
      if (sh.text) r.flags.push(sh.text);
      if (sh.alert) r.flags.push(sh.alert);
      if (!m.phoneKeyHash && m.clientKey && shared.has(m.clientKey)) r.flags.push('Posible: misma red y navegador que otra persona');
      rows.set(m.userId, r);
    }
    for (const r of rows.values()) { r.flags = [...new Set(r.flags)]; if (r.entry && r.exit) r.minutes = Math.round((Date.parse(r.exit.at) - Date.parse(r.entry.at)) / 60_000); }
    const pendingReview = marks.filter((m) => m.status === 'OBSERVADA' && !lastReview.has(m.id)).length;
    const since = new Date(Date.now() - 30 * 86_400_000);
    const known = await this.prisma.user.findMany({ where: { active: true, OR: [{ attendancePin: { isNot: null } }, { attendanceMarks: { some: { at: { gte: since } } } }] }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } });
    // Intentos rechazados del día (fuera del área, ubicación imprecisa, QR vencido...): permiten ver que la geocerca funciona.
    const utcMidnight = Date.parse(`${date}T00:00:00Z`);
    const events = await this.prisma.auditEvent.findMany({ where: { action: 'marcaje.rejected', at: { gte: new Date(utcMidnight - 86_400_000), lt: new Date(utcMidnight + 2 * 86_400_000) } }, orderBy: { at: 'asc' } });
    const ofDay = events.filter((e) => santiagoDay(e.at) === date);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(ofDay.map((e) => e.actorId).filter((x): x is string => !!x))] } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const rejections = ofDay.map((e) => {
      const d = (e.diff ?? {}) as { code?: string; distanceM?: number; accuracyM?: number };
      return { at: e.at.toISOString(), time: santiagoTime(e.at), name: (e.actorId && names.get(e.actorId)) || '—', code: d.code ?? 'RECHAZADA', distanceM: typeof d.distanceM === 'number' ? d.distanceM : null, accuracyM: typeof d.accuracyM === 'number' ? d.accuracyM : null };
    });
    // Intentos fallidos de PIN por persona y cuántas personas siguen con el PIN inicial.
    const failed = (await this.prisma.auditEvent.findMany({ where: { action: 'marcaje.pin.failed', at: { gte: new Date(utcMidnight - 86_400_000), lt: new Date(utcMidnight + 2 * 86_400_000) } }, select: { actorId: true, at: true } })).filter((e) => santiagoDay(e.at) === date);
    const failCount = new Map<string, number>();
    for (const e of failed) if (e.actorId) failCount.set(e.actorId, (failCount.get(e.actorId) ?? 0) + 1);
    const failUsers = await this.prisma.user.findMany({ where: { id: { in: [...failCount.keys()] } }, select: { id: true, fullName: true } });
    const pinFailures = failUsers.map((x) => ({ userId: x.id, name: x.fullName, count: failCount.get(x.id) ?? 0 })).sort((a, b) => b.count - a.count);
    const [withPin, initialPins] = await Promise.all([this.prisma.attendancePin.count(), this.prisma.attendancePin.count({ where: { initial: true } })]);
    const rowsOut = [...rows.values()].map((r) => (failCount.get(r.userId) ? { ...r, flags: [...r.flags, `${failCount.get(r.userId)} intento(s) fallido(s) de PIN`] } : r));
    return { date, rows: rowsOut, pinFailures, pinStats: { withPin, initial: initialPins }, withoutEntry: known.filter((k) => !rows.get(k.id)?.entry).map((k) => ({ userId: k.id, name: k.fullName })), rejections, totals: { people: rows.size, marks: marks.length, rejected: rejections.length, pendingReview } };
  }
  /** Revisión de una marca observada por Gestión de Personas. La marca no se modifica: la revisión queda al lado, con quién, cuándo y por qué. */
  async reviewMark(u: AuthUser, id: string, raw: unknown) {
    const b = parse(reviewBody, raw);
    const m = await this.prisma.attendanceMark.findUnique({ where: { id }, select: { id: true, status: true, userId: true } });
    if (!m) throw new NotFoundException();
    if (m.status !== 'OBSERVADA') throw fail(409, 'NO_OBSERVADA', 'Solo se revisan las marcas observadas.');
    const r = await this.prisma.attendanceMarkReview.create({ data: { markId: id, reviewerId: u.id, result: b.result, reason: b.reason } });
    await this.audit.record({ actorId: u.id, action: 'marcaje.review', entity: 'AttendanceMark', entityId: id, diff: { result: b.result, userId: m.userId } });
    return { id: r.id };
  }
  /** Celulares que usan o tienen registrados varias personas (últimos 30 días), con sus nombres y cuántas marcas hizo cada una. */
  async sharedPhones() {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [used, regs] = await Promise.all([
      this.prisma.attendanceMark.groupBy({ by: ['phoneKeyHash', 'userId'], where: { phoneKeyHash: { not: null }, at: { gte: since } }, _count: { _all: true }, _max: { at: true } }),
      this.prisma.attendancePhone.findMany({ where: { active: true }, select: { id: true, keyHash: true, userId: true, name: true, lastUsedAt: true } }),
    ]);
    type Person = { userId: string; marks: number; lastAt: Date | null; phoneId: string | null };
    const groups = new Map<string, Map<string, Person>>();
    const person = (hash: string, userId: string) => {
      const g = groups.get(hash) ?? new Map<string, Person>();
      const p = g.get(userId) ?? { userId, marks: 0, lastAt: null, phoneId: null };
      g.set(userId, p); groups.set(hash, g);
      return p;
    };
    const later = (a: Date | null, b: Date | null) => (!a ? b : !b ? a : a > b ? a : b);
    for (const x of used) { const p = person(x.phoneKeyHash!, x.userId); p.marks = x._count._all; p.lastAt = later(p.lastAt, x._max.at); }
    for (const r of regs) { const p = person(r.keyHash, r.userId); p.phoneId = r.id; p.lastAt = later(p.lastAt, r.lastUsedAt); }
    const shared = [...groups].filter(([, g]) => g.size > 1);
    const ids = [...new Set(shared.flatMap(([, g]) => [...g.keys()]))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, active: true } })).map((x) => [x.id, x]));
    return shared.map(([hash, g]) => {
      const people = [...g.values()].map((p) => ({ userId: p.userId, name: names.get(p.userId)?.fullName ?? 'Sin nombre', active: names.get(p.userId)?.active ?? false, marks: p.marks, lastAt: p.lastAt?.toISOString() ?? null, phoneId: p.phoneId })).sort((a, b) => b.marks - a.marks);
      return { code: phoneCode(hash), people, marks: people.reduce((n, p) => n + p.marks, 0), lastAt: people.map((p) => p.lastAt).filter((x): x is string => !!x).sort().pop() ?? null };
    }).sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? ''));
  }
  async exportCsv(u: AuthUser, q: { from?: string; to?: string; columns?: string }) {
    const re = /^\d{4}-\d{2}-\d{2}$/;
    if (!re.test(q.from ?? '') || !re.test(q.to ?? '')) throw new BadRequestException('Indique el período (desde y hasta, AAAA-MM-DD)');
    if (q.from! > q.to!) throw new BadRequestException('La fecha de inicio es posterior a la de término');
    if ((Date.parse(q.to!) - Date.parse(q.from!)) / 86_400_000 > 92) throw new BadRequestException('El período no puede superar 92 días');
    const cols = (q.columns ? q.columns.split(',').map((c) => c.trim()) : ['run', 'nombre', 'fecha', 'entrada', 'salida', 'minutos', 'estado']).filter(Boolean) as (typeof EXPORT_COLUMNS)[number][];
    if (!cols.length || cols.some((c) => !(EXPORT_COLUMNS as readonly string[]).includes(c))) throw new BadRequestException(`Columnas válidas: ${EXPORT_COLUMNS.join(', ')}`);
    const marks = await this.prisma.attendanceMark.findMany({ where: { day: { gte: dateOnly(q.from!), lte: dateOnly(q.to!) } }, include: { user: { select: { fullName: true, run: true } } }, orderBy: [{ day: 'asc' }, { at: 'asc' }] });
    const rows = new Map<string, { run: string; nombre: string; fecha: string; entry?: (typeof marks)[number]; exit?: (typeof marks)[number] }>();
    for (const m of marks) {
      const day = m.day.toISOString().slice(0, 10);
      const r = rows.get(`${m.userId}|${day}`) ?? { run: m.user.run, nombre: m.user.fullName, fecha: day };
      if (m.kind === 'ENTRADA') r.entry ??= m; else r.exit = m;
      rows.set(`${m.userId}|${day}`, r);
    }
    const estado = (r: { entry?: { status: string }; exit?: { status: string } }) => (!r.entry ? 'Sin entrada' : !r.exit ? 'Sin salida' : [r.entry.status, r.exit.status].includes('CONTINGENCIA') ? 'Con contingencia' : 'Completa');
    const value = (r: ReturnType<typeof rows.get> & object, c: (typeof EXPORT_COLUMNS)[number]) => {
      switch (c) {
        case 'run': return r.run; case 'nombre': return r.nombre; case 'fecha': return r.fecha.split('-').reverse().join('-');
        case 'entrada': return r.entry ? santiagoTime(r.entry.at) : ''; case 'salida': return r.exit ? santiagoTime(r.exit.at) : '';
        case 'minutos': return r.entry && r.exit ? Math.round((r.exit.at.getTime() - r.entry.at.getTime()) / 60_000) : '';
        case 'estado': return estado(r); case 'via_entrada': return r.entry?.channel ?? ''; case 'via_salida': return r.exit?.channel ?? '';
        case 'celular_entrada': return r.entry?.phoneKeyHash ? phoneCode(r.entry.phoneKeyHash) : ''; case 'celular_salida': return r.exit?.phoneKeyHash ? phoneCode(r.exit.phoneKeyHash) : '';
      }
    };
    const lines = [cols.map((c) => csvCell(EXPORT_LABEL[c])).join(';'), ...[...rows.values()].map((r) => cols.map((c) => csvCell(value(r, c))).join(';'))];
    await this.audit.record({ actorId: u.id, action: 'marcaje.export', entity: 'AttendanceMark', diff: { from: q.from, to: q.to, columns: cols, rows: rows.size } });
    return { name: `marcas-${q.from}-a-${q.to}.csv`, text: `\uFEFF${lines.join('\r\n')}\r\n` };
  }
  /** Marca de contingencia que registra Gestión de Personas (corte de internet, tableta caída). Queda con su motivo y quién la registró. */
  async manualMark(u: AuthUser, raw: unknown) {
    const b = parse(manualBody, raw);
    const at = santiagoToDate(b.date, b.time);
    if (!at) throw new BadRequestException('La fecha u hora no es válida');
    if (at.getTime() > Date.now()) throw new BadRequestException('No se puede registrar una marca futura');
    if (Date.now() - at.getTime() > 60 * 86_400_000) throw new BadRequestException('Solo se registran marcas de los últimos 60 días');
    const target = await this.prisma.user.findUnique({ where: { id: b.userId }, select: { id: true, active: true } });
    if (!target || !target.active) throw new BadRequestException('La persona no existe o está inactiva');
    const site = await this.prisma.attendanceSite.findFirst({ where: { active: true } });
    const m = await this.register({ userId: b.userId, kind: b.kind, channel: 'MANUAL', siteId: site?.id, authMethod: `gdp:${u.id}`, status: 'CONTINGENCIA', geo: 'NA', note: b.reason, at, minIntervalMin: site?.minIntervalMin ?? 0 });
    await this.audit.record({ actorId: u.id, action: 'marcaje.manual', entity: 'AttendanceMark', entityId: m.id, diff: { userId: b.userId, kind: b.kind, date: b.date, time: b.time } });
    return { id: m.id };
  }
  async people(query?: string) {
    const q = query?.trim();
    if (!q || q.length < 2) return [];
    return this.prisma.user.findMany({
      where: { active: true, source: { notIn: ['establecimiento', 'cargo'] }, roles: { none: { role: 'ESTABLECIMIENTO' } }, OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { run: { contains: q.replace(/\./g, '').toUpperCase() } }] },
      select: { id: true, fullName: true, position: true }, orderBy: { fullName: 'asc' }, take: 20,
    });
  }
}

const ctxOf = (req: Request): Ctx => ({ ip: req.ip, userAgent: req.get('user-agent') ?? undefined });

/** Para quien marca: su estado de hoy, su PIN, sus marcas y la marca por QR. Todo el personal que no sea de establecimientos. */
@Controller('api/v1/marcaje')
@RequireModule('marcaje')
export class MarcajeController {
  constructor(private readonly svc: MarcajeService) {}
  @Get('me/today') today(@CurrentUser() u: AuthUser) { return this.svc.today(u); }
  @Get('me/marks') marks(@CurrentUser() u: AuthUser, @Query('month') month?: string) { return this.svc.myMarks(u, month); }
  @Post('me/pin') @HttpCode(200) pin(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.setPin(u, b); }
  @Get('me/phones') phones(@CurrentUser() u: AuthUser, @Headers('x-phone-key') key?: string) { return this.svc.myPhones(u, key); }
  @Post('me/phones') @HttpCode(200) addPhone(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.registerPhone(u, b); }
  @Post('me/phones/:id/remove') @HttpCode(200) removePhone(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Headers('x-phone-key') key?: string) { return this.svc.removeMyPhone(u, id, key); }
  @Post('mark/tablet') @HttpCode(200) tablet(@CurrentUser() u: AuthUser, @Headers('x-device-token') token: string | undefined, @Body() b: unknown) { return this.svc.markFromTablet(u, token, b); }
  @Post('mark/qr') @HttpCode(200) qr(@CurrentUser() u: AuthUser, @Req() req: Request, @Body() b: unknown) { return this.svc.markByQr(u, ctxOf(req), b); }
}

/** La tableta de la oficina. No usa sesión de persona: se identifica con su código de equipo. */
@Public()
@Controller('api/v1/marcaje/kiosk')
export class KioskController {
  constructor(private readonly svc: MarcajeService) {}
  @Get('qr') qr(@Headers('x-device-token') token: string | undefined, @Res({ passthrough: true }) res: Response) { res.setHeader('Cache-Control', 'no-store'); return this.svc.kioskQr(token); }
  @Post('mark') @HttpCode(200) mark(@Headers('x-device-token') token: string | undefined, @Body() b: unknown, @Res({ passthrough: true }) res: Response) { res.setHeader('Cache-Control', 'no-store'); return this.svc.kioskMark(token, b); }
}

/** Administración del marcaje: Gestión de Personas y la administración de la plataforma. */
@Controller('api/v1/marcaje/admin')
@RequireModule('marcaje_admin')
export class MarcajeAdminController {
  constructor(private readonly svc: MarcajeService) {}
  @Get('summary') summary(@Query('date') date?: string) { return this.svc.summary(date); }
  @Get('people') people(@Query('query') query?: string) { return this.svc.people(query); }
  @Post('defaults') @HttpCode(200) defaults(@CurrentUser() u: AuthUser) { return this.svc.defaults(u); }
  @Get('sites') sites() { return this.svc.sites(); }
  @Post('sites') @HttpCode(200) createSite(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.createSite(u, b); }
  @Post('sites/:id/mail-test') @HttpCode(200) mailTest(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.mailTest(u, id); }
  @Post('sites/:id') @HttpCode(200) site(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.updateSite(u, id, b); }
  @Get('devices') devices() { return this.svc.devices(); }
  @Post('devices') @HttpCode(200) createDevice(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.createDevice(u, b); }
  @Post('devices/:id/rotate') @HttpCode(200) rotate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.rotateDevice(u, id); }
  @Post('devices/:id/delete') @HttpCode(200) deleteDevice(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.deleteDevice(u, id); }
  @Post('devices/:id/active') @HttpCode(200) active(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.setDeviceActive(u, id, b); }
  @Get('phones/shared') sharedPhones() { return this.svc.sharedPhones(); }
  @Post('marks/:id/review') @HttpCode(200) reviewMark(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.reviewMark(u, id, b); }
  @Get('users/:id/phones') userPhones(@Param('id', ParseUUIDPipe) id: string) { return this.svc.userPhones(id); }
  @Post('phones/:id/remove') @HttpCode(200) removePhone(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.removePhone(u, id); }
  @Get('pins/template') async pinTemplate(@CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.pinTemplate(u);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.send(f.text);
  }
  @Post('pins/import') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 1024 * 1024, files: 1 } }))
  importPins(@UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthUser, @Query('dryRun') dryRun?: string, @Query('useRunPin') useRunPin?: string, @Query('replaceOwn') replaceOwn?: string) {
    if (!file) throw new BadRequestException('Adjunte la planilla CSV');
    return this.svc.importPins(u, file.buffer, { dryRun: dryRun !== 'false', useRunPin: useRunPin === 'true', replaceOwn: replaceOwn === 'true' });
  }
  @Post('users/:id/pin/reset') @HttpCode(200) resetPin(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.resetPin(u, id); }
  @Post('manual') @HttpCode(200) manual(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.manualMark(u, b); }
  @Get('export') async export(@CurrentUser() u: AuthUser, @Res() res: Response, @Query('from') from?: string, @Query('to') to?: string, @Query('columns') columns?: string) {
    const f = await this.svc.exportCsv(u, { from, to, columns });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.send(f.text);
  }
}

@Module({ controllers: [MarcajeController, KioskController, MarcajeAdminController], providers: [MarcajeService] })
export class MarcajeModule {}
