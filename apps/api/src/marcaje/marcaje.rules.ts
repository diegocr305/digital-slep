/**
 * Reglas del marcaje de asistencia, sin acceso a la base: geocerca, código QR firmado de vigencia corta, política del PIN,
 * secuencia de entrada y salida, y huella encadenada de las marcas. Ver docs/marcaje-asistencia.md.
 */
import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

// ---------- Geocerca ----------
export interface SiteGeo { lat: number; lng: number; radiusM: number; accuracyTolM: number; maxAccuracyM: number }
export interface GeoPoint { lat: number; lng: number; accuracy: number | null | undefined }
export type GeoResult = { result: 'DENTRO' | 'FUERA' | 'SIN_PRECISION'; distanceM: number | null; accuracyM: number | null };
const rad = (d: number) => (d * Math.PI) / 180;
/** Distancia en metros entre dos puntos (fórmula de haversine). */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/**
 * Decide si un punto está dentro de la sede. Al radio se le suma la imprecisión que informa el GPS, con un tope, para no rechazar
 * a quien sí está dentro por un GPS poco preciso. Si el error informado supera el máximo, no se decide: se pide reintentar o usar la tableta.
 */
export function evaluateGeofence(site: SiteGeo, p: GeoPoint): GeoResult {
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || p.lat < -90 || p.lat > 90 || p.lng < -180 || p.lng > 180) return { result: 'SIN_PRECISION', distanceM: null, accuracyM: null };
  if (p.accuracy == null || !Number.isFinite(p.accuracy) || p.accuracy < 0 || p.accuracy > site.maxAccuracyM) return { result: 'SIN_PRECISION', distanceM: null, accuracyM: p.accuracy != null && Number.isFinite(p.accuracy) ? Math.round(p.accuracy) : null };
  const d = distanceMeters(site, p);
  const allowed = site.radiusM + Math.min(p.accuracy, site.accuracyTolM);
  return { result: d <= allowed ? 'DENTRO' : 'FUERA', distanceM: Math.round(d), accuracyM: Math.round(p.accuracy) };
}

// ---------- Código QR de vigencia corta ----------
export interface QrPayload { d: string; i: number; n: string }
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const key = (secret: string) => createHash('sha256').update(`marcaje|${secret}`).digest();
/** Vigencia por defecto del QR: 2 minutos. Se puede cambiar con MARCAJE_QR_TTL_SECONDS (30 a 600 segundos). */
export const QR_TTL_MS = 120_000;
export const QR_ROTATE_SECONDS = 25;
/** Firma un código para una tableta. El servidor lo reconoce sin guardarlo. */
export function signQr(secret: string, deviceId: string, now = Date.now()): string {
  const body = b64(JSON.stringify({ d: deviceId, i: now, n: randomBytes(6).toString('hex') } satisfies QrPayload));
  const sig = createHmac('sha256', key(secret)).update(`v1.${body}`).digest('base64url');
  return `v1.${body}.${sig}`;
}
export type QrCheck = { ok: true; payload: QrPayload } | { ok: false; code: 'QR_INVALIDO' | 'QR_VENCIDO' };
export function verifyQr(secret: string, token: string, now = Date.now(), ttlMs = QR_TTL_MS): QrCheck {
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 3 || parts[0] !== 'v1') return { ok: false, code: 'QR_INVALIDO' };
  const expected = createHmac('sha256', key(secret)).update(`v1.${parts[1]}`).digest();
  const given = Buffer.from(parts[2], 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, code: 'QR_INVALIDO' };
  let payload: QrPayload;
  try { payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as QrPayload; } catch { return { ok: false, code: 'QR_INVALIDO' }; }
  if (typeof payload.d !== 'string' || typeof payload.i !== 'number') return { ok: false, code: 'QR_INVALIDO' };
  if (now - payload.i > ttlMs || payload.i - now > 5_000) return { ok: false, code: 'QR_VENCIDO' };
  return { ok: true, payload };
}

// ---------- PIN ----------
export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_MINUTES = 10;
/** Un PIN de 6 dígitos que no sea repetido, una secuencia ni parte del RUN. Devuelve el motivo del rechazo o null. */
export function pinProblem(pin: string, run?: string): string | null {
  if (!/^\d{6}$/.test(pin)) return 'El PIN son 6 dígitos';
  if (/^(\d)\1{5}$/.test(pin)) return 'El PIN no puede repetir el mismo dígito';
  if ('0123456789'.includes(pin) || '9876543210'.includes(pin)) return 'El PIN no puede ser una secuencia';
  const body = (run ?? '').replace(/[^0-9kK]/g, '').slice(0, -1);
  if (body && (body.startsWith(pin) || body.endsWith(pin))) return 'El PIN no puede ser parte de su RUN';
  return null;
}
export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  return `s1$${salt.toString('hex')}$${(await scrypt(pin, salt, 32)).toString('hex')}`;
}
export async function checkPin(pin: string, stored: string | null): Promise<boolean> {
  // Con PIN inexistente igual se hace el cálculo, para que no se distinga por el tiempo si la persona existe.
  const [v, saltHex, hashHex] = (stored ?? 's1$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000').split('$');
  if (v !== 's1') return false;
  const got = await scrypt(pin, Buffer.from(saltHex, 'hex'), 32);
  const want = Buffer.from(hashHex, 'hex');
  return !!stored && got.length === want.length && timingSafeEqual(got, want);
}
export const hashDeviceToken = (token: string) => createHash('sha256').update(token).digest('hex');
/**
 * Código de la tableta: 32 caracteres sin letras que se confunden (sin I, L, O, 0 ni 1), unos 158 bits al azar. Se muestra en grupos de 4
 * con guiones para copiarlo o escribirlo sin errores. Los códigos antiguos (43 caracteres en base64) siguen funcionando.
 */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newDeviceToken = () => {
  let out = '';
  while (out.length < 32) for (const b of randomBytes(48)) if (b < 248 && out.length < 32) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
};
/** Quita espacios y guiones y pasa a mayúsculas, como se escribe a mano. */
export const normalizeDeviceCode = (code: string) => code.trim().toUpperCase().replace(/[\s-]/g, '');
/** ABCD-EFGH-... para mostrarlo. */
export const formatDeviceCode = (code: string) => code.match(/.{1,4}/g)?.join('-') ?? code;

// ---------- Secuencia del día ----------
export type Kind = 'ENTRADA' | 'SALIDA';
export interface DayMark { kind: string; at: Date }
/** Una marca igual a la anterior (dos entradas seguidas) o una salida sin entrada previa: se registra igual, pero se avisa a la persona. */
export interface Repeat { type: 'IGUAL' | 'SIN_ENTRADA'; prevAt?: Date }
export type Sequence = { ok: true; kind: Kind; repeat: Repeat | null } | { ok: false; code: 'INTERVALO_MINIMO'; minutesLeft?: number };
/** Dos marcas iguales con menos de este tiempo entre sí se toman como un doble toque del botón y se rechazan. */
export const DOUBLE_TAP_MS = 60_000;
/**
 * La persona elige si marca entrada o salida y puede hacerlo varias veces al día. No se rechaza por el orden: si repite la misma marca
 * (o marca una salida sin entrada) queda registrada igual y se devuelve `repeat` para avisarle. Solo se rechaza el doble toque
 * y una salida antes del intervalo mínimo desde una entrada.
 */
export function checkSequence(requested: Kind, marks: DayMark[], now: Date, minIntervalMin: number): Sequence {
  const prev = marks.filter((m) => m.at.getTime() <= now.getTime()).sort((a, b) => a.at.getTime() - b.at.getTime()).pop();
  if (prev && prev.kind === requested) {
    const left = Math.ceil((DOUBLE_TAP_MS - (now.getTime() - prev.at.getTime())) / 60_000);
    if (left > 0) return { ok: false, code: 'INTERVALO_MINIMO', minutesLeft: left };
    return { ok: true, kind: requested, repeat: { type: 'IGUAL', prevAt: prev.at } };
  }
  if (requested === 'SALIDA' && !prev) return { ok: true, kind: 'SALIDA', repeat: { type: 'SIN_ENTRADA' } };
  if (requested === 'SALIDA' && prev) {
    const left = Math.ceil(minIntervalMin - (now.getTime() - prev.at.getTime()) / 60_000);
    if (left > 0) return { ok: false, code: 'INTERVALO_MINIMO', minutesLeft: left };
  }
  return { ok: true, kind: requested, repeat: null };
}
/** Texto del aviso por una marca repetida (es solo una alerta: puede ser intencional). */
export function repeatMessage(kind: Kind, r: Repeat): string {
  const what = kind === 'ENTRADA' ? 'entrada' : 'salida';
  return r.type === 'IGUAL'
    ? `Ya tenía una ${what} registrada hoy a las ${santiagoTime(r.prevAt!)} y esta se registró igualmente.`
    : 'Registró una salida sin tener una entrada registrada antes hoy.';
}
/** Marca que se sugiere según la última del día: la contraria; sin marcas, la entrada. Es solo una ayuda: la persona elige. */
export function nextKind(marks: DayMark[]): Kind {
  const last = [...marks].sort((a, b) => a.at.getTime() - b.at.getTime()).pop();
  return last?.kind === 'ENTRADA' ? 'SALIDA' : 'ENTRADA';
}
// ---------- Huella encadenada ----------
export interface HashInput { prevHash: string | null; userId: string; kind: string; at: Date; channel: string; deviceId: string | null; siteId: string | null; authMethod: string; status: string }
export const markHash = (i: HashInput) => createHash('sha256').update([i.prevHash ?? '', i.userId, i.kind, i.at.toISOString(), i.channel, i.deviceId ?? '', i.siteId ?? '', i.authMethod, i.status].join('|')).digest('hex');

/** Día (AAAA-MM-DD) en hora de Santiago. */
export const santiagoDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
/** Huella del equipo del celular, solo para detectar un mismo equipo que marca por varias personas. */
export const clientKey = (ip: string | undefined, userAgent: string | undefined) => createHash('sha256').update(`${ip ?? ''}|${userAgent ?? ''}`).digest('hex').slice(0, 16);
/** Celda de CSV segura frente a fórmulas de Excel. */
export const csvCell = (v: unknown, sep = ';') => {
  const s = String(v ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t]/.test(s) ? `'${s}` : s;
  return /["\r\n]/.test(safe) || safe.includes(sep) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Convierte fecha (AAAA-MM-DD) y hora (HH:mm) de Chile a un instante. Devuelve null si esa hora no existe. */
export function santiagoToDate(date: string, time: string): Date | null {
  for (const off of ['-03:00', '-04:00']) {
    const d = new Date(`${date}T${time}:00${off}`);
    if (Number.isNaN(d.getTime())) continue;
    const day = d.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
    const hm = d.toLocaleTimeString('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false });
    if (day === date && hm === time) return d;
  }
  return null;
}
/** Hora HH:mm en Santiago. */
export const santiagoTime = (d: Date) => d.toLocaleTimeString('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false });

// ---------- Celular de confianza ----------
/** Clave aleatoria que la app guarda en el celular (no identifica al equipo fuera de SLEP Digital). */
export const PHONE_KEY_RE = /^[A-Za-z0-9_-]{22,64}$/;
/** Celulares activos por persona (por ejemplo, el personal y uno de reemplazo). */
export const MAX_PHONES = 2;
export const hashPhoneKey = (key: string) => createHash('sha256').update(`marcaje-celular|${key}`).digest('hex');
export type PhoneCheck = 'COINCIDE' | 'PRIMERO' | 'SIN_CLAVE' | 'DISTINTO' | 'DE_OTRA_PERSONA';
/** Qué pasa con la marca según el celular: coincide o es el primero (válida), o queda observada con el motivo. */
/** Código corto del celular (6 caracteres de su huella) para reconocerlo en pantalla y en el CSV sin mostrar su clave. */
export const phoneCode = (keyHash: string) => keyHash.slice(0, 6).toUpperCase();
export function phoneDecision(p: { hasKey: boolean; mineActive: number; matchesMine: boolean; usedByOthers: boolean }): { check: PhoneCheck; observed: string | null } {
  if (!p.hasKey) return { check: 'SIN_CLAVE', observed: 'celular sin identificar' };
  if (p.usedByOthers) return { check: 'DE_OTRA_PERSONA', observed: 'celular registrado por otra persona' };
  if (p.matchesMine) return { check: 'COINCIDE', observed: null };
  if (p.mineActive === 0) return { check: 'PRIMERO', observed: null };
  return { check: 'DISTINTO', observed: 'celular distinto al registrado' };
}

// ---------- PIN inicial (carga masiva de Gestión de Personas) ----------
/** PIN inicial de las pruebas: los 6 primeros dígitos del RUN, sin el dígito verificador. Null si el RUN no tiene al menos 6. */
export function initialPinFromRun(run: string): string | null {
  const body = run.replace(/[^0-9kK]/g, '').slice(0, -1);
  return /^\d{6,}$/.test(body) ? body.slice(0, 6) : null;
}
/** Un PIN que sale del RUN lo puede adivinar cualquiera que conozca el RUN: solo se permite fuera de producción. */
export const runPinAllowed = (deploymentEnv: string) => deploymentEnv !== 'production';
/**
 * Revisión de un PIN escrito por Gestión de Personas en la planilla. Fuera de producción no se aplica la regla «parte del RUN»,
 * porque ahí el PIN inicial puede serlo; en producción sí.
 */
export function bulkPinProblem(pin: string, run: string, deploymentEnv: string): string | null {
  return pinProblem(pin, runPinAllowed(deploymentEnv) ? undefined : run);
}
/** Cómo se registra la marca de la tableta: con PIN inicial queda avisado. */
export const pinAuthMethod = (initial: boolean) => (initial ? 'pin-inicial' : 'pin');