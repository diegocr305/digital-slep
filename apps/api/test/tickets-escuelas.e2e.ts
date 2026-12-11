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
const [ADMIN, AGENTE, FUNC, DIR, DOC, SIN_VINCULO, DIRECTORIO] = [1, 2, 3, 4, 5, 6, 7].map((i) => run(66000000 + i));
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const post = (who: string, path: string, body: object = {}) => http().post(`/api/v1${path}`).set(as(who)).send(body);
const get = (who: string, path: string) => http().get(`/api/v1${path}`).set(as(who));
let queueId: string;
const catByName = async (name: string) => (await prisma.ticketCategory.findFirstOrThrow({ where: { queueId, name } })).id;
const create = async (who: string, name: string, data: object) => http().post('/api/v1/tickets').set(as(who)).field('categoryId', await catByName(name)).field('data', JSON.stringify(data));
const CSV = (rows: string[]) => ['run;nombre;correo;rbd;cargo;telefono', ...rows].join('\n');
const FALLA = { equipo: 'Notebook', ubicacion: 'Sala 4', detalle: 'No enciende desde el lunes' };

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
  await prisma.$executeRawUnsafe('TRUNCATE "Holiday","user_sessions","AuditEvent","TicketEntry","Ticket","TicketAgent","TicketCategory","TicketQueue","TicketCounter","EvidenceFile","Asset","School","ModuleGrant","ModuleSetting","UserRole","OrgMembership","OrgUnit","User" CASCADE');
  const mk = (r: string, fullName: string, role: string, email?: string) => prisma.user.create({ data: { run: r, fullName, email, roles: { create: { role } } } });
  await mk(ADMIN, 'Admin Plataforma', 'ADMIN_PLATAFORMA', 'admin@slepvalparaiso.cl');
  const ag = await mk(AGENTE, 'Agente TI', 'OPERADOR_TI', 'agente@slepvalparaiso.cl');
  await mk(FUNC, 'Funcionaria Interna', 'FUNCIONARIO', 'func@slepvalparaiso.cl');
  await prisma.school.create({ data: { rbd: '1511', name: 'Escuela Reino de Suecia' } });
  await prisma.school.create({ data: { rbd: '1512', name: 'Escuela Otra' } });
  expect((await post(ADMIN, '/ticket-admin/defaults')).status).toBe(200);
  queueId = (await prisma.ticketQueue.findFirstOrThrow({ where: { code: 'TI' } })).id;
  await prisma.ticketAgent.create({ data: { queueId, userId: ag.id, role: 'AGENTE', scope: 'TODOS' } });
});
const enroll = async () => {
  const r = await post(ADMIN, '/ticket-admin/school-staff/import', { csv: CSV([`${DIR};Daniela Directora;daniela@colegio.cl;1511;Director/a;+56 9 1111 2222`, `${DOC};Diego Docente;;1511;Docente;`]), apply: true });
  expect(r.status).toBe(200);
  return r;
};

describe('alta del personal de establecimientos', () => {
  it('revisa sin aplicar, luego crea las cuentas con el perfil ESTABLECIMIENTO y no repite', async () => {
    const csv = CSV([`${DIR};Daniela Directora;daniela@colegio.cl;1511;Director/a;+56 9 1111 2222`, `${DOC};Diego Docente;;1511;Docente;`]);
    const prev = await post(ADMIN, '/ticket-admin/school-staff/import', { csv, apply: false });
    expect(prev.body).toMatchObject({ applied: false, counts: { creada: 2, error: 0 } });
    expect(await prisma.user.count({ where: { run: { in: [DIR, DOC] } } })).toBe(0); // la revisión no guarda nada
    const ok = await post(ADMIN, '/ticket-admin/school-staff/import', { csv, apply: true });
    expect(ok.body.counts).toMatchObject({ creada: 2, error: 0 });
    const u = await prisma.user.findUniqueOrThrow({ where: { run: DIR }, include: { roles: true, schoolStaff: { include: { school: true } } } });
    expect(u.roles.map((r) => r.role)).toEqual(['ESTABLECIMIENTO']);
    expect(u.active).toBe(true);
    expect(u.schoolStaff?.school.rbd).toBe('1511');
    expect(u.schoolStaff?.confirmedAt).toBeNull();
    const again = await post(ADMIN, '/ticket-admin/school-staff/import', { csv, apply: true });
    expect(again.body.counts).toMatchObject({ creada: 0, sin_cambios: 2 });
    const list = (await get(ADMIN, '/ticket-admin/school-staff')).body;
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ school: 'Escuela Reino de Suecia', rbd: '1511' });
  });
  it('acepta la planilla del directorio de establecimientos, con el subrogante y celulares con formatos distintos', async () => {
    const dirRun = (n: number) => `${n}-${computeRunDv(n)}`;
    const [D1, D2, D3, D4] = [dirRun(66100001), dirRun(66100002), dirRun(66100003), dirRun(66100004)];
    const csv = [
      'N°,RBD,Establecimiento,Director,RUT,Email Institucional,Celular,Dirección',
      `1,1511,Escuela Reino de Suecia ,   Daniela  Directora ,${D1},daniela@slepvalparaiso.cl, 988284377,"AVDA. LIBERTAD S/N, PLAYA ANCHA"`,
      `1,1511,Escuela Reino de Suecia,Sergio Subrogante,${D2},sergio@slepvalparaiso.cl,,SUBROGANTE`,
      `2,1512,Escuela Otra,Dora Directora,${D3},dora@slepvalparaiso.cl,958694954                        989960808,CALLE 1`,
      `3,1512,Escuela Otra,Dora Directora,${D3},dora@slepvalparaiso.cl,95016005,CALLE 1`,
      `4,9999,Escuela Que No Existe,Diego Directivo,${D4},diego@slepvalparaiso.cl,569 51968275,CALLE 2`,
    ].join('\n');
    const prev = await post(ADMIN, '/ticket-admin/school-staff/import', { csv, apply: false });
    expect(prev.status).toBe(200);
    expect(prev.body.counts).toMatchObject({ creada: 3, error: 2 });
    const msgs = prev.body.rows.map((r: { message?: string }) => r.message ?? '').join(' | ');
    expect(msgs).toMatch(/El RUN ya está en la línea/);
    expect(msgs).toMatch(/No existe el establecimiento con RBD 9999/);
    expect(msgs).toMatch(/trae dos celulares/);
    const ok = await post(ADMIN, '/ticket-admin/school-staff/import', { csv, apply: true });
    expect(ok.body.counts).toMatchObject({ creada: 3, error: 2 });
    const staff = await prisma.schoolStaff.findMany({ include: { user: true, school: true }, orderBy: { user: { run: 'asc' } } });
    expect(staff.map((s) => [s.user.fullName, s.school.rbd, s.roleLabel, s.phone])).toEqual([
      ['Daniela Directora', '1511', 'Director/a', '988284377'],
      ['Sergio Subrogante', '1511', 'Director/a subrogante', null],
      ['Dora Directora', '1512', 'Director/a', '958694954'],
    ]);
    expect(staff.every((s) => s.user.active)).toBe(true);
  });  it('rechaza RUN inválido, RBD inexistente y a quien ya es funcionario/a', async () => {
    const r = await post(ADMIN, '/ticket-admin/school-staff/import', {
      csv: CSV([`12345678-0;Mala Persona;;1511;Otro;`, `${DIR};Daniela Directora;;9999;Director/a;`, `${FUNC};Funcionaria Interna;;1511;Otro;`, `${DOC};Diego Docente;correo-malo;1511;Docente;`]), apply: true,
    });
    expect(r.body.counts.error).toBe(4);
    const msgs = r.body.rows.map((x: { message: string }) => x.message).join(' | ');
    expect(msgs).toMatch(/RUN inválido/);
    expect(msgs).toMatch(/No existe el establecimiento/);
    expect(msgs).toMatch(/Ya es funcionario/);
    expect(msgs).toMatch(/Correo inválido/);
    expect((await prisma.userRole.findMany({ where: { user: { run: FUNC } } })).map((x) => x.role)).toEqual(['FUNCIONARIO']);
    expect(await prisma.schoolStaff.count()).toBe(0);
  });
  it('pide las columnas mínimas', async () => {
    expect((await post(ADMIN, '/ticket-admin/school-staff/import', { csv: 'nombre;correo\nAna;a@b.cl', apply: true })).status).toBe(400);
  });
  it('habilita a los directores vigentes del directorio, con vista previa', async () => {
    const school = await prisma.school.findFirstOrThrow({ where: { rbd: '1512' } });
    const d = await prisma.user.create({ data: { run: DIRECTORIO, fullName: 'Dora Directora', email: 'dora@colegio.cl', source: 'directorio', active: false } });
    await prisma.schoolDirector.create({ data: { schoolId: school.id, userId: d.id, phone: '221234567' } });
    const prev = await post(ADMIN, '/ticket-admin/school-staff/directors', { apply: false });
    expect(prev.body).toMatchObject({ applied: false, total: 1, counts: { actualizada: 0, creada: 1 } });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: d.id } })).active).toBe(false);
    const ok = await post(ADMIN, '/ticket-admin/school-staff/directors', { apply: true });
    expect(ok.body.counts.creada).toBe(1);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: d.id }, include: { roles: true, schoolStaff: true } });
    expect(after.active).toBe(true);
    expect(after.roles.map((r) => r.role)).toEqual(['ESTABLECIMIENTO']);
    expect(after.schoolStaff).toMatchObject({ roleLabel: 'Director/a', phone: '221234567' });
  });
  it('solo la administración de la mesa gestiona al personal', async () => {
    await enroll();
    expect((await get(DIR, '/ticket-admin/school-staff')).status).toBe(403);
    expect((await get(FUNC, '/ticket-admin/school-staff')).status).toBe(403);
    expect((await post(DIR, '/ticket-admin/school-staff/import', { csv: CSV([`${DOC};X Y Z;;1511;Otro;`]), apply: true })).status).toBe(403);
  });
  it('dar de baja a una persona le cierra el acceso', async () => {
    await enroll();
    const staff = (await get(ADMIN, '/ticket-admin/school-staff')).body.find((s: { run: string }) => s.run === DOC);
    expect((await get(DOC, '/school-portal')).status).toBe(200);
    expect((await post(ADMIN, `/ticket-admin/school-staff/${staff.id}/active`, { active: false })).status).toBe(200);
    expect((await get(DOC, '/school-portal')).status).toBe(401);
  });
});

describe('acceso acotado', () => {
  it('el personal de establecimientos solo ve Inicio, Mesa de ayuda, Solicitudes y Mi establecimiento', async () => {
    await enroll();
    const mods = (await get(DIR, '/me/modules')).body.map((m: { code: string }) => m.code).sort();
    expect(mods).toEqual(['establecimiento', 'inicio', 'mesa_ayuda', 'solicitudes']);
    const func = (await get(FUNC, '/me/modules')).body.map((m: { code: string }) => m.code);
    expect(func).not.toContain('establecimiento');
    expect(func).toContain('mesa_ayuda');
  });
  it('se les niega el resto de la API aunque el endpoint no pida un perfil', async () => {
    await enroll();
    for (const p of ['/permits/inbox', '/dashboard', '/attendance/summary', '/presupuesto/requests/mine', '/planning/me', '/personas/organigrama', '/recoveries/summary', '/assets']) {
      const r = await get(DIR, p);
      expect([r.status, p]).toEqual([403, p]);
    }
    expect((await get(DIR, '/tickets/mine')).status).toBe(200);
    expect((await get(DIR, '/me')).status).toBe(200);
  });
  it('una cuenta de establecimiento sin vínculo no puede usar el portal ni solicitar', async () => {
    await prisma.user.create({ data: { run: SIN_VINCULO, fullName: 'Sin Vínculo', roles: { create: { role: 'ESTABLECIMIENTO' } } } });
    expect((await get(SIN_VINCULO, '/school-portal')).status).toBe(403);
    expect((await create(SIN_VINCULO, 'Falla de computador, impresora o proyector', FALLA)).status).toBe(403);
  });
  it('el módulo «Mi establecimiento» no se abre a funcionarios', async () => {
    expect((await get(FUNC, '/school-portal')).status).toBe(403);
  });
});

describe('identificación y solicitudes', () => {
  it('cada perfil ve solo sus tipos de solicitud', async () => {
    await enroll();
    const school = (await get(DIR, '/tickets/catalog')).body[0].categories.map((c: { name: string }) => c.name);
    expect(school).toEqual(expect.arrayContaining(['Falla de computador, impresora o proyector', 'Sin internet o red lenta', 'Correo, cuentas y claves', 'Pedir visita técnica']));
    expect(school).not.toContain('Restablecer o cambiar contraseña');
    const internal = (await get(FUNC, '/tickets/catalog')).body[0].categories.map((c: { name: string }) => c.name);
    expect(internal).toContain('Restablecer o cambiar contraseña');
    expect(internal).not.toContain('Sin internet o red lenta');
  });
  it('sin confirmar sus datos de contacto no se crea la solicitud; al confirmar, la solicitud lleva establecimiento y contacto', async () => {
    await enroll();
    const blocked = await create(DIR, 'Falla de computador, impresora o proyector', FALLA);
    expect(blocked.status).toBe(400);
    expect(JSON.stringify(blocked.body)).toContain('FICHA_INCOMPLETA');
    expect((await post(DIR, '/school-portal/contact', { roleLabel: 'Director/a', phone: 'abc' })).status).toBe(400);
    expect((await post(DIR, '/school-portal/contact', { roleLabel: 'Director/a', phone: '+56 9 1111 2222' })).status).toBe(200);
    const me = (await get(DIR, '/school-portal')).body;
    expect(me.person).toMatchObject({ confirmed: true, roleLabel: 'Director/a', fullName: 'Daniela Directora' });
    expect(me.school).toMatchObject({ rbd: '1511', name: 'Escuela Reino de Suecia', colleagues: 2 });
    const ok = await create(DIR, 'Falla de computador, impresora o proyector', FALLA);
    expect(ok.status).toBe(200);
    const t = await prisma.ticket.findUniqueOrThrow({ where: { id: ok.body.id } });
    expect(t.schoolRbd).toBe('1511');
    expect(t.description).toContain('Establecimiento: Escuela Reino de Suecia (RBD 1511)');
    expect(t.description).toContain('Contacto: Daniela Directora · Director/a · tel. +56 9 1111 2222 · daniela@colegio.cl');
    expect(t.description).toContain('No enciende desde el lunes');
  });
  it('no se pueden crear tipos de solicitud del otro perfil', async () => {
    await enroll();
    await post(DIR, '/school-portal/contact', { roleLabel: 'Director/a', phone: '+56 9 1111 2222' });
    const r = await create(DIR, 'Restablecer o cambiar contraseña', { nombre: 'X Y Z', rut: run(12345678), cuenta: 'a@b.cl', correo_alternativo: 'a@gmail.com' });
    expect(r.status).toBe(400);
    expect((await create(FUNC, 'Sin internet o red lenta', { alcance: 'A un solo equipo', desde: 'ayer' })).status).toBe(400);
  });
  it('quien atiende ve el establecimiento, el contacto y la ficha informática', async () => {
    await enroll();
    await post(DIR, '/school-portal/contact', { roleLabel: 'Director/a', phone: '+56 9 1111 2222' });
    expect((await post(DIR, '/school-portal/profile', { conectividad: 'Fibra óptica', proveedor: 'Movistar', velocidadMbps: '300', computadores: 25, laboratorio: 'Sí', observaciones: 'Laboratorio con 20 equipos' })).status).toBe(200);
    expect((await post(DIR, '/school-portal/profile', { conectividad: 'Telepatía' })).status).toBe(400);
    const id = (await create(DIR, 'Sin internet o red lenta', { alcance: 'A todo el establecimiento', desde: 'esta mañana' })).body.id;
    const d = (await get(AGENTE, `/tickets/${id}`)).body;
    expect(d.school).toMatchObject({ rbd: '1511', name: 'Escuela Reino de Suecia', techProfile: { conectividad: 'Fibra óptica', velocidadMbps: 300, computadores: 25 } });
    expect(d.requesterInfo.contact).toMatchObject({ roleLabel: 'Director/a', phone: '+56 9 1111 2222' });
    const own = (await get(DIR, `/tickets/${id}`)).body;
    expect(own.school).toBeNull(); // la ficha no se muestra a quien solicita en el detalle de la solicitud
    expect((await get(DOC, `/tickets/${id}`)).status).toBe(404); // cada persona ve solo lo suyo
  });
  it('un cambio de establecimiento reinicia la confirmación', async () => {
    await enroll();
    await post(DIR, '/school-portal/contact', { roleLabel: 'Director/a', phone: '+56 9 1111 2222' });
    await post(ADMIN, '/ticket-admin/school-staff/import', { csv: CSV([`${DIR};Daniela Directora;;1512;Director/a;`]), apply: true });
    const me = (await get(DIR, '/school-portal')).body;
    expect(me.school.rbd).toBe('1512');
    expect(me.person.confirmed).toBe(false);
  });
});
