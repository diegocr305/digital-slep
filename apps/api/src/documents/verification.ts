import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';

/** Alfabeto Crockford Base32: sin I, L, O, U para evitar confusiones al dictar o tipear el código. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Código de verificación de 16 caracteres (80 bits aleatorios): no se puede adivinar ni enumerar. */
export function generateVerificationCode(): string {
  const bytes = randomBytes(10);
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out;
}

/** Normaliza lo que escribe una persona: sin guiones ni espacios, mayúsculas, O→0 e I/L→1. */
export function normalizeVerificationCode(input: string): string | null {
  const c = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{16}$/.test(c) ? c : null;
}

export const formatVerificationCode = (c: string) => c.match(/.{1,4}/g)!.join('-');

export function verificationUrl(appBaseUrl: string, code: string) {
  return `${appBaseUrl.replace(/\/$/, '')}/verificar/${formatVerificationCode(code)}`;
}

export function qrPng(url: string): Promise<Buffer> {
  return QRCode.toBuffer(url, { errorCorrectionLevel: 'M', margin: 1, width: 300 });
}

export async function buildVerification(appBaseUrl: string, code: string) {
  const url = verificationUrl(appBaseUrl, code);
  return { code: formatVerificationCode(code), url, qrPng: await qrPng(url) };
}
