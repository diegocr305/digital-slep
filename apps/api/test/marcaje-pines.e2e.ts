import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const [ADMIN, GDP, EMP1, EMP2, EMP3, ESC] = [20, 21, 22, 23, 24, 25].map((i) => run(58000000 + i));
const DERIVED = '580000'; // 6 primeros dígitos del RUN (sin dígito verificador) de las personas de prueba
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const ID: Record<string, string> = {};
let token = '';
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const get = (who: string, url: string) => http().get(`/api/v1${url}`).set(as(who));
const post = (who: string, url: string, body: object = {}) => http().post(`/api/v1${url}`).set(as(who)).send(body);
const kioskPost = (body: object) => http().post('/api/v1/marcaje/kiosk/mark').set(CSRF_HEADER, CSRF_VALUE).set('x-device-token', token).send(body);
const importPins = (who: string, csv: string, q = 'dryRun=true') => http().post(`/api/v1/marcaje/admin/pins/import?${q}`).set(as(who)).attach('file', Buffer.from(csv, 'utf8'), 'pins.csv');
const csv = (...lines: string[]) => ['run;nombre;pin', ...lines].join('\r\n');
async function mk(r: string, name: string, roles: string[]) {
  const u = await prisma.user.create({ data: { run: r, fullName: name, email: `${name.split(' ')[0].toLowerCase()}@ejemplo.invalid`, position: 'Cargo' } });
  await prisma.userRole.createMany({ data: roles.map((role) => ({ userId: u.id, role })) });
  ID[r] = u.id;
}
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
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","AttendanceMark","AttendancePhone","AttendancePin","AttendanceDevice","AttendanceSite","UserRole","User" CASCADE');
  await mk(ADMIN, 'Admin Plataforma', ['ADMIN_PLATAFORMA']);
  await mk(GDP, 'Gestora Personas', ['GESTION_PERSONAS', 'FUNCIONARIO']);
  await mk(EMP1, 'Funcionaria Uno', ['FUNCIONARIO']);
  await mk(EMP2, 'Funcionario Dos', ['FUNCIONARIO']);
  await mk(EMP3, 'Funcionaria Tres', ['FUNCIONARIO']);
  await mk(ESC, 'Director Escuela', ['ESTABLECIMIENTO']);
  await post(GDP, '/marcaje/admin/defaults');
  const siteId = (await get(GDP, '/marcaje/admin/sites')).body[0].id;
  const s = (await get(GDP, '/marcaje/admin/sites')).body[0];
  await post(GDP, `/marcaje/admin/sites/${siteId}`, { name: s.name, lat: s.lat, lng: s.lng, radiusM: s.radiusM, accuracyTolM: s.accuracyTolM, maxAccuracyM: s.maxAccuracyM, minIntervalMin: 0, active: true });
  token = (await post(GDP, '/marcaje/admin/devices', { siteId, name: 'Tableta recepción' })).body.token;
});

describe('planilla de PIN', () => {
  it('trae a las personas que pueden marcar, con el estado de su PIN, y no al personal de establecimientos', async () => {
    const r = await get(GDP, '/marcaje/admin/pins/template');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    const lines = r.text.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    expect(lines[0]).toBe('run;nombre;estado_pin;pin');
    expect(lines).toContain(`${EMP1};Funcionaria Uno;sin PIN;`);
    expect(r.text).not.toContain(ESC);
  });
  it('solo la administra Gestión de Personas o la plataforma', async () => {
    expect((await get(EMP1, '/marcaje/admin/pins/template')).status).toBe(403);
    expect((await importPins(EMP1, csv(`${EMP1};x;`))).status).toBe(403);
    expect((await get(ADMIN, '/marcaje/admin/pins/template')).status).toBe(200);
  });
});

describe('carga de PIN', () => {
  it('revisar no guarda nada', async () => {
    const r = await importPins(GDP, csv(`${EMP1};Uno;`, `${EMP2};Dos;`), 'dryRun=true&useRunPin=true');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ dryRun: true, applied: false, totals: { crear: 2, error: 0 } });
    expect(await prisma.attendancePin.count()).toBe(0);
  });
  it('sin indicar nada, el modo por omisión solo revisa', async () => {
    const r = await http().post('/api/v1/marcaje/admin/pins/import').set(as(GDP)).attach('file', Buffer.from(csv(`${EMP1};Uno;`)), 'p.csv');
    expect(r.body.dryRun).toBe(true);
    expect(await prisma.attendancePin.count()).toBe(0);
  });
  it('con el PIN inicial armado con el RUN, la persona marca en la tableta y la marca queda avisada', async () => {
    const r = await importPins(GDP, csv(`${EMP1};Uno;`, `${EMP2};Dos;`), 'dryRun=false&useRunPin=true');
    expect(r.body).toMatchObject({ applied: true, totals: { crear: 2 } });
    expect((await prisma.attendancePin.findMany()).every((p) => p.initial)).toBe(true);
    // El PIN no se guarda en claro ni sale en la respuesta ni en la auditoría.
    expect(JSON.stringify(r.body)).not.toContain(DERIVED);
    expect(JSON.stringify(await prisma.auditEvent.findMany({ where: { action: 'marcaje.pin.load' } }))).not.toContain(DERIVED);

    const m = await kioskPost({ run: EMP1, pin: DERIVED, kind: 'ENTRADA' });
    expect(m.status).toBe(200);
    expect(m.body.notice).toMatch(/PIN es inicial/);
    const s = (await get(GDP, '/marcaje/admin/summary')).body;
    expect(s.rows.find((x: { name: string }) => x.name === 'Funcionaria Uno').flags).toContain('PIN inicial sin cambiar');
    expect(s.pinStats).toEqual({ withPin: 2, initial: 2 });
  });
  it('cuando la persona crea el suyo, deja de ser inicial y la marca ya no sale avisada', async () => {
    await importPins(GDP, csv(`${EMP1};Uno;`), 'dryRun=false&useRunPin=true');
    expect((await post(EMP1, '/marcaje/me/pin', { pin: '483920' })).status).toBe(200);
    expect((await prisma.attendancePin.findFirstOrThrow()).initial).toBe(false);
    expect((await kioskPost({ run: EMP1, pin: DERIVED, kind: 'ENTRADA' })).status).toBe(401); // el inicial ya no sirve
    const m = await kioskPost({ run: EMP1, pin: '483920', kind: 'ENTRADA' });
    expect(m.body.notice).toBeNull();
    const row = (await get(GDP, '/marcaje/admin/summary')).body.rows[0];
    expect(row.flags).not.toContain('PIN inicial sin cambiar');
  });
  it('no pisa el PIN que la persona ya creó, salvo que se pida', async () => {
    await post(EMP1, '/marcaje/me/pin', { pin: '483920' });
    const keep = await importPins(GDP, csv(`${EMP1};Uno;`), 'dryRun=false&useRunPin=true');
    expect(keep.body.totals).toMatchObject({ omitida: 1, crear: 0 });
    expect((await kioskPost({ run: EMP1, pin: '483920', kind: 'ENTRADA' })).status).toBe(200);
    const replace = await importPins(GDP, csv(`${EMP1};Uno;`), 'dryRun=false&useRunPin=true&replaceOwn=true');
    expect(replace.body.totals).toMatchObject({ reemplazar: 1 });
    expect((await prisma.attendancePin.findFirstOrThrow()).initial).toBe(true);
  });
  it('con PIN escrito en la planilla; revisa cada fila y carga las válidas', async () => {
    const r = await importPins(GDP, csv(
      `${EMP1};Uno;483920`, // válida
      `${EMP2};Dos;123456`, // secuencia
      `${EMP3};Tres;12ab56`, // no son números
      '11111111-2;Nadie;483920', // RUN inválido
      `${ESC};Director;483920`, // personal de establecimientos
      `${EMP1};Uno otra vez;571038`, // repetida
      `${run(58000099)};Inexistente;483920`, // no existe
    ), 'dryRun=false');
    expect(r.body.totals).toMatchObject({ crear: 1, error: 6 });
    const notes = r.body.rows.map((x: { note: string }) => x.note);
    expect(notes.some((n: string) => /secuencia/.test(n))).toBe(true);
    expect(notes.some((n: string) => /RUN repetido/.test(n))).toBe(true);
    expect(notes.some((n: string) => /establecimientos/.test(n))).toBe(true);
    expect(await prisma.attendancePin.count()).toBe(1);
    expect((await kioskPost({ run: EMP1, pin: '483920', kind: 'ENTRADA' })).status).toBe(200);
  });
  it('una fila sin PIN y sin la opción del RUN no cambia a nadie', async () => {
    const r = await importPins(GDP, csv(`${EMP1};Uno;`), 'dryRun=false');
    expect(r.body.totals).toMatchObject({ sin_cambios: 1, crear: 0 });
    expect(await prisma.attendancePin.count()).toBe(0);
  });
  it('rechaza un archivo sin la columna run', async () => {
    expect((await importPins(GDP, 'nombre;pin\r\nUno;483920')).status).toBe(400);
  });
});

describe('vigilancia del PIN', () => {
  it('los intentos fallidos por persona se ven en el resumen y en sus avisos', async () => {
    await importPins(GDP, csv(`${EMP1};Uno;`), 'dryRun=false&useRunPin=true');
    for (let i = 0; i < 3; i++) expect((await kioskPost({ run: EMP1, pin: '999111', kind: 'ENTRADA' })).status).toBe(401);
    expect((await kioskPost({ run: EMP1, pin: DERIVED, kind: 'ENTRADA' })).status).toBe(200);
    const s = (await get(GDP, '/marcaje/admin/summary')).body;
    expect(s.pinFailures).toEqual([{ userId: ID[EMP1], name: 'Funcionaria Uno', count: 3 }]);
    expect(s.rows[0].flags).toContain('3 intento(s) fallido(s) de PIN');
  });
  it('un RUN que no existe no deja rastro de intentos por persona', async () => {
    await kioskPost({ run: run(58000098), pin: '999111', kind: 'ENTRADA' });
    expect((await get(GDP, '/marcaje/admin/summary')).body.pinFailures).toEqual([]);
  });
});
