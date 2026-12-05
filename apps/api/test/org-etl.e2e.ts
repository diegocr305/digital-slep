import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { R, run, sampleFuncionarios, sampleRutas } from '../src/org/etl/organigrama-etl.fixtures';

const ADMIN = run(60000090);
const GDP = run(60000091);
const OTRO = run(60000092);
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const etl = (who: string, dryRun: boolean, funcionarios = sampleFuncionarios(), rutas: string | undefined = sampleRutas()) => {
  let r = http().post(`/api/v1/admin/org-etl?dryRun=${dryRun}`).set(as(who)).attach('funcionarios', Buffer.from(funcionarios, 'utf8'), 'f.csv');
  if (rutas) r = r.attach('rutas', Buffer.from(rutas, 'utf8'), 'r.csv');
  return r;
};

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
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","SignatureSigner","SignatureRequest","Document","DeadlineAlert","Deadline","CaseTask","TechnicalInspection","MovementItem","Movement","AssetAssignment","Asset","Case","TeamMember","Team","UserRole","OrgMembership","OrgUnit","LeaveRequest","LeaveBalance","Holiday","User" CASCADE');
  const a = await prisma.user.create({ data: { run: ADMIN, fullName: 'Admin Plataforma' } });
  await prisma.userRole.create({ data: { userId: a.id, role: 'ADMIN_PLATAFORMA' } });
  const g = await prisma.user.create({ data: { run: GDP, fullName: 'Gestora Personas' } });
  await prisma.userRole.create({ data: { userId: g.id, role: 'GESTION_PERSONAS' } });
  await prisma.user.create({ data: { run: OTRO, fullName: 'Persona Sin Rol' } });
});

describe('ETL del organigrama', () => {
  it('solo administración y Gestión de Personas pueden cargar', async () => {
    expect((await etl(OTRO, true)).status).toBe(403);
    expect((await etl(GDP, true)).status).toBe(200);
    expect((await http().post('/api/v1/admin/org-etl').set(as(ADMIN))).status).toBe(400); // sin archivo
  });

  it('la vista previa informa qué haría y no escribe nada', async () => {
    const r = await etl(GDP, true);
    expect(r.body).toMatchObject({ dryRun: true, applied: false, summary: { people: 8, crear: 8, actualizar: 0, errors: 0 } });
    expect(r.body.rows).toHaveLength(8);
    expect(JSON.stringify(r.body)).not.toContain(R.DIR); // RUN enmascarados
    expect(await prisma.user.count()).toBe(3);
    expect(await prisma.orgUnit.count()).toBe(0);
  });

  it('aplica: crea personas, unidades, jefaturas, responsables y roles', async () => {
    const r = await etl(GDP, false);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ applied: true, summary: { crear: 8 } });

    const funcionaria = await prisma.user.findUniqueOrThrow({ where: { run: R.FUNC }, include: { manager: true, roles: true, memberships: { include: { orgUnit: true } } } });
    expect(funcionaria).toMatchObject({ fullName: 'Fabiola Funcionaria', source: 'gdp', extraPositions: ['ENCARGADA DE PRESUPUESTO'], active: true });
    expect(funcionaria.manager?.run).toBe(R.JEFE);
    expect(funcionaria.memberships[0].orgUnit).toMatchObject({ code: 'subdireccion_administracion_finanzas', name: 'Subdirección de Administración y Finanzas' });
    expect((await prisma.user.findUniqueOrThrow({ where: { run: R.JEFE } })).escalafon).toBe('PROFESIONALES');
    expect((await prisma.user.findUniqueOrThrow({ where: { run: R.BAJA } })).active).toBe(false);
    expect((await prisma.user.findUniqueOrThrow({ where: { run: R.GAB }, include: { manager: true } })).manager?.run).toBe(R.DIR);
    const roles = async (r: string) => (await prisma.userRole.findMany({ where: { user: { run: r } } })).map((x) => x.role).sort();
    expect(await roles(R.DIR)).toEqual(['DIRECTOR_EJECUTIVO', 'FUNCIONARIO', 'JEFATURA']);
    expect(await roles(R.SUBA)).toEqual(['FUNCIONARIO', 'JEFATURA', 'SUBDIRECTOR']);
    const unit = await prisma.orgUnit.findUniqueOrThrow({ where: { code: 'subdireccion_infraestructura_mantenimiento' }, include: { responsible: true, parent: true } });
    expect(unit).toMatchObject({ name: 'Infraestructura y Mantenimiento', kind: 'AREA' });
    expect(unit.responsible?.run).toBe(R.INFRA);
    expect(unit.parent?.code).toBe('direccion');
    expect(await prisma.auditEvent.count({ where: { action: 'org.etl.apply' } })).toBe(1);
  });

  it('es idempotente: una segunda carga no cambia nada', async () => {
    await etl(GDP, false);
    const again = await etl(GDP, true);
    expect(again.body.summary).toMatchObject({ crear: 0, actualizar: 0, sin_cambios: 8 });
    expect(await prisma.orgUnit.count()).toBe(10 - 7); // 3 unidades
    expect(await prisma.user.count()).toBe(11);
  });

  it('no quita roles ni desactiva administradores; actualiza usuarios existentes sin duplicarlos', async () => {
    // Un usuario de la plataforma que también está en el archivo, con un rol propio (TI) y como inactivo en el archivo.
    const u = await prisma.user.create({ data: { run: R.BAJA, fullName: 'Nombre Antiguo', email: 'baja@ejemplo.invalid' } });
    await prisma.userRole.create({ data: { userId: u.id, role: 'ADMIN_TI' } });
    // El administrador figura inactivo en el archivo: no se desactiva.
    const csv = sampleFuncionarios() + `\n${ADMIN},A,B,C,"Admin Plataforma",admin@slepvalparaiso.cl,ADMIN,[],direccion,${R.DIR},false,PROFESIONALES,CONTRATA,8,2099-12-31,,1,2`;
    const prev = await etl(GDP, true, csv);
    expect(prev.body.findings.map((f: { code: string }) => f.code)).toContain('ADMIN_NO_DESACTIVADO');
    const r = await etl(ADMIN, false, csv);
    expect(r.body.summary).toMatchObject({ crear: 7, actualizar: 0, desactivar: 1, omitido: 1 });
    expect(await prisma.user.count({ where: { run: R.BAJA } })).toBe(1);
    const baja = await prisma.user.findUniqueOrThrow({ where: { run: R.BAJA }, include: { roles: true } });
    expect(baja).toMatchObject({ fullName: 'Beatriz Baja', active: false });
    expect(baja.roles.map((x) => x.role)).toEqual(expect.arrayContaining(['ADMIN_TI', 'FUNCIONARIO']));
    expect((await prisma.user.findUniqueOrThrow({ where: { run: ADMIN } })).active).toBe(true);
  });

  it('con errores no aplica nada (todo o nada) y los explica', async () => {
    const bad = sampleFuncionarios() + `\n11111111-2,X,Y,Z,"RUN Malo",x@slepvalparaiso.cl,X,[],direccion,,true,,,,,,,`;
    const r = await etl(GDP, false, bad);
    expect(r.status).toBe(422);
    expect(r.body.findings.some((f: { code: string }) => f.code === 'RUN_INVALIDO')).toBe(true);
    expect(await prisma.user.count()).toBe(3);
  });

  it('una jefatura fuera del archivo debe existir ya en la plataforma', async () => {
    const csv = sampleFuncionarios().replace(new RegExp(`(${R.FUNC}[^\\n]*?),${R.JEFE},`), `$1,${run(60000098)},`);
    const r = await etl(GDP, true, csv);
    expect(r.body.findings.map((f: { code: string }) => f.code)).toContain('JEFATURA_INEXISTENTE');
    expect(r.body.summary.errors).toBeGreaterThan(0);
  });

  it('el responsable de la unidad manda en la cadena de aprobación (área aislada de Infraestructura)', async () => {
    await etl(GDP, false);
    // Quien depende de la subdirección: jefatura -> responsable de su subdirección.
    const f = await http().get('/api/v1/me/approval-chain').set(as(R.FUNC));
    expect(f.body).toMatchObject({ manager: { run: R.JEFE }, responsible: { run: R.SUBA } });
    // Infraestructura depende de Dirección, pero su responsable es la aprobadora de la ruta, no el Director.
    const i = await http().get('/api/v1/me/approval-chain').set(as(R.INFRA2));
    expect(i.body).toMatchObject({ manager: { run: R.DIR }, responsible: { run: R.INFRA } });
    // La propia responsable responde ante el Director Ejecutivo.
    const p = await http().get('/api/v1/me/approval-chain').set(as(R.INFRA));
    expect(p.body.responsible.run).toBe(R.DIR);
  });
});
