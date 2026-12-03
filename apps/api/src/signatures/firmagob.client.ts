/**
 * Cliente de la API de FirmaGob (firma electrónica avanzada).
 * Referencia: Manual de Integración API FirmaGob v.17 (manuales/firmagob/manual-api-firma.pdf).
 *
 * - URLs oficiales fijas por ambiente; el ambiente TEST genera firmas SIN validez (solo integración).
 * - El token es un JWT HS256 firmado con el secreto de la aplicación: run (sin DV), entity y purpose
 *   (mismos nombres que en la RA) y expiration en hora chilena (máximo 30 minutos).
 * - Firma atendida: requiere la cabecera OTP del titular. Desatendida: sin OTP.
 * - FirmaGob no guarda los documentos: el PDF firmado se almacena en SLEP Digital con su propio código de verificación.
 */
import { createHash, createHmac } from 'node:crypto';

export const FIRMAGOB_URL = {
  test: 'https://api.firma.cert.digital.gob.cl/firma/v2/files/tickets',
  production: 'https://api.firma.digital.gob.cl/firma/v2/files/tickets',
} as const;

/** Datos genéricos publicados en el manual (sección 2, "Ambiente de TEST"). Solo válidos contra el ambiente TEST. */
export const FIRMAGOB_TEST_SANDBOX = {
  apiTokenKey: 'sandbox',
  secret: '27a216342c744f89b7b82fa290519ba0',
  entity: 'Subsecretaría General de la Presidencia',
  attended: { run: '11111111', purpose: 'Propósito General' },
  unattended: { run: '22222222', purpose: 'Desatendido' },
} as const;

export const FIRMAGOB_MAX_BYTES = 5 * 1024 * 1024;

export interface FirmaGobConfig {
  env: keyof typeof FIRMAGOB_URL;
  apiTokenKey: string;
  secret: string;
  /** Nombre de la institución tal como aparece en la RA. */
  entity: string;
}

export interface FirmaGobSignRequest {
  /** RUN del titular SIN puntos, guion ni dígito verificador. */
  run: string;
  /** Propósito tal como aparece en la RA (p. ej. "Propósito General" o "Desatendido"). */
  purpose: string;
  /** Código OTP del titular: obligatorio en firma atendida, ausente en desatendida. */
  otp?: string;
  pdf: Buffer;
  description: string;
  /** XML AgileSignerConfig opcional para incrustar una imagen de firma visible (Anexo B). */
  layout?: string;
}

export class FirmaGobError extends Error {
  constructor(public readonly status: number, public readonly reason: string) {
    super(`FirmaGob ${status}: ${reason}`);
  }
}

/** Hora chilena en formato YYYY-MM-DDTHH:MM:SS (lo exige el campo expiration). */
export function chileIso(d: Date) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(d).replace(' ', 'T');
}

export function firmaGobToken(secret: string, claims: { run: string; entity: string; purpose: string }, now = new Date(), ttlMinutes = 5) {
  if (!/^\d{1,8}$/.test(claims.run)) throw new Error('El RUN para FirmaGob va sin puntos, guion ni dígito verificador');
  if (ttlMinutes > 30) throw new Error('La expiración del token no puede superar 30 minutos');
  const b64u = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ ...claims, expiration: chileIso(new Date(now.getTime() + ttlMinutes * 60_000)) })}`;
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}

export class FirmaGobClient {
  constructor(private readonly cfg: FirmaGobConfig, private readonly httpImpl?: typeof fetch) {}

  get url() {
    return FIRMAGOB_URL[this.cfg.env];
  }

  /** Firma un PDF y devuelve el PDF firmado, verificando que la respuesta corresponda al documento enviado. */
  async signPdf(r: FirmaGobSignRequest): Promise<{ signedPdf: Buffer; requestId?: string }> {
    if (r.pdf.length > FIRMAGOB_MAX_BYTES) throw new FirmaGobError(400, 'El documento supera el máximo de 5 MB de FirmaGob');
    const checksum = createHash('sha256').update(r.pdf).digest('hex');
    const body = {
      api_token_key: this.cfg.apiTokenKey,
      token: firmaGobToken(this.cfg.secret, { run: r.run, entity: this.cfg.entity, purpose: r.purpose }),
      files: [{ 'content-type': 'application/pdf', content: r.pdf.toString('base64'), description: r.description, checksum, ...(r.layout ? { layout: r.layout } : {}) }],
    };
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (r.otp) headers.OTP = r.otp;
    const res = await (this.httpImpl ?? globalThis.fetch)(this.url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
    const json = (await res.json().catch(() => ({}))) as {
      error?: string; idSolicitud?: string | number;
      files?: { status?: string; content?: string; checksum_original?: string; documentStatus?: string }[];
    };
    if (!res.ok) throw new FirmaGobError(res.status, json.error ?? 'Respuesta sin detalle');
    const f = json.files?.[0];
    if (!f || f.status !== 'OK' || !f.content) throw new FirmaGobError(502, 'FirmaGob no devolvió el documento firmado');
    if (f.checksum_original !== checksum) throw new FirmaGobError(502, 'El documento devuelto no corresponde al enviado');
    const signedPdf = Buffer.from(f.content, 'base64');
    if (signedPdf.subarray(0, 5).toString('latin1') !== '%PDF-' || !signedPdf.includes('/ByteRange')) {
      throw new FirmaGobError(502, 'La respuesta no contiene un PDF firmado');
    }
    return { signedPdf, requestId: json.idSolicitud != null ? String(json.idSolicitud) : undefined };
  }
}
