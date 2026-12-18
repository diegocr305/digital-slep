/**
 * Reglas del OIRS (solicitudes, sugerencias, felicitaciones y reclamos o denuncias de la ciudadanía).
 * Funciones puras: no conocen HTTP ni la base de datos. Parten de las reglas de OIRS V6 en SIMPLE (ver docs/oirs.md),
 * con un cambio: un caso puede tener varias derivaciones activas a la vez.
 */
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { addBusinessDays } from '@slep/shared';

export const CATEGORIES = ['SOLICITUD', 'SUGERENCIA', 'FELICITACION', 'RECLAMO'] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = {
  SOLICITUD: 'Solicitud', SUGERENCIA: 'Sugerencia', FELICITACION: 'Felicitación', RECLAMO: 'Reclamo o denuncia',
};

export class OirsError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
    this.name = 'OirsError';
  }
}

// ---------- plazos ----------
export interface Policy { days: number; internalDays: number; basis: string }
/** Valores de OIRS V6. Son de ejemplo hasta que OIRS o Jurídica indiquen la norma de cada plazo (`basis`). */
export const DEFAULT_POLICY: Record<Category, Policy> = {
  SOLICITUD: { days: 20, internalDays: 5, basis: '' },
  SUGERENCIA: { days: 20, internalDays: 5, basis: '' },
  FELICITACION: { days: 20, internalDays: 5, basis: '' },
  RECLAMO: { days: 10, internalDays: 5, basis: '' },
};
/** Fechas límite (AAAA-MM-DD) en días hábiles desde el día del ingreso. */
export function dueDates(startIso: string, policy: Policy, holidays: ReadonlySet<string>) {
  return { dueAt: addBusinessDays(startIso, policy.days, holidays), internalDueAt: addBusinessDays(startIso, Math.min(policy.internalDays, policy.days), holidays) };
}

// ---------- categoría y entrega ----------
export function normalizeCategory(value: unknown): Category {
  const key = String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase().replace(/[^A-Z]+/g, '_').replace(/^_+|_+$/g, '');
  const alias: Record<string, Category> = {
    SOLICITUD: 'SOLICITUD', SOLICITUDES: 'SOLICITUD', SUGERENCIA: 'SUGERENCIA', SUGERENCIAS: 'SUGERENCIA', FELICITACION: 'FELICITACION', FELICITACIONES: 'FELICITACION',
    RECLAMO: 'RECLAMO', RECLAMOS: 'RECLAMO', DENUNCIA: 'RECLAMO', DENUNCIAS: 'RECLAMO', RECLAMO_O_DENUNCIA: 'RECLAMO', RECLAMOS_O_DENUNCIAS: 'RECLAMO',
  };
  const c = alias[key];
  if (!c) throw new OirsError('CATEGORIA_INVALIDA', 'El tipo de solicitud no es válido.');
  return c;
}
/** Regla de V5: con documento sensible y sin identidad validada (sin ClaveÚnica), la entrega es presencial. */
export function deliveryFor(identityValidated: boolean, sensitive: boolean): { mode: 'ELECTRONICA' | 'PRESENCIAL'; status: 'NO_APLICA' | 'PENDIENTE_RETIRO' } {
  return sensitive && !identityValidated ? { mode: 'PRESENCIAL', status: 'PENDIENTE_RETIRO' } : { mode: 'ELECTRONICA', status: 'NO_APLICA' };
}

// ---------- derivación ----------
export type GroupKind = 'AREA' | 'SUBDIRECCION' | 'JEFATURA';
export const GROUP_LABEL: Record<GroupKind, string> = { AREA: 'Área', SUBDIRECCION: 'Subdirección', JEFATURA: 'Jefatura' };
/**
 * Solicitudes, sugerencias y felicitaciones se derivan a cualquier persona del Servicio (grupo "Área").
 * Reclamos y denuncias, a una subdirección (ordinario) o a una jefatura (reemplazo, con fundamento de al menos 5 caracteres).
 */
export function groupKindFor(category: Category, roles: readonly string[], reason?: string | null): { groupKind: GroupKind; reason: string | null } {
  if (category !== 'RECLAMO') return { groupKind: 'AREA', reason: null };
  if (roles.includes('SUBDIRECTOR')) return { groupKind: 'SUBDIRECCION', reason: null };
  if (roles.includes('JEFATURA')) {
    const r = String(reason ?? '').trim();
    if (r.length < 5) throw new OirsError('FUNDAMENTO_OBLIGATORIO', 'Derivar un reclamo a una jefatura exige el fundamento (mínimo 5 caracteres).');
    return { groupKind: 'JEFATURA', reason: r };
  }
  throw new OirsError('GRUPO_NO_AUTORIZADO', 'Un reclamo o denuncia solo se puede derivar a una subdirección o, con fundamento, a una jefatura.', 403);
}
export const requiredText = (value: unknown, field: string, min: number): string => {
  const t = String(value ?? '').trim();
  if (t.length < min) throw new OirsError('CAMPO_OBLIGATORIO', `${field}: escriba al menos ${min} caracteres.`);
  return t;
};

// ---------- estados ----------
/** Derivaciones que siguen vigentes (cuentan para el plazo y para la respuesta). */
export const ACTIVE_ASSIGNMENT = ['PENDIENTE', 'ACEPTADA', 'RESPONDIDA', 'OBSERVADA'] as const;
export const isActive = (status: string) => (ACTIVE_ASSIGNMENT as readonly string[]).includes(status);
export type AssignmentAction = 'aceptar' | 'devolver' | 'responder';
const ASSIGNMENT_FROM: Record<AssignmentAction, readonly string[]> = {
  aceptar: ['PENDIENTE'],
  devolver: ['PENDIENTE', 'ACEPTADA', 'OBSERVADA'],
  responder: ['PENDIENTE', 'ACEPTADA', 'OBSERVADA'],
};
export function assertAssignmentAction(action: AssignmentAction, status: string): void {
  if (!ASSIGNMENT_FROM[action].includes(status)) throw new OirsError('TRANSICION_INVALIDA', `No se puede ${action} una derivación en estado ${status}.`, 409);
}
export type RequestAction = 'derivar' | 'responder_directo' | 'aprobar' | 'observar' | 'reintentar_envio';
const OPEN = ['INGRESADA', 'DERIVADA', 'EN_REVISION'];
/** Valida una acción de OIRS sobre el caso, mirando también el estado de sus derivaciones. */
export function assertRequestAction(action: RequestAction, status: string, assignmentStatuses: readonly string[]): void {
  const active = assignmentStatuses.filter(isActive);
  const bad = (msg: string, code = 'TRANSICION_INVALIDA') => { throw new OirsError(code, msg, 409); };
  switch (action) {
    case 'derivar':
      if (!OPEN.includes(status)) bad(`No se puede derivar un caso ${status}.`);
      break;
    case 'responder_directo':
      if (!OPEN.includes(status)) bad(`No se puede responder un caso ${status}.`);
      if (active.length) bad('El caso tiene derivaciones vigentes: anúlelas o espere los aportes antes de responder directamente.', 'ASIGNACION_ACTIVA');
      break;
    case 'aprobar':
      if (status !== 'EN_REVISION') bad('El caso no está en revisión de OIRS.');
      if (!active.length || active.some((s) => s !== 'RESPONDIDA')) bad('Faltan aportes de las derivaciones vigentes.', 'APORTES_PENDIENTES');
      break;
    case 'observar':
      if (status !== 'EN_REVISION') bad('El caso no está en revisión de OIRS.');
      break;
    case 'reintentar_envio':
      if (status !== 'ERROR_ENVIO') bad('Solo se reintenta el envío de un caso con error de envío.');
      break;
  }
}
/**
 * Estado del caso según sus derivaciones (el caso cerrado o con error de envío no cambia por aquí).
 * Con derivaciones vigentes: DERIVADA mientras alguna no responda; EN_REVISION cuando todas respondieron.
 * Sin derivaciones vigentes (todas devueltas o anuladas): vuelve a INGRESADA.
 */
export function requestStatusFromAssignments(current: string, assignmentStatuses: readonly string[]): string {
  if (!OPEN.includes(current)) return current;
  const active = assignmentStatuses.filter(isActive);
  if (!active.length) return 'INGRESADA';
  return active.every((s) => s === 'RESPONDIDA') ? 'EN_REVISION' : 'DERIVADA';
}

// ---------- pie de firma ----------
export const ORG_NAME = 'Servicio Local de Educación Pública Valparaíso';
export interface Signer { name: string; position?: string | null; unit?: string | null }
/** Una línea por persona que aportó (o por quien responde directamente), y el nombre del Servicio. */
export function buildSignature(people: readonly Signer[]): string {
  const seen = new Set<string>();
  const lines = people
    .filter((p) => { const k = p.name.trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .map((p) => [p.name.trim(), p.position?.trim(), p.unit?.trim()].filter(Boolean).join(' · '));
  return [...lines, ORG_NAME].join('\n');
}

// ---------- identidad y códigos ----------
const TRACKING_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** 12 caracteres, sin letras ni números que se confundan (I, L, O, 0, 1). Impredecible. */
export function newTrackingCode(): string {
  const bytes = randomBytes(12);
  return Array.from(bytes, (b) => TRACKING_ALPHABET[b % TRACKING_ALPHABET.length]).join('');
}
export const formatTracking = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-');
export const normalizeTracking = (input: string) => input.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const TRACKING_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{12}$/;

export const normalizeEmail = (e: string) => e.trim().toLowerCase();
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function maskEmail(email: string): string {
  const [u, d] = email.split('@');
  if (!d) return '***';
  return `${u.slice(0, 2)}${'*'.repeat(Math.max(1, u.length - 2))}@${d}`;
}

export const CODE_TTL_MS = 10 * 60_000;
export const CODE_MAX_ATTEMPTS = 5;
export const newEmailCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
export const hashEmailCode = (secret: string, email: string, purpose: string, code: string) =>
  createHmac('sha256', secret).update(`oirs-code|${normalizeEmail(email)}|${purpose}|${code}`).digest('hex');
function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export const codeMatches = (storedHash: string, secret: string, email: string, purpose: string, code: string) =>
  safeEqual(storedHash, hashEmailCode(secret, email, purpose, code.trim()));

/** Límite de envíos de código: espera mínima, tope por correo y tope por IP en la última hora. */
export const CODE_LIMITS = { minGapMs: 60_000, perEmailHour: 5, perIpHour: 20 };
export function codeSendDecision(i: { lastSentAt: Date | null; emailCountHour: number; ipCountHour: number; now: Date }): { ok: true } | { ok: false; code: string; retryAfterSec?: number } {
  if (i.lastSentAt && i.now.getTime() - i.lastSentAt.getTime() < CODE_LIMITS.minGapMs) {
    return { ok: false, code: 'ESPERE_UN_MINUTO', retryAfterSec: Math.ceil((CODE_LIMITS.minGapMs - (i.now.getTime() - i.lastSentAt.getTime())) / 1000) };
  }
  if (i.emailCountHour >= CODE_LIMITS.perEmailHour) return { ok: false, code: 'DEMASIADOS_CODIGOS' };
  if (i.ipCountHour >= CODE_LIMITS.perIpHour) return { ok: false, code: 'DEMASIADOS_CODIGOS' };
  return { ok: true };
}

/** Permiso temporal para crear una sola solicitud: firma HMAC del código verificado y su vencimiento. */
export const CITIZEN_TOKEN_TTL_MS = 30 * 60_000;
export function signCitizenToken(secret: string, codeId: string, now = Date.now()): string {
  const exp = now + CITIZEN_TOKEN_TTL_MS;
  const body = `${codeId}.${exp}`;
  return `${body}.${createHmac('sha256', secret).update(`oirs-token|${body}`).digest('base64url')}`;
}
export function verifyCitizenToken(secret: string, token: string, now = Date.now()): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [codeId, exp, sig] = parts;
  if (!/^[0-9a-f-]{36}$/.test(codeId) || !/^\d+$/.test(exp) || Number(exp) < now) return null;
  const expected = createHmac('sha256', secret).update(`oirs-token|${codeId}.${exp}`).digest('base64url');
  return safeEqual(sig, expected) ? codeId : null;
}
