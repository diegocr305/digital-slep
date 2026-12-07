/**
 * Flujo OIDC de ClaveÚnica de extremo a extremo, con el servicio oficial simulado (fetch interceptado).
 * Verifica los requisitos de certificación del Manual de Integración v6.6, sección 4.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { vi } from 'vitest';

// Configuración ClaveÚnica de PRUEBA (valores ficticios). Debe definirse antes de cargar el módulo.
Object.assign(process.env, {
  IDENTITY_PROVIDER: 'claveunica',
  CLAVEUNICA_ENV: 'sandbox',
  CLAVEUNICA_CLIENT_ID: 'test-client-id',
  CLAVEUNICA_CLIENT_SECRET: 'test-client-secret-no-real',
  CLAVEUNICA_REDIRECT_URI: 'https://digital-test.slepvalparaiso.gob.cl/auth/claveunica/callback',
  CLAVEUNICA_LOGOUT_REDIRECT_URI: 'https://digital-test.slepvalparaiso.gob.cl/login',
});

const { AppModule } = await import('../src/app.module');
const { CSRF_HEADER, CSRF_VALUE, configureApp } = await import('../src/app.setup');
const { loadEnv } = await import('../src/config/env');

const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const realFetch = globalThis.fetch;

type Calls = { url: string; init?: RequestInit }[];
let calls: Calls;
let userinfo: object;
let tokenStatus: number;

function mockClaveUnica() {
  calls = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === 'https://accounts.claveunica.gob.cl/openid/token/') {
      return new Response(JSON.stringify(tokenStatus === 200 ? { access_token: 'tok-123', token_type: 'bearer', expires_in: 3600 } : { error: 'invalid_grant' }), { status: tokenStatus });
    }
    if (url === 'https://accounts.claveunica.gob.cl/openid/userinfo/') {
      return new Response(JSON.stringify(userinfo), { status: 200 });
    }
    return realFetch(input as never, init);
  });
}

/** Ejecuta login: devuelve el agente con cookie de sesión y el state emitido. */
async function startLogin() {
  const agent = request.agent(app.getHttpServer());
  const r = await agent.get('/auth/claveunica/login');
  const location = new URL(r.headers.location);
  return { agent, r, location, state: location.searchParams.get('state')! };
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
  const u = await prisma.user.create({ data: { run: '44444444-4', fullName: 'Usuario Prueba Admin' } });
  await prisma.userRole.create({ data: { userId: u.id, role: 'ADMIN_TI' } });
  await prisma.user.create({ data: { run: '55555555-5', fullName: 'Usuario Inactivo', active: false } });
  userinfo = { sub: '1', RolUnico: { numero: 44444444, DV: '4', tipo: 'RUN' }, name: { nombres: ['Prueba'], apellidos: ['Uno'] } };
  tokenStatus = 200;
  mockClaveUnica();
});
afterEach(() => vi.restoreAllMocks());

describe('Paso 1 y 2: solicitud de autenticación', () => {
  it('redirige a pantalla completa a accounts.claveunica.gob.cl con scope "openid run name" y state dinámico', async () => {
    const a = await startLogin();
    const b = await startLogin();
    expect(a.r.status).toBe(302);
    expect(`${a.location.origin}${a.location.pathname}`).toBe('https://accounts.claveunica.gob.cl/openid/authorize/');
    expect(a.location.searchParams.get('response_type')).toBe('code');
    expect(a.location.searchParams.get('scope')).toBe('openid run name');
    expect(a.location.searchParams.get('client_id')).toBe('test-client-id');
    expect(a.location.searchParams.get('redirect_uri')).toBe(process.env.CLAVEUNICA_REDIRECT_URI);
    expect(a.state.length).toBeGreaterThanOrEqual(30);
    expect(a.state).not.toBe(b.state);
    expect(a.r.headers.location).not.toContain('test-client-secret');
  });

  it('la cookie de sesión es HttpOnly y SameSite=Lax', async () => {
    const { r } = await startLogin();
    const cookie = String(r.headers['set-cookie']);
    expect(cookie).toContain('slep.sid=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
  });
});

describe('Pasos 3 a 6: callback', () => {
  it('con state válido llama token/ y userinfo/ desde el backend y crea la sesión', async () => {
    const { agent, state } = await startLogin();
    const cb = await agent.get(`/auth/claveunica/callback?code=abc123&state=${encodeURIComponent(state)}`);
    expect(cb.status).toBe(302);
    expect(cb.headers.location).toBe('/inicio');

    expect(calls.map((c) => c.url)).toEqual(['https://accounts.claveunica.gob.cl/openid/token/', 'https://accounts.claveunica.gob.cl/openid/userinfo/']);
    const tokenBody = new URLSearchParams(String(calls[0].init!.body));
    expect(calls[0].init!.method).toBe('POST');
    expect(Object.fromEntries(tokenBody)).toEqual({
      client_id: 'test-client-id', client_secret: 'test-client-secret-no-real', redirect_uri: process.env.CLAVEUNICA_REDIRECT_URI,
      grant_type: 'authorization_code', code: 'abc123', state,
    });
    expect(calls[1].init!.method).toBe('POST');
    expect((calls[1].init!.headers as Record<string, string>).authorization).toBe('Bearer tok-123');

    const me = await agent.get('/api/v1/me');
    expect(me.status).toBe(200);
    expect(me.body.run).toBe('44444444-4');
    expect(await prisma.auditEvent.count({ where: { action: 'auth.login' } })).toBe(1);
  });

  it('regenera la sesión al autenticar (evita fijación de sesión)', async () => {
    const { agent, r, state } = await startLogin();
    const before = String(r.headers['set-cookie']).match(/slep\.sid=([^;]+)/)![1];
    const cb = await agent.get(`/auth/claveunica/callback?code=abc&state=${encodeURIComponent(state)}`);
    const after = String(cb.headers['set-cookie']).match(/slep\.sid=([^;]+)/)![1];
    expect(after).not.toBe(before);
  });

  it('rechaza state distinto, ausente o reutilizado sin llamar a ClaveÚnica', async () => {
    const { agent, state } = await startLogin();
    const bad = await agent.get('/auth/claveunica/callback?code=abc&state=otro-valor-cualquiera-de-30-caracteres');
    expect(bad.headers.location).toBe('/login');
    expect(calls).toHaveLength(0);
    // el state se consumió en el intento anterior: no se puede reutilizar
    const reuse = await agent.get(`/auth/claveunica/callback?code=abc&state=${encodeURIComponent(state)}`);
    expect(reuse.headers.location).toBe('/login');
    expect(calls).toHaveLength(0);
    expect((await agent.get('/auth/notice')).body.notice).toBe('estado_invalido');
    expect((await agent.get('/api/v1/me')).status).toBe(401);
  });

  it('un intento de ingreso vencido (más de 10 minutos) se rechaza sin llamar a ClaveÚnica', async () => {
    const { agent, state } = await startLogin();
    const now = Date.now();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(now + 11 * 60_000);
    try {
      const cb = await agent.get(`/auth/claveunica/callback?code=abc&state=${encodeURIComponent(state)}`);
      expect(cb.headers.location).toBe('/login');
    } finally {
      spy.mockRestore();
    }
    expect(calls).toHaveLength(0);
    expect((await agent.get('/auth/notice')).body.notice).toBe('estado_invalido');
  });
  it('si el usuario cancela en ClaveÚnica vuelve al login con aviso', async () => {
    const { agent } = await startLogin();
    const cb = await agent.get('/auth/claveunica/callback?error=access_denied');
    expect(cb.headers.location).toBe('/login');
    expect((await agent.get('/auth/notice')).body.notice).toBe('cancelado');
  });

  it('error del endpoint token/ no crea sesión', async () => {
    tokenStatus = 400;
    const { agent, state } = await startLogin();
    const cb = await agent.get(`/auth/claveunica/callback?code=abc&state=${encodeURIComponent(state)}`);
    expect(cb.headers.location).toBe('/login');
    expect((await agent.get('/api/v1/me')).status).toBe(401);
    expect((await agent.get('/auth/notice')).body.notice).toBe('error_claveunica');
  });

  it('rechaza un RUN con dígito verificador inválido', async () => {
    userinfo = { RolUnico: { numero: 44444444, DV: '1' } };
    const { agent, state } = await startLogin();
    await agent.get(`/auth/claveunica/callback?code=abc&state=${encodeURIComponent(state)}`);
    expect((await agent.get('/api/v1/me')).status).toBe(401);
  });

  it('RUN no registrado: cierre de sesión implícito en ClaveÚnica y aviso "no_autorizado"', async () => {
    userinfo = { RolUnico: { numero: 88888888, DV: '8' } };
    const { agent, state } = await startLogin();
    const cb = await agent.get(`/auth/claveunica/callback?code=abc&state=${encodeURIComponent(state)}`);
    expect(cb.headers.location).toBe(`https://accounts.claveunica.gob.cl/api/v1/accounts/app/logout?redirect=${encodeURIComponent(process.env.CLAVEUNICA_LOGOUT_REDIRECT_URI!)}`);
    expect((await agent.get('/api/v1/me')).status).toBe(401);
    expect((await agent.get('/auth/notice')).body.notice).toBe('no_autorizado');
    const denied = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'auth.login.denied' } });
    expect(JSON.stringify(denied.diff)).not.toContain('88888888'); // RUN enmascarado
  });

  it('usuario registrado pero inactivo tampoco ingresa', async () => {
    userinfo = { RolUnico: { numero: 55555555, DV: '5' } };
    const { agent, state } = await startLogin();
    const cb = await agent.get(`/auth/claveunica/callback?code=abc&state=${encodeURIComponent(state)}`);
    expect(cb.headers.location).toContain('https://accounts.claveunica.gob.cl/api/v1/accounts/app/logout');
  });
});

describe('Paso 7: cierre de sesión', () => {
  it('destruye la sesión propia y entrega la URL oficial de logout con redirect registrado', async () => {
    const { agent, state } = await startLogin();
    await agent.get(`/auth/claveunica/callback?code=abc&state=${encodeURIComponent(state)}`);
    expect((await agent.get('/api/v1/me')).status).toBe(200);

    const out = await agent.post('/auth/logout').set(CSRF_HEADER, CSRF_VALUE);
    expect(out.status).toBe(200);
    expect(out.body.redirect).toBe(`https://accounts.claveunica.gob.cl/api/v1/accounts/app/logout?redirect=${encodeURIComponent(process.env.CLAVEUNICA_LOGOUT_REDIRECT_URI!)}`);
    expect((await agent.get('/api/v1/me')).status).toBe(401);
    expect(await prisma.auditEvent.count({ where: { action: 'auth.logout' } })).toBe(1);
  });

  it('logout sin cabecera CSRF es rechazado', async () => {
    const r = await request(app.getHttpServer()).post('/auth/logout');
    expect(r.status).toBe(403);
  });
});

describe('firma electrónica simple con ClaveÚnica', () => {
  /** Movimiento en firma con el usuario 44444444-4 como firmante FUNCIONARIO y otro firmante TI pendiente. */
  async function pendingSignature() {
    const signer = await prisma.user.findUniqueOrThrow({ where: { run: '44444444-4' } });
    const ti = await prisma.user.create({ data: { run: '10000002-4', fullName: 'Operador TI' } });
    const kase = await prisma.case.create({ data: { module: 'EQUIPAMIENTO', kind: 'MOVIMIENTO_EQUIPO', status: 'FIRMA_EN_PROCESO', title: 't' } });
    const m = await prisma.movement.create({
      data: { caseId: kase.id, type: 'ENTREGA_INICIAL', status: 'FIRMA_EN_PROCESO', recipientId: signer.id, operatorId: ti.id, recipientName: signer.fullName, recipientRun: signer.run },
    });
    const doc = await prisma.document.create({
      data: { caseId: kase.id, version: 1, templateName: 't', templateVersion: '1', status: 'FINAL', originalKey: 'x/y.pdf', originalSha256: 'c'.repeat(64), signatureStatus: 'PENDIENTE_FES', verificationCode: 'ABCDEFGHJKMNPQRS' },
    });
    await prisma.signatureRequest.create({
      data: { documentId: doc.id, provider: 'FES', environment: 'test', idempotencyKey: `fes-${doc.id}`, signers: { create: [
        { role: 'FUNCIONARIO', userId: signer.id, signerRun: signer.run, signerName: signer.fullName },
        { role: 'TI', userId: ti.id, signerRun: ti.run, signerName: ti.fullName },
      ] } },
    });
    return m.id;
  }
  const login = async (returnTo?: string) => {
    const agent = request.agent(app.getHttpServer());
    const r = await agent.get(`/auth/claveunica/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`);
    const state = new URL(r.headers.location).searchParams.get('state')!;
    const cb = await agent.get(`/auth/claveunica/callback?code=abc&state=${encodeURIComponent(state)}`);
    return { agent, cb };
  };

  it('firma con autenticación reciente y exige reingreso si es antigua', async () => {
    const id = await pendingSignature();
    const { agent } = await login();
    const sign = () => agent.post(`/api/v1/movements/${id}/simple-signature/sign`).set(CSRF_HEADER, CSRF_VALUE).send({ accept: true, documentSha256: 'c'.repeat(64) });

    // Se envejece la autenticación de la sesión directamente en la tabla de sesiones.
    const rows = await prisma.userSession.findMany();
    for (const s of rows) {
      const sess = s.sess as Record<string, unknown>;
      if (sess.userId) await prisma.userSession.update({ where: { sid: s.sid }, data: { sess: { ...sess, authAt: Date.now() - 2 * 3600_000 } } });
    }
    const stale = await sign();
    expect(stale.status).toBe(401);
    expect(stale.body.code).toBe('REAUTH_REQUIRED');

    const fresh = await login(`/equipamiento/movimientos/${id}`);
    expect(fresh.cb.headers.location).toBe(`/equipamiento/movimientos/${id}`);
    const ok = await fresh.agent.post(`/api/v1/movements/${id}/simple-signature/sign`).set(CSRF_HEADER, CSRF_VALUE).set('user-agent', 'prueba/1.0').send({ accept: true, documentSha256: 'c'.repeat(64) });
    expect(ok.status).toBe(200);
    const evidence = await prisma.signatureSigner.findFirstOrThrow({ where: { role: 'FUNCIONARIO' } });
    expect(evidence).toMatchObject({ status: 'FIRMADO', authMethod: 'claveunica:sandbox', userAgent: 'prueba/1.0', documentSha256: 'c'.repeat(64) });
    expect(evidence.authAt).toBeInstanceOf(Date);
    expect(evidence.declaration).toMatch(/ClaveÚnica/);
  });

  it('returnTo solo acepta rutas internas (sin redirección abierta)', async () => {
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example']) {
      const { cb } = await login(bad);
      expect(cb.headers.location).toBe('/inicio');
    }
  });
});

describe('modo claveunica', () => {
  it('ignora la cabecera de identidad simulada x-dev-run', async () => {
    expect((await request(app.getHttpServer()).get('/api/v1/me').set('x-dev-run', '44444444-4')).status).toBe(401);
  });
  it('/auth/config informa el mecanismo activo sin exponer credenciales', async () => {
    const r = await request(app.getHttpServer()).get('/auth/config');
    expect(r.body).toEqual({ identityProvider: 'session', deploymentEnv: 'development', loginMethods: ['claveunica'], claveunicaEnv: 'sandbox' });
  });
  it('loadEnv exige credenciales y rechaza URIs con query, IP o sin HTTPS en producción', () => {
    const base = { DATABASE_URL: 'x', SESSION_SECRET: 'x'.repeat(40), IDENTITY_PROVIDER: 'claveunica' };
    expect(() => loadEnv(base as never)).toThrow(/Faltan variables/);
    const full = { ...base, CLAVEUNICA_CLIENT_ID: 'a', CLAVEUNICA_CLIENT_SECRET: 'b', CLAVEUNICA_REDIRECT_URI: 'https://x.gob.cl/cb', CLAVEUNICA_LOGOUT_REDIRECT_URI: 'https://x.gob.cl/login' };
    expect(() => loadEnv(full as never)).not.toThrow();
    expect(() => loadEnv({ ...full, CLAVEUNICA_REDIRECT_URI: 'https://x.gob.cl/cb?a=1' } as never)).toThrow(/query/);
    expect(() => loadEnv({ ...full, CLAVEUNICA_REDIRECT_URI: 'https://10.0.0.1/cb' } as never)).toThrow(/IP/);
    expect(() => loadEnv({ ...full, NODE_ENV: 'production', SIGNATURE_PROVIDER: 'firmagob', STORAGE_PROVIDER: 's3', S3_BUCKET: 'b', APP_BASE_URL: 'https://x.gob.cl', CLAVEUNICA_REDIRECT_URI: 'http://x.gob.cl/cb' } as never)).toThrow(/HTTPS/);
  });
});
