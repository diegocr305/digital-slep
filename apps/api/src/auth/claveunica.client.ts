/**
 * Cliente ClaveÚnica (OpenID Connect, Authorization Code Flow).
 * Referencia: Guía Técnica de Integración a ClaveÚnica v8, secciones 3 (pasos 1 a 7) y 4 (certificación).
 *
 * - Las URLs son constantes del servicio oficial; NO se configuran por entorno
 *   (requisito: "todos los endpoints ... empiecen con accounts.claveunica.gob.cl").
 * - client_id y client_secret se leen SOLO desde variables de entorno (requisito: credenciales ocultas).
 * - Las llamadas a token/ y userinfo/ se hacen exclusivamente desde el backend.
 */
import { computeRunDv } from '@slep/shared';
import { randomBytes } from 'node:crypto';

export const CLAVEUNICA_AUTHORIZE_URL = 'https://accounts.claveunica.gob.cl/openid/authorize/';
export const CLAVEUNICA_TOKEN_URL = 'https://accounts.claveunica.gob.cl/openid/token/';
export const CLAVEUNICA_USERINFO_URL = 'https://accounts.claveunica.gob.cl/openid/userinfo/';
export const CLAVEUNICA_LOGOUT_URL = 'https://accounts.claveunica.gob.cl/api/v1/accounts/app/logout';
export const CLAVEUNICA_SCOPE = 'openid run name';

export interface ClaveUnicaConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  logoutRedirectUri: string;
}

export interface ClaveUnicaIdentity {
  run: string; // normalizado "12345678-9"
  givenNames: string[];
  familyNames: string[];
}

export class ClaveUnicaError extends Error {
  constructor(public readonly code: 'TOKEN_FAILED' | 'USERINFO_FAILED' | 'INVALID_RUN') {
    super(code);
  }
}

/** Paso 1: token de estado anti-falsificación (CSRF). 32 bytes aleatorios => 43 caracteres. */
export function createState(): string {
  return randomBytes(32).toString('base64url');
}

export class ClaveUnicaClient {
  constructor(private readonly cfg: ClaveUnicaConfig, private readonly httpImpl?: typeof fetch) {}

  private http(url: string, init: RequestInit) {
    return (this.httpImpl ?? globalThis.fetch)(url, init);
  }

  /** Paso 2: URL de solicitud de autenticación (GET, pantalla completa). */
  authorizeUrl(state: string): string {
    const q = [
      ['client_id', this.cfg.clientId],
      ['response_type', 'code'],
      ['scope', CLAVEUNICA_SCOPE],
      ['redirect_uri', this.cfg.redirectUri],
      ['state', state],
    ].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    return `${CLAVEUNICA_AUTHORIZE_URL}?${q}`;
  }

  /** Paso 4: intercambio del código por el token de acceso (POST desde el backend). */
  async exchangeCode(code: string, state: string): Promise<string> {
    const body = new URLSearchParams({
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
      redirect_uri: this.cfg.redirectUri,
      grant_type: 'authorization_code',
      code,
      state,
    });
    const res = await this.http(CLAVEUNICA_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new ClaveUnicaError('TOKEN_FAILED');
    const json = (await res.json()) as { access_token?: string };
    if (!json.access_token) throw new ClaveUnicaError('TOKEN_FAILED');
    return json.access_token;
  }

  /** Paso 6: datos de la persona (POST con Bearer desde el backend). El identificador es el RUN, no `sub`. */
  async userInfo(accessToken: string): Promise<ClaveUnicaIdentity> {
    const res = await this.http(CLAVEUNICA_USERINFO_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new ClaveUnicaError('USERINFO_FAILED');
    const u = (await res.json()) as {
      RolUnico?: { numero?: number; DV?: string; tipo?: string };
      name?: { nombres?: string[]; apellidos?: string[] };
    };
    const numero = Number(u.RolUnico?.numero);
    const dv = String(u.RolUnico?.DV ?? '').toUpperCase();
    if (!Number.isInteger(numero) || numero <= 0 || computeRunDv(numero) !== dv) throw new ClaveUnicaError('INVALID_RUN');
    return { run: `${numero}-${dv}`, givenNames: u.name?.nombres ?? [], familyNames: u.name?.apellidos ?? [] };
  }

  /** Paso 7: cierre de sesión en ClaveÚnica (GET de pantalla completa; el redirect debe estar registrado). */
  logoutUrl(): string {
    return `${CLAVEUNICA_LOGOUT_URL}?redirect=${encodeURIComponent(this.cfg.logoutRedirectUri)}`;
  }
}
