import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { parseCsv } from '../src/users/csv';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const ADMIN = run(10000001);
const TI = run(10000002);
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
let adminId: string;

const importCsv = (csv: string | Buffer, dryRun: boolean, who = ADMIN) =>
  http().post(`/api/v1/admin/users/import?dryRun=${dryRun}`).set(as(who)).attach('file', Buffer.isBuffer(csv) ? csv : Buffer.from(csv, 'utf8'), 'usuarios.csv');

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
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","SignatureSigner","SignatureRequest","Document","DeadlineAlert","Deadline","CaseTask","TechnicalInspection","MovementItem","Movement","AssetAssignment","Asset","Case","TeamMember","Team","UserRole","OrgMembership","OrgUnit","User" CASCADE');
  const a = await prisma.user.create({ data: { run: ADMIN, fullName: 'Admin Plataforma' } });
  adminId = a.id;
  await prisma.userRole.create({ data: { userId: a.id, role: 'ADMIN_PLATAFORMA' } });
  const t = await prisma.user.create({ data: { run: TI, fullName: 'Admin TI' } });
  await prisma.userRole.create({ data: { userId: t.id, role: 'ADMIN_TI' } });
});

describe('lector CSV', () => {
  it('soporta ";" , comillas, comillas escapadas, BOM y saltos de línea', () => {
    const r = parseCsv('\uFEFFRUN;Nombre;Cargo\r\n1-9;"Pérez; Juan";"Jefe ""A""\nTI"\r\n\r\n');
    expect(r.header).toEqual(['run', 'nombre', 'cargo']);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].cells).toEqual(['1-9', 'Pérez; Juan', 'Jefe "A"\nTI']);
  });
});

describe('administración de usuarios', () => {
  it('solo la administración de la plataforma y TI acceden', async () => {
    expect((await http().get('/api/v1/admin/users').set(as(TI))).status).toBe(200); // ADMIN_TI administra personas con límites (ver modules.e2e)
    expect((await http().get('/api/v1/admin/users').set(as(ADMIN))).status).toBe(200);
  });

  it('crea, valida RUN y evita duplicados', async () => {
    const body = { run: '12.345.678-5', fullName: 'Funcionaria Nueva', email: 'f@ejemplo.invalid', unitName: 'Área de Tecnología e Informática', roles: ['FUNCIONARIO'] };
    const c = await http().post('/api/v1/admin/users').set(as(ADMIN)).send(body);
    expect(c.status).toBe(201);
    expect(c.body).toMatchObject({ run: '12345678-5', unitName: 'Área de Tecnología e Informática', roles: ['FUNCIONARIO'], active: true });
    expect((await http().post('/api/v1/admin/users').set(as(ADMIN)).send(body)).status).toBe(409);
    expect((await http().post('/api/v1/admin/users').set(as(ADMIN)).send({ ...body, run: '12345678-4' })).status).toBe(400);
  });

  it('edita roles y estado, y un usuario desactivado deja de entrar', async () => {
    const c = await http().post('/api/v1/admin/users').set(as(ADMIN)).send({ run: run(20000001), fullName: 'Persona Uno', roles: ['FUNCIONARIO'] });
    expect((await http().get('/api/v1/me').set(as(run(20000001)))).status).toBe(200);
    const p = await http().patch(`/api/v1/admin/users/${c.body.id}`).set(as(ADMIN)).send({ roles: ['JEFATURA', 'FUNCIONARIO'], active: false });
    expect(p.body.roles).toEqual(['FUNCIONARIO', 'JEFATURA']);
    expect((await http().get('/api/v1/me').set(as(run(20000001)))).status).toBe(401);
  });

  it('impide que el administrador se bloquee a sí mismo', async () => {
    expect((await http().patch(`/api/v1/admin/users/${adminId}`).set(as(ADMIN)).send({ active: false })).status).toBe(409);
    expect((await http().patch(`/api/v1/admin/users/${adminId}`).set(as(ADMIN)).send({ roles: ['FUNCIONARIO'] })).status).toBe(409);
  });
});

describe('carga CSV', () => {
  const csv = [
    'run;nombre;correo;cargo;unidad;roles;activo',
    `${run(30000001)};María Pérez;maria@ejemplo.invalid;Analista;Subdirección de Planificación y Control de Gestión;FUNCIONARIO;si`,
    `${run(30000002)};José Núñez;;Jefe;Área Jurídica;JEFATURA|FUNCIONARIO;si`,
    `${TI};Admin TI;;;;ADMIN_TI;si`,
  ].join('\r\n');

  it('vista previa: muestra acciones sin escribir nada', async () => {
    const r = await importCsv(csv, true);
    expect(r.status).toBe(200);
    expect(r.body.summary).toEqual({ total: 3, crear: 2, actualizar: 0, sin_cambios: 1, errores: 0 });
    expect(await prisma.user.count()).toBe(2);
  });

  it('importa, crea unidades y es idempotente', async () => {
    const r = await importCsv(csv, false);
    expect(r.body.applied).toBe(true);
    const u = await http().get('/api/v1/admin/users?query=Núñez').set(as(ADMIN));
    expect(u.body.data[0]).toMatchObject({ fullName: 'José Núñez', unitName: 'Área Jurídica', roles: ['FUNCIONARIO', 'JEFATURA'] });
    const again = await importCsv(csv, true);
    expect(again.body.summary.sin_cambios).toBe(3);
    expect(await prisma.auditEvent.count({ where: { action: 'user.import' } })).toBe(1);
  });

  it('con errores no importa nada (todo o nada) e informa la línea', async () => {
    const bad = [
      'run,nombre,roles',
      `${run(30000003)},Válida Uno,FUNCIONARIO`,
      '11111111-2,RUN Malo,FUNCIONARIO',
      `${run(30000004)},Rol Malo,SUPERUSUARIO`,
      `${run(30000003)},Repetida,FUNCIONARIO`,
    ].join('\n');
    const prev = await importCsv(bad, true);
    expect(prev.body.summary.errores).toBe(3);
    expect(prev.body.rows.find((r: { line: number }) => r.line === 3).errors).toContain('RUN inválido');
    const r = await importCsv(bad, false);
    expect(r.status).toBe(422);
    expect(await prisma.user.count()).toBe(2);
  });

  it('acepta CSV de Excel en Windows-1252 sin dañar tildes', async () => {
    const latin1 = Buffer.from(`run;nombre;roles\r\n${run(30000005)};Ñandú Ibáñez;FUNCIONARIO\r\n`, 'latin1');
    await importCsv(latin1, false);
    const u = await prisma.user.findUniqueOrThrow({ where: { run: run(30000005) } });
    expect(u.fullName).toBe('Ñandú Ibáñez');
  });

  it('carga jefaturas aunque la jefatura aparezca después en el archivo, y deriva a la subdirección', async () => {
    const [FUNC, JEFE, SUB] = [run(40000001), run(40000002), run(40000003)];
    const withManagers = [
      'run;nombre;correo;roles;jefatura_run',
      `${FUNC};Funcionaria Uno;f1@ejemplo.invalid;FUNCIONARIO;${JEFE}`,
      `${JEFE};Jefe Área;;JEFATURA|FUNCIONARIO;${SUB}`,
      `${SUB};Subdirectora;;SUBDIRECTOR|FUNCIONARIO;`,
    ].join('\n');
    const prev = await importCsv(withManagers, true);
    expect(prev.body.summary).toMatchObject({ crear: 3, errores: 0 });
    expect((await importCsv(withManagers, false)).body.applied).toBe(true);

    const u = await http().get('/api/v1/admin/users?query=Funcionaria').set(as(ADMIN));
    expect(u.body.data[0]).toMatchObject({ managerRun: JEFE, managerName: 'Jefe Área' });
    const chain = await http().get('/api/v1/me/approval-chain').set(as(FUNC));
    expect(chain.status).toBe(200);
    expect(chain.body).toMatchObject({ manager: { run: JEFE, fullName: 'Jefe Área' }, subdirector: { run: SUB } });
    expect((await importCsv(withManagers, true)).body.summary.sin_cambios).toBe(3);

    // Sin la columna jefatura_run no se borran las jefaturas existentes.
    await importCsv(`run;nombre;correo;roles\n${FUNC};Funcionaria Uno Editada;f1@ejemplo.invalid;FUNCIONARIO`, false);
    expect((await prisma.user.findUniqueOrThrow({ where: { run: FUNC }, include: { manager: true } })).manager?.run).toBe(JEFE);
  });

  it('rechaza jefaturas inexistentes, propias o en ciclo', async () => {
    const [A, B] = [run(40000011), run(40000012)];
    const bad = [
      'run;nombre;roles;jefatura_run',
      `${A};Persona A;FUNCIONARIO;${B}`,
      `${B};Persona B;FUNCIONARIO;${A}`,
      `${run(40000013)};Persona C;FUNCIONARIO;${run(40000099)}`,
      `${run(40000014)};Persona D;FUNCIONARIO;${run(40000014)}`,
    ].join('\n');
    const r = await importCsv(bad, true);
    expect(r.body.summary.errores).toBe(3);
    const errs = r.body.rows.flatMap((x: { errors: string[] }) => x.errors).join(' | ');
    expect(errs).toContain('ciclo');
    expect(errs).toContain('no existe');
    expect(errs).toContain('propia jefatura');
  });

  it('formulario: asigna, valida ciclo y quita la jefatura', async () => {
    const jefe = await http().post('/api/v1/admin/users').set(as(ADMIN)).send({ run: run(40000021), fullName: 'Jefa Formulario', roles: ['JEFATURA'] });
    const f = await http().post('/api/v1/admin/users').set(as(ADMIN)).send({ run: run(40000022), fullName: 'Func Formulario', roles: ['FUNCIONARIO'], managerRun: run(40000021) });
    expect(f.status).toBe(201);
    expect(f.body.managerRun).toBe(run(40000021));
    const cycle = await http().patch(`/api/v1/admin/users/${jefe.body.id}`).set(as(ADMIN)).send({ managerRun: run(40000022) });
    expect(cycle.status).toBe(400);
    expect((await http().patch(`/api/v1/admin/users/${f.body.id}`).set(as(ADMIN)).send({ managerRun: '' })).body.managerRun).toBeNull();
  });

  it('exige columnas obligatorias y no permite auto-bloqueo por CSV', async () => {
    expect((await importCsv('run;correo\n1-9;x@y.cl', true)).status).toBe(400);
    const self = await importCsv(`run;nombre;roles;activo\n${ADMIN};Admin Plataforma;ADMIN_PLATAFORMA;no`, true);
    expect(self.body.summary.errores).toBe(1);
  });
});
