/**
 * Ingreso con Google Workspace de extremo a extremo con Google simulado (fetch interceptado y llaves RSA propias).
 * Ejercita la validación real del ID token: firma (JWKS), iss, aud, exp, nonce, email_verified y dominio (hd).
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import request from 'supertest';
import { vi } from 'vitest';

Object.assign(process.env, {
  IDENTITY_PROVIDER: 'session',
  LOGIN_METHODS: 'claveunica,google',
  CLAVEUNICA_ENV: 'qa',
  CLAVEUNICA_CLIENT_ID: 'cu-id', CLAVEUNICA_CLIENT_SECRET: 'cu-secret',
  CLAVEUNICA_REDIRECT_URI: 'https://digital-qa.slepvalparaiso.gob.cl/auth/claveunica/callback',
  CLAVEUNICA_LOGOUT_REDIRECT_URI: 'https://digital-qa.slepvalparaiso.gob.cl/login',
  GOOGLE_CLIENT_ID: 'google-client-id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'google-secret-de-prueba',
  GOOGLE_REDIRECT_URI: 'https://digital-qa.slepvalparaiso.gob.cl/auth/google/callback',
  GOOGLE_ALLOWED_DOMAINS: 'slepvalparaiso.cl',
});

const { AppModule } = await import('../src/app.module');
const { CSRF_HEADER, CSRF_VALUE, configureApp } = await import('../src/app.setup');
const { loadEnv } = await import('../src/config/env');

const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const realFetch = globalThis.fetch;
const DISCOVERY = { authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth', token_endpoint: 'https://oauth2.googleapis.com/token', jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs' };

const googleKey = await generateKeyPair('RS256');
const attackerKey = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(googleKey.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };

let claims: Record<string, unknown>;
let signWith = googleKey.privateKey;
let tokenCalls: URLSearchParams[] = [];

async function idToken(nonce: string) {
  return new SignJWT({ nonce, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer('https://accounts.google.com')
    .setAudience((claims.aud as string) ?? process.env.GOOGLE_CLIENT_ID!)
    .setSubject('1234567890')
    .setIssuedAt()
    .setExpirationTime((claims.exp as string) ?? '5m')
    .sign(signWith);
}

let currentNonce = '';
function mockGoogle() {
  tokenCalls = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === 'https://accounts.google.com/.well-known/openid-configuration') return Response.json(DISCOVERY);
    if (url === DISCOVERY.jwks_uri) return Response.json({ keys: [jwk] });
    if (url === DISCOVERY.token_endpoint) {
      tokenCalls.push(new URLSearchParams(String(init?.body)));
      return Response.json({ access_token: 'at', id_token: await idToken((claims.nonceOverride as string) ?? currentNonce) });
    }
    return realFetch(input as never, init);
  });
}

async function startLogin(returnTo?: string) {
  const agent = request.agent(app.getHttpServer());
  const r = await agent.get(`/auth/google/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`);
  const loc = new URL(r.headers.location);
  currentNonce = loc.searchParams.get('nonce')!;
  return { agent, r, loc, state: loc.searchParams.get('state')! };
}
async function fullLogin() {
  const s = await startLogin();
  const cb = await s.agent.get(`/auth/google/callback?code=c0de&state=${encodeURIComponent(s.state)}`);
  return { ...s, cb };
}

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  closeSetup = configureApp(app, loadEnv()).close;
  await app.init();
});
afterAll(async () => {
  vi.restoreAllMocks();
  await app.close();
  await closeSetup();
  await prisma.$disconnect();
});
beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","SignatureSigner","SignatureRequest","Document","Movement","Case","UserRole","OrgMembership","User" CASCADE');
  const u = await prisma.user.create({ data: { run: '12345678-5', fullName: 'Funcionaria Workspace', email: 'Funcionaria.Workspace@slepvalparaiso.cl' } });
  await prisma.userRole.create({ data: { userId: u.id, role: 'FUNCIONARIO' } });
  claims = { email: 'funcionaria.workspace@slepvalparaiso.cl', email_verified: true, hd: 'slepvalparaiso.cl', name: 'Funcionaria Workspace' };
  signWith = googleKey.privateKey;
  mockGoogle();
});
afterEach(() => vi.restoreAllMocks());

describe('configuración', () => {
  it('informa ambos métodos sin exponer credenciales', async () => {
    const r = await request(app.getHttpServer()).get('/auth/config');
    expect(r.body).toEqual({ identityProvider: 'session', deploymentEnv: 'development', loginMethods: ['claveunica', 'google'], claveunicaEnv: 'qa' });
    expect(JSON.stringify(r.body)).not.toContain('secret');
  });
  it('exige dominios permitidos para Google', () => {
    const base = { DATABASE_URL: 'x', SESSION_SECRET: 'x'.repeat(40), IDENTITY_PROVIDER: 'session', LOGIN_METHODS: 'google', GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', GOOGLE_REDIRECT_URI: 'https://x.gob.cl/auth/google/callback' };
    expect(() => loadEnv(base as never)).toThrow(/GOOGLE_ALLOWED_DOMAINS/);
    expect(() => loadEnv({ ...base, GOOGLE_ALLOWED_DOMAINS: 'slepvalparaiso.cl' } as never)).not.toThrow();
    expect(() => loadEnv({ ...base, IDENTITY_PROVIDER: 'session', LOGIN_METHODS: '' } as never)).toThrow(/LOGIN_METHODS/);
  });
});

describe('ingreso con Google Workspace', () => {
  it('redirige a Google con PKCE S256, state y nonce aleatorios, y el dominio institucional', async () => {
    const { loc, r } = await startLogin();
    expect(r.status).toBe(302);
    expect(`${loc.origin}${loc.pathname}`).toBe(DISCOVERY.authorization_endpoint);
    expect(Object.fromEntries(['client_id', 'response_type', 'scope', 'redirect_uri', 'code_challenge_method', 'hd', 'prompt'].map((k) => [k, loc.searchParams.get(k)]))).toEqual({
      client_id: process.env.GOOGLE_CLIENT_ID, response_type: 'code', scope: 'openid email profile', redirect_uri: process.env.GOOGLE_REDIRECT_URI,
      code_challenge_method: 'S256', hd: 'slepvalparaiso.cl', prompt: 'select_account',
    });
    expect(loc.searchParams.get('state')!.length).toBeGreaterThanOrEqual(40);
    expect(loc.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    expect(r.headers.location).not.toContain('google-secret');
  });

  it('con token válido crea la sesión, envía el verificador PKCE y registra el método', async () => {
    const { agent, cb } = await fullLogin();
    expect(cb.headers.location).toBe('/inicio');
    expect(tokenCalls[0].get('code_verifier')).toMatch(/^[\w-]{64}$/);
    expect(tokenCalls[0].get('client_secret')).toBe('google-secret-de-prueba');
    const me = await agent.get('/api/v1/me');
    expect(me.body).toMatchObject({ run: '12345678-5', authMethod: 'google' });
    expect(await prisma.auditEvent.count({ where: { action: 'auth.login', diff: { equals: { provider: 'google' } } } })).toBe(1);
  });

  const rejects: [string, () => void, string][] = [
    ['firma de otra llave', () => { signWith = attackerKey.privateKey; }, 'error_google'],
    ['audiencia distinta', () => { claims.aud = 'otra-app'; }, 'error_google'],
    ['token expirado', () => { claims.exp = '-1m'; }, 'error_google'],
    ['nonce distinto (repetición)', () => { claims.nonceOverride = 'otro-nonce'; }, 'error_google'],
    ['correo no verificado', () => { claims.email_verified = false; }, 'error_google'],
    ['cuenta personal (sin hd)', () => { claims.hd = undefined; claims.email = 'alguien@gmail.com'; }, 'dominio_no_permitido'],
    ['otro dominio Workspace', () => { claims.hd = 'otro.cl'; claims.email = 'x@otro.cl'; }, 'dominio_no_permitido'],
  ];
  it.each(rejects)('rechaza: %s', async (_n, tamper, notice) => {
    tamper();
    const { agent, cb } = await fullLogin();
    expect(cb.headers.location).toBe('/login');
    expect((await agent.get('/api/v1/me')).status).toBe(401);
    expect((await agent.get('/auth/notice')).body.notice).toBe(notice);
  });

  it('correo institucional no registrado: no ingresa y la auditoría enmascara el correo', async () => {
    claims.email = 'no.registrado@slepvalparaiso.cl';
    const { agent, cb } = await fullLogin();
    expect(cb.headers.location).toBe('/login');
    expect((await agent.get('/auth/notice')).body.notice).toBe('no_autorizado_google');
    const denied = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'auth.login.denied' } });
    expect(JSON.stringify(denied.diff)).not.toContain('no.registrado@');
  });
  it('correo repetido en dos personas activas: no ingresa y avisa que el correo está duplicado', async () => {
    claims.email = 'duplicado@slepvalparaiso.cl';
    await prisma.user.create({ data: { run: '11111111-1', fullName: 'Uno', email: 'duplicado@slepvalparaiso.cl' } });
    await prisma.user.create({ data: { run: '22222222-2', fullName: 'Dos', email: 'Duplicado@slepvalparaiso.cl' } });
    const { agent, cb } = await fullLogin();
    expect(cb.headers.location).toBe('/login');
    expect((await agent.get('/auth/notice')).body.notice).toBe('correo_repetido');
  });

  it('state distinto o reutilizado no llama a Google', async () => {
    const s = await startLogin();
    await s.agent.get('/auth/google/callback?code=c&state=cualquier-otro-valor');
    expect(tokenCalls).toHaveLength(0);
    const reuse = await s.agent.get(`/auth/google/callback?code=c&state=${encodeURIComponent(s.state)}`);
    expect(reuse.headers.location).toBe('/login');
    expect(tokenCalls).toHaveLength(0);
  });

  it('cierre de sesión con Google vuelve a /login (no pasa por ClaveÚnica)', async () => {
    const { agent } = await fullLogin();
    const out = await agent.post('/auth/logout').set(CSRF_HEADER, CSRF_VALUE);
    expect(out.body.redirect).toBe('/login');
    expect((await agent.get('/api/v1/me')).status).toBe(401);
  });
});

describe('firma electrónica simple con sesión Google', () => {
  async function pendingSignatureFor(userRun: string) {
    const signer = await prisma.user.findUniqueOrThrow({ where: { run: userRun } });
    const ti = await prisma.user.create({ data: { run: '10000002-4', fullName: 'Operador TI' } });
    const kase = await prisma.case.create({ data: { module: 'EQUIPAMIENTO', kind: 'MOVIMIENTO_EQUIPO', status: 'FIRMA_EN_PROCESO', title: 't' } });
    const m = await prisma.movement.create({ data: { caseId: kase.id, type: 'ENTREGA_INICIAL', status: 'FIRMA_EN_PROCESO', recipientId: signer.id, operatorId: ti.id, recipientName: signer.fullName, recipientRun: signer.run } });
    const doc = await prisma.document.create({ data: { caseId: kase.id, version: 1, templateName: 't', templateVersion: '1', status: 'FINAL', originalKey: 'x/y.pdf', originalSha256: 'd'.repeat(64), signatureStatus: 'PENDIENTE_FES', verificationCode: 'ABCDEFGHJKMNPQR1' } });
    await prisma.signatureRequest.create({ data: { documentId: doc.id, provider: 'FES', environment: 'test', idempotencyKey: `fes-${doc.id}`, signers: { create: [
      { role: 'FUNCIONARIO', userId: signer.id, signerRun: signer.run, signerName: signer.fullName },
      { role: 'TI', userId: ti.id, signerRun: ti.run, signerName: ti.fullName },
    ] } } });
    return m.id;
  }

  it('firma con Google y deja la evidencia y la declaración correspondientes', async () => {
    const id = await pendingSignatureFor('12345678-5');
    const { agent } = await fullLogin();
    const r = await agent.post(`/api/v1/movements/${id}/simple-signature/sign`).set(CSRF_HEADER, CSRF_VALUE).send({ accept: true, documentSha256: 'd'.repeat(64) });
    expect(r.status).toBe(200);
    const ev = await prisma.signatureSigner.findFirstOrThrow({ where: { role: 'FUNCIONARIO' } });
    expect(ev.authMethod).toBe('google:workspace');
    expect(ev.declaration).toMatch(/Google Workspace/);
  });

  it('si Jurídica restringe la firma a ClaveÚnica, la sesión Google no puede firmar', async () => {
    const id = await pendingSignatureFor('12345678-5');
    const { agent } = await fullLogin();
    process.env.FES_ALLOWED_METHODS = 'claveunica';
    try {
      const r = await agent.post(`/api/v1/movements/${id}/simple-signature/sign`).set(CSRF_HEADER, CSRF_VALUE).send({ accept: true, documentSha256: 'd'.repeat(64) });
      expect(r.status).toBe(403);
      expect(r.body.code).toBe('METODO_NO_PERMITIDO_PARA_FIRMA');
    } finally {
      delete process.env.FES_ALLOWED_METHODS;
    }
  });
});
