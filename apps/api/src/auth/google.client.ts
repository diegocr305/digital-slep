/**
 * Ingreso con cuentas institucionales de Google Workspace (OpenID Connect, Authorization Code Flow + PKCE).
 * Referencia: https://developers.google.com/identity/openid-connect/openid-connect (copia en manuales/google).
 * Validación del ID token según "Validate an ID token": firma (jwks_uri), iss, aud, exp y hd; además nonce y email_verified.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

export const GOOGLE_DISCOVERY_URL = 'https://accounts.google.com/.well-known/openid-configuration';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Dominios Workspace aceptados (p. ej. slepvalparaiso.cl). */
  allowedDomains: string[];
}

export interface GoogleIdentity {
  email: string;
  name?: string;
  domain: string;
}

export class GoogleAuthError extends Error {
  constructor(public readonly code: 'DISCOVERY_FAILED' | 'TOKEN_FAILED' | 'INVALID_ID_TOKEN' | 'NONCE_MISMATCH' | 'EMAIL_NOT_VERIFIED' | 'DOMAIN_NOT_ALLOWED') {
    super(code);
  }
}

interface Discovery { authorization_endpoint: string; token_endpoint: string; jwks_uri: string }

/** Datos de un intento de ingreso que se guardan en la sesión del servidor (nunca en el navegador). */
export interface GoogleLoginAttempt { state: string; nonce: string; codeVerifier: string }

export function newLoginAttempt(): GoogleLoginAttempt {
  return { state: randomBytes(32).toString('base64url'), nonce: randomBytes(32).toString('base64url'), codeVerifier: randomBytes(48).toString('base64url') };
}

export class GoogleClient {
  private discovery?: { at: number; value: Discovery };
  private jwks?: ReturnType<typeof createRemoteJWKSet>;

  constructor(private readonly cfg: GoogleConfig, private readonly httpImpl?: typeof fetch) {}

  private http(url: string, init?: RequestInit) {
    return (this.httpImpl ?? globalThis.fetch)(url, { ...init, signal: AbortSignal.timeout(10_000) });
  }

  /** Documento de descubrimiento de Google (caché de 1 hora). */
  private async meta(): Promise<Discovery> {
    if (this.discovery && Date.now() - this.discovery.at < 3600_000) return this.discovery.value;
    const res = await this.http(GOOGLE_DISCOVERY_URL);
    if (!res.ok) throw new GoogleAuthError('DISCOVERY_FAILED');
    const value = (await res.json()) as Discovery;
    if (!value.authorization_endpoint?.startsWith('https://') || !value.token_endpoint?.startsWith('https://') || !value.jwks_uri?.startsWith('https://')) {
      throw new GoogleAuthError('DISCOVERY_FAILED');
    }
    this.discovery = { at: Date.now(), value };
    this.jwks = createRemoteJWKSet(new URL(value.jwks_uri));
    return value;
  }

  async authorizeUrl(a: GoogleLoginAttempt): Promise<string> {
    const m = await this.meta();
    const q = new URLSearchParams({
      client_id: this.cfg.clientId,
      response_type: 'code',
      scope: 'openid email profile',
      redirect_uri: this.cfg.redirectUri,
      state: a.state,
      nonce: a.nonce,
      code_challenge: createHash('sha256').update(a.codeVerifier).digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    // hd optimiza la selección de cuenta cuando hay un solo dominio; la validación real se hace sobre el ID token.
    if (this.cfg.allowedDomains.length === 1) q.set('hd', this.cfg.allowedDomains[0]);
    return `${m.authorization_endpoint}?${q.toString()}`;
  }

  /** Intercambia el código y valida el ID token. Devuelve la identidad solo si pertenece a un dominio permitido. */
  async exchangeAndVerify(code: string, a: GoogleLoginAttempt): Promise<GoogleIdentity> {
    const m = await this.meta();
    const res = await this.http(m.token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, redirect_uri: this.cfg.redirectUri,
        grant_type: 'authorization_code', code_verifier: a.codeVerifier,
      }),
    });
    if (!res.ok) throw new GoogleAuthError('TOKEN_FAILED');
    const { id_token } = (await res.json()) as { id_token?: string };
    if (!id_token) throw new GoogleAuthError('TOKEN_FAILED');

    let claims: JWTPayload & { nonce?: string; email?: string; email_verified?: boolean | string; hd?: string; name?: string };
    try {
      ({ payload: claims } = await jwtVerify(id_token, this.jwks!, { issuer: GOOGLE_ISSUERS, audience: this.cfg.clientId }));
    } catch {
      throw new GoogleAuthError('INVALID_ID_TOKEN');
    }
    if (claims.nonce !== a.nonce) throw new GoogleAuthError('NONCE_MISMATCH');
    if (!(claims.email_verified === true || claims.email_verified === 'true') || !claims.email) throw new GoogleAuthError('EMAIL_NOT_VERIFIED');
    const email = claims.email.toLowerCase();
    const emailDomain = email.split('@')[1];
    const allowed = this.cfg.allowedDomains.map((d) => d.toLowerCase());
    // hd identifica cuentas de Workspace; el dominio del correo debe coincidir con un dominio permitido.
    if (!claims.hd || !allowed.includes(claims.hd.toLowerCase()) || !allowed.includes(emailDomain)) throw new GoogleAuthError('DOMAIN_NOT_ALLOWED');
    return { email, name: claims.name, domain: emailDomain };
  }
}
