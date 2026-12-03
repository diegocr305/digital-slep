/** Modo producción sin FirmaGob: la firma electrónica se rechaza y solo procede la firma manuscrita digitalizada. */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import { randomUUID } from 'node:crypto';
import request from 'supertest';

process.env.SIGNATURE_PROVIDER = 'disabled';
const { AppModule } = await import('../src/app.module');
const { CSRF_HEADER, CSRF_VALUE, configureApp } = await import('../src/app.setup');
const { loadEnv } = await import('../src/config/env');

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  closeSetup = configureApp(app, loadEnv()).close;
  await app.init();
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","SignatureSigner","SignatureRequest","Document","DeadlineAlert","Deadline","CaseTask","TechnicalInspection","MovementItem","Movement","AssetAssignment","Asset","Case","UserRole","OrgMembership","User" CASCADE');
  for (const [n, role] of [[10000001, 'ADMIN_TI'], [10000002, 'OPERADOR_TI'], [10000003, 'FUNCIONARIO']] as const) {
    const u = await prisma.user.create({ data: { run: run(n), fullName: `U${n}` } });
    await prisma.userRole.create({ data: { userId: u.id, role } });
  }
});
afterAll(async () => {
  await app.close();
  await closeSetup();
  await prisma.$disconnect();
});

it('informa la firma deshabilitada y rechaza la firma electrónica con un código estable', async () => {
  const cfg = await http().get('/api/v1/config').set(as(run(10000002)));
  expect(cfg.body.signature).toEqual({ simple: true, provider: 'DISABLED', enabled: false, legallyValid: false });

  const asset = await http().post('/api/v1/assets').set(as(run(10000002))).send({ category: 'NOTEBOOK', serial: 'D-1' });
  const mv = await http().post('/api/v1/movements').set(as(run(10000002))).send({
    type: 'ENTREGA_INICIAL', recipientRun: run(10000003), items: [{ assetId: asset.body.id, description: 'Notebook', condition: 'N' }],
  });
  await http().post(`/api/v1/movements/${mv.body.id}/submit`).set(as(run(10000002)));
  await http().post(`/api/v1/movements/${mv.body.id}/approve`).set(as(run(10000001)));

  const sign = await http().post(`/api/v1/movements/${mv.body.id}/signatures`).set(as(run(10000002))).set('Idempotency-Key', randomUUID());
  expect(sign.status).toBe(409);
  expect(sign.body.code).toBe('FIRMA_ELECTRONICA_NO_HABILITADA');
  expect(await prisma.signatureRequest.count()).toBe(0);

  // la vía manuscrita sigue disponible
  expect((await http().post(`/api/v1/movements/${mv.body.id}/documents/finalize`).set(as(run(10000002)))).status).toBe(201);
  const up = await http().post(`/api/v1/movements/${mv.body.id}/documents/signed-scan`).set(as(run(10000002))).attach('file', Buffer.from('%PDF-1.4\n%%EOF'), 'a.pdf');
  expect(up.body.signatureStatus).toBe('FIRMA_MANUSCRITA');
});

it('producción arranca con firma deshabilitada (y sigue prohibiendo la simulación)', () => {
  const prod = {
    NODE_ENV: 'production', DATABASE_URL: 'x', SESSION_SECRET: 'x'.repeat(40), APP_BASE_URL: 'https://digital.slepvalparaiso.gob.cl',
    IDENTITY_PROVIDER: 'claveunica', CLAVEUNICA_CLIENT_ID: 'a', CLAVEUNICA_CLIENT_SECRET: 'b',
    CLAVEUNICA_REDIRECT_URI: 'https://digital.slepvalparaiso.gob.cl/auth/claveunica/callback', CLAVEUNICA_LOGOUT_REDIRECT_URI: 'https://digital.slepvalparaiso.gob.cl/login',
    STORAGE_PROVIDER: 's3', S3_BUCKET: 'bucket-prueba',
  };
  expect(() => loadEnv({ ...prod, SIGNATURE_PROVIDER: 'disabled' } as never)).not.toThrow();
  expect(() => loadEnv({ ...prod, SIGNATURE_PROVIDER: 'mock' } as never)).toThrow();
  expect(() => loadEnv({ ...prod, SIGNATURE_PROVIDER: 'disabled', S3_BUCKET: undefined } as never)).toThrow(/S3_BUCKET/);
});
