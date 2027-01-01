import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { CalendarService } from '../src/planning/calendar.module';
const run = (n: number) => `${n}-${computeRunDv(n)}`;
const ADMIN = run(68000001), OTRO = run(68000002);
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
let svc: CalendarService;
const authOf = async (r: string) => { const u = await prisma.user.findUniqueOrThrow({ where: { run: r } }); return { id: u.id, run: u.run, fullName: u.fullName, roles: [], authMethod: 'claveunica' as const }; };
const months = Array.from({ length: 12 }, (_, i) => ({ key: `2027-${String(i + 1).padStart(2, '0')}`, label: `Mes ${i + 1} 2027` }));
beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  closeSetup = configureApp(app, loadEnv()).close;
  await app.init();
  svc = app.get(CalendarService);
});
afterAll(async () => { await app.close(); await closeSetup(); await prisma.$disconnect(); });
beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","PlanningActivity","MonitoringIndicator","MonitoringPlan","InstrumentGrant","UserRole","User" CASCADE');
  await prisma.holiday.deleteMany({});
  const a = await prisma.user.create({ data: { run: ADMIN, fullName: 'Claudia Planificacion', email: 'claudia@slepvalparaiso.cl' } });
  await prisma.user.create({ data: { run: OTRO, fullName: 'Sin Acceso', email: 'otro@slepvalparaiso.cl' } });
  await prisma.instrumentGrant.create({ data: { userId: a.id, instrument: 'PLANIFICACION', role: 'administrador', resources: ['*'] } });
});
const body = { title: 'Enviar PMG por plataforma', startDate: '2027-01-14', endDate: '2027-01-14', startTime: '08:00', endTime: '14:00', category: 'PMG', kind: 'PLAZO', responsible: 'Py CI' };
describe('calendario de Planificacion', () => {
  it('la administracion crea, edita, lista por rango y elimina actividades', async () => {
    const adm = await authOf(ADMIN);
    const a = await svc.create(adm, body);
    expect(a).toMatchObject({ title: 'Enviar PMG por plataforma', status: 'PENDIENTE', category: 'PMG', startTime: '08:00' });
    expect((await svc.list(adm, '2027-01-01', '2027-01-31')).activities.map((x) => x.id)).toEqual([a.id]);
    expect((await svc.list(adm, '2027-02-01', '2027-02-28')).activities).toHaveLength(0);
    const u = await svc.update(adm, a.id, { ...body, status: 'COMPLETADA' });
    expect(u.status).toBe('COMPLETADA');
    await svc.remove(adm, a.id);
    expect((await svc.list(adm, '2027-01-01', '2027-01-31')).activities).toHaveLength(0);
    await expect(svc.remove(adm, a.id)).rejects.toMatchObject({ status: 404 });
    expect(await prisma.auditEvent.count({ where: { action: { startsWith: 'planning.calendar' } } })).toBe(3);
  });
  it('una actividad de varios dias aparece en todo su rango', async () => {
    const adm = await authOf(ADMIN);
    await svc.create(adm, { ...body, title: 'Jornada', startDate: '2027-01-28', endDate: '2027-02-02', startTime: '', endTime: '' });
    expect((await svc.list(adm, '2027-02-01', '2027-02-28')).activities.map((x) => x.title)).toEqual(['Jornada']);
  });
  it('valida fechas, horas y categoria', async () => {
    const adm = await authOf(ADMIN);
    await expect(svc.create(adm, { ...body, endDate: '2027-01-13' })).rejects.toThrow();
    await expect(svc.create(adm, { ...body, endTime: '07:00' })).rejects.toThrow();
    await expect(svc.create(adm, { ...body, category: 'XX' })).rejects.toThrow();
    await expect(svc.create(adm, { ...body, title: '  ' })).rejects.toThrow();
    await expect(svc.list(adm, '2027-01-01', '2029-01-01')).rejects.toMatchObject({ status: 400 });
  });
  it('quien no administra Planificacion no ve ni modifica el calendario', async () => {
    const otro = await authOf(OTRO);
    await expect(svc.list(otro, '2027-01-01', '2027-01-31')).rejects.toMatchObject({ status: 403 });
    await expect(svc.create(otro, body)).rejects.toMatchObject({ status: 403 });
  });
  it('trae los plazos de los instrumentos y los feriados sin guardarlos como actividades', async () => {
    const adm = await authOf(ADMIN);
    await prisma.monitoringPlan.create({ data: { code: 'CDC-2027', status: 'VIGENTE', instrument: 'CDC', title: 'CDC 2027', periodFrom: new Date('2027-01-01T00:00:00Z'), periodTo: new Date('2027-12-31T00:00:00Z'), cadence: 'MENSUAL', periods: months, meta: {} } });
    await prisma.monitoringPlan.create({ data: { code: 'PAL-2027', status: 'VIGENTE', instrument: 'PAL', title: 'PAL 2027', periodFrom: new Date('2027-01-01T00:00:00Z'), periodTo: new Date('2027-12-31T00:00:00Z'), cadence: 'MONITOREOS', periods: [{ key: 'M1', label: 'Monitoreo de marzo', due: '2027-03-31' }, { key: 'M2', label: 'Sin plazo' }], meta: {} } });
    await prisma.holiday.create({ data: { date: new Date('2027-01-01T00:00:00Z'), name: 'Año Nuevo' } });
    const r = await svc.list(adm, '2027-01-01', '2027-03-31');
    expect(r.holidays).toEqual([{ date: '2027-01-01', name: 'Año Nuevo' }]);
    const auto = r.automatic.map((x) => `${x.date} ${x.category} ${x.title}`);
    expect(auto).toContain('2027-02-15 CDC CDC: plazo del reporte de Mes 1 2027');
    expect(auto).toContain('2027-03-15 CDC CDC: plazo del reporte de Mes 2 2027');
    expect(auto).toContain('2027-03-31 PAL PAL-2027: Monitoreo de marzo');
    expect(auto.some((x) => x.includes('Sin plazo'))).toBe(false);
    expect(r.activities).toHaveLength(0);
    const cierre = (await svc.list(adm, '2028-01-01', '2028-01-31')).automatic;
    expect(cierre.map((x) => x.title)).toEqual(['CDC: cierre de antecedentes CDC-2027', 'CDC: plazo del reporte de Mes 12 2027']);
    expect(cierre[0].date).toBe('2028-01-15');
  });
});