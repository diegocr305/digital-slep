import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { addDays, computeRunDv, weekday } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { NotifyService } from '../src/notifications/notify.service';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const [ADMIN, GDP, DIRECTOR, SUB, JEFE, SOL, SOL2, COLEGA, OTRO] = [20, 21, 22, 23, 24, 25, 26, 27, 28].map((i) => run(51000000 + i));
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const ID: Record<string, string> = {};
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const nextMonday = (min = 10) => { let d = addDays(today(), min); while (weekday(d) !== 1) d = addDays(d, 1); return d; };
async function mk(r: string, name: string, roles: string[], managerRun?: string) {
  const u = await prisma.user.create({ data: { run: r, fullName: name, email: `${name.split(' ')[0].toLowerCase()}@ejemplo.invalid`, position: 'Analista' } });
  await prisma.userRole.createMany({ data: roles.map((role) => ({ userId: u.id, role })) });
  if (managerRun) await prisma.user.update({ where: { id: u.id }, data: { manager: { connect: { run: managerRun } } } });
  ID[r] = u.id;
  return u;
}
const create = (who: string, body: object) => http().post('/api/v1/permits').set(as(who)).send(body);
const sign = (who: string, id: string, sha: string) => http().post(`/api/v1/permits/${id}/sign`).set(as(who)).send({ accept: true, documentSha256: sha });
const paBody = () => ({ kind: 'PERMISO_ADMINISTRATIVO', startDate: nextMonday(), days: 1, reason: 'Trámites personales' });
const subro = (who: string, over: object = {}) => http().post('/api/v1/subrogations').set(as(who)).send({ absentId: ID[JEFE], substituteId: ID[COLEGA], fromDate: today(), toDate: null, reason: 'VACACIONES', ...over });
const chain = async (who: string) => (await http().get('/api/v1/me/approval-chain').set(as(who))).body;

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
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","SignatureSigner","SignatureRequest","Document","DeadlineAlert","Deadline","CaseTask","TechnicalInspection","MovementItem","Movement","AssetAssignment","Asset","Case","TeamMember","Team","UserRole","OrgMembership","OrgUnit","LeaveRequest","LeaveBalance","Holiday","User" CASCADE');
  await mk(ADMIN, 'Admin Plataforma', ['ADMIN_PLATAFORMA']);
  await mk(GDP, 'Gestora Personas', ['GESTION_PERSONAS', 'FUNCIONARIO']);
  await mk(DIRECTOR, 'Director Ejecutivo', ['DIRECTOR_EJECUTIVO']);
  await mk(SUB, 'Subdirectora Area', ['SUBDIRECTOR', 'JEFATURA', 'FUNCIONARIO'], DIRECTOR);
  await mk(JEFE, 'Jefe Unidad', ['JEFATURA', 'FUNCIONARIO'], SUB);
  await mk(COLEGA, 'Colega Jefatura', ['JEFATURA', 'FUNCIONARIO'], SUB);
  await mk(SOL, 'Funcionaria Solicitante', ['FUNCIONARIO'], JEFE);
  await mk(SOL2, 'Funcionario Directo', ['FUNCIONARIO'], SUB);
  await mk(OTRO, 'Persona Ajena', ['FUNCIONARIO'], DIRECTOR);
  const csv = `run;anio;feriado_legal;permiso_administrativo;horas_compensatorias\n${SOL};${new Date().getFullYear()};15;6;10\n${SOL2};${new Date().getFullYear()};15;6;10\n${JEFE};${new Date().getFullYear()};15;6;10\n`;
  const r = await http().post('/api/v1/personas/balances/import?dryRun=false').set(as(GDP)).attach('file', Buffer.from(csv, 'utf8'), 'saldos.csv');
  expect(r.body.applied).toBe(true);
});

describe('quién puede registrar una subrogancia', () => {
  it('Gestión de Personas, la propia jefatura y quien está sobre ella; no un funcionario ni una jefatura ajena', async () => {
    expect((await subro(GDP)).status).toBe(200);
    await prisma.subrogation.deleteMany({});
    expect((await subro(JEFE)).status).toBe(200); // su propia ausencia
    await prisma.subrogation.deleteMany({});
    expect((await subro(SUB)).status).toBe(200); // su superior en la cadena
    await prisma.subrogation.deleteMany({});
    expect((await subro(SOL)).status).toBe(403); // sin acceso al módulo
    expect((await subro(COLEGA)).status).toBe(403); // jefatura sin relación con la persona
    expect((await subro(JEFE, { absentId: ID[SOL2], substituteId: ID[COLEGA] })).status).toBe(403);
  });
  it('valida personas y fechas, y no permite superponer dos subrogancias de la misma persona', async () => {
    expect((await subro(GDP, { substituteId: ID[JEFE] })).status).toBe(400); // a sí misma
    expect((await subro(GDP, { fromDate: '2020-01-01' })).status).toBe(400); // muy atrás
    expect((await subro(GDP, { toDate: addDays(today(), -1), fromDate: today() })).status).toBe(400); // término antes del inicio
    await prisma.user.update({ where: { id: ID[COLEGA] }, data: { active: false } });
    expect((await subro(GDP)).status).toBe(400); // subrogante inactivo
    await prisma.user.update({ where: { id: ID[COLEGA] }, data: { active: true } });
    expect((await subro(GDP)).status).toBe(200);
    const dup = await subro(GDP, { substituteId: ID[SUB] });
    expect(dup.status).toBe(409);
    expect(dup.body.message).toMatch(/ya tiene una subrogancia/);
  });
});

describe('solicitudes nuevas durante la subrogancia', () => {
  it('con subrogante: la jefatura de quien solicita pasa a ser el subrogante y queda escrito en el documento', async () => {
    expect((await chain(SOL)).manager.run).toBe(JEFE);
    expect((await subro(GDP)).status).toBe(200);
    const c = await chain(SOL);
    expect(c.manager).toMatchObject({ run: COLEGA, subrogating: { fullName: 'Jefe Unidad' } });
    expect(c.responsible.run).toBe(SUB);
    const created = await create(SOL, paBody());
    expect(created.status).toBe(201);
    const id = created.body.id;
    expect(created.body.signers[1]).toMatchObject({ role: 'JEFATURA', name: 'Colega Jefatura (S)' });
    const sha = created.body.document.sha256;
    expect((await sign(SOL, id, sha)).body.status).toBe('PENDIENTE_JEFATURA');
    expect((await http().get('/api/v1/permits/inbox').set(as(COLEGA))).body.map((x: { id: string }) => x.id)).toEqual([id]);
    expect((await http().get('/api/v1/permits/inbox').set(as(JEFE))).body).toEqual([]);
    expect((await sign(JEFE, id, sha)).status).toBe(404); // la persona ausente ya no es firmante
    expect((await sign(COLEGA, id, sha)).body.status).toBe('PENDIENTE_RESPONSABLE');
  });
  it('sin subrogante («suspender»): pasa al siguiente nivel y no se duplica el firmante', async () => {
    expect((await subro(GDP, { substituteId: null })).status).toBe(200);
    const c = await chain(SOL);
    expect(c.manager).toMatchObject({ run: SUB, subrogating: { fullName: 'Jefe Unidad' } });
    expect(c.responsible.run).toBe(SUB);
    const created = await create(SOL, paBody());
    expect(created.body.signers.map((s: { role: string }) => s.role)).toEqual(['SOLICITANTE', 'JEFATURA', 'GDP']);
    expect(created.body.signers[1].name).toBe('Subdirectora Area (S)');
  });
  it('si el subrogante también está ausente, actúa quien lo reemplaza a él', async () => {
    expect((await subro(GDP)).status).toBe(200);
    expect((await subro(GDP, { absentId: ID[COLEGA], substituteId: null })).status).toBe(200);
    expect((await chain(SOL)).manager).toMatchObject({ run: SUB });
  });
  it('quien solicita y a la vez subroga a su jefatura no se aprueba a sí mismo', async () => {
    expect((await subro(GDP, { substituteId: ID[SOL] })).status).toBe(200);
    const c = await chain(SOL);
    expect(c.manager.run).toBe(SUB);
  });
  it('una subrogancia programada, terminada o vencida no cambia la ruta', async () => {
    const future = await subro(GDP, { fromDate: addDays(today(), 5) });
    expect(future.status).toBe(200);
    expect((await chain(SOL)).manager.run).toBe(JEFE);
    const list = (await http().get('/api/v1/subrogations').set(as(GDP))).body;
    expect(list.items[0]).toMatchObject({ status: 'PROGRAMADA', canEnd: true });
    await prisma.subrogation.deleteMany({});
    const now = await subro(GDP);
    expect((await chain(SOL)).manager.run).toBe(COLEGA);
    expect((await http().post(`/api/v1/subrogations/${now.body.id}/end`).set(as(GDP))).status).toBe(200);
    expect((await chain(SOL)).manager.run).toBe(JEFE);
    expect((await http().post(`/api/v1/subrogations/${now.body.id}/end`).set(as(GDP))).status).toBe(409);
    await prisma.subrogation.deleteMany({});
    await prisma.subrogation.create({ data: { absentId: ID[JEFE], substituteId: ID[COLEGA], fromDate: new Date(`${addDays(today(), -10)}T00:00:00Z`), toDate: new Date(`${addDays(today(), -1)}T00:00:00Z`), reason: 'VACACIONES', createdById: ID[GDP] } });
    expect((await chain(SOL)).manager.run).toBe(JEFE);
  });
});

describe('solicitudes que ya estaban en curso', () => {
  it('el subrogante resuelve lo que estaba a nombre de la jefatura ausente y queda registrado como subrogante', async () => {
    const created = await create(SOL, paBody());
    const id = created.body.id;
    const sha = created.body.document.sha256;
    await sign(SOL, id, sha);
    expect((await http().get('/api/v1/permits/inbox').set(as(COLEGA))).body).toEqual([]);
    expect((await subro(GDP)).status).toBe(200);
    expect((await http().get('/api/v1/permits/inbox').set(as(COLEGA))).body.map((x: { id: string }) => x.id)).toEqual([id]);
    expect((await http().get('/api/v1/me').set(as(COLEGA))).body.acting).toEqual([{ userId: ID[JEFE], fullName: 'Jefe Unidad' }]);
    expect((await sign(OTRO, id, sha)).status).toBe(404);
    const signed = await sign(COLEGA, id, sha);
    expect(signed.body.status).toBe('PENDIENTE_RESPONSABLE');
    expect(signed.body.signers[1]).toMatchObject({ status: 'FIRMADO', name: 'Colega Jefatura (S)' });
    const row = await prisma.signatureSigner.findFirstOrThrow({ where: { role: 'JEFATURA', userId: ID[COLEGA] } });
    expect(row.signerRun).toBe(COLEGA);
  });
  it('al terminar la subrogancia, el subrogante deja de ver lo pendiente y vuelve a la jefatura titular', async () => {
    const created = await create(SOL, paBody());
    await sign(SOL, created.body.id, created.body.document.sha256);
    const s = await subro(GDP);
    expect((await http().get('/api/v1/permits/inbox').set(as(COLEGA))).body).toHaveLength(1);
    await http().post(`/api/v1/subrogations/${s.body.id}/end`).set(as(JEFE)); // la propia persona la termina
    expect((await http().get('/api/v1/permits/inbox').set(as(COLEGA))).body).toEqual([]);
    expect((await http().get('/api/v1/permits/inbox').set(as(JEFE))).body).toHaveLength(1);
    expect((await http().get('/api/v1/me').set(as(COLEGA))).body.acting).toEqual([]);
  });
  it('sin subrogante, lo pendiente lo resuelve el siguiente nivel', async () => {
    const created = await create(SOL, paBody());
    await sign(SOL, created.body.id, created.body.document.sha256);
    expect((await subro(GDP, { substituteId: null })).status).toBe(200);
    expect((await http().get('/api/v1/permits/inbox').set(as(SUB))).body).toHaveLength(1);
    expect((await sign(SUB, created.body.id, created.body.document.sha256)).body.status).toBe('PENDIENTE_RESPONSABLE');
  });
});

describe('quien está ausente deja de ver y de firmar lo suyo', () => {
  it('con licencia y sin subrogante, lo pendiente pasa al siguiente nivel: se ve en la solicitud, en la bandeja y en la verificación pública', async () => {
    const created = await create(SOL, paBody());
    const id = created.body.id;
    const sha = created.body.document.sha256;
    await sign(SOL, id, sha);
    const code = created.body.document.verificationCode as string;
    // Antes de la licencia: la jefatura titular lo tiene en su bandeja y figura como firmante.
    expect((await http().get('/api/v1/permits/inbox').set(as(JEFE))).body).toHaveLength(1);
    expect((await http().get(`/api/v1/permits/${id}`).set(as(SOL))).body.signers[1].name).toBe('Jefe Unidad');
    const s = await subro(GDP, { substituteId: null });
    expect(s.status).toBe(200);
    // Ahora quien figura es la subdirectora, y la bandeja del ausente queda vacía.
    const view = (await http().get(`/api/v1/permits/${id}`).set(as(SOL))).body;
    expect(view.signers[1]).toMatchObject({ name: 'Subdirectora Area (S)', onBehalfOf: 'Jefe Unidad', status: 'PENDIENTE', current: true });
    expect((await http().get('/api/v1/permits/inbox').set(as(JEFE))).body).toEqual([]);
    expect((await http().get('/api/v1/permits/inbox').set(as(SUB))).body.map((x: { id: string }) => x.id)).toEqual([id]);
    const pub = await http().get(`/api/v1/public/verify/${code}`);
    expect(pub.body.signature.signers.find((x: { role: string }) => /Jefatura/.test(x.role)).name).toBe('Subdirectora Area (S)');
    expect(pub.body.signature.signers.find((s: { role: string }) => /Jefatura/.test(s.role)).runMasked).toBe('***' + SUB.slice(-5));
    // El ausente no firma lo suyo mientras dure la subrogancia, ni lo rechaza.
    const blocked = await sign(JEFE, id, sha);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('EN_SUBROGANCIA');
    expect((await http().post(`/api/v1/permits/${id}/reject`).set(as(JEFE)).send({ reason: 'No corresponde' })).status).toBe(409);
    expect((await http().get('/api/v1/me').set(as(JEFE))).body.replacedBy).toMatchObject({ fullName: 'Subdirectora Area' });
    // Si vuelve y termina la subrogancia, todo vuelve a su lugar.
    expect((await http().post(`/api/v1/subrogations/${s.body.id}/end`).set(as(JEFE))).status).toBe(200);
    expect((await http().get('/api/v1/permits/inbox').set(as(JEFE))).body).toHaveLength(1);
    expect((await http().get('/api/v1/permits/inbox').set(as(SUB))).body).toEqual([]);
    expect((await http().get(`/api/v1/permits/${id}`).set(as(SOL))).body.signers[1].name).toBe('Jefe Unidad');
    expect((await sign(JEFE, id, sha)).body.status).toBe('PENDIENTE_RESPONSABLE');
  });
  it('con subrogante, el subrogante figura y firma; el ausente no', async () => {
    const created = await create(SOL, paBody());
    const id = created.body.id;
    const sha = created.body.document.sha256;
    await sign(SOL, id, sha);
    await subro(GDP);
    expect((await http().get(`/api/v1/permits/${id}`).set(as(SOL))).body.signers[1].name).toBe('Colega Jefatura (S)');
    expect((await http().get('/api/v1/permits/inbox').set(as(JEFE))).body).toEqual([]);
    expect((await sign(JEFE, id, sha)).status).toBe(409);
    expect((await sign(COLEGA, id, sha)).body.status).toBe('PENDIENTE_RESPONSABLE');
  });
  it('lo que ya firmó la persona ausente se conserva con su nombre', async () => {
    const created = await create(SOL, paBody());
    const id = created.body.id;
    const sha = created.body.document.sha256;
    await sign(SOL, id, sha);
    await sign(JEFE, id, sha);
    await subro(GDP, { substituteId: null });
    const signers = (await http().get(`/api/v1/permits/${id}`).set(as(SOL))).body.signers;
    expect(signers[1]).toMatchObject({ name: 'Jefe Unidad', status: 'FIRMADO' });
  });
});
describe('el listado', () => {
  it('Gestión de Personas ve todas; una jefatura solo las suyas, y se informa quién actúa hoy', async () => {
    await subro(GDP, { substituteId: null });
    await prisma.subrogation.create({ data: { absentId: ID[SOL2], substituteId: null, fromDate: new Date(`${today()}T00:00:00Z`), reason: 'PERMISO', createdById: ID[GDP] } });
    const all = (await http().get('/api/v1/subrogations').set(as(GDP))).body;
    expect(all.canManageAll).toBe(true);
    expect(all.items).toHaveLength(2);
    const jefe = all.items.find((x: { absent: { fullName: string } }) => x.absent.fullName === 'Jefe Unidad');
    expect(jefe).toMatchObject({ status: 'VIGENTE', actingNow: 'Subdirectora Area', reasonLabel: 'Feriado legal' });
    const mine = (await http().get('/api/v1/subrogations').set(as(JEFE))).body;
    expect(mine.canManageAll).toBe(false);
    expect(mine.items.map((x: { absent: { fullName: string } }) => x.absent.fullName)).toEqual(['Jefe Unidad']);
    expect((await http().get('/api/v1/subrogations').set(as(SOL))).status).toBe(403);
  });
  it('busca personas por nombre o RUN y deja fuera al personal de establecimientos', async () => {
    const school = await prisma.user.create({ data: { run: run(51000050), fullName: 'Jefe De Colegio', roles: { create: { role: 'ESTABLECIMIENTO' } } } });
    const r = (await http().get('/api/v1/subrogations/people?query=Jefe').set(as(GDP))).body;
    expect(r.map((x: { fullName: string }) => x.fullName)).toEqual(['Jefe Unidad']);
    expect(school.id).toBeTruthy();
    expect((await http().get('/api/v1/subrogations/people?query=a').set(as(GDP))).body).toEqual([]);
  });
});
