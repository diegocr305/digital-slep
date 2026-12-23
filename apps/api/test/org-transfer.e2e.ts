import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
const run = (n: number) => `${n}-${computeRunDv(n)}`;
const ADMIN = run(10000001), TI = run(10000002), DIR = run(10000003), JEFA = run(10000004), ANA = run(10000005), PRUEBA = run(44444444);
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const bin = (res: request.Response, cb: (e: Error | null, b: Buffer) => void) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); };
const exportBook = async (who = ADMIN) => http().get('/api/v1/admin/org-transfer/export').set(as(who)).buffer(true).parse(bin);
const importBook = (book: Buffer, dryRun: boolean, who = ADMIN) => http().post(`/api/v1/admin/org-transfer/import?dryRun=${dryRun}`).set(as(who)).attach('file', book, 'organigrama.xlsx');
const importUsers = (csv: string, dryRun: boolean) => http().post(`/api/v1/admin/users/import?dryRun=${dryRun}`).set(as(ADMIN)).attach('file', Buffer.from(csv, 'utf8'), 'usuarios.csv');
async function book(edit?: (wb: ExcelJS.Workbook) => void) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await exportBook()).body as Buffer);
  edit?.(wb);
  return Buffer.from(await wb.xlsx.writeBuffer());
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
let unitIds: Record<string, string> = {};
beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","UserRole","OrgMembership","OrgUnit","User" CASCADE');
  const mk = async (r: string, name: string, roles: string[], extra: object = {}) => {
    const u = await prisma.user.create({ data: { run: r, fullName: name, email: `${name.split(' ')[0].toLowerCase()}@slepvalparaiso.cl`, position: 'Cargo', ...extra } });
    await prisma.userRole.createMany({ data: roles.map((role) => ({ userId: u.id, role })) });
    return u;
  };
  await mk(ADMIN, 'Admin Plataforma', ['ADMIN_PLATAFORMA']);
  await mk(TI, 'Admin TI', ['ADMIN_TI']);
  const dir = await mk(DIR, 'Director Servicio', ['JEFATURA', 'FUNCIONARIO']);
  const jefa = await mk(JEFA, 'Jefa Personas', ['JEFATURA', 'GESTION_PERSONAS'], { managerId: dir.id });
  const ana = await mk(ANA, 'Ana Analista', ['FUNCIONARIO'], { managerId: jefa.id });
  await mk(PRUEBA, 'Martín Gándara (prueba QA)', ['FUNCIONARIO']);
  const root = await prisma.orgUnit.create({ data: { name: 'Dirección Ejecutiva', kind: 'DIRECCION', code: 'direccion_ejecutiva', responsibleId: dir.id } });
  const gp = await prisma.orgUnit.create({ data: { name: 'Gestión de Personas', kind: 'AREA', parentId: root.id } }); // sin código: se genera al exportar
  const sub = await prisma.orgUnit.create({ data: { name: 'Remuneraciones', kind: 'UNIDAD', code: 'remuneraciones', parentId: gp.id, responsibleId: jefa.id } });
  unitIds = { root: root.id, gp: gp.id, sub: sub.id };
  await prisma.orgMembership.createMany({ data: [{ userId: dir.id, orgUnitId: root.id, isHead: true }, { userId: jefa.id, orgUnitId: gp.id, isHead: true }, { userId: ana.id, orgUnitId: sub.id }] });
  await prisma.userRole.create({ data: { userId: jefa.id, role: 'GESTION_PERSONAS', orgUnitId: gp.id } });
});
describe('exportar usuarios', () => {
  it('descarga un CSV con el formato de la carga masiva, sin cuentas de prueba, y solo para la administración', async () => {
    const r = await http().get('/api/v1/admin/users/export').set(as(ADMIN));
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toContain('usuarios-slep-digital.csv');
    const lines = r.text.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(lines[0]).toBe('run;nombre;correo;cargo;unidad;roles;activo;jefatura_run');
    expect(lines).toHaveLength(6); // encabezado + 5 usuarios (sin la cuenta de prueba)
    expect(lines.join('\n')).not.toContain('prueba QA');
    expect(lines.find((l) => l.startsWith(ANA))).toBe(`${ANA};Ana Analista;ana@slepvalparaiso.cl;Cargo;Remuneraciones;FUNCIONARIO;si;${JEFA}`);
    expect(lines.find((l) => l.startsWith(JEFA))).toContain('GESTION_PERSONAS|JEFATURA');
    expect((await http().get('/api/v1/admin/users/export?pruebas=true').set(as(ADMIN))).text).toContain('prueba QA');
    expect((await http().get('/api/v1/admin/users/export').set(as(TI))).status).toBe(403);
    expect(await prisma.auditEvent.count({ where: { action: 'user.export' } })).toBe(2);
  });
});
describe('pasar el organigrama a otro ambiente', () => {
  it('el libro trae unidades (con código generado), integrantes y roles por unidad, y solo lo exporta la administración', async () => {
    const res = await exportBook();
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as Buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Léeme', 'Unidades', 'Integrantes', 'Roles por unidad']);
    const units = wb.getWorksheet('Unidades')!;
    expect(units.getRow(1).values).toEqual([undefined, 'codigo', 'nombre', 'tipo', 'codigo_padre', 'responsable_run']);
    const rows = Array.from({ length: units.rowCount - 1 }, (_, i) => units.getRow(i + 2).values as unknown[]).map((v) => v.slice(1));
    expect(rows).toEqual([
      ['direccion_ejecutiva', 'Dirección Ejecutiva', 'DIRECCION', '', DIR],
      ['direccion_ejecutiva.gestion_de_personas', 'Gestión de Personas', 'AREA', 'direccion_ejecutiva', ''],
      ['remuneraciones', 'Remuneraciones', 'UNIDAD', 'direccion_ejecutiva.gestion_de_personas', JEFA],
    ].map((r) => r.map((c) => (c === '' ? undefined : c))).map((r) => r.map((c) => c ?? '')) as unknown[][]);
    expect(wb.getWorksheet('Integrantes')!.rowCount).toBe(4);
    expect(wb.getWorksheet('Roles por unidad')!.rowCount).toBe(2);
    expect((await exportBook(TI)).status).toBe(403);
  });
  it('ida y vuelta: se importa en un ambiente vacío (organigrama, usuarios y organigrama otra vez) y queda igual', async () => {
    const orgBook = await book();
    const csv = (await http().get('/api/v1/admin/users/export').set(as(ADMIN))).text;
    // «Producción»: solo existe el administrador.
    await prisma.$executeRawUnsafe('TRUNCATE "AuditEvent","UserRole","OrgMembership","OrgUnit","User" CASCADE');
    const admin = await prisma.user.create({ data: { run: ADMIN, fullName: 'Admin Plataforma' } });
    await prisma.userRole.create({ data: { userId: admin.id, role: 'ADMIN_PLATAFORMA' } });
    // 1. organigrama: vista previa sin guardar, luego aplicar
    const prev = await importBook(orgBook, true);
    expect(prev.status).toBe(200);
    expect(prev.body).toMatchObject({ dryRun: true, applied: false, summary: { unidades: { crear: 3 }, errores: 0 } });
    expect(await prisma.orgUnit.count()).toBe(0);
    expect(prev.body.findings.map((f: { code: string }) => f.code)).toContain('RESPONSABLE_SIN_USUARIO');
    const first = await importBook(orgBook, false);
    expect(first.body).toMatchObject({ applied: true, summary: { unidades: { crear: 3 }, integrantes: { omitidos: 3 } } });
    expect(await prisma.orgUnit.count()).toBe(3);
    // 2. usuarios: las unidades ya existen (también las que no son de primer nivel), no se duplican
    const users = await importUsers(csv, false);
    expect(users.status).toBe(200);
    expect(await prisma.orgUnit.count()).toBe(3);
    // 3. organigrama otra vez: ahora hay personas
    const again = await importBook(orgBook, false);
    expect(again.body.summary.integrantes.omitidos).toBe(0);
    const unit = (code: string) => prisma.orgUnit.findUniqueOrThrow({ where: { code }, include: { parent: true, responsible: true, memberships: { include: { user: true } }, userRoles: { include: { user: true } } } });
    const gp = await unit('direccion_ejecutiva.gestion_de_personas');
    expect(gp.parent?.code).toBe('direccion_ejecutiva');
    expect(gp.memberships.map((m) => [m.user.run, m.isHead])).toEqual([[JEFA, true]]);
    expect(gp.userRoles.map((r) => [r.user.run, r.role])).toEqual([[JEFA, 'GESTION_PERSONAS']]);
    const sub = await unit('remuneraciones');
    expect(sub.responsible?.run).toBe(JEFA);
    expect(sub.memberships.map((m) => m.user.run)).toEqual([ANA]);
    expect((await unit('direccion_ejecutiva')).responsible?.run).toBe(DIR);
    expect((await prisma.user.findUniqueOrThrow({ where: { run: ANA }, include: { manager: true } })).manager?.run).toBe(JEFA);
    expect(await prisma.user.count({ where: { run: PRUEBA } })).toBe(0);
    // repetir no cambia nada
    expect((await importBook(orgBook, false)).body.summary).toMatchObject({ unidades: { crear: 0, actualizar: 0, sin_cambios: 3 }, integrantes: { crear: 0, actualizar: 0 }, roles: { crear: 0 } });
    expect(await prisma.orgUnit.count()).toBe(3);
  });
  it('rechaza un libro con errores sin guardar nada y explica cada uno', async () => {
    const bad = await book((wb) => {
      const u = wb.getWorksheet('Unidades')!;
      u.getRow(3).getCell(4).value = 'no_existe'; // padre inexistente
      u.getRow(2).getCell(3).value = 'GALAXIA'; // tipo inválido
      wb.getWorksheet('Roles por unidad')!.getRow(2).getCell(2).value = 'SUPERHEROE';
    });
    const r = await importBook(bad, false);
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('ORG_IMPORT_HAS_ERRORS');
    expect(r.body.findings.map((f: { code: string }) => f.code).sort()).toEqual(['PADRE_INEXISTENTE', 'ROL_INVALIDO', 'TIPO_INVALIDO']);
    expect((await importBook(Buffer.from('no es un excel'), true)).status).toBe(400);
    expect((await importBook(await book(), true, TI)).status).toBe(403);
    // ciclo
    const loop = await book((wb) => { const u = wb.getWorksheet('Unidades')!; u.getRow(2).getCell(4).value = 'remuneraciones'; });
    expect((await importBook(loop, true)).body.findings.map((f: { code: string }) => f.code)).toContain('CICLO');
  });
  it('una unidad sin código en este ambiente se adopta por nombre y no se duplica', async () => {
    const orgBook = await book();
    const r = await importBook(orgBook, false);
    expect(r.body.summary.unidades).toMatchObject({ crear: 0 });
    expect(await prisma.orgUnit.count()).toBe(3);
    expect((await prisma.orgUnit.findUniqueOrThrow({ where: { id: unitIds.gp } })).code).toBe('direccion_ejecutiva.gestion_de_personas');
  });
});