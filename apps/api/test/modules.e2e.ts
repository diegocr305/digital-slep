import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const ADMIN = run(63000001), TI = run(63000002), FUNC = run(63000003), JEFE = run(63000004), OTRO = run(63000005);
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const codes = async (who: string) => ((await http().get('/api/v1/me/modules').set(as(who))).body as { code: string }[]).map((m) => m.code);
const id = async (r: string) => (await prisma.user.findUniqueOrThrow({ where: { run: r } })).id;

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
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","ModuleGrant","ModuleSetting","UserRole","OrgMembership","OrgUnit","User" CASCADE');
  const mk = async (r: string, fullName: string, ...roles: ('ADMIN_PLATAFORMA' | 'ADMIN_TI' | 'FUNCIONARIO' | 'JEFATURA')[]) => {
    const u = await prisma.user.create({ data: { run: r, fullName } });
    for (const role of roles) await prisma.userRole.create({ data: { userId: u.id, role } });
    return u;
  };
  await mk(ADMIN, 'Admin Plataforma', 'ADMIN_PLATAFORMA');
  await mk(TI, 'Admin TI', 'ADMIN_TI');
  await mk(FUNC, 'Funcionaria', 'FUNCIONARIO');
  await mk(JEFE, 'Jefatura', 'JEFATURA');
  await mk(OTRO, 'Otra Persona');
});

describe('Menú según el catálogo', () => {
  it('cada perfil ve lo suyo', async () => {
    const f = await codes(FUNC);
    expect(f).toEqual(expect.arrayContaining(['inicio', 'permisos', 'asistencia', 'mesa_ayuda']));
    expect(f).not.toContain('movimientos'); // las actas las ve TI; el funcionario solo cuando debe firmar (pendientes)
    expect(f).not.toEqual(expect.arrayContaining(['activos']));
    expect(f).not.toContain('modulos');
    const t = await codes(TI);
    expect(t).toEqual(expect.arrayContaining(['activos', 'devoluciones', 'modulos', 'usuarios', 'mesa_ayuda_admin']));
    expect(t).not.toContain('personas');
    expect(await codes(ADMIN)).toEqual(expect.arrayContaining(['auditoria', 'modulos']));
  });
});

describe('Administración de módulos', () => {
  const list = (who: string) => http().get('/api/v1/admin/modules').set(as(who));
  it('solo administración de plataforma y TI', async () => {
    expect((await list(FUNC)).status).toBe(403);
    expect((await list(JEFE)).status).toBe(403);
    expect((await list(TI)).status).toBe(200);
    expect((await list(ADMIN)).body.find((m: { code: string }) => m.code === 'activos')).toMatchObject({ enabled: true, editable: true });
  });
  it('apagar un módulo lo quita del menú y volver a encenderlo lo devuelve; no se apagan los restringidos', async () => {
    expect((await http().patch('/api/v1/admin/modules/permisos').set(as(TI)).send({ enabled: false })).status).toBe(200);
    expect(await codes(FUNC)).not.toContain('permisos');
    expect((await http().patch('/api/v1/admin/modules/permisos').set(as(TI)).send({ enabled: true })).status).toBe(200);
    expect(await codes(FUNC)).toContain('permisos');
    expect((await http().patch('/api/v1/admin/modules/modulos').set(as(ADMIN)).send({ enabled: false })).status).toBe(409);
    expect((await http().patch('/api/v1/admin/modules/permisos').set(as(FUNC)).send({ enabled: false })).status).toBe(403);
  });
  it('TI no cambia los módulos restringidos; la administración sí', async () => {
    expect((await http().patch('/api/v1/admin/modules/usuarios').set(as(TI)).send({ sortOrder: 5 })).status).toBe(403);
    expect((await http().post('/api/v1/admin/modules/modulos/grants').set(as(TI)).send({ kind: 'ROLE', ref: 'JEFATURA' })).status).toBe(403);
    expect((await http().patch('/api/v1/admin/modules/usuarios').set(as(ADMIN)).send({ sortOrder: 5 })).status).toBe(200);
  });
  it('amplía la audiencia por perfil, por persona y por unidad con subunidades', async () => {
    expect(await codes(JEFE)).not.toContain('activos');
    expect((await http().post('/api/v1/admin/modules/activos/grants').set(as(TI)).send({ kind: 'ROLE', ref: 'JEFATURA' })).status).toBe(200);
    expect(await codes(JEFE)).toContain('activos');
    expect(await codes(FUNC)).not.toContain('activos');

    const g = await http().post('/api/v1/admin/modules/devoluciones/grants').set(as(TI)).send({ kind: 'USER', ref: await id(OTRO) });
    expect(g.status).toBe(200);
    expect(await codes(OTRO)).toContain('devoluciones');

    const parent = await prisma.orgUnit.create({ data: { name: 'Subdirección X' } });
    const child = await prisma.orgUnit.create({ data: { name: 'Unidad Y', parentId: parent.id } });
    await prisma.orgMembership.create({ data: { userId: await id(FUNC), orgUnitId: child.id } });
    const u = await http().post('/api/v1/admin/modules/recuperacion/grants').set(as(TI)).send({ kind: 'UNIT', ref: parent.id });
    expect(u.status).toBe(200);
    expect(await codes(FUNC)).toContain('recuperacion');
    await http().post('/api/v1/admin/modules/auditoria/grants').set(as(ADMIN)).send({ kind: 'UNIT', ref: parent.id, includeChildren: false });
    expect(await codes(FUNC)).not.toContain('auditoria'); // sin subunidades no alcanza a quien está en la hija

    expect((await http().delete(`/api/v1/admin/modules/grants/${u.body.id}`).set(as(TI))).status).toBe(200);
    expect(await codes(FUNC)).not.toContain('recuperacion');
  });
  it('valida: módulos para todos, perfiles y personas inexistentes', async () => {
    const post = (code: string, body: object) => http().post(`/api/v1/admin/modules/${code}/grants`).set(as(TI)).send(body);
    expect((await post('permisos', { kind: 'ROLE', ref: 'JEFATURA' })).status).toBe(400); // ya es para todos
    expect((await post('activos', { kind: 'ROLE', ref: 'ADMIN_PLATAFORMA' })).status).toBe(400);
    expect((await post('activos', { kind: 'ROLE', ref: 'INVENTADO' })).status).toBe(400);
    expect((await post('activos', { kind: 'USER', ref: '00000000-0000-4000-8000-000000000000' })).status).toBe(400);
    expect((await post('inexistente', { kind: 'ROLE', ref: 'JEFATURA' })).status).toBe(404);
  });
  it('deja auditoría de los cambios', async () => {
    await http().post('/api/v1/admin/modules/activos/grants').set(as(TI)).send({ kind: 'ROLE', ref: 'JEFATURA' });
    expect(await prisma.auditEvent.count({ where: { action: 'module.grant.add' } })).toBe(1);
  });
});

describe('TI administra personas y perfiles con límites', () => {
  const patch = (who: string, target: string, body: object) => http().patch(`/api/v1/admin/users/${target}`).set(as(who)).send(body);
  it('TI asigna perfiles a una persona', async () => {
    const r = await patch(TI, await id(FUNC), { roles: ['FUNCIONARIO', 'JEFATURA'] });
    expect(r.status).toBe(200);
    expect((await prisma.userRole.findMany({ where: { userId: await id(FUNC) } })).map((x) => x.role).sort()).toEqual(['FUNCIONARIO', 'JEFATURA']);
  });
  it('TI no asigna ni toca la administración de la plataforma, ni cambia sus propios perfiles', async () => {
    expect((await patch(TI, await id(FUNC), { roles: ['ADMIN_PLATAFORMA'] })).status).toBe(403);
    expect((await patch(TI, await id(ADMIN), { active: false })).status).toBe(403);
    expect((await patch(TI, await id(TI), { roles: ['ADMIN_TI', 'OPERADOR_TI'] })).status).toBe(403);
    expect((await patch(ADMIN, await id(FUNC), { roles: ['ADMIN_PLATAFORMA'] })).status).toBe(200);
  });
  it('la carga masiva queda para la administración de la plataforma', async () => {
    const csv = 'run,nombre,roles\n';
    expect((await http().post('/api/v1/admin/users/import?dryRun=true').set(as(TI)).attach('file', Buffer.from(csv), 'u.csv')).status).toBe(403);
  });
});
