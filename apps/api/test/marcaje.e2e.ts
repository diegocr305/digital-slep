import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { NotifyService } from '../src/notifications/notify.service';
import { openSecret } from '../src/notifications/secretbox';
import { hashDeviceToken, hashPhoneKey, phoneCode, signQr } from '../src/marcaje/marcaje.rules';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const [ADMIN, GDP, EMP1, EMP2, EMP3, EMP4, ESC] = [10, 11, 12, 13, 14, 15, 16].map((i) => run(57000000 + i));
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const ID: Record<string, string> = {};
let siteId = '';
let deviceId = '';
let token = '';
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const get = (who: string, url: string) => http().get(`/api/v1${url}`).set(as(who));
const post = (who: string, url: string, body: object = {}) => http().post(`/api/v1${url}`).set(as(who)).send(body);
const kioskGet = (t: string | undefined, url: string) => { const r = http().get(`/api/v1/marcaje/kiosk${url}`); return t ? r.set('x-device-token', t) : r; };
const kioskPost = (t: string | undefined, url: string, body: object) => { const r = http().post(`/api/v1/marcaje/kiosk${url}`).set(CSRF_HEADER, CSRF_VALUE); return (t ? r.set('x-device-token', t) : r).send(body); };
const CENTER = { lat: -33.040410790736296, lng: -71.62572358824164 };
const north = (m: number) => ({ lat: CENTER.lat + m / 111_320, lng: CENTER.lng });
const qrToken = async () => new URL((await kioskGet(token, '/qr')).body.url).searchParams.get('t')!;
/** Cada persona marca desde su propio celular (clave aleatoria de la app); se puede indicar otra clave o ninguna. */
const keyOf = (who: string, n = 1) => `celular-de-prueba-${who}-${n}`;
// La persona elige la marca. Para no repetirlo en cada prueba, si no se indica se marca la contraria a la última de hoy.
const autoKind = async (who: string) => { const last = await prisma.attendanceMark.findFirst({ where: { userId: ID[who], day: new Date(`${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' })}T00:00:00Z`) }, orderBy: { at: 'desc' } }); return last?.kind === 'ENTRADA' ? 'SALIDA' : 'ENTRADA'; };
const phone = async (who: string, body: object) => post(who, '/marcaje/mark/qr', { phoneKey: keyOf(who), kind: (body as { kind?: string }).kind ?? (await autoKind(who)), ...body });
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const yesterday = () => new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const PIN = { [EMP1]: '483920', [EMP2]: '571038', [EMP3]: '694205', [EMP4]: '735190' } as Record<string, string>;
const setPin = (who: string) => post(who, '/marcaje/me/pin', { pin: PIN[who] });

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
  await mk(EMP4, 'Funcionario Cuatro', ['FUNCIONARIO']);
  await mk(ESC, 'Director Escuela', ['ESTABLECIMIENTO']);
  expect((await post(GDP, '/marcaje/admin/defaults')).body).toEqual({ created: 1 });
  siteId = (await get(GDP, '/marcaje/admin/sites')).body[0].id;
  // Para las pruebas la salida puede ser inmediata; el intervalo mínimo se prueba aparte.
  const s = (await get(GDP, '/marcaje/admin/sites')).body[0];
  await post(GDP, `/marcaje/admin/sites/${siteId}`, { name: s.name, lat: s.lat, lng: s.lng, radiusM: s.radiusM, accuracyTolM: s.accuracyTolM, maxAccuracyM: s.maxAccuracyM, minIntervalMin: 0, active: true });
  const d = await post(GDP, '/marcaje/admin/devices', { siteId, name: 'Tableta recepción' });
  deviceId = d.body.id;
  token = d.body.token;
});

describe('Sede, tabletas y acceso', () => {
  it('la sede inicial es Blanco 937 con la geocerca acordada; solo administra Gestión de Personas', async () => {
    expect((await post(GDP, '/marcaje/admin/defaults')).body).toEqual({ created: 0 });
    const s = (await get(GDP, '/marcaje/admin/sites')).body[0];
    expect(s).toMatchObject({ name: 'Blanco 937, Valparaíso', radiusM: 100, accuracyTolM: 50, maxAccuracyM: 150 });
    expect(s.lat).toBeCloseTo(CENTER.lat, 9);
    expect(s.lng).toBeCloseTo(CENTER.lng, 9);
    expect((await get(EMP1, '/marcaje/admin/sites')).status).toBe(403);
    expect((await post(EMP1, '/marcaje/admin/devices', { siteId, name: 'Otra tableta' })).status).toBe(403);
    expect((await get(ADMIN, '/marcaje/admin/summary')).status).toBe(200);
    expect((await post(GDP, `/marcaje/admin/sites/${siteId}`, { name: 'x', lat: 200, lng: 0, radiusM: 100, accuracyTolM: 50, maxAccuracyM: 150, minIntervalMin: 5, active: true })).status).toBe(400);
  });

  it('la tableta se identifica con su código: sin código, con uno falso, desactivada o rotada no entra', async () => {
    expect((await kioskGet(undefined, '/qr')).status).toBe(401);
    expect((await kioskGet('falso', '/qr')).status).toBe(401);
    const ok = await kioskGet(token, '/qr');
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ siteName: 'Blanco 937, Valparaíso', deviceName: 'Tableta recepción', rotateSeconds: 25 });
    expect(ok.body.image).toMatch(/^data:image\/png;base64,/);
    expect(ok.body.url).toContain('/marcar?t=v1.');
    expect(ok.headers['cache-control']).toBe('no-store');
    expect((await post(GDP, `/marcaje/admin/devices/${deviceId}/active`, { active: false })).status).toBe(200);
    expect((await kioskGet(token, '/qr')).status).toBe(401);
    await post(GDP, `/marcaje/admin/devices/${deviceId}/active`, { active: true });
    const rotated = await post(GDP, `/marcaje/admin/devices/${deviceId}/rotate`);
    expect((await kioskGet(token, '/qr')).status).toBe(401);
    expect((await kioskGet(rotated.body.token, '/qr')).status).toBe(200);
    expect((await get(GDP, '/marcaje/admin/devices')).body[0]).toMatchObject({ name: 'Tableta recepción', active: true });
    expect(JSON.stringify((await get(GDP, '/marcaje/admin/devices')).body)).not.toContain(rotated.body.token); // el código no se vuelve a mostrar
    // El código se escribe a mano: sin guiones y en minúsculas también sirve; uno antiguo (base64) sigue valiendo.
    expect(rotated.body.token).toMatch(/^([A-Z2-9]{4}-){7}[A-Z2-9]{4}$/);
    expect((await kioskGet(rotated.body.token.replace(/-/g, '').toLowerCase(), '/qr')).status).toBe(200);
    expect((await kioskGet('  ' + rotated.body.token + ' ', '/qr')).status).toBe(200);
    const legacy = 'q3Zr-9aF_x2LmN0pT8vYbWcD7eHkJ4gUs1oIiAu5RtE';
    await prisma.attendanceDevice.create({ data: { siteId: (await prisma.attendanceSite.findFirstOrThrow()).id, name: 'Tableta antigua', tokenHash: hashDeviceToken(legacy) } });
    expect((await kioskGet(legacy, '/qr')).status).toBe(200);
    expect((await kioskGet(legacy.toLowerCase(), '/qr')).status).toBe(401);
  });

  it('el personal de establecimientos no accede al marcaje', async () => {
    expect((await get(ESC, '/marcaje/me/today')).status).toBe(403);
    expect((await post(ESC, '/marcaje/mark/qr', { token: 'x'.repeat(20), lat: 0, lng: 0 })).status).toBe(403);
  });
});

describe('PIN y marcaje en la tableta', () => {
  it('crea el PIN con su sesión y rechaza los previsibles', async () => {
    expect((await post(EMP1, '/marcaje/me/pin', { pin: '123456' })).status).toBe(400);
    expect((await post(EMP1, '/marcaje/me/pin', { pin: '111111' })).status).toBe(400);
    expect((await post(EMP1, '/marcaje/me/pin', { pin: '1234' })).status).toBe(400);
    expect((await get(EMP1, '/marcaje/me/today')).body.hasPin).toBe(false);
    expect((await setPin(EMP1)).status).toBe(200);
    expect((await get(EMP1, '/marcaje/me/today')).body).toMatchObject({ hasPin: true, next: 'ENTRADA', marks: [] });
    const row = await prisma.attendancePin.findUniqueOrThrow({ where: { userId: ID[EMP1] } });
    expect(row.pinHash).not.toContain('483920');
  });

  it('repetir la misma marca (o salir sin entrada) se registra igual, avisa y no cambia la entrada ni la salida del día', async () => {
    await setPin(EMP1);
    const mark = (kind: string) => kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind });
    const early = async () => { await prisma.attendanceMark.updateMany({ where: { userId: ID[EMP1] }, data: { at: new Date(Date.now() - 30 * 60_000) } }); };
    const sinEntrada = await mark('SALIDA');
    expect(sinEntrada.status).toBe(200);
    expect(sinEntrada.body.repeatNotice).toMatch(/salida sin tener una entrada/);
    await early();
    const first = await mark('ENTRADA');
    expect(first.status).toBe(200);
    expect(first.body.repeatNotice).toBeNull();
    await prisma.attendanceMark.updateMany({ where: { userId: ID[EMP1], kind: 'ENTRADA' }, data: { at: new Date(Date.now() - 20 * 60_000) } });
    const again = await mark('ENTRADA');
    expect(again.status).toBe(200);
    expect(again.body.repeatNotice).toMatch(/Ya tenía una entrada registrada hoy a las \d{2}:\d{2}/);
    const rows = await prisma.attendanceMark.findMany({ where: { userId: ID[EMP1], kind: 'ENTRADA' }, orderBy: { at: 'asc' } });
    expect(rows).toHaveLength(2);
    expect(rows[0].note).toBeNull();
    expect(rows[1].note).toMatch(/^Repetida: /);
    const me = (await get(EMP1, '/marcaje/me/today')).body;
    expect(me.marks).toHaveLength(3);
    const day = (await get(GDP, `/marcaje/admin/summary?date=${today()}`)).body.rows.find((r: { userId: string }) => r.userId === ID[EMP1]);
    expect(day.all.map((m: { kind: string }) => m.kind)).toEqual(['SALIDA', 'ENTRADA', 'ENTRADA']);
    expect(day.entry.id).toBe(day.all[1].id);
  });

  it('la persona elige entrada o salida, con la huella encadenada', async () => {
    await setPin(EMP1);
    expect((await kioskPost(token, '/mark', { run: EMP1, pin: '000001', kind: 'ENTRADA' })).status).toBe(401);
    const in1 = await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'ENTRADA' });
    expect(in1.status).toBe(200);
    expect(in1.body).toMatchObject({ name: 'Funcionaria Uno', kind: 'ENTRADA' });
    expect(in1.body.message).toMatch(/^Entrada registrada a las \d{2}:\d{2}\.$/);
    expect((await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'ENTRADA' })).body.code).toBe('INTERVALO_MINIMO'); // doble toque
    expect((await kioskPost(token, '/mark', { run: EMP1.replace('-', ''), pin: PIN[EMP1], kind: 'SALIDA' })).status).toBe(200); // el RUN se acepta sin guion
    expect((await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'SALIDA' })).body.code).toBe('INTERVALO_MINIMO'); // doble toque
    const t = (await get(EMP1, '/marcaje/me/today')).body;
    expect(t.marks.map((m: { kind: string; channel: string }) => [m.kind, m.channel])).toEqual([['ENTRADA', 'TABLETA'], ['SALIDA', 'TABLETA']]);
    expect(t.next).toBe('ENTRADA'); // solo sugiere la contraria a la última
    const marks = await prisma.attendanceMark.findMany({ where: { userId: ID[EMP1] }, orderBy: { at: 'asc' } });
    expect(marks[0].prevHash).toBeNull();
    expect(marks[1].prevHash).toBe(marks[0].hash);
    expect(marks[0].hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('Gestión de Personas apaga y enciende el PIN de la tableta; apagado no se puede marcar con PIN y el QR sigue funcionando', async () => {
    await setPin(EMP1);
    const s = (await get(GDP, '/marcaje/admin/sites')).body[0];
    expect(s.kioskPinEnabled).toBe(true);
    expect((await kioskGet(token, '/qr')).body.pinEnabled).toBe(true);
    const off = { name: s.name, lat: s.lat, lng: s.lng, radiusM: s.radiusM, accuracyTolM: s.accuracyTolM, maxAccuracyM: s.maxAccuracyM, minIntervalMin: 0, active: true, kioskPinEnabled: false };
    expect((await post(EMP1, `/marcaje/admin/sites/${siteId}`, off)).status).toBe(403);
    expect((await post(GDP, `/marcaje/admin/sites/${siteId}`, off)).status).toBe(200);
    expect((await kioskGet(token, '/qr')).body.pinEnabled).toBe(false);
    const r = await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'ENTRADA' });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('PIN_DESACTIVADO');
    expect(await prisma.attendanceMark.count({ where: { userId: ID[EMP1] } })).toBe(0);
    expect((await prisma.auditEvent.findMany({ where: { action: 'marcaje.site.update' } })).some((a) => (a.diff as { kioskPinEnabled?: boolean } | null)?.kioskPinEnabled === false)).toBe(true);
    expect((await post(GDP, `/marcaje/admin/sites/${siteId}`, { ...off, kioskPinEnabled: true })).status).toBe(200);
    expect((await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'ENTRADA' })).status).toBe(200);
  });
  it('una tableta creada por error se elimina solo si está desactivada y nunca registró marcas', async () => {
    const extra = (await post(GDP, '/marcaje/admin/devices', { siteId, name: 'Tableta por error' })).body.id;
    expect((await post(EMP1, `/marcaje/admin/devices/${extra}/delete`)).status).toBe(403);
    expect((await post(GDP, `/marcaje/admin/devices/${extra}/delete`)).body.code).toBe('TABLETA_ACTIVA');
    await post(GDP, `/marcaje/admin/devices/${extra}/active`, { active: false });
    expect((await post(GDP, `/marcaje/admin/devices/${extra}/delete`)).status).toBe(200);
    expect(await prisma.attendanceDevice.count({ where: { id: extra } })).toBe(0);
    expect(await prisma.auditEvent.count({ where: { action: 'marcaje.device.delete' } })).toBe(1);
    // La tableta que sí tiene marcas no se puede eliminar, aunque esté desactivada.
    await setPin(EMP1);
    expect((await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'ENTRADA' })).status).toBe(200);
    await post(GDP, `/marcaje/admin/devices/${deviceId}/active`, { active: false });
    const r = await post(GDP, `/marcaje/admin/devices/${deviceId}/delete`);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('TABLETA_CON_MARCAS');
    expect(await prisma.attendanceDevice.count({ where: { id: deviceId } })).toBe(1);
  });
  it('con ClaveÚnica en la tableta marca entrada y salida usando el código del equipo, sin ubicación', async () => {
    const tab = (who: string, t: string | undefined, body: object = { kind: 'ENTRADA' }) => { const r = post(who, '/marcaje/mark/tablet', body); return t ? r.set('x-device-token', t) : r; };
    expect((await tab(EMP1, undefined)).status).toBe(403); // sin el código de la tableta no se puede
    expect((await tab(EMP1, 'codigo-falso-de-una-tableta-que-no-existe')).body.code).toBe('TABLETA_NO_AUTORIZADA');
    expect((await tab(ESC, token)).status).toBe(403); // el personal de establecimientos no accede al marcaje
    const e = await tab(EMP1, token);
    expect(e.status).toBe(200);
    expect(e.body).toMatchObject({ name: 'Funcionaria Uno', kind: 'ENTRADA' });
    expect((await tab(EMP1, token, { kind: 'SALIDA' })).body).toMatchObject({ kind: 'SALIDA' });
    expect((await tab(EMP1, token, { kind: 'SALIDA' })).body.code).toBe('INTERVALO_MINIMO'); // doble toque
    const marks = await prisma.attendanceMark.findMany({ where: { userId: ID[EMP1] }, orderBy: { at: 'asc' } });
    expect(marks.map((m) => [m.kind, m.channel, m.status, m.geo])).toEqual([['ENTRADA', 'TABLETA', 'VALIDA', 'NA'], ['SALIDA', 'TABLETA', 'VALIDA', 'NA']]);
    expect(marks[0].deviceId).toBe(deviceId);
  });
  it('el mensaje de error no dice si el RUN existe; el PIN se bloquea tras 5 intentos y Gestión de Personas lo restablece', async () => {
    await setPin(EMP1);
    const unknown = await kioskPost(token, '/mark', { run: run(57999999), pin: '483920', kind: 'ENTRADA' });
    const wrong = await kioskPost(token, '/mark', { run: EMP1, pin: '000001', kind: 'ENTRADA' });
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
    for (let i = 0; i < 4; i++) await kioskPost(token, '/mark', { run: EMP1, pin: '000001', kind: 'ENTRADA' });
    const locked = await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'ENTRADA' }); // con el PIN correcto, igual bloqueado
    expect(locked.status).toBe(429);
    expect(locked.body.code).toBe('PIN_BLOQUEADO');
    expect((await post(EMP1, '/marcaje/admin/../me/pin', { pin: '483920' })).status).toBeGreaterThanOrEqual(200); // la persona crea uno nuevo con su sesión
    expect((await post(EMP2, `/marcaje/admin/users/${ID[EMP1]}/pin/reset`)).status).toBe(403);
    expect((await post(GDP, `/marcaje/admin/users/${ID[EMP1]}/pin/reset`)).status).toBe(200);
    expect(await prisma.attendancePin.count({ where: { userId: ID[EMP1] } })).toBe(0);
    expect((await post(GDP, `/marcaje/admin/users/${ID[EMP1]}/pin/reset`)).status).toBe(404);
    await setPin(EMP1);
    expect((await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'ENTRADA' })).status).toBe(200);
  });

  it('respeta el intervalo mínimo entre la entrada y la salida', async () => {
    await post(GDP, `/marcaje/admin/sites/${siteId}`, { name: 'Blanco 937, Valparaíso', lat: CENTER.lat, lng: CENTER.lng, radiusM: 100, accuracyTolM: 50, maxAccuracyM: 150, minIntervalMin: 10, active: true });
    await setPin(EMP1);
    await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'ENTRADA' });
    const r = await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'SALIDA' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('INTERVALO_MINIMO');
  });
});

describe('Marcaje por QR desde el celular', () => {
  it('dentro del área marca; la primera es la entrada y la siguiente, la salida', async () => {
    const t = await qrToken();
    const r = await phone(EMP2, { token: t, ...CENTER, accuracy: 20 });
    expect(r.status).toBe(200);
    expect(r.body.kind).toBe('ENTRADA');
    const out = await phone(EMP2, { token: await qrToken(), ...north(30), accuracy: 15 });
    expect(out.body.kind).toBe('SALIDA');
    expect((await phone(EMP2, { token: await qrToken(), ...CENTER, accuracy: 20, kind: 'SALIDA' })).body.code).toBe('INTERVALO_MINIMO'); // doble toque
    const m = await prisma.attendanceMark.findFirstOrThrow({ where: { userId: ID[EMP2], kind: 'ENTRADA' } });
    expect(m).toMatchObject({ channel: 'QR', geo: 'DENTRO', authMethod: 'dev-simulado', deviceId, siteId });
    expect(m.distanceM).toBe(0);
    expect(m.clientKey).toMatch(/^[0-9a-f]{16}$/);
  });

  it('la sede con casilla propia envía desde ella, la clave no se devuelve ni se guarda en claro, y se puede quitar', async () => {
    const s0 = (await get(GDP, '/marcaje/admin/sites')).body[0];
    const same = { name: s0.name, lat: s0.lat, lng: s0.lng, radiusM: s0.radiusM, accuracyTolM: s0.accuracyTolM, maxAccuracyM: s0.maxAccuracyM, minIntervalMin: 0, active: true };
    const url = `/marcaje/admin/sites/${siteId}`;
    expect((await post(GDP, url, { ...same, mailUser: 'alguien@gmail.com', mailPass: 'abcdabcdabcdabcd' })).status).toBe(400); // no institucional
    expect((await post(GDP, url, { ...same, mailPass: 'abcd efgh ijkl mnop' })).status).toBe(400); // clave sin casilla
    expect((await post(GDP, url, { ...same, mailUser: 'Asistencia.Escuela@slepvalparaiso.cl', mailFromName: 'Asistencia · Escuela', mailPass: 'abcd efgh ijkl mnop' })).status).toBe(200);
    const list = (await get(GDP, '/marcaje/admin/sites')).body;
    expect(list[0]).toMatchObject({ mailUser: 'asistencia.escuela@slepvalparaiso.cl', mailFromName: 'Asistencia · Escuela', mailConfigured: true });
    expect(JSON.stringify(list)).not.toMatch(/abcdefghijklmnop|mailPassEnc/);
    const row = await prisma.attendanceSite.findUniqueOrThrow({ where: { id: siteId } });
    expect(row.mailPassEnc).not.toContain('abcdefghijklmnop');
    expect(openSecret(row.mailPassEnc!)).toBe('abcdefghijklmnop'); // la clave se guarda sin espacios y cifrada
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'marcaje.site.update', entityId: siteId }, orderBy: { at: 'desc' } });
    expect(JSON.stringify(audit.diff)).not.toMatch(/abcd|mailPassEnc/);
    // guardar sin clave conserva la que hay
    expect((await post(GDP, url, { ...same, mailUser: 'asistencia.escuela@slepvalparaiso.cl' })).status).toBe(200);
    expect((await prisma.attendanceSite.findUniqueOrThrow({ where: { id: siteId } })).mailPassEnc).toBe(row.mailPassEnc);
    // el comprobante sale desde la casilla de la sede (aquí el servidor de correo no existe: queda el fallo con su remitente)
    const saved = { host: process.env.SMTP_HOST, port: process.env.SMTP_PORT, domains: process.env.MAIL_ALLOWED_DOMAINS };
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = '1';
    process.env.MAIL_ALLOWED_DOMAINS = 'ejemplo.invalid';
    try {
      const since = new Date();
      expect((await phone(EMP2, { token: await qrToken(), ...CENTER, accuracy: 20 })).status).toBe(200);
      await new Promise((r) => setTimeout(r, 600));
      await app.get(NotifyService).flush();
      const ev = (await prisma.auditEvent.findMany({ where: { action: { startsWith: 'mail.' }, at: { gte: since } } })).filter((e) => (e.diff as { template?: string } | null)?.template === 'marca_comprobante');
      expect(ev).toHaveLength(1);
      expect(ev[0]).toMatchObject({ action: 'mail.failed', diff: { sender: 'asistencia.escuela@slepvalparaiso.cl' } });
    } finally {
      for (const [k, v] of [['SMTP_HOST', saved.host], ['SMTP_PORT', saved.port], ['MAIL_ALLOWED_DOMAINS', saved.domains]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
    // la prueba de envío exige una casilla válida y el servidor de correo
    expect((await post(GDP, `${url}/mail-test`, {})).status).toBe(400);
    // quitar la casilla borra también la clave
    expect((await post(GDP, url, { ...same, mailUser: null })).status).toBe(200);
    expect((await get(GDP, '/marcaje/admin/sites')).body[0]).toMatchObject({ mailUser: null, mailConfigured: false });
    expect((await prisma.attendanceSite.findUniqueOrThrow({ where: { id: siteId } })).mailPassEnc).toBeNull();
  });

  it('se puede agregar una sede nueva con su casilla, solo con nombre y ubicación', async () => {
    const r = await post(GDP, '/marcaje/admin/sites', { name: 'Escuela América', lat: -33.05, lng: -71.6, mailUser: 'asistencia.escuelaamerica@slepvalparaiso.cl', mailPass: 'wxyz wxyz wxyz wxyz' });
    expect(r.status).toBe(200);
    const s = (await get(GDP, '/marcaje/admin/sites')).body.find((x: { name: string }) => x.name === 'Escuela América');
    expect(s).toMatchObject({ radiusM: 100, minIntervalMin: 5, active: true, mailConfigured: true });
    expect((await post(GDP, '/marcaje/admin/sites', { name: 'X', lat: -33, lng: -71 })).status).toBe(400); // nombre muy corto
    expect((await post(EMP1, '/marcaje/admin/sites', { name: 'Escuela Otra', lat: -33, lng: -71 })).status).toBe(403);
  });

  it('cada marca automática genera el comprobante por correo; apagado en la sede o pasado el tope diario no se envía, y la contingencia no lo genera', async () => {
    const receipts = async (since: Date) => {
      await new Promise((r) => setTimeout(r, 400)); // el comprobante se arma aparte de la marca
      await app.get(NotifyService).flush();
      return (await prisma.auditEvent.findMany({ where: { action: { startsWith: 'mail.' }, at: { gte: since } } })).filter((e) => (e.diff as { template?: string } | null)?.template === 'marca_comprobante');
    };
    // celular con QR: comprobante para quien marca (el correo de prueba no es institucional, así que queda omitido, pero el aviso se generó)
    let since = new Date();
    expect((await phone(EMP2, { token: await qrToken(), ...CENTER, accuracy: 20 })).status).toBe(200);
    const q = await receipts(since);
    expect(q.map((e) => e.entityId)).toEqual([ID[EMP2]]);
    // tableta con PIN
    since = new Date();
    await setPin(EMP3);
    expect((await kioskPost(token, '/mark', { run: EMP3, pin: PIN[EMP3], kind: 'ENTRADA' })).status).toBe(200);
    expect((await receipts(since)).map((e) => e.entityId)).toEqual([ID[EMP3]]);
    // contingencia: no genera comprobante
    since = new Date();
    expect((await post(GDP, '/marcaje/admin/manual', { userId: ID[EMP4], kind: 'ENTRADA', date: yesterday(), time: '08:30', reason: 'Se cayó internet y la tableta no sincronizó' })).status).toBe(200);
    expect(await receipts(since)).toEqual([]);
    // apagado por Gestión de Personas
    const s = (await get(GDP, '/marcaje/admin/sites')).body[0];
    const same = { name: s.name, lat: s.lat, lng: s.lng, radiusM: s.radiusM, accuracyTolM: s.accuracyTolM, maxAccuracyM: s.maxAccuracyM, minIntervalMin: 0, active: true };
    expect((await post(GDP, `/marcaje/admin/sites/${siteId}`, { ...same, receiptEmail: false })).status).toBe(200);
    since = new Date();
    expect((await phone(EMP1, { token: await qrToken(), ...CENTER, accuracy: 20 })).status).toBe(200);
    expect(await receipts(since)).toEqual([]);
    // tope diario: con el cupo agotado se omite y queda el motivo
    expect((await post(GDP, `/marcaje/admin/sites/${siteId}`, { ...same, receiptEmail: true })).status).toBe(200);
    await prisma.auditEvent.create({ data: { action: 'mail.sent', entity: 'User', entityId: ID[EMP1], diff: { template: 'marca_comprobante' } } });
    const old = process.env.MARCAJE_RECEIPT_MAX_24H;
    process.env.MARCAJE_RECEIPT_MAX_24H = '1';
    try {
      since = new Date();
      expect((await phone(EMP1, { token: await qrToken(), ...north(30), accuracy: 15 })).status).toBe(200); // la salida
      const capped = await receipts(since);
      expect(capped.map((e) => (e.diff as { reason?: string }).reason)).toEqual(['tope_diario']);
    } finally {
      if (old === undefined) delete process.env.MARCAJE_RECEIPT_MAX_24H; else process.env.MARCAJE_RECEIPT_MAX_24H = old;
    }
  });
  it('fuera del área (Viña, Quillota o la carretera) no marca y deja la huella del rechazo', async () => {
    const t = await qrToken();
    const vina = await phone(EMP2, { token: t, lat: -33.0245, lng: -71.5518, accuracy: 15 });
    expect(vina.status).toBe(422);
    expect(vina.body.code).toBe('FUERA_DEL_AREA');
    expect((await phone(EMP2, { token: t, lat: -32.8803, lng: -71.2486, accuracy: 15 })).body.code).toBe('FUERA_DEL_AREA');
    expect((await phone(EMP2, { token: t, ...north(500), accuracy: 15 })).body.code).toBe('FUERA_DEL_AREA');
    expect(await prisma.attendanceMark.count({ where: { userId: ID[EMP2] } })).toBe(0);
    expect(await prisma.auditEvent.count({ where: { action: 'marcaje.rejected', actorId: ID[EMP2] } })).toBe(3);
    // Gestión de Personas ve los intentos rechazados del día, con la distancia: así comprueba que la geocerca opera.
    const s = (await get(GDP, `/marcaje/admin/summary?date=${today()}`)).body;
    expect(s.totals.rejected).toBe(3);
    expect(s.rejections[0]).toMatchObject({ name: 'Funcionario Dos', code: 'FUERA_DEL_AREA', accuracyM: 15 });
    expect(s.rejections[0].distanceM).toBeGreaterThan(5000);
    expect(s.rejections[2].distanceM).toBeGreaterThanOrEqual(495);
    expect(s.rejections[2].distanceM).toBeLessThanOrEqual(505);
  });

  it('el GPS impreciso se tolera hasta un límite: dentro de radio más imprecisión marca; sin precisión suficiente pide reintentar', async () => {
    const t = await qrToken();
    expect((await phone(EMP3, { token: t, ...north(120), accuracy: 30 })).status).toBe(200); // 100 + 30 ≥ 120
    expect((await phone(EMP4, { token: t, ...north(160), accuracy: 10 })).body.code).toBe('FUERA_DEL_AREA');
    const poor = await phone(EMP4, { token: t, ...CENTER, accuracy: 400 });
    expect(poor.status).toBe(422);
    expect(poor.body.code).toBe('PRECISION_INSUFICIENTE');
    expect((await phone(EMP4, { token: t, ...CENTER, accuracy: null })).body.code).toBe('PRECISION_INSUFICIENTE');
  });

  it('un QR alterado, vencido o de una tableta apagada no sirve', async () => {
    const t = await qrToken();
    const [v, body, sig] = t.split('.');
    expect((await phone(EMP2, { token: `${v}.${body}.${sig.slice(0, -2)}AA`, ...CENTER, accuracy: 10 })).body.code).toBe('QR_INVALIDO');
    expect((await phone(EMP2, { token: 'cualquier-cosa-que-no-es-un-qr', ...CENTER, accuracy: 10 })).body.code).toBe('QR_INVALIDO');
    const old = signQr(loadEnv().SESSION_SECRET, deviceId, Date.now() - 120_000);
    expect((await phone(EMP2, { token: old, ...CENTER, accuracy: 10 })).body.code).toBe('QR_VENCIDO');
    await post(GDP, `/marcaje/admin/devices/${deviceId}/active`, { active: false });
    expect((await phone(EMP2, { token: t, ...CENTER, accuracy: 10 })).body.code).toBe('QR_INVALIDO');
    expect(await prisma.attendanceMark.count()).toBe(0);
  });
});

describe('Seguimiento, exportación y contingencia', () => {
  it('el resumen del día muestra las marcas, quién no ha marcado y los celulares compartidos', async () => {
    await setPin(EMP1);
    await setPin(EMP4);
    await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'ENTRADA' });
    const t = await qrToken();
    await phone(EMP2, { token: t, ...CENTER, accuracy: 10 });
    await phone(EMP3, { token: t, ...CENTER, accuracy: 10 }); // mismo equipo para otra persona
    const s = (await get(GDP, `/marcaje/admin/summary?date=${today()}`)).body;
    expect(s.totals).toEqual({ people: 3, marks: 3, rejected: 0, pendingReview: 0 });
    const byName = (n: string) => s.rows.find((r: { name: string }) => r.name === n);
    expect(byName('Funcionaria Uno').entry).toMatchObject({ channel: 'TABLETA', status: 'VALIDA' });
    // cada persona marcó con su propio celular: compartir la red y el navegador de la oficina ya no se confunde con compartir el celular
    expect(byName('Funcionario Dos').flags).toEqual([]);
    expect(byName('Funcionaria Tres').flags).toEqual([]);
    expect(byName('Funcionario Dos').entry.phone).toBe(phoneCode(hashPhoneKey(keyOf(EMP2))));
    expect(byName('Funcionaria Uno').flags).toEqual([]);
    expect(byName('Funcionaria Uno').run).toMatch(/^\*\*\*/); // el RUN va enmascarado
    expect(s.withoutEntry.map((p: { name: string }) => p.name)).toEqual(['Funcionario Cuatro']); // tiene PIN y no ha marcado
    expect((await get(EMP1, '/marcaje/admin/summary')).status).toBe(403);
  });

  it('exporta con columnas configurables y valida el período', async () => {
    await setPin(EMP1);
    await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'ENTRADA' });
    await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'SALIDA' });
    const q = `from=${today()}&to=${today()}`;
    const base = await get(GDP, `/marcaje/admin/export?${q}`);
    expect(base.status).toBe(200);
    expect(base.headers['content-type']).toContain('text/csv');
    const lines = base.text.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(lines[0]).toBe('RUN;Nombre;Fecha;Entrada;Salida;Minutos;Estado');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('Funcionaria Uno');
    expect(lines[1]).toContain(';Completa');
    expect(lines[1]).toContain(today().split('-').reverse().join('-'));
    const custom = await get(GDP, `/marcaje/admin/export?${q}&columns=nombre,entrada,via_entrada`);
    expect(custom.text.replace(/^\uFEFF/, '').trim().split('\r\n')).toEqual(['Nombre;Entrada;Vía de entrada', expect.stringMatching(/^Funcionaria Uno;\d{2}:\d{2};TABLETA$/)]);
    expect((await get(GDP, `/marcaje/admin/export?${q}&columns=sueldo`)).status).toBe(400);
    expect((await get(GDP, `/marcaje/admin/export?from=2026-01-01&to=2026-12-31`)).status).toBe(400);
    expect((await get(GDP, '/marcaje/admin/export')).status).toBe(400);
    expect((await get(EMP1, `/marcaje/admin/export?${q}`)).status).toBe(403);
    expect(await prisma.auditEvent.count({ where: { action: 'marcaje.export' } })).toBe(2); // solo las exportaciones que se entregaron
  });

  it('Gestión de Personas registra una marca de contingencia con su motivo; queda identificada y no se duplica', async () => {
    const base = { userId: ID[EMP4], kind: 'ENTRADA', date: yesterday(), time: '08:30', reason: 'Se cayó internet y la tableta no sincronizó' };
    expect((await post(EMP1, '/marcaje/admin/manual', base)).status).toBe(403);
    expect((await post(GDP, '/marcaje/admin/manual', { ...base, reason: 'corto' })).status).toBe(400);
    expect((await post(GDP, '/marcaje/admin/manual', { ...base, date: '2999-01-01' })).status).toBe(400);
    expect((await post(GDP, '/marcaje/admin/manual', { ...base, date: '2020-01-01' })).status).toBe(400);
    expect((await post(GDP, '/marcaje/admin/manual', { ...base, time: '25:99' })).status).toBe(400);
    expect((await post(GDP, '/marcaje/admin/manual', base)).status).toBe(200);
    expect((await post(GDP, '/marcaje/admin/manual', base)).body.code).toBe('INTERVALO_MINIMO');
    expect((await post(GDP, '/marcaje/admin/manual', { ...base, kind: 'SALIDA', time: '17:45' })).status).toBe(200);
    const m = await prisma.attendanceMark.findFirstOrThrow({ where: { userId: ID[EMP4], kind: 'ENTRADA' } });
    expect(m).toMatchObject({ channel: 'MANUAL', status: 'CONTINGENCIA', authMethod: `gdp:${ID[GDP]}`, note: base.reason });
    const s = (await get(GDP, `/marcaje/admin/summary?date=${yesterday()}`)).body;
    expect(s.rows[0]).toMatchObject({ name: 'Funcionario Cuatro', minutes: 555, flags: ['Marca de contingencia'] });
    expect(s.rows[0].entry.time).toBe('08:30');
    expect(await prisma.auditEvent.count({ where: { action: 'marcaje.manual' } })).toBe(2);
  });

  it('cada persona ve sus marcas del mes', async () => {
    await setPin(EMP1);
    await kioskPost(token, '/mark', { run: EMP1, pin: PIN[EMP1], kind: 'ENTRADA' });
    const r = (await get(EMP1, `/marcaje/me/marks?month=${today().slice(0, 7)}`)).body;
    expect(r.month).toBe(today().slice(0, 7));
    expect(r.days).toHaveLength(1);
    expect(r.days[0]).toMatchObject({ day: today(), entry: { kind: 'ENTRADA', channel: 'TABLETA', geo: 'NA', distanceM: null } });
    const t = await qrToken();
    expect((await phone(EMP1, { token: t, ...north(30), accuracy: 12 })).status).toBe(200);
    const both = (await get(EMP1, `/marcaje/me/marks?month=${today().slice(0, 7)}`)).body.days[0];
    expect(both.exit).toMatchObject({ channel: 'QR', geo: 'DENTRO', distanceM: 30, accuracyM: 12 });
    expect((await get(EMP2, `/marcaje/me/marks?month=${today().slice(0, 7)}`)).body.days).toEqual([]);
  });
});

describe('Celular de confianza', () => {
  const day = () => today();
  it('el primer celular queda registrado; desde otro la marca no se bloquea pero queda observada y se avisa', async () => {
    const first = await phone(EMP1, { token: await qrToken(), ...CENTER, accuracy: 10 });
    expect(first.body).toMatchObject({ kind: 'ENTRADA', phoneRegistered: true, observation: null });
    const mine = (await get(EMP1, '/marcaje/me/phones').set('x-phone-key', keyOf(EMP1))).body;
    expect(mine).toMatchObject({ max: 2, currentRegistered: true, phones: [{ current: true }] });
    expect(mine.phones[0].name).toMatch(/^Celular registrado el \d{2}-\d{2}-\d{4}$/);
    const other = await phone(EMP1, { token: await qrToken(), ...CENTER, accuracy: 10, phoneKey: keyOf(EMP1, 2) });
    expect(other.status).toBe(200);
    expect(other.body.kind).toBe('SALIDA');
    expect(other.body.observation).toMatch(/Su marca quedó observada: celular distinto al registrado/);
    expect(await prisma.attendanceMark.findFirst({ where: { userId: ID[EMP1], kind: 'SALIDA' } })).toMatchObject({ status: 'OBSERVADA', note: 'Observada: celular distinto al registrado' });
    const s = (await get(GDP, `/marcaje/admin/summary?date=${day()}`)).body;
    expect(s.rows.find((r: { name: string }) => r.name === 'Funcionaria Uno').flags).toContain('Marca observada (celular distinto al registrado)');
  });
  it('sin clave de celular, o con el celular de otra persona, la marca queda observada', async () => {
    await phone(EMP1, { token: await qrToken(), ...CENTER, accuracy: 10 }); // EMP1 registra su celular
    const borrowed = await phone(EMP2, { token: await qrToken(), ...CENTER, accuracy: 10, phoneKey: keyOf(EMP1) });
    expect(borrowed.body.observation).toMatch(/celular registrado por otra persona/);
    expect(borrowed.body.phoneRegistered).toBe(false);
    expect(await prisma.attendancePhone.count({ where: { userId: ID[EMP2] } })).toBe(0); // no se apropia del celular ajeno
    const none = await post(EMP3, '/marcaje/mark/qr', { kind: 'ENTRADA', token: await qrToken(), ...CENTER, accuracy: 10 });
    expect(none.body.observation).toMatch(/celular sin identificar/);
  });
  it('Gestión de Personas ve con quién se comparte el celular y la alerta si marcan por dos personas seguidas; la persona observada no ve el nombre del otro', async () => {
    const a = await phone(EMP1, { token: await qrToken(), ...CENTER, accuracy: 10 }); // EMP1 registra su celular
    expect(a.status).toBe(200);
    const b = await phone(EMP2, { token: await qrToken(), ...CENTER, accuracy: 10, phoneKey: keyOf(EMP1) }); // EMP2 marca con el celular de EMP1
    expect(b.body.observation).toMatch(/celular registrado por otra persona/);
    expect(JSON.stringify(b.body)).not.toContain('Funcionaria Uno'); // no se expone el nombre del otro a la persona observada
    const s = (await get(GDP, `/marcaje/admin/summary?date=${today()}`)).body;
    const code = phoneCode(hashPhoneKey(keyOf(EMP1)));
    const dos = s.rows.find((r: { name: string }) => r.name === 'Funcionario Dos');
    const uno = s.rows.find((r: { name: string }) => r.name === 'Funcionaria Uno');
    expect(dos.entry.phone).toBe(code);
    expect(uno.entry.phone).toBe(code);
    expect(dos.flags.some((f: string) => f.startsWith(`Celular ${code} también usado por Funcionaria Uno (entrada `))).toBe(true);
    expect(uno.flags.some((f: string) => f.startsWith(`Celular ${code} también usado por Funcionario Dos (entrada `))).toBe(true);
    expect(dos.flags.some((f: string) => f.startsWith(`ALERTA: el celular ${code} marcó por Funcionaria Uno`))).toBe(true);
    expect(s.totals.pendingReview).toBe(1);
    // la persona nunca recibe la revisión ni el aviso en su propia vista
    expect(JSON.stringify((await get(EMP2, '/marcaje/me/today')).body)).not.toMatch(/Funcionaria Uno|ALERTA/);
  });
  it('la marca observada se revisa con motivo, queda quién y cuándo, la marca no cambia y deja de estar pendiente', async () => {
    await phone(EMP1, { token: await qrToken(), ...CENTER, accuracy: 10 });
    await phone(EMP2, { token: await qrToken(), ...CENTER, accuracy: 10, phoneKey: keyOf(EMP1) });
    const row = async () => (await get(GDP, `/marcaje/admin/summary?date=${today()}`)).body.rows.find((r: { name: string }) => r.name === 'Funcionario Dos');
    const before = await prisma.attendanceMark.findFirstOrThrow({ where: { userId: ID[EMP2] } });
    const markId = (await row()).entry.id as string;
    const valid = (await row()) && (await get(GDP, `/marcaje/admin/summary?date=${today()}`)).body.rows.find((r: { name: string }) => r.name === 'Funcionaria Uno').entry.id as string;
    expect((await post(EMP3, `/marcaje/admin/marks/${markId}/review`, { result: 'CONFORME', reason: 'Era el celular de su hija' })).status).toBe(403);
    expect((await post(GDP, `/marcaje/admin/marks/${markId}/review`, { result: 'CONFORME', reason: 'ok' })).status).toBe(400);
    expect((await post(GDP, `/marcaje/admin/marks/${valid}/review`, { result: 'CONFORME', reason: 'No estaba observada' })).body.code).toBe('NO_OBSERVADA');
    expect((await post(GDP, `/marcaje/admin/marks/${markId}/review`, { result: 'CONFORME', reason: 'Era el celular de su pareja, que trabaja en la oficina' })).status).toBe(200);
    const after = await row();
    expect(after.entry.review).toMatchObject({ by: 'Gestora Personas', result: 'CONFORME', reason: 'Era el celular de su pareja, que trabaja en la oficina' });
    expect(after.flags.some((f: string) => f.startsWith('Observada, revisada por Gestora Personas: conforme'))).toBe(true);
    expect((await get(GDP, `/marcaje/admin/summary?date=${today()}`)).body.totals.pendingReview).toBe(0);
    // la marca original no se tocó
    expect(await prisma.attendanceMark.findUniqueOrThrow({ where: { id: markId } })).toMatchObject({ status: 'OBSERVADA', hash: before.hash, note: before.note });
    expect(await prisma.auditEvent.count({ where: { action: 'marcaje.review' } })).toBe(1);
  });
  it('el panel de celulares compartidos lista quién usa cada uno y permite quitar el registrado', async () => {
    await phone(EMP1, { token: await qrToken(), ...CENTER, accuracy: 10 });
    await phone(EMP2, { token: await qrToken(), ...CENTER, accuracy: 10, phoneKey: keyOf(EMP1) });
    await phone(EMP3, { token: await qrToken(), ...CENTER, accuracy: 10 }); // celular propio: no aparece
    expect((await get(EMP1, '/marcaje/admin/phones/shared')).status).toBe(403);
    const list = (await get(GDP, '/marcaje/admin/phones/shared')).body;
    expect(list).toHaveLength(1);
    expect(list[0].code).toBe(phoneCode(hashPhoneKey(keyOf(EMP1))));
    expect(list[0].people.map((p: { name: string; marks: number }) => [p.name, p.marks]).sort()).toEqual([['Funcionaria Uno', 1], ['Funcionario Dos', 1]]);
    const uno = list[0].people.find((p: { name: string }) => p.name === 'Funcionaria Uno');
    expect(uno.phoneId).toBeTruthy(); // lo tiene registrado: se puede quitar
    expect(list[0].people.find((p: { name: string }) => p.name === 'Funcionario Dos').phoneId).toBeNull();
    expect(JSON.stringify(list)).not.toContain(hashPhoneKey(keyOf(EMP1))); // nunca sale la huella completa
    expect((await post(GDP, `/marcaje/admin/phones/${uno.phoneId}/remove`)).status).toBe(200);
  });
  it('el CSV puede incluir el código del celular de la entrada y de la salida', async () => {
    await phone(EMP1, { token: await qrToken(), ...CENTER, accuracy: 10 });
    const r = await get(GDP, `/marcaje/admin/export?from=${today()}&to=${today()}&columns=nombre,celular_entrada,celular_salida`);
    expect(r.status).toBe(200);
    const lines = r.text.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(lines[0]).toBe('Nombre;Celular de entrada;Celular de salida');
    expect(lines[1]).toBe(`Funcionaria Uno;${phoneCode(hashPhoneKey(keyOf(EMP1)))};`);
  });
  it('la persona registra hasta 2 celulares, los quita, y Gestión de Personas también puede quitarlos', async () => {
    const reg = (key: string, name: string) => post(EMP1, '/marcaje/me/phones', { key, name });
    expect((await reg('corta', 'X')).status).toBe(400);
    expect((await reg(keyOf(EMP1, 1), 'Mi Samsung')).body.phones).toHaveLength(1);
    expect((await reg(keyOf(EMP1, 1), 'Mi Samsung nuevo')).body.phones[0].name).toBe('Mi Samsung nuevo'); // renombrar no suma
    expect((await reg(keyOf(EMP1, 2), 'Celular de reemplazo')).body.phones).toHaveLength(2);
    expect((await reg(keyOf(EMP1, 3), 'Otro')).body.code).toBe('MAXIMO_CELULARES');
    const list = (await get(EMP1, '/marcaje/me/phones')).body.phones;
    expect((await post(EMP2, `/marcaje/me/phones/${list[0].id}/remove`)).status).toBe(404); // solo los propios
    expect((await post(EMP1, `/marcaje/me/phones/${list[0].id}/remove`)).body.phones).toHaveLength(1);
    expect((await get(EMP1, `/marcaje/admin/users/${ID[EMP1]}/phones`)).status).toBe(403);
    const gdp = (await get(GDP, `/marcaje/admin/users/${ID[EMP1]}/phones`)).body;
    expect(gdp).toHaveLength(1);
    expect(gdp[0]).not.toHaveProperty('keyHash');
    expect((await post(GDP, `/marcaje/admin/phones/${gdp[0].id}/remove`)).body).toEqual([]);
    expect(await prisma.auditEvent.count({ where: { action: { startsWith: 'marcaje.phone.' } } })).toBe(5);
  });
});