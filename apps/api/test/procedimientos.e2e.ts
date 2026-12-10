import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const [ADMIN, DIRECTOR, FUNC] = [60, 61, 62].map((i) => run(52000000 + i));
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const item = (code: string, over: object = {}) => ({ code, name: `Procedimiento ${code}`, kind: 'FUNCION_COMUN', area: 'Recursos humanos', dimensions: { nivel: 'Nivel 0', inicio: 'Solicitud de partes' }, volume: 10, pattern: 'SOLICITUD_APROBACION', wave: 'V1', system: 'Permisos administrativos', note: null, ...over });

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
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","Procedure","UserRole","User" CASCADE');
  for (const [r, name, role] of [[ADMIN, 'Admin Plataforma', 'ADMIN_PLATAFORMA'], [DIRECTOR, 'Director Ejecutivo', 'DIRECTOR_EJECUTIVO'], [FUNC, 'Funcionaria Comun', 'FUNCIONARIO']]) {
    const u = await prisma.user.create({ data: { run: r, fullName: name, email: `${name.split(' ')[0].toLowerCase()}@ejemplo.invalid`, position: 'Analista' } });
    await prisma.userRole.create({ data: { userId: u.id, role } });
  }
});

describe('Catálogo de procedimientos', () => {
  it('la administración importa el catálogo; repetir actualiza sin pisar la clasificación editada', async () => {
    const first = await http().post('/api/v1/procedures/import').set(as(ADMIN)).send({ items: [item('PA-1'), item('PA-2', { wave: 'EXTERNO', pattern: 'EXTERNO', system: 'SIGFE' })] });
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ created: 2, updated: 0 });
    const id = (await prisma.procedure.findUniqueOrThrow({ where: { code: 'PA-1' } })).id;
    expect((await http().post(`/api/v1/procedures/${id}`).set(as(ADMIN)).send({ wave: 'V2', status: 'EN_CURSO', note: 'Con RRHH' })).status).toBe(200);
    const again = await http().post('/api/v1/procedures/import').set(as(ADMIN)).send({ items: [item('PA-1', { name: 'Nombre corregido', volume: 99, wave: 'V1' }), item('PA-3')] });
    expect(again.body).toEqual({ created: 1, updated: 1 });
    expect(await prisma.procedure.findUniqueOrThrow({ where: { code: 'PA-1' } })).toMatchObject({ name: 'Nombre corregido', volume: 99, wave: 'V2', status: 'EN_CURSO', note: 'Con RRHH' });
    expect(await prisma.auditEvent.count({ where: { action: { in: ['procedure.import', 'procedure.update'] } } })).toBe(3);
  });

  it('lista con resumen por ola y filtros, también para quien solo consulta', async () => {
    await http().post('/api/v1/procedures/import').set(as(ADMIN)).send({ items: [item('PA-1', { volume: 5 }), item('PA-2', { wave: 'V2', volume: 50, area: 'Otro' }), item('PA-3', { wave: 'EXTERNO', pattern: 'EXTERNO', volume: 100 })] });
    const r = await http().get('/api/v1/procedures').set(as(DIRECTOR));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ canEdit: false, total: 3 });
    expect(r.body.items.map((p: { code: string }) => p.code)).toEqual(['PA-3', 'PA-2', 'PA-1']); // por volumen
    expect(r.body.waves.find((w: { wave: string }) => w.wave === 'V2')).toMatchObject({ procedures: 1, volume: 50 });
    expect((await http().get('/api/v1/procedures?wave=V1').set(as(DIRECTOR))).body.items).toHaveLength(1);
    expect((await http().get('/api/v1/procedures?query=pa-2').set(as(DIRECTOR))).body.items).toHaveLength(1);
    expect((await http().get('/api/v1/procedures').set(as(ADMIN))).body.canEdit).toBe(true);
  });

  it('solo la administración carga o cambia; quien no tiene el módulo no entra; se valida el cuerpo', async () => {
    expect((await http().post('/api/v1/procedures/import').set(as(DIRECTOR)).send({ items: [item('PA-1')] })).status).toBe(403);
    expect((await http().get('/api/v1/procedures').set(as(FUNC))).status).toBe(403);
    expect((await http().post('/api/v1/procedures/import').set(as(ADMIN)).send({ items: [item('PA-1', { wave: 'V9' })] })).status).toBe(400);
    expect((await http().post('/api/v1/procedures/import').set(as(ADMIN)).send({ items: [] })).status).toBe(400);
    await http().post('/api/v1/procedures/import').set(as(ADMIN)).send({ items: [item('PA-1')] });
    const id = (await prisma.procedure.findUniqueOrThrow({ where: { code: 'PA-1' } })).id;
    expect((await http().post(`/api/v1/procedures/${id}`).set(as(DIRECTOR)).send({ wave: 'V3' })).status).toBe(403);
    expect((await http().post(`/api/v1/procedures/${id}`).set(as(ADMIN)).send({})).status).toBe(400);
    expect((await http().post(`/api/v1/procedures/${id}`).set(as(ADMIN)).send({ status: 'NADA' })).status).toBe(400);
    expect((await http().post('/api/v1/procedures/00000000-0000-4000-8000-000000000000').set(as(ADMIN)).send({ wave: 'V3' })).status).toBe(404);
  });
});
