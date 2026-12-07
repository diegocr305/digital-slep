import { randomInt } from 'node:crypto';

/** Marca de una clave provisoria dentro de una respuesta frecuente. Cada marca se reemplaza por una clave distinta. */
export const SECRET_TOKEN = /\{\{\s*clave_provisoria\s*\}\}/gi;
export const countSecretTokens = (text: string) => (text.match(SECRET_TOKEN) ?? []).length;

const VAR = /\{\{\s*([a-z0-9_.]+)\s*\}\}/gi;
/**
 * Reemplaza las variables {{nombre}}, {{ticket}}, {{datos.cuenta}}... con lo que se conoce.
 * Las que no se conocen quedan tal cual (para que quien responde las vea) y se informan en `missing`.
 * La clave provisoria no se reemplaza aquí: se genera aparte, una por cada marca.
 */
export function renderVariables(text: string, vars: Record<string, string | null | undefined>) {
  const missing = new Set<string>();
  const out = text.replace(VAR, (whole, raw: string) => {
    const key = raw.toLowerCase();
    if (key === 'clave_provisoria') return whole;
    const v = vars[key];
    if (v === undefined || v === null || v === '') { missing.add(key); return whole; }
    return v;
  });
  return { text: out, missing: [...missing] };
}

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '#$%&*+-?@';
/** Clave provisoria de 12 caracteres, sin caracteres que se confunden (0/O, 1/l/I), con las cuatro clases. */
export function generatePassword(): string {
  const pick = (s: string) => s[randomInt(s.length)];
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SYMBOLS)];
  const all = UPPER + LOWER + DIGITS + SYMBOLS;
  while (chars.length < 12) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) { const j = randomInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

export interface SecretData { n: number; value: string | null; expiresAt: string }
const MARK = (n: number) => `[[clave:${n}]]`;
const MARK_RE = /\[\[clave:(\d+)\]\]/g;

/**
 * Antes de guardar un mensaje: cada clave que se escribió se reemplaza en el texto por una marca y el valor
 * se guarda aparte con su vencimiento. Así la clave no queda en el cuerpo del mensaje ni en un correo.
 */
export function protectSecrets(body: string, secrets: string[], hours: number, now: Date): { body: string; secrets: SecretData[] } {
  let out = body;
  const data: SecretData[] = [];
  const expiresAt = new Date(now.getTime() + hours * 3_600_000).toISOString();
  secrets.forEach((s, i) => {
    if (!s || s.length < 6) throw new Error('Una clave es demasiado corta');
    if (!out.includes(s)) throw new Error('Una clave generada no está en el mensaje');
    out = out.split(s).join(MARK(i + 1));
    data.push({ n: i + 1, value: s, expiresAt });
  });
  return { body: out, secrets: data };
}
/** Lo que se muestra: la clave mientras esté vigente y un aviso cuando venció. */
export function revealSecrets(body: string, secrets: SecretData[] | undefined, now: Date): string {
  return body.replace(MARK_RE, (_m, n: string) => {
    const s = secrets?.find((x) => x.n === Number(n));
    if (!s || !s.value || new Date(s.expiresAt).getTime() <= now.getTime()) return '[clave provisoria vencida]';
    return s.value;
  });
}
/** Elimina los valores vencidos (queda solo la marca). Devuelve null si no hay nada que cambiar. */
export function purgeExpired(secrets: SecretData[] | undefined, now: Date): SecretData[] | null {
  if (!secrets?.some((s) => s.value && new Date(s.expiresAt).getTime() <= now.getTime())) return null;
  return secrets.map((s) => (s.value && new Date(s.expiresAt).getTime() <= now.getTime() ? { ...s, value: null } : s));
}

/** Pie de firma: se arma con los datos de la persona y se agrega al final de sus respuestas. */
export const DEFAULT_SIGNATURE = '{{agente}}\n{{cargo}}\nServicio Local de Educación Pública Valparaíso\n{{cola}}';
export const SIGNATURE_SEPARATOR = '\n\n--\n';
