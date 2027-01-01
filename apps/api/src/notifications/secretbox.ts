import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { loadEnv } from '../config/env';

/**
 * Cifrado de secretos guardados en la base de datos (claves de aplicación de las casillas de correo por sede): AES-256-GCM.
 * La llave sale de MAIL_SECRET_KEY o, si no está, de SESSION_SECRET. Si la llave cambia, las claves guardadas dejan de abrir y hay que cargarlas de nuevo.
 */
const key = () => createHash('sha256').update(`slep-secretbox-v1|${loadEnv().MAIL_SECRET_KEY ?? loadEnv().SESSION_SECRET}`).digest();
export function sealSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), ct].map((x) => (typeof x === 'string' ? x : x.toString('base64'))).join('.');
}
export function openSecret(sealed: string): string {
  const [v, iv, tag, ct] = sealed.split('.');
  if (v !== 'v1' || !iv || !tag || !ct) throw new Error('Secreto con formato desconocido');
  const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}
