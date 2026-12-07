import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const [ADMIN, GDP, DIR, SUB, JEFE, FUNC, EX, SINJEFE, DIRECTORIO, OTRO] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => run(64000000 + i));
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const ID: Record<string, string> = {};

async function mk(r: string, name: string, roles: string[], opts: { manager?: string; active?: boolean; email?: boolean; source?: string; unit?: string } = {}) {
  const u = await prisma.user.create({
    data: { run: r, fullName: name, email: opts.email === false ? null : `${name.split(' ')[0].toLowerCase()}@ejemplo.invalid`, position: 'Cargo de prueba', active: opts.active ?? true, source: opts.source },
  });
  await prisma.userRole.createMany({ data: roles.map((role) => ({ userId: u.id, role })) });
  if (opts.manager) await prisma.user.update({ where: { id: u.id }, data: { manager: { connect: { run: opts.manager } } } });
  if (opts.unit) await prisma.orgMembership.create({ data: { userId: u.id, orgUnitId: opts.unit } });
  ID[r] = u.id;
  return u;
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
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","UserRole","OrgMembership","OrgUnit","User" CASCADE');
  const unit = await prisma.orgUnit.create({ data: { name: 'Subdirección de Prueba', kind: 'SUBDIRECCION', code: 'sub_prueba' } });
  await mk(ADMIN, 'Admin Plataforma', ['ADMIN_PLATAFORMA']);
  await mk(GDP, 'Gestora Personas', ['GESTION_PERSONAS', 'FUNCIONARIO'], { manager: ADMIN });
  await mk(DIR, 'Director Ejecutivo', ['DIRECTOR_EJECUTIVO']);
  await mk(SUB, 'Subdirectora Area', ['SUBDIRECTOR', 'FUNCIONARIO'], { manager: DIR, unit: unit.id });
  await mk(JEFE, 'Jefe Unidad', ['JEFATURA', 'FUNCIONARIO'], { manager: SUB, unit: unit.id });
  await mk(FUNC, 'Funcionaria Equipo', ['FUNCIONARIO'], { manager: JEFE, unit: unit.id, email: false });
  await mk(EX, 'Exfuncionario Inactivo', ['FUNCIONARIO'], { manager: JEFE, active: false });
  await mk(SINJEFE, 'Sin Jefatura', ['FUNCIONARIO']);
  await mk(DIRECTORIO, 'Director De Escuela', ['FUNCIONARIO'], { source: 'directorio', active: false });
  await mk(OTRO, 'Otra Funcionaria', ['FUNCIONARIO'], { manager: DIR });
});

describe('organigrama visual', () => {
  it('solo Gestión de Personas y la administración lo ven', async () => {
    for (const who of [FUNC, JEFE, SUB, OTRO]) expect((await http().get('/api/v1/personas/organigrama').set(as(who))).status).toBe(403);
    expect((await http().get('/api/v1/personas/organigrama').set(as(GDP))).status).toBe(200);
    expect((await http().get('/api/v1/personas/organigrama').set(as(ADMIN))).status).toBe(200);
    expect((await http().get(`/api/v1/personas/organigrama/people/${ID[FUNC]}`).set(as(FUNC))).status).toBe(403);
  });
  it('entrega el árbol sin RUN ni correo, sin los directores de establecimientos, y con los totales', async () => {
    const r = await http().get('/api/v1/personas/organigrama').set(as(GDP));
    const people = r.body.people as { id: string; name: string; managerId: string | null; hasEmail: boolean; isDirector: boolean; isSubdirector: boolean; unitId: string | null }[];
    expect(people.find((p) => p.id === ID[DIRECTORIO])).toBeUndefined();
    expect(people.find((p) => p.id === ID[FUNC])).toMatchObject({ managerId: ID[JEFE], hasEmail: false });
    expect(people.find((p) => p.id === ID[DIR])?.isDirector).toBe(true);
    expect(people.find((p) => p.id === ID[SUB])).toMatchObject({ isSubdirector: true });
    expect(people.find((p) => p.id === ID[FUNC])!.unitId).toBe(r.body.units[0].id);
    const json = JSON.stringify(r.body);
    expect(json).not.toContain('@ejemplo.invalid');
    for (const run of [FUNC, JEFE, GDP]) expect(json).not.toContain(run);
    expect(r.body.stats).toMatchObject({ people: 9, inactive: 1, inactiveWithTeam: 0 });
    expect(r.body.stats.withoutManager).toBe(2); // Administración y «Sin Jefatura» (el Director Ejecutivo no cuenta)
  });
  it('la ficha muestra la cadena de aprobación, el equipo y deja constancia de la consulta', async () => {
    const r = await http().get(`/api/v1/personas/organigrama/people/${ID[FUNC]}`).set(as(GDP));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ name: 'Funcionaria Equipo', run: FUNC, active: true, unit: { name: 'Subdirección de Prueba' }, manager: { name: 'Jefe Unidad' }, responsible: { name: 'Subdirectora Area' } });
    expect(r.body.route.map((x: { label: string }) => x.label)).toEqual(['Jefatura directa', 'Responsable del centro de responsabilidad', 'Gestión de Personas']);
    expect(r.body.notes).toEqual(expect.arrayContaining([expect.stringMatching(/correo institucional/)]));
    const boss = await http().get(`/api/v1/personas/organigrama/people/${ID[JEFE]}`).set(as(GDP));
    expect(boss.body.reports.map((x: { name: string }) => x.name)).toEqual(['Exfuncionario Inactivo', 'Funcionaria Equipo']);
    expect(boss.body.reports.find((x: { name: string; active: boolean }) => x.name === 'Exfuncionario Inactivo').active).toBe(false);
    expect(await prisma.auditEvent.count({ where: { action: 'org.person.view' } })).toBe(2);
  });
  it('señala los problemas de datos: sin jefatura, jefatura inactiva y equipo a cargo de una persona inactiva', async () => {
    const none = await http().get(`/api/v1/personas/organigrama/people/${ID[SINJEFE]}`).set(as(GDP));
    expect(none.body.notes.join(' ')).toMatch(/No tiene jefatura registrada/);
    expect(none.body.manager).toBeNull();
    // la jefatura directa pasa a inactiva: las solicitudes suben a la siguiente persona activa
    await prisma.user.update({ where: { id: ID[JEFE] }, data: { active: false } });
    const f = await http().get(`/api/v1/personas/organigrama/people/${ID[FUNC]}`).set(as(GDP));
    expect(f.body.notes.join(' ')).toMatch(/jefatura directa registrada \(Jefe Unidad\) está inactiva: sus solicitudes suben a Subdirectora Area/);
    expect(f.body.manager.name).toBe('Subdirectora Area');
    const j = await http().get(`/api/v1/personas/organigrama/people/${ID[JEFE]}`).set(as(GDP));
    expect(j.body.notes.join(' ')).toMatch(/inactiva y todavía tiene 1 persona/);
    expect((await http().get('/api/v1/personas/organigrama').set(as(GDP))).body.stats.inactiveWithTeam).toBe(1);
  });
  it('una persona que no existe responde 404', async () => {
    expect((await http().get('/api/v1/personas/organigrama/people/00000000-0000-4000-8000-000000000000').set(as(GDP))).status).toBe(404);
    expect((await http().get('/api/v1/personas/organigrama/people/no-es-un-id').set(as(GDP))).status).toBe(400);
  });
});
