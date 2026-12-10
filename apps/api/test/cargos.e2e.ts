import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { keepsVacantPost } from '../src/org/etl/org-etl.module';
import { ensureVacantPost } from '../src/org/posts';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const [ADMIN, GDP, SUBDIR, ROXANA, DANIELA, KARLA] = [70, 71, 72, 73, 74, 75].map((i) => run(53000000 + i));
const POST = 'Encargado/a de Calidad de Vida';
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const ID: Record<string, string> = {};
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
async function mk(r: string, name: string, roles: string[], position: string, managerRun?: string) {
  const u = await prisma.user.create({ data: { run: r, fullName: name, email: `${name.split(' ')[0].toLowerCase()}@ejemplo.invalid`, position } });
  await prisma.userRole.createMany({ data: roles.map((role) => ({ userId: u.id, role })) });
  if (managerRun) await prisma.user.update({ where: { id: u.id }, data: { manager: { connect: { run: managerRun } } } });
  ID[r] = u.id;
}
const chain = async (who: string) => (await http().get('/api/v1/me/approval-chain').set(as(who))).body;
const post = (acting: string | null, members = [DANIELA]) => ensureVacantPost(prisma, { name: POST, reportsToId: ID[SUBDIR], memberIds: members.map((m) => ID[m]), actingId: acting ? ID[acting] : null, createdById: ID[GDP] });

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
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","Subrogation","UserRole","OrgMembership","OrgUnit","User" CASCADE');
  await mk(ADMIN, 'Admin Plataforma', ['ADMIN_PLATAFORMA'], 'TI');
  await mk(GDP, 'Gestora Personas', ['GESTION_PERSONAS', 'FUNCIONARIO'], 'GDP');
  await mk(SUBDIR, 'Silvana Subdirectora', ['SUBDIRECTOR', 'FUNCIONARIO'], 'SUBDIRECTORA');
  await mk(ROXANA, 'Roxana Encargada Remuneraciones', ['FUNCIONARIO'], 'ENCARGADA DE REMUNERACIONES', SUBDIR);
  await mk(DANIELA, 'Daniela Analista Calidad', ['FUNCIONARIO'], 'ANALISTA DE CALIDAD DE VIDA', SUBDIR);
  await mk(KARLA, 'Karla Encargada Desarrollo', ['FUNCIONARIO'], 'ENCARGADA DE DESARROLLO ORGANIZACIONAL', SUBDIR);
});

describe('Cargos vacantes', () => {
  it('quien depende del cargo sube a quien lo ejerce, con (S), y la cadena sigue hasta la subdirección', async () => {
    const r = await post(ROXANA);
    expect(r).toMatchObject({ created: true, moved: 1, subrogation: 'creada' });
    const c = await chain(DANIELA);
    expect(c.manager).toMatchObject({ fullName: 'Roxana Encargada Remuneraciones', subrogating: { fullName: POST } });
    expect(c.subdirector.fullName).toBe('Silvana Subdirectora');
    expect(c.responsible.fullName).toBe('Silvana Subdirectora');
    // el cargo no es una persona con acceso
    const placeholder = await prisma.user.findUniqueOrThrow({ where: { id: r.postId } });
    expect(placeholder).toMatchObject({ source: 'cargo', active: false, email: null, managerId: ID[SUBDIR] });
    // quien lo ejerce resuelve lo que llega al cargo
    const me = (await http().get('/api/v1/me').set(as(ROXANA))).body;
    expect(me.acting.map((a: { fullName: string }) => a.fullName)).toContain(POST);
  });

  it('repetir el ajuste no cambia nada; cambiar quien lo ejerce reemplaza la subrogancia; sin subrogante suben a la jefatura', async () => {
    await post(ROXANA);
    expect(await post(ROXANA)).toMatchObject({ created: false, moved: 0, subrogation: 'igual' });
    expect(await prisma.subrogation.count({ where: { reason: 'VACANTE', revokedAt: null } })).toBe(1);
    expect(await post(KARLA)).toMatchObject({ subrogation: 'reemplazada' });
    expect((await chain(DANIELA)).manager.fullName).toBe('Karla Encargada Desarrollo');
    expect(await post(null)).toMatchObject({ subrogation: 'reemplazada' });
    expect((await chain(DANIELA)).manager).toMatchObject({ fullName: 'Silvana Subdirectora' });
    expect(await prisma.subrogation.count({ where: { reason: 'VACANTE', revokedAt: null } })).toBe(1);
  });

  it('el organigrama muestra el cargo como vacante, dice quién lo ejerce y suma los cargos locales', async () => {
    await post(ROXANA);
    await prisma.user.update({ where: { id: ID[SUBDIR] }, data: { localPositions: ['Encargada de Presupuesto (titular)'] } });
    const chart = (await http().get('/api/v1/personas/organigrama').set(as(GDP))).body;
    const node = chart.people.find((p: { vacant: boolean }) => p.vacant);
    expect(node).toMatchObject({ name: POST, active: true, position: 'Cargo vacante. Lo ejerce Roxana Encargada Remuneraciones (S)' });
    expect(chart.people.find((p: { name: string }) => p.name === 'Silvana Subdirectora').position).toBe('SUBDIRECTORA · Encargada de Presupuesto (titular)');
    expect(chart.stats.inactiveWithTeam).toBe(0);
    const daniela = chart.people.find((p: { name: string }) => p.name.startsWith('Daniela'));
    expect(daniela.managerId).toBe(node.id);
  });

  it('la carga de Gestión de Personas respeta el cargo mientras el archivo apunte a la jefatura del cargo', async () => {
    const r = await post(ROXANA);
    const u = await prisma.user.findUniqueOrThrow({ where: { run: DANIELA }, include: { manager: { select: { run: true, source: true, manager: { select: { run: true } } } } } });
    expect(u.manager!.source).toBe('cargo');
    expect(keepsVacantPost(u as never, SUBDIR)).toBe(true); // el archivo dice: su jefatura es Silvana
    expect(keepsVacantPost(u as never, KARLA)).toBe(false); // el archivo nombra a otra jefatura: manda el archivo
    expect(keepsVacantPost(undefined, SUBDIR)).toBe(false);
    expect(r.postId).toBeTruthy();
  });

  it('valida: la jefatura del cargo no lo ejerce ni depende de él', async () => {
    await expect(post(SUBDIR)).rejects.toThrow(/jefatura del cargo/);
    await expect(post(ROXANA, [SUBDIR])).rejects.toThrow(/no puede depender/);
  });
});
