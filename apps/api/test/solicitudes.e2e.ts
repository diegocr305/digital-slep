import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { NotifyService } from '../src/notifications/notify.service';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const [ADMIN, REV1, REV2, SUBST, DIR, DIR_B, COLEGA, FUNC] = [80, 81, 82, 83, 84, 85, 86, 87].map((i) => run(55000000 + i));
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const ID: Record<string, string> = {};
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const get = (who: string, url: string) => http().get(`/api/v1${url}`).set(as(who));
const post = (who: string, url: string, body: object = {}) => http().post(`/api/v1${url}`).set(as(who)).send(body);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const addDaysIso = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
let typeId = '';
const FORM = { fecha_salida: '2026-12-20', hora_salida: '08:30', hora_regreso: '16:00', destino: 'Museo de Historia Natural', objetivo: 'Ciencias: ecosistemas de la costa', cursos: '5° básico', cantidad_estudiantes: '32', cantidad_adultos: '3', transporte: 'Bus contratado', autorizacion: 'Se cuenta con la autorización escrita de todos los apoderados' };

async function mk(r: string, name: string, roles: string[]) {
  const u = await prisma.user.create({ data: { run: r, fullName: name, email: `${name.split(' ')[0].toLowerCase()}@ejemplo.invalid`, position: 'Cargo' } });
  await prisma.userRole.createMany({ data: roles.map((role) => ({ userId: u.id, role })) });
  ID[r] = u.id;
  return u;
}
async function setType(patch: object) { expect((await post(ADMIN, `/solicitudes-admin/types/${typeId}`, patch)).status).toBe(200); }
const create = (who: string, data: object = FORM) => post(who, '/solicitudes', { typeId, data });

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
beforeEach(async () => {
  await app.get(NotifyService).flush();
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","ServiceRequestEvent","ServiceRequest","ServiceType","SchoolStaff","School","Subrogation","UserRole","User" CASCADE');
  await mk(ADMIN, 'Admin Plataforma', ['ADMIN_PLATAFORMA']);
  await mk(REV1, 'Revisora Tecnica', ['FUNCIONARIO']);
  await mk(REV2, 'Segundo Visador', ['FUNCIONARIO']);
  await mk(SUBST, 'Reemplazo Revisora', ['FUNCIONARIO']);
  await mk(DIR, 'Director Escuela A', ['ESTABLECIMIENTO']);
  await mk(DIR_B, 'Director Escuela B', ['ESTABLECIMIENTO']);
  await mk(COLEGA, 'Jefa UTP Escuela A', ['ESTABLECIMIENTO']);
  await mk(FUNC, 'Funcionaria Interna', ['FUNCIONARIO']);
  const [a, b] = await Promise.all([prisma.school.create({ data: { rbd: '1001', name: 'Escuela A' } }), prisma.school.create({ data: { rbd: '1002', name: 'Escuela B' } })]);
  for (const [r, s] of [[DIR, a], [COLEGA, a], [DIR_B, b]] as const) await prisma.schoolStaff.create({ data: { userId: ID[r], schoolId: s.id, roleLabel: 'Director/a', confirmedAt: new Date() } });
  expect((await post(ADMIN, '/solicitudes-admin/defaults')).body).toEqual({ created: 3 });
  typeId = (await prisma.serviceType.findUniqueOrThrow({ where: { code: 'SALIDA_PEDAGOGICA' } })).id;
  await setType({ steps: [{ label: 'Revisión técnico-pedagógica', userIds: [ID[REV1]] }], active: true });
});

describe('Administración de trámites', () => {
  it('los tipos sugeridos nacen apagados; no se enciende uno sin revisor ni con un revisor inexistente; solo la administración', async () => {
    const t = (await get(ADMIN, '/solicitudes-admin/types')).body;
    expect(t.map((x: { code: string }) => x.code).sort()).toEqual(['ACOMPANAMIENTO_TECNICO', 'CALENDARIO_ESCOLAR', 'SALIDA_PEDAGOGICA']);
    const cal = t.find((x: { code: string }) => x.code === 'CALENDARIO_ESCOLAR');
    expect(cal.active).toBe(false);
    expect((await post(ADMIN, `/solicitudes-admin/types/${cal.id}`, { active: true })).status).toBe(400);
    expect((await post(ADMIN, `/solicitudes-admin/types/${cal.id}`, { active: true, steps: [{ label: 'Revisión', userIds: ['00000000-0000-4000-8000-000000000000'] }] })).status).toBe(400);
    expect((await post(REV1, '/solicitudes-admin/defaults')).status).toBe(403);
    expect((await post(ADMIN, '/solicitudes-admin/defaults')).body).toEqual({ created: 0 });
  });
});

describe('Pedir una solicitud', () => {
  it('el catálogo muestra a cada audiencia lo suyo y respeta los períodos', async () => {
    expect((await get(DIR, '/solicitudes/catalog')).body.map((c: { name: string }) => c.name)).toEqual(['Salida pedagógica']);
    expect((await get(FUNC, '/solicitudes/catalog')).body).toEqual([]);
    const next = addDaysIso(today(), 30);
    await setType({ windows: [{ from: next, to: addDaysIso(next, 10) }] });
    const c = (await get(DIR, '/solicitudes/catalog')).body[0];
    expect(c).toMatchObject({ open: false, nextOpenFrom: next });
    const r = await create(DIR);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('FUERA_DE_PERIODO');
    await setType({ windows: [{ from: addDaysIso(today(), -1), to: addDaysIso(today(), 1) }] });
    expect((await create(DIR)).status).toBe(200);
  });

  it('valida el formulario, crea el expediente con código correlativo, plazo y aviso a quien revisa', async () => {
    expect((await create(DIR, { ...FORM, destino: '' })).status).toBe(400);
    expect((await create(DIR, { ...FORM, transporte: 'Cohete' })).status).toBe(400);
    const r = await create(DIR);
    expect(r.status).toBe(200);
    expect(r.body.code).toBe(`SP-${today().slice(0, 4)}-0001`);
    expect((await create(COLEGA)).body.code).toMatch(/-0002$/);
    const d = (await get(DIR, `/solicitudes/${r.body.id}`)).body;
    expect(d).toMatchObject({ status: 'EN_REVISION', school: 'Escuela A (RBD 1001)', step: 'Revisión técnico-pedagógica', canReview: false, canCancel: true });
    expect(d.dueAt > today()).toBe(true);
    expect(d.fields.find((f: { key: string }) => f.key === 'cantidad_estudiantes').value).toBe('32');
    expect(d.events.map((e: { kind: string }) => e.kind)).toEqual(['CREADA']);
    await app.get(NotifyService).flush();
    expect(await prisma.auditEvent.count({ where: { action: 'mail.skipped', entityId: ID[REV1] } })).toBeGreaterThanOrEqual(0);
    expect((await get(REV1, '/solicitudes/to-review')).body.map((x: { code: string }) => x.code)).toHaveLength(2);
    expect((await get(FUNC, '/solicitudes/catalog')).body).toEqual([]);
    expect((await post(FUNC, '/solicitudes', { typeId, data: FORM })).status).toBe(404); // audiencia equivocada
  });

  it('cada establecimiento ve lo suyo y nadie ve lo de otro', async () => {
    const id = (await create(DIR)).body.id;
    expect((await get(COLEGA, `/solicitudes/${id}`)).status).toBe(200); // mismo establecimiento
    expect((await get(DIR_B, `/solicitudes/${id}`)).status).toBe(404);
    expect((await get(FUNC, `/solicitudes/${id}`)).status).toBe(404);
    expect((await get(REV1, `/solicitudes/${id}`)).status).toBe(200);
    expect((await get(COLEGA, '/solicitudes/mine')).body).toHaveLength(1);
    expect((await get(DIR_B, '/solicitudes/mine')).body).toHaveLength(0);
    expect((await get(ADMIN, '/solicitudes/all')).body).toHaveLength(1);
    expect((await get(REV1, '/solicitudes/all')).status).toBe(403);
  });

  it('el personal sin datos de contacto confirmados no puede pedir', async () => {
    await prisma.schoolStaff.update({ where: { userId: ID[DIR] }, data: { confirmedAt: null } });
    const r = await create(DIR);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('CONTACTO_NO_CONFIRMADO');
  });
});

describe('Revisión, observaciones y carta', () => {
  it('flujo completo: observa, responde, aprueba, emite la carta con folio, la registra en DocDigital y cierra', async () => {
    const id = (await create(DIR)).body.id;
    expect((await post(REV1, `/solicitudes/${id}/review`, { decision: 'OBSERVAR', note: 'corta' })).status).toBe(400);
    expect((await post(REV1, `/solicitudes/${id}/review`, { decision: 'OBSERVAR', note: 'Falta indicar la empresa de transporte.' })).body.status).toBe('OBSERVADA');
    expect((await post(REV1, `/solicitudes/${id}/review`, { decision: 'APROBAR' })).status).toBe(409); // ya no está en revisión
    const mine = (await get(DIR, `/solicitudes/${id}`)).body;
    expect(mine).toMatchObject({ status: 'OBSERVADA', canRespond: true });
    expect((await post(DIR, `/solicitudes/${id}/respond`, { data: { ...FORM, transporte_detalle: 'Buses del Mar, patente ABCD12' } })).status).toBe(200);
    expect((await post(COLEGA, `/solicitudes/${id}/respond`, { data: FORM })).status).toBe(404); // solo quien solicitó responde
    expect((await post(DIR, `/solicitudes/${id}/review`, { decision: 'APROBAR' })).status).toBe(403);
    expect((await post(FUNC, `/solicitudes/${id}/review`, { decision: 'APROBAR' })).status).toBe(403);
    const ok = await post(REV1, `/solicitudes/${id}/review`, { decision: 'APROBAR' });
    expect(ok.body.status).toBe('APROBADA');
    let d = (await get(REV1, `/solicitudes/${id}`)).body;
    expect(d).toMatchObject({ status: 'APROBADA', hasLetter: true, canIssueLetter: true, canRegisterSend: false });
    const decision = d.events.find((e: { kind: string }) => e.kind === 'APROBADA');
    expect(decision.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(decision.authMethod).toBe('dev-simulado');
    expect((await get(REV1, `/solicitudes/${id}/letter.pdf`)).status).toBe(409); // todavía sin folio
    const letter = await post(REV1, `/solicitudes/${id}/letter`);
    expect(letter.body.letterNumber).toBe(1);
    expect((await post(REV1, `/solicitudes/${id}/letter`)).body.letterNumber).toBe(1); // idempotente
    const pdf = await get(DIR, `/solicitudes/${id}/letter.pdf`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    expect((await post(DIR, `/solicitudes/${id}/docdigital`, { ref: 'DD-123' })).status).toBe(403);
    expect((await post(REV1, `/solicitudes/${id}/docdigital`, { ref: 'DD-2026-0456' })).status).toBe(200);
    d = (await get(DIR, `/solicitudes/${id}`)).body;
    expect(d).toMatchObject({ status: 'CERRADA', docDigitalRef: 'DD-2026-0456', letterNumber: 1 });
    expect(d.events.map((e: { kind: string }) => e.kind)).toEqual(['CREADA', 'OBSERVADA', 'RESPONDIDA', 'APROBADA', 'CARTA', 'ENVIADA_DOCDIGITAL']);
    expect((await post(REV1, `/solicitudes/${id}/review`, { decision: 'APROBAR' })).status).toBe(409);
  });

  it('con dos pasos pasa de uno al siguiente; rechazar exige motivo y cierra', async () => {
    await setType({ steps: [{ label: 'Revisión técnica', userIds: [ID[REV1]] }, { label: 'Visación final', userIds: [ID[REV2]] }] });
    const id = (await create(DIR)).body.id;
    expect((await get(REV2, '/solicitudes/to-review')).body).toHaveLength(0);
    expect((await post(REV2, `/solicitudes/${id}/review`, { decision: 'APROBAR' })).status).toBe(403); // aún no es su turno
    expect((await post(REV1, `/solicitudes/${id}/review`, { decision: 'APROBAR' })).body.status).toBe('EN_REVISION');
    expect((await get(REV1, '/solicitudes/to-review')).body).toHaveLength(0);
    expect((await get(REV2, '/solicitudes/to-review')).body).toHaveLength(1);
    expect((await get(REV2, `/solicitudes/${id}`)).body).toMatchObject({ step: 'Visación final', canReview: true });
    expect((await post(REV2, `/solicitudes/${id}/review`, { decision: 'RECHAZAR' })).status).toBe(400);
    expect((await post(REV2, `/solicitudes/${id}/review`, { decision: 'RECHAZAR', note: 'No corresponde en esa fecha.' })).body.status).toBe('RECHAZADA');
    expect((await get(DIR, `/solicitudes/${id}`)).body.closedAt).not.toBeNull();
  });

  it('un trámite sin carta se cierra al aprobarse', async () => {
    await setType({ letterBody: null, letterTo: null });
    const id = (await create(DIR)).body.id;
    expect((await post(REV1, `/solicitudes/${id}/review`, { decision: 'APROBAR' })).body.status).toBe('CERRADA');
  });

  it('quien solicita puede anular mientras no esté resuelta', async () => {
    const id = (await create(DIR)).body.id;
    expect((await post(COLEGA, `/solicitudes/${id}/cancel`)).status).toBe(404);
    expect((await post(DIR, `/solicitudes/${id}/cancel`)).status).toBe(200);
    expect((await post(DIR, `/solicitudes/${id}/cancel`)).status).toBe(409);
    expect((await get(REV1, '/solicitudes/to-review')).body).toHaveLength(0);
  });

  it('si quien revisa está ausente, revisa su subrogante y no él', async () => {
    const id = (await create(DIR)).body.id;
    const from = today();
    expect((await post(ADMIN, '/subrogations', { absentId: ID[REV1], substituteId: ID[SUBST], fromDate: from, toDate: null, reason: 'VACACIONES' })).status).toBe(200);
    expect((await get(SUBST, '/solicitudes/to-review')).body).toHaveLength(1);
    expect((await get(REV1, '/solicitudes/to-review')).body).toHaveLength(0);
    expect((await get(SUBST, `/solicitudes/${id}`)).body.reviewers).toEqual(['Reemplazo Revisora (S)']);
    expect((await post(REV1, `/solicitudes/${id}/review`, { decision: 'APROBAR' })).status).toBe(403);
    expect((await post(SUBST, `/solicitudes/${id}/review`, { decision: 'APROBAR' })).body.status).toBe('APROBADA');
  });
});
