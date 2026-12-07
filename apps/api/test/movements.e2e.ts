import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { NotifyService } from '../src/notifications/notify.service';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const ADMIN = run(10000001);
const OPERATOR = run(10000002);
const FUNC = run(10000003);
const OTHER = run(10000005);

let app: INestApplication;
const prisma = new PrismaClient();
const http = () => request(app.getHttpServer());
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
let closeSetup: () => Promise<void>;

async function reset() {
  if (app) await app.get(NotifyService).flush();
  await prisma.$executeRawUnsafe(
    'TRUNCATE "user_sessions","AuditEvent","SignatureSigner","SignatureRequest","Document","DeadlineAlert","Deadline","CaseTask","TechnicalInspection","MovementItem","Movement","AssetAssignment","Asset","Case","TeamMember","Team","UserRole","OrgMembership","OrgUnit","User" CASCADE',
  );
  const mk = async (n: number, name: string, roles: string[]) => {
    const u = await prisma.user.create({ data: { run: run(n), fullName: name, email: `${n}@ejemplo.invalid`, position: 'Cargo' } });
    for (const r of roles) await prisma.userRole.create({ data: { userId: u.id, role: r } });
    return u;
  };
  await mk(10000001, 'Admin TI', ['ADMIN_TI']);
  await mk(10000002, 'Operador TI', ['OPERADOR_TI']);
  await mk(10000003, 'Funcionaria Uno', ['FUNCIONARIO']);
  await mk(10000005, 'Funcionario Dos', ['FUNCIONARIO']);
}

async function newAsset(serial: string) {
  const r = await http().post('/api/v1/assets').set(as(OPERATOR)).send({ category: 'NOTEBOOK', brand: 'X', model: 'Y', serial });
  expect(r.status).toBe(201);
  return r.body.id as string;
}

const delivery = (assetId: string, recipientRun = FUNC) => ({
  type: 'ENTREGA_INICIAL', recipientRun,
  items: [{ assetId, description: 'Notebook', brandModel: 'X Y', serialOrInventory: 'S', condition: 'N' }],
});

async function toReadyForSign(body: object) {
  const c = await http().post('/api/v1/movements').set(as(OPERATOR)).send(body);
  expect(c.status).toBe(201);
  const id = c.body.id as string;
  expect((await http().post(`/api/v1/movements/${id}/submit`).set(as(OPERATOR))).status).toBe(200);
  expect((await http().post(`/api/v1/movements/${id}/approve`).set(as(ADMIN))).status).toBe(200);
  return id;
}
const sign = (id: string) => http().post(`/api/v1/movements/${id}/signatures`).set(as(OPERATOR)).set('Idempotency-Key', randomUUID()).send();

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  closeSetup = configureApp(app, loadEnv()).close;
  await app.init();
});
afterAll(async () => {
  await app.close();
  await closeSetup();
  await prisma.$disconnect();
});
beforeEach(reset);

describe('acceso', () => {
  it('rechaza sin identidad (401) y usuario no habilitado (401)', async () => {
    expect((await http().get('/api/v1/assets')).status).toBe(401);
    expect((await http().get('/api/v1/assets').set(as(run(99999999)))).status).toBe(401);
  });
  it('funcionario sin permisos no crea ni lista activos (403)', async () => {
    expect((await http().get('/api/v1/assets').set(as(FUNC))).status).toBe(403);
    expect((await http().post('/api/v1/movements').set(as(FUNC)).send({})).status).toBe(403);
  });
  it('valida entrada con error estable (400)', async () => {
    const r = await http().post('/api/v1/movements').set(as(OPERATOR)).send({ type: 'PRESTAMO_TEMPORAL', recipientRun: FUNC, items: [{ description: 'x', condition: 'N' }] });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('VALIDATION_ERROR');
  });
});

describe('activos', () => {
  it('inventario único: segundo activo con mismo número da 409', async () => {
    const body = { category: 'MONITOR', inventoryNumber: 'INV-1' };
    expect((await http().post('/api/v1/assets').set(as(OPERATOR)).send(body)).status).toBe(201);
    expect((await http().post('/api/v1/assets').set(as(OPERATOR)).send(body)).status).toBe(409);
  });
});

describe('entrega con acta y firma simulada', () => {
  it('genera PDF con hash verificable, firma simulada (nunca FIRMADO) y asigna custodia', async () => {
    const assetId = await newAsset('SN-1');
    const id = await toReadyForSign(delivery(assetId));

    const pv = await http().post(`/api/v1/movements/${id}/documents/preview`).set(as(OPERATOR));
    expect(pv.status).toBe(201);
    const dl = await http().get(`/api/v1/documents/${pv.body.id}/download`).set(as(OPERATOR)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(dl.status).toBe(200);
    expect((dl.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    expect(createHash('sha256').update(dl.body as Buffer).digest('hex')).toBe(pv.body.sha256);

    const s = await sign(id);
    expect(s.status).toBe(201);
    expect(s.body.status).toBe('SIMULADO');

    const m = await http().get(`/api/v1/movements/${id}`).set(as(OPERATOR));
    expect(m.body.status).toBe('FIRMADO');
    const finalDoc = m.body.case.documents.at(-1);
    expect(finalDoc.signatureStatus).toBe('SIMULADO');
    expect(finalDoc.signatureStatus).not.toBe('FIRMADO');

    const a = await http().get(`/api/v1/assets/${assetId}`).set(as(OPERATOR));
    expect(a.body.operationalStatus).toBe('ASIGNADO');
    expect(a.body.reconciliation).toBe('PENDIENTE_CONCILIACION');
    expect(a.body.assignments.filter((x: { endedAt: unknown }) => !x.endedAt)).toHaveLength(1);
  });

  it('sign es idempotente con la misma Idempotency-Key', async () => {
    const id = await toReadyForSign(delivery(await newAsset('SN-2')));
    const key = randomUUID();
    const a = await http().post(`/api/v1/movements/${id}/signatures`).set(as(OPERATOR)).set('Idempotency-Key', key);
    const b = await http().post(`/api/v1/movements/${id}/signatures`).set(as(OPERATOR)).set('Idempotency-Key', key);
    expect(a.status).toBe(201);
    expect(b.body.id).toBe(a.body.id);
  });

  it('firma exige estado LISTO_PARA_FIRMA', async () => {
    const c = await http().post('/api/v1/movements').set(as(OPERATOR)).send(delivery(await newAsset('SN-3')));
    expect((await sign(c.body.id)).status).toBe(409);
  });
});

describe('control de doble asignación', () => {
  it('no permite un borrador sobre un activo con custodia vigente (409)', async () => {
    const assetId = await newAsset('SN-4');
    const id = await toReadyForSign(delivery(assetId));
    await sign(id);
    const r = await http().post('/api/v1/movements').set(as(OPERATOR)).send(delivery(assetId, OTHER));
    expect(r.status).toBe(409);
  });

  it('con borradores simultáneos sobre el mismo activo, solo una firma obtiene la custodia', async () => {
    const assetId = await newAsset('SN-5');
    const id1 = await toReadyForSign(delivery(assetId, FUNC));
    const id2 = await toReadyForSign(delivery(assetId, OTHER));
    const results = await Promise.all([sign(id1), sign(id2)]);
    const active = await prisma.assetAssignment.count({ where: { assetId, endedAt: null } });
    expect(active).toBe(1);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
  });
});

describe('préstamo y devolución', () => {
  it('préstamo genera plazo con alertas', async () => {
    const assetId = await newAsset('SN-6');
    const due = new Date(Date.now() + 7 * 864e5).toISOString();
    const id = await toReadyForSign({ ...delivery(assetId), type: 'PRESTAMO_TEMPORAL', expectedReturnDate: due });
    await sign(id);
    const m = await http().get(`/api/v1/movements/${id}`).set(as(OPERATOR));
    expect(m.body.case.deadlines).toHaveLength(1);
    expect(m.body.case.deadlines[0].alertDaysBefore).toEqual([3, 1, 0]);
  });

  it('devolución deja el equipo EN_REVISION, impide reasignarlo y la revisión técnica lo habilita', async () => {
    const assetId = await newAsset('SN-7');
    await sign(await toReadyForSign(delivery(assetId)));

    const ret = { type: 'DEVOLUCION', recipientRun: FUNC, items: [{ assetId, description: 'Notebook', condition: 'U' }] };
    await sign(await toReadyForSign(ret));
    let a = await http().get(`/api/v1/assets/${assetId}`).set(as(OPERATOR));
    expect(a.body.operationalStatus).toBe('EN_REVISION');

    // reasignación prematura bloqueada
    expect((await http().post('/api/v1/movements').set(as(OPERATOR)).send(delivery(assetId, OTHER))).status).toBe(409);

    const insp = await http().post(`/api/v1/assets/${assetId}/technical-inspections`).set(as(OPERATOR)).send({ classification: 'OPERATIVO', checklist: { pantalla: true } });
    expect(insp.status).toBe(201);
    a = await http().get(`/api/v1/assets/${assetId}`).set(as(OPERATOR));
    expect(a.body.operationalStatus).toBe('DISPONIBLE');
    expect((await http().post('/api/v1/movements').set(as(OPERATOR)).send(delivery(assetId, OTHER))).status).toBe(201);
  });

  it('faltante en devolución crea tarea de seguimiento y conserva la custodia', async () => {
    const assetId = await newAsset('SN-8');
    await sign(await toReadyForSign(delivery(assetId)));
    const id = await toReadyForSign({ type: 'DEVOLUCION', recipientRun: FUNC, items: [{ assetId, description: 'Notebook', condition: 'U', missing: true }] });
    await sign(id);
    const m = await http().get(`/api/v1/movements/${id}`).set(as(OPERATOR));
    expect(m.body.case.tasks).toHaveLength(1);
    expect(await prisma.assetAssignment.count({ where: { assetId, endedAt: null } })).toBe(1);
  });

  it('clasificación de revisión solo aplica a equipos EN_REVISION', async () => {
    const assetId = await newAsset('SN-9');
    const r = await http().post(`/api/v1/assets/${assetId}/technical-inspections`).set(as(OPERATOR)).send({ classification: 'OPERATIVO' });
    expect(r.status).toBe(409);
  });
});

describe('documentos y privacidad', () => {
  it('otro funcionario no ve ni descarga actas ajenas; el titular sí', async () => {
    const id = await toReadyForSign(delivery(await newAsset('SN-10')));
    const pv = await http().post(`/api/v1/movements/${id}/documents/preview`).set(as(OPERATOR));
    expect((await http().get(`/api/v1/movements/${id}`).set(as(OTHER))).status).toBe(403);
    expect((await http().get(`/api/v1/documents/${pv.body.id}/download`).set(as(OTHER))).status).toBe(403);
    expect((await http().get(`/api/v1/documents/${pv.body.id}/download`).set(as(FUNC))).status).toBe(200);
    const list = await http().get('/api/v1/movements').set(as(OTHER));
    expect(list.body.data).toHaveLength(0);
  });

  it('detecta alteración del archivo almacenado (hash)', async () => {
    const id = await toReadyForSign(delivery(await newAsset('SN-11')));
    const pv = await http().post(`/api/v1/movements/${id}/documents/preview`).set(as(OPERATOR));
    const doc = await prisma.document.findUniqueOrThrow({ where: { id: pv.body.id } });
    const { promises: fs } = await import('node:fs');
    const path = await import('node:path');
    await fs.appendFile(path.resolve('./storage-test', doc.originalKey), 'x');
    expect((await http().get(`/api/v1/documents/${doc.id}/download`).set(as(OPERATOR))).status).toBe(409);
  });
});

describe('auditoría', () => {
  it('registra eventos y es append-only', async () => {
    await toReadyForSign(delivery(await newAsset('SN-12')));
    const ev = await prisma.auditEvent.findMany();
    expect(ev.map((e) => e.action)).toEqual(expect.arrayContaining(['asset.create', 'movement.create', 'movement.submit', 'movement.approve']));
    await expect(prisma.auditEvent.updateMany({ data: { action: 'x' } })).rejects.toThrow();
    await expect(prisma.auditEvent.deleteMany()).rejects.toThrow();
  });
  it('solo ADMIN_PLATAFORMA/AUDITOR consultan la auditoría', async () => {
    expect((await http().get('/api/v1/audit/events').set(as(OPERATOR))).status).toBe(403);
  });
});

describe('firma manuscrita digitalizada', () => {
  const fakeScan = Buffer.from('%PDF-1.4\n% acta escaneada de prueba\n%%EOF\n');

  it('finaliza, recibe el escaneo firmado, aplica custodia y guarda el firmado aparte con hash', async () => {
    const assetId = await newAsset('SN-M1');
    const id = await toReadyForSign(delivery(assetId));

    const fin = await http().post(`/api/v1/movements/${id}/documents/finalize`).set(as(OPERATOR));
    expect(fin.status).toBe(201);
    let m = await http().get(`/api/v1/movements/${id}`).set(as(OPERATOR));
    expect(m.body.status).toBe('FIRMA_EN_PROCESO');
    expect(m.body.case.documents.at(-1).signatureStatus).toBe('PENDIENTE_FIRMA_MANUSCRITA');
    // la custodia todavía no cambia
    expect((await http().get(`/api/v1/assets/${assetId}`).set(as(OPERATOR))).body.operationalStatus).toBe('DISPONIBLE');

    const notPdf = await http().post(`/api/v1/movements/${id}/documents/signed-scan`).set(as(OPERATOR)).attach('file', Buffer.from('hola'), 'acta.pdf');
    expect(notPdf.status).toBe(400);

    const up = await http().post(`/api/v1/movements/${id}/documents/signed-scan`).set(as(OPERATOR)).attach('file', fakeScan, { filename: 'acta.pdf', contentType: 'application/pdf' });
    expect(up.status).toBe(201);
    expect(up.body.signatureStatus).toBe('FIRMA_MANUSCRITA');
    expect(up.body.signatureStatus).not.toBe('FIRMADO');

    m = await http().get(`/api/v1/movements/${id}`).set(as(OPERATOR));
    expect(m.body.status).toBe('FIRMADO');
    expect((await http().get(`/api/v1/assets/${assetId}`).set(as(OPERATOR))).body.operationalStatus).toBe('ASIGNADO');

    const dl = await http().get(`/api/v1/documents/${fin.body.id}/download?signed=true`).set(as(OPERATOR)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(dl.status).toBe(200);
    expect(Buffer.compare(dl.body as Buffer, fakeScan)).toBe(0);
    // el original sigue disponible por separado
    expect((await http().get(`/api/v1/documents/${fin.body.id}/download`).set(as(OPERATOR))).status).toBe(200);
  });

  it('no acepta un segundo escaneo ni subir sin finalizar', async () => {
    const id = await toReadyForSign(delivery(await newAsset('SN-M2')));
    expect((await http().post(`/api/v1/movements/${id}/documents/signed-scan`).set(as(OPERATOR)).attach('file', fakeScan, 'a.pdf')).status).toBe(409);
    await http().post(`/api/v1/movements/${id}/documents/finalize`).set(as(OPERATOR));
    expect((await http().post(`/api/v1/movements/${id}/documents/signed-scan`).set(as(OPERATOR)).attach('file', fakeScan, 'a.pdf')).status).toBe(201);
    expect((await http().post(`/api/v1/movements/${id}/documents/signed-scan`).set(as(OPERATOR)).attach('file', fakeScan, 'a.pdf')).status).toBe(409);
  });

  it('permite anular mientras espera la firma manuscrita', async () => {
    const id = await toReadyForSign(delivery(await newAsset('SN-M3')));
    await http().post(`/api/v1/movements/${id}/documents/finalize`).set(as(OPERATOR));
    const c = await http().post(`/api/v1/movements/${id}/cancel`).set(as(ADMIN));
    expect(c.status).toBe(200);
    expect(c.body.status).toBe('ANULADO');
  });

  it('rechaza archivos sobre el límite (413)', async () => {
    const id = await toReadyForSign(delivery(await newAsset('SN-M4')));
    await http().post(`/api/v1/movements/${id}/documents/finalize`).set(as(OPERATOR));
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(11 * 1024 * 1024)]);
    expect((await http().post(`/api/v1/movements/${id}/documents/signed-scan`).set(as(OPERATOR)).attach('file', big, 'a.pdf')).status).toBe(413);
  });

  it('funcionario no puede subir actas firmadas', async () => {
    const id = await toReadyForSign(delivery(await newAsset('SN-M5')));
    await http().post(`/api/v1/movements/${id}/documents/finalize`).set(as(OPERATOR));
    expect((await http().post(`/api/v1/movements/${id}/documents/signed-scan`).set(as(FUNC)).attach('file', fakeScan, 'a.pdf')).status).toBe(403);
  });
});

describe('firma electrónica simple y verificación pública', () => {
  const getBin = (url: string, who: string) => http().get(url).set(as(who)).buffer(true).parse((res, cb) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  const signAs = (id: string, who: string, documentSha256: string, accept = true) =>
    http().post(`/api/v1/movements/${id}/simple-signature/sign`).set(as(who)).send({ accept, documentSha256 });
  const latestDoc = async (id: string, who = OPERATOR) => (await http().get(`/api/v1/movements/${id}`).set(as(who))).body.case.documents.at(-1);

  it('flujo completo: TI inicia, firman funcionario y TI, se aplica custodia y se verifica por código', async () => {
    const assetId = await newAsset('SN-F1');
    const id = await toReadyForSign(delivery(assetId));
    const start = await http().post(`/api/v1/movements/${id}/simple-signature`).set(as(OPERATOR));
    expect(start.status).toBe(201);
    expect(start.body.verificationCode).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/);

    let doc = await latestDoc(id, FUNC);
    expect(doc.signatureStatus).toBe('PENDIENTE_FES');
    expect(doc.signatureRequests[0].signers.map((s: { role: string; status: string }) => `${s.role}:${s.status}`)).toEqual(['FUNCIONARIO:PENDIENTE', 'TI:PENDIENTE']);
    expect((await http().get('/api/v1/dashboard').set(as(FUNC))).body.mine.pendingSignatures).toHaveLength(1);
    // La campana y el correo de pendientes avisan del acta aunque el funcionario no tenga el módulo de movimientos.
    const pend = (await http().get('/api/v1/me/pending').set(as(FUNC))).body;
    expect(pend.items.find((i: { code: string }) => i.code === 'actas_firma')).toMatchObject({ count: 1, entries: [{ to: `/equipamiento/movimientos/${id}` }] });
    await app.get(NotifyService).flush();
    const func = await prisma.user.findUniqueOrThrow({ where: { run: FUNC } });
    expect((await prisma.auditEvent.findMany({ where: { action: { startsWith: 'mail.' }, diff: { path: ['template'], equals: 'acta_por_firmar' } } })).map((m) => m.entityId)).toEqual([func.id]);

    expect((await signAs(id, OTHER, doc.originalSha256)).status).toBe(403);
    expect((await signAs(id, FUNC, doc.originalSha256, false)).status).toBe(400);
    expect((await signAs(id, FUNC, 'a'.repeat(64))).body.code).toBe('DOCUMENTO_DISTINTO');
    expect((await signAs(id, FUNC, doc.originalSha256)).status).toBe(200);
    expect((await signAs(id, FUNC, doc.originalSha256)).status).toBe(409);
    // Falta TI: todavía no hay custodia.
    expect((await http().get(`/api/v1/assets/${assetId}`).set(as(OPERATOR))).body.operationalStatus).toBe('DISPONIBLE');

    const last = await signAs(id, OPERATOR, doc.originalSha256);
    expect(last.status).toBe(200);
    expect(last.body.signatureStatus).toBe('FIRMA_ELECTRONICA_SIMPLE');
    expect((await http().get(`/api/v1/assets/${assetId}`).set(as(OPERATOR))).body.operationalStatus).toBe('ASIGNADO');
    expect((await http().get(`/api/v1/movements/${id}`).set(as(OPERATOR))).body.status).toBe('FIRMADO');

    doc = await latestDoc(id);
    const original = await getBin(`/api/v1/documents/${doc.id}/download`, OPERATOR);
    const signed = await getBin(`/api/v1/documents/${doc.id}/download?signed=true`, FUNC);
    expect(createHash('sha256').update(signed.body as Buffer).digest('hex')).toBe(doc.signedSha256);
    const { PDFDocument } = await import('pdf-lib');
    const pagesOriginal = (await PDFDocument.load(original.body as Buffer)).getPageCount();
    expect((await PDFDocument.load(signed.body as Buffer)).getPageCount()).toBe(pagesOriginal + 1);

    // Verificación pública: sin sesión ni cabeceras.
    const v = await request(app.getHttpServer()).get(`/api/v1/public/verify/${start.body.verificationCode}`);
    expect(v.status).toBe(200);
    expect(v.body).toMatchObject({ valid: true, code: start.body.verificationCode, signature: { type: 'Firma electrónica simple', state: 'firmado', originalSha256: doc.originalSha256, signedSha256: doc.signedSha256 } });
    expect(v.body.signature.signers.map((s: { status: string; runMasked: string }) => `${s.status}:${s.runMasked}`)).toEqual(['FIRMADO:***003-2', 'FIRMADO:***002-4']);
    expect(v.body.environment.note).toMatch(/identidad simulada/);
    expect(v.body.events.map((e: { label: string }) => e.label)).toEqual(expect.arrayContaining(['Acta final generada para firma electrónica simple', 'Firmas completas: documento firmado']));
    const json = JSON.stringify(v.body);
    expect(json).not.toContain(FUNC); // sin RUN completo
    expect(json).not.toContain('SN-F1'); // sin números de serie
    expect(json).not.toContain('@ejemplo.invalid'); // sin correos
    // Normaliza lo que escribe una persona (minúsculas, sin guiones) y rechaza códigos inexistentes o malformados.
    expect((await request(app.getHttpServer()).get(`/api/v1/public/verify/${start.body.verificationCode.replaceAll('-', '').toLowerCase()}`)).status).toBe(200);
    expect((await request(app.getHttpServer()).get('/api/v1/public/verify/0000-0000-0000-0000')).status).toBe(404);
    expect((await request(app.getHttpServer()).get('/api/v1/public/verify/no-es-un-codigo')).status).toBe(404);
  });

  it('TI no puede iniciar la firma de un acta propia', async () => {
    const id = await toReadyForSign(delivery(await newAsset('SN-F2'), OPERATOR));
    expect((await http().post(`/api/v1/movements/${id}/simple-signature`).set(as(OPERATOR))).status).toBe(409);
  });

  it('funcionario inactivo: se indica usar firma manuscrita', async () => {
    const id = await toReadyForSign(delivery(await newAsset('SN-F3')));
    await prisma.user.update({ where: { run: FUNC }, data: { active: false } });
    const r = await http().post(`/api/v1/movements/${id}/simple-signature`).set(as(OPERATOR));
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('FIRMANTE_INACTIVO');
  });

  it('se puede anular mientras la firma simple está en curso y la verificación lo informa', async () => {
    const id = await toReadyForSign(delivery(await newAsset('SN-F4')));
    const start = await http().post(`/api/v1/movements/${id}/simple-signature`).set(as(OPERATOR));
    expect((await http().post(`/api/v1/movements/${id}/cancel`).set(as(ADMIN))).body.status).toBe('ANULADO');
    const v = await request(app.getHttpServer()).get(`/api/v1/public/verify/${start.body.verificationCode}`);
    expect(v.body.signature.state).toBe('anulado');
    expect((await http().get('/api/v1/dashboard').set(as(FUNC))).body.mine.pendingSignatures).toHaveLength(0);
  });

  it('el acta final para firma manuscrita también lleva código verificable', async () => {
    const id = await toReadyForSign(delivery(await newAsset('SN-F5')));
    const fin = await http().post(`/api/v1/movements/${id}/documents/finalize`).set(as(OPERATOR));
    const v = await request(app.getHttpServer()).get(`/api/v1/public/verify/${fin.body.verificationCode}`);
    expect(v.body.signature).toMatchObject({ type: 'Pendiente de firma manuscrita', state: 'pendiente' });
  });
});

describe('inicio y consultas de apoyo', () => {
  it('panel institucional para TI y personal para el funcionario', async () => {
    const assetId = await newAsset('SN-D1');
    await sign(await toReadyForSign(delivery(assetId)));
    const due = new Date(Date.now() + 2 * 864e5).toISOString();
    await sign(await toReadyForSign({ ...delivery(await newAsset('SN-D2')), type: 'PRESTAMO_TEMPORAL', expectedReturnDate: due }));
    await http().post('/api/v1/movements').set(as(OPERATOR)).send(delivery(await newAsset('SN-D3')));

    const ti = await http().get('/api/v1/dashboard').set(as(OPERATOR));
    expect(ti.body.scope).toBe('institucional');
    expect(ti.body.assets.byStatus).toMatchObject({ ASIGNADO: 2, DISPONIBLE: 1 });
    expect(ti.body.movements.pendingByStatus).toMatchObject({ BORRADOR: 1 });
    expect(ti.body.loans.dueSoon).toHaveLength(1);

    const f = await http().get('/api/v1/dashboard').set(as(FUNC));
    expect(f.body.scope).toBe('personal');
    expect(f.body.assets).toBeUndefined();
    expect(f.body.mine.assets).toHaveLength(2);
  });

  it('filtra activos por custodio y busca funcionarios por nombre o RUN', async () => {
    const assetId = await newAsset('SN-C1');
    await newAsset('SN-C2');
    await sign(await toReadyForSign(delivery(assetId)));
    const funcId = (await prisma.user.findUniqueOrThrow({ where: { run: FUNC } })).id;
    const r = await http().get(`/api/v1/assets?custodianId=${funcId}`).set(as(OPERATOR));
    expect(r.body.data.map((a: { serial: string }) => a.serial)).toEqual(['SN-C1']);
    expect((await http().get('/api/v1/users?query=funcionaria').set(as(OPERATOR))).body).toHaveLength(1);
    expect((await http().get(`/api/v1/users?query=${FUNC}`).set(as(OPERATOR))).body[0].run).toBe(FUNC);
  });
});

describe('CSRF', () => {
  it('rechaza operaciones de escritura sin la cabecera propia del frontend (403)', async () => {
    const r = await http().post('/api/v1/assets').set('x-dev-run', OPERATOR).send({ category: 'MONITOR' });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('CSRF_REJECTED');
  });
});

describe('configuración', () => {
  it('prohíbe modos de simulación en producción', () => {
    const base = { NODE_ENV: 'production', DATABASE_URL: 'x', SESSION_SECRET: 'x'.repeat(40) };
    expect(() => loadEnv({ ...base, IDENTITY_PROVIDER: 'dev' } as never)).toThrow();
    expect(() => loadEnv({ ...base, IDENTITY_PROVIDER: 'claveunica', SIGNATURE_PROVIDER: 'mock' } as never)).toThrow();
    expect(() => loadEnv({ ...base, IDENTITY_PROVIDER: 'claveunica', SIGNATURE_PROVIDER: 'firmagob', STORAGE_PROVIDER: 'local' } as never)).toThrow();
  });
});
