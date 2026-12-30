import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { NotifyService } from '../src/notifications/notify.service';
import { WorkbookPlan, buildCatalogWorkbook, templatePlan } from '../src/planning/etl/catalogo-xlsx';
import { MonitoringService } from '../src/planning/monitoring.module';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const CLAUDIA = run(66000001), REPORTA = run(66000002), REVISA = run(66000003), OTRO = run(66000004), REPORTA_PEL = run(66000005);
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());

/** Catálogo con la misma forma que los recursos del aplicativo anterior, con datos ficticios. */
const catalog = () => ({
  data: {
    FH_CATALOG: [
      { id: 'FH2027-01', number: 1, name: 'Variación de estudiantes en nivel III', short: 'Lectura nivel III', objective: 'Mejorar aprendizajes', classification: 'Eficacia', formula: '((A/B)-1)*100', kind: 'variation', unit: '%', target: 124, numeratorLabel: 'Nivel III 2027', denominatorLabel: 'Nivel III 2026', technicalNotes: [{ number: 1, text: 'Nota uno' }], deadlines: [] },
      { id: 'FH2027-06', number: 6, name: 'Gasto por establecimiento', short: 'Gasto', objective: 'Infraestructura', formula: 'A/B', kind: 'ratio', unit: 'M$', target: 16232, technicalNotes: [], deadlines: [] },
    ],
    PAL_CATALOG: {
      year: 2027, status: 'Borrador', monitors: [{ number: 1, month: '2027-03-01' }, { number: 2, month: '2027-07-01' }, { number: 3, month: '2027-12-01' }],
      indicators: [{ id: 'PAL2027-01', number: 1, short: 'PME lectura', area: 'UATP', due: 'Primer semestre', target: 1, warning: '', numeratorLabel: 'EE con acción', denominatorLabel: 'Total EE',
        sourceFields: { 'Nombre acción': 'Acción de lectura', 'Unidad responsable y unidades corresponsables': 'UATP' }, technical: { Indicador: 'Porcentaje de EE con acción PME de lectura', 'Fórmula': 'A/B*100', Meta: '100%', 'Medios de verificación': 'Informe' } }],
    },
    PEL_CATALOG: {
      version: '2026-12-02', period: '2021-2027', cutoff: '2026-12-02', criteria: [],
      indicators: [{ id: 'PEL-OE-01', group: 'OE', number: 1, owner: 'UATP', objective: 'Instrumentos de gestión', name: 'Equipos que cumplen metas PME', formula: 'A/B*100', frequency: 'Anual', baseline: 'Sin línea base', target: '60%', verification: 'Informe PME', code: '1.1',
        annual: { 2021: { status: 'Reportado con resultado', result: '61%', reason: 'Informe 2021', location: 'Hoja 1', sourceDate: '2021-12-10', dataYear: '2021' }, 2024: { status: 'Reportado con observación', result: '29%', reason: 'Diferencia metodológica' } } }],
    },
    CDC_CATALOG: [{ id: 'CDC2027-01', team: '2. Gestión Educativa', unit: 'UATP', name: 'Cumplimiento del Plan de Asistencia', target: 98, weight: 100, due: '2027-12-31', formula: 'A/B*100', objective: 'Ejecutar el plan', evidence: 'Informe', notes: [] }],
    ADP2_BASE: [{ id: 'ADP2-SGDP-2026-2029', director: 'Directiva de Ejemplo', role: 'Subdirectora de Gestión de Personas', start: '2026-07-01', end: '2029-07-01', resolution: '04510/2026',
      indicators: [{ id: 'SGDP-2026-I1', number: 1, weight: 100, targets: [100, 100, 100], criteria: ['Diseño', 'Operación', 'Consolidación'], name: 'Etapas del sistema de indicadores', objective: 'Sistema integrado', formula: 'A/B*100', evidence: [[{ name: 'Plan' }], [{ name: 'Informe 2' }], [{ name: 'Informe 3' }]] }] }],
  },
});
const upload = (who: string, dryRun: boolean, body: object = catalog()) =>
  http().post(`/api/v1/planning/monitoring/import?dryRun=${dryRun}`).set(as(who)).attach('file', Buffer.from(JSON.stringify(body), 'utf8'), 'recursos.json');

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
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","MonitoringReport","MonitoringIndicator","MonitoringPlan","EvidenceFile","InstrumentGrant","UserRole","User" CASCADE');
  const mk = (r: string, name: string, email: string) => prisma.user.create({ data: { run: r, fullName: name, email } });
  const c = await mk(CLAUDIA, 'Claudia Planificación', 'claudia@slepvalparaiso.cl');
  const rep = await mk(REPORTA, 'Analista Reporta', 'reporta@slepvalparaiso.cl');
  const rev = await mk(REVISA, 'Jefatura Revisa', 'revisa@slepvalparaiso.cl');
  await mk(OTRO, 'Sin Acceso', 'otro@slepvalparaiso.cl');
  const pel = await mk(REPORTA_PEL, 'Reporta PEL', 'pel@slepvalparaiso.cl');
  await prisma.instrumentGrant.createMany({ data: [
    { userId: c.id, instrument: 'PLANIFICACION', role: 'administrador', resources: ['*'] },
    { userId: rep.id, instrument: 'FH', role: 'reporta', resources: ['FH2027-01'] },
    { userId: rev.id, instrument: 'FH', role: 'revisa', resources: ['*'] },
    { userId: pel.id, instrument: 'PEL', role: 'reporta', resources: ['*'] },
  ] });
});

describe('Carga de catálogos', () => {
  it('solo la administración carga; la vista previa no escribe', async () => {
    expect((await upload(REPORTA, true)).status).toBe(403);
    const r = await upload(CLAUDIA, true);
    expect(r.status).toBe(200);
    expect(r.body.summary).toMatchObject({ plans: 5, indicators: 6, history: 2, crear: 5, errors: 0 });
    expect(r.body.rows.map((x: { code: string }) => x.code)).toEqual(['FH-2027', 'PAL-2027', 'PEL-2021-2027', 'CDC-2027', 'ADP2-SGDP-2026-2029']);
    expect(await prisma.monitoringPlan.count()).toBe(0);
  });
  it('aplica con cortes, fichas e historia; repetir no duplica y conserva reportes', async () => {
    expect((await upload(CLAUDIA, false)).body.applied).toBe(true);
    const fh = await prisma.monitoringPlan.findUniqueOrThrow({ where: { code: 'FH-2027' }, include: { indicators: true } });
    expect(fh).toMatchObject({ cadence: 'MENSUAL', instrument: 'FH' });
    expect((fh.periods as unknown[]).length).toBe(12);
    expect(fh.indicators.find((i) => i.code === 'FH2027-01')).toMatchObject({ kind: 'variation', unit: '%', goal: '124 %', notes: '1. Nota uno' });
    const adp = await prisma.monitoringPlan.findUniqueOrThrow({ where: { code: 'ADP2-SGDP-2026-2029' } });
    expect((adp.periods as { key: string; due: string }[]).map((p) => `${p.key}@${p.due}`)).toEqual(['A1-6M@2027-01-01', 'A1-ANUAL@2027-07-01', 'A2-6M@2028-01-01', 'A2-ANUAL@2028-07-01', 'A3-6M@2029-01-01', 'A3-ANUAL@2029-07-01']);
    expect(await prisma.monitoringReport.count({ where: { source: 'historico' } })).toBe(2);
    const again = await upload(CLAUDIA, false);
    expect(again.body.summary).toMatchObject({ crear: 0, existentes: 5 });
    expect(await prisma.monitoringReport.count()).toBe(2);
    expect(await prisma.monitoringIndicator.count()).toBe(6);
  });
  it('rechaza un archivo que no es un catálogo', async () => {
    expect((await http().post('/api/v1/planning/monitoring/import?dryRun=true').set(as(CLAUDIA)).attach('file', Buffer.from('no json'), 'x.json')).status).toBe(400);
    const r = await upload(CLAUDIA, true, { data: { OTRA: [] } });
    expect(r.body.summary.errors).toBe(1);
    expect((await upload(CLAUDIA, false, { data: { OTRA: [] } })).status).toBe(422);
  });
});

describe('Monitoreo', () => {
  let fh: string, pel: string, i1: string, i6: string;
  beforeEach(async () => {
    await upload(CLAUDIA, false);
    const p = await prisma.monitoringPlan.findUniqueOrThrow({ where: { code: 'FH-2027' }, include: { indicators: true } });
    fh = p.id; i1 = p.indicators.find((i) => i.code === 'FH2027-01')!.id; i6 = p.indicators.find((i) => i.code === 'FH2027-06')!.id;
    pel = (await prisma.monitoringPlan.findUniqueOrThrow({ where: { code: 'PEL-2021-2027' } })).id;
  });
  const report = (who: string, ind: string, fields: Record<string, string>) => {
    const r = http().post(`/api/v1/planning/monitoring/plans/${fh}/indicators/${ind}/reports`).set(as(who));
    for (const [k, v] of Object.entries({ periodKey: '2027-03', comment: 'Avance según informe DIA de marzo.', ...fields })) r.field(k, v);
    return r;
  };

  it('cada persona ve solo lo asignado', async () => {
    expect((await http().get('/api/v1/planning/monitoring/plans').set(as(CLAUDIA))).body).toHaveLength(5);
    expect((await http().get('/api/v1/planning/monitoring/plans').set(as(REPORTA))).body.map((p: { code: string }) => p.code)).toEqual(['FH-2027']);
    const view = (await http().get(`/api/v1/planning/monitoring/plans/${fh}?period=2027-03`).set(as(REPORTA))).body;
    expect(view.items.map((i: { code: string }) => i.code)).toEqual(['FH2027-01']); // solo su indicador
    expect(view.items[0].canReport).toBe(true);
    expect((await http().get(`/api/v1/planning/monitoring/plans/${fh}`).set(as(OTRO))).status).toBe(404);
    expect((await http().get('/api/v1/planning/monitoring/plans?instrument=FH').set(as(OTRO))).status).toBe(403);
    const me = (await http().get('/api/v1/planning/me').set(as(CLAUDIA))).body;
    expect(me.instruments.find((x: { code: string }) => x.code === 'FH').loaded).toBe(true);
    expect(me.instruments.find((x: { code: string }) => x.code === 'PMG').loaded).toBe(false);
  });
  it('calcula el resultado según el tipo: variación, razón y porcentaje', async () => {
    expect((await report(REPORTA, i1, { numerator: '31,73', denominator: '14.18' })).status).toBe(200);
    const r1 = await prisma.monitoringReport.findFirstOrThrow({ where: { indicatorId: i1 } });
    expect(Number(r1.result)).toBe(123.77); // ((31.73/14.18)-1)*100
    expect((await report(CLAUDIA, i6, { numerator: '1071289', denominator: '66' })).status).toBe(200);
    expect(Number((await prisma.monitoringReport.findFirstOrThrow({ where: { indicatorId: i6 } })).result)).toBe(16231.65);
  });
  it('valida datos del reporte y permisos', async () => {
    expect((await report(REPORTA, i6, { numerator: '1', denominator: '2' })).status).toBe(404); // indicador no asignado
    expect((await report(REVISA, i1, { numerator: '1', denominator: '2' })).status).toBe(403); // revisa no reporta
    expect((await report(REPORTA, i1, { numerator: '1' })).status).toBe(400);
    expect((await report(REPORTA, i1, { numerator: '1', denominator: '0' })).status).toBe(400);
    expect((await report(REPORTA, i1, {})).status).toBe(400);
    expect((await report(REPORTA, i1, { numerator: '1', denominator: '2', periodKey: '2030-01' })).status).toBe(400);
    expect((await report(REPORTA, i1, { resultText: 'Sin medición al corte' })).status).toBe(200);
    expect((await report(REPORTA, i1, { numerator: 'x', denominator: '2' })).status).toBe(400);
  });
  it('revisión: valida u observa con nota; nadie revisa lo propio; el reporte nuevo reemplaza al anterior', async () => {
    await report(REPORTA, i1, { numerator: '30', denominator: '14' });
    const first = await prisma.monitoringReport.findFirstOrThrow({ where: { indicatorId: i1 } });
    const review = (who: string, id: string, body: object) => http().post(`/api/v1/planning/monitoring/reports/${id}/review`).set(as(who)).send(body);
    expect((await review(REPORTA, first.id, { decision: 'VALIDADO' })).status).toBe(403);
    expect((await review(OTRO, first.id, { decision: 'VALIDADO' })).status).toBe(404);
    expect((await review(REVISA, first.id, { decision: 'OBSERVADO' })).status).toBe(400);
    expect((await review(REVISA, first.id, { decision: 'OBSERVADO', note: 'Falta el informe DIA' })).body.status).toBe('OBSERVADO');
    await report(REPORTA, i1, { numerator: '31', denominator: '14', comment: 'Se adjunta informe DIA corregido.' });
    const second = await prisma.monitoringReport.findFirstOrThrow({ where: { indicatorId: i1 }, orderBy: { createdAt: 'desc' } });
    expect(second.previousId).toBe(first.id);
    expect((await review(REVISA, first.id, { decision: 'VALIDADO' })).status).toBe(409); // ya no es el vigente
    expect((await review(REVISA, second.id, { decision: 'VALIDADO' })).body.status).toBe('VALIDADO');
    const view = (await http().get(`/api/v1/planning/monitoring/plans/${fh}?period=2027-03`).set(as(CLAUDIA))).body;
    expect(view.summary).toMatchObject({ validated: 1, observed: 0 });
    const hist = (await http().get(`/api/v1/planning/monitoring/plans/${fh}/indicators/${i1}`).set(as(REPORTA))).body;
    expect(hist.history.map((h: { status: string }) => h.status)).toEqual(['VALIDADO', 'OBSERVADO']);
  });
  it('avisa a quien revisa al reportar y a quien reporta si se observa', async () => {
    await report(REPORTA, i1, { numerator: '30', denominator: '14' });
    await app.get(NotifyService).flush();
    const rev = await prisma.user.findUniqueOrThrow({ where: { run: REVISA } });
    const claudia = await prisma.user.findUniqueOrThrow({ where: { run: CLAUDIA } });
    const tpl = async (t: string) => (await prisma.auditEvent.findMany({ where: { action: { startsWith: 'mail.' }, diff: { path: ['template'], equals: t } } })).map((m) => m.entityId);
    expect(await tpl('monitoreo_por_revisar')).toEqual(expect.arrayContaining([rev.id, claudia.id]));
    const r = await prisma.monitoringReport.findFirstOrThrow({ where: { indicatorId: i1 } });
    await http().post(`/api/v1/planning/monitoring/reports/${r.id}/review`).set(as(REVISA)).send({ decision: 'OBSERVADO', note: 'Falta el informe DIA' });
    await app.get(NotifyService).flush();
    const rep = await prisma.user.findUniqueOrThrow({ where: { run: REPORTA } });
    expect(await tpl('monitoreo_observado')).toEqual([rep.id]);
  });
  it('PEL muestra los antecedentes históricos del año y permite reportar el año en curso', async () => {
    const v2024 = (await http().get(`/api/v1/planning/monitoring/plans/${pel}?period=2024`).set(as(REPORTA_PEL))).body;
    expect(v2024.items[0].report).toMatchObject({ status: 'HISTORICO', statusLabel: 'Reportado con observación', resultText: '29%', source: 'historico' });
    expect(v2024.summary.historic).toBe(1);
    const ind = v2024.items[0].id;
    const r = http().post(`/api/v1/planning/monitoring/plans/${pel}/indicators/${ind}/reports`).set(as(REPORTA_PEL)).field('periodKey', '2026').field('resultText', '31%').field('comment', 'Informe UATP noviembre 2026.');
    expect((await r).status).toBe(200);
  });
  it('exporta la matriz con estados y resultados por corte', async () => {
    await report(REPORTA, i1, { numerator: '31.73', denominator: '14.18' });
    const csv = await http().get(`/api/v1/planning/monitoring/plans/${fh}/export`).set(as(CLAUDIA));
    expect(csv.status).toBe(200);
    expect(csv.headers['content-disposition']).toContain('matriz-FH-2027.csv');
    expect(csv.text).toContain('Marzo 2027 · estado');
    expect(csv.text).toContain('"En revisión";"123.77"');
  });
});

describe('Pendientes de monitoreo', () => {
  beforeEach(async () => { await upload(CLAUDIA, false); });
  const authOf = async (r: string) => { const u = await prisma.user.findUniqueOrThrow({ where: { run: r } }); return { id: u.id, run: u.run, fullName: u.fullName, roles: [], authMethod: 'claveunica' as const }; };
  it('por reportar desde el día 20 del mes, solo lo asignado; y por revisar para quien revisa', async () => {
    const svc = app.get(MonitoringService);
    expect((await svc.pendingFor(await authOf(REPORTA), new Date('2027-03-10T12:00:00Z'))).toReport).toEqual([]);
    const late = await svc.pendingFor(await authOf(REPORTA), new Date('2027-03-22T12:00:00Z'));
    expect(late.toReport.map((x) => x.label)).toEqual(['FH-2027 · FH2027-01 · Marzo 2027']);
    expect(late.toReport[0].to).toMatch(/\/planificacion\/fh\?plan=.*&corte=2027-03/);
    const fh = await prisma.monitoringPlan.findUniqueOrThrow({ where: { code: 'FH-2027' }, include: { indicators: true } });
    const i1 = fh.indicators.find((i) => i.code === 'FH2027-01')!.id;
    await http().post(`/api/v1/planning/monitoring/plans/${fh.id}/indicators/${i1}/reports`).set(as(REPORTA)).field('periodKey', '2027-03').field('numerator', '1').field('denominator', '2').field('comment', 'Avance de marzo.');
    expect((await svc.pendingFor(await authOf(REPORTA), new Date('2027-03-22T12:00:00Z'))).toReport).toEqual([]);
    expect((await svc.pendingFor(await authOf(REVISA))).toReview).toHaveLength(1);
    expect((await svc.pendingFor(await authOf(CLAUDIA))).toReview).toHaveLength(1); // administración de Planificación
    expect((await svc.pendingFor(await authOf(OTRO))).toReview).toEqual([]);
  });
  it('observado: aparece a quien reportó hasta que corrige', async () => {
    const svc = app.get(MonitoringService);
    const fh = await prisma.monitoringPlan.findUniqueOrThrow({ where: { code: 'FH-2027' }, include: { indicators: true } });
    const i1 = fh.indicators.find((i) => i.code === 'FH2027-01')!.id;
    const send = () => http().post(`/api/v1/planning/monitoring/plans/${fh.id}/indicators/${i1}/reports`).set(as(REPORTA)).field('periodKey', '2027-03').field('numerator', '1').field('denominator', '2').field('comment', 'Avance de marzo.');
    await send();
    const r = await prisma.monitoringReport.findFirstOrThrow({ where: { indicatorId: i1 } });
    await http().post(`/api/v1/planning/monitoring/reports/${r.id}/review`).set(as(REVISA)).send({ decision: 'OBSERVADO', note: 'Falta respaldo' });
    expect((await svc.pendingFor(await authOf(REPORTA))).observed).toHaveLength(1);
    await send();
    expect((await svc.pendingFor(await authOf(REPORTA))).observed).toHaveLength(0);
  });
  it('ADP II: el hito aparece 15 días antes de su fecha', async () => {
    const adp = await prisma.monitoringPlan.findUniqueOrThrow({ where: { code: 'ADP2-SGDP-2026-2029' } });
    const u = await prisma.user.findUniqueOrThrow({ where: { run: REPORTA } });
    await prisma.instrumentGrant.create({ data: { userId: u.id, instrument: 'ADP_II', role: 'reporta', resources: ['*'] } });
    const svc = app.get(MonitoringService);
    expect((await svc.pendingFor(await authOf(REPORTA), new Date('2026-12-10T12:00:00Z'))).toReport.filter((x) => x.label.startsWith('ADP2'))).toEqual([]);
    const near = (await svc.pendingFor(await authOf(REPORTA), new Date('2026-12-20T12:00:00Z'))).toReport.filter((x) => x.label.startsWith(adp.code));
    expect(near.map((x) => x.label)).toEqual(['ADP2-SGDP-2026-2029 · SGDP-2026-I1 · Año 1 · revisión a 6 meses']);
  });
});
describe('Carga de catálogos desde Excel', () => {
  const book = async (over: Partial<WorkbookPlan> = {}) => buildCatalogWorkbook({ ...templatePlan(), code: 'CDC-2099', title: 'Convenio de Desempeño Colectivo 2099', periodFrom: '2099-01-01', periodTo: '2099-12-31', ...over });
  const send = async (who: string, dryRun: boolean, buf: Buffer) => http().post(`/api/v1/planning/monitoring/import?dryRun=${dryRun}`).set(as(who)).attach('file', buf, 'catalogo.xlsx');

  it('la plantilla la descarga solo la administración', async () => {
    expect((await http().get('/api/v1/planning/monitoring/catalog-template').set(as(OTRO))).status).toBe(403);
    const r = await http().get('/api/v1/planning/monitoring/catalog-template').set(as(CLAUDIA)).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('spreadsheetml');
    expect(Buffer.from(r.body).subarray(0, 2).toString('latin1')).toBe('PK');
  });

  it('vista previa sin escribir; aplicar guarda indicadores y medios; repetir conserva reportes y otras claves de la ficha', async () => {
    const buf = await book();
    expect((await send(REPORTA, true, buf)).status).toBe(403);
    const pre = await send(CLAUDIA, true, buf);
    expect(pre.status).toBe(200);
    expect(pre.body.summary).toMatchObject({ plans: 1, errors: 0, crear: 1 });
    expect(await prisma.monitoringPlan.count()).toBe(0);

    expect((await send(CLAUDIA, false, buf)).body.applied).toBe(true);
    const plan = await prisma.monitoringPlan.findUniqueOrThrow({ where: { code: 'CDC-2099' }, include: { indicators: { orderBy: { position: 'asc' } } } });
    expect(plan).toMatchObject({ instrument: 'CDC', cadence: 'MENSUAL' });
    expect(plan.indicators).toHaveLength(2);
    expect((plan.indicators[0].extra as { medios: { code: string }[] }).medios.map((m) => m.code)).toEqual(['MV-01', 'MV-02']);

    // Un reporte ya registrado y otra clave en la ficha: la nueva carga no los toca.
    const i0 = plan.indicators[0];
    await prisma.monitoringIndicator.update({ where: { id: i0.id }, data: { extra: { ...(i0.extra as object), nota: 'se conserva' } } });
    await prisma.monitoringReport.create({ data: { indicatorId: i0.id, periodKey: '2099-01', numerator: 1, denominator: 2, result: 50, status: 'REPORTADO', comment: 'enero' } });
    const second = await book({ indicators: templatePlan().indicators.map((i, k) => (k === 0 ? { ...i, medios: [...(i.medios ?? []), { code: 'MV-03', name: 'Informe anual', periodicity: 'ANUAL', due: ['2099-12-31'], notes: null }] } : i)) });
    expect((await send(CLAUDIA, false, second)).body.applied).toBe(true);
    const after = await prisma.monitoringIndicator.findUniqueOrThrow({ where: { id: i0.id } });
    expect((after.extra as { nota: string; medios: unknown[] }).nota).toBe('se conserva');
    expect((after.extra as { medios: unknown[] }).medios).toHaveLength(3);
    expect(await prisma.monitoringReport.count({ where: { indicatorId: i0.id } })).toBe(1);
  });

  it('no importa con errores y el libro de ejemplo se rechaza', async () => {
    const ejemplo = await send(CLAUDIA, false, await buildCatalogWorkbook(templatePlan()));
    expect(ejemplo.status).toBe(422);
    expect(ejemplo.body.findings.some((f: { code: string }) => f.code === 'EJEMPLO')).toBe(true);
    expect(await prisma.monitoringPlan.count()).toBe(0);
    expect((await http().post('/api/v1/planning/monitoring/import?dryRun=true').set(as(CLAUDIA)).attach('file', Buffer.from('PK-no-es-un-excel'), 'x.xlsx')).status).toBe(400);
  });

  it('descargar el catálogo cargado y volver a importarlo da el mismo resultado', async () => {
    await send(CLAUDIA, false, await book());
    const plan = await prisma.monitoringPlan.findUniqueOrThrow({ where: { code: 'CDC-2099' } });
    const url = `/api/v1/planning/monitoring/plans/${plan.id}/catalog`;
    expect((await http().get(url).set(as(REPORTA))).status).toBe(403);
    const r = await http().get(url).set(as(CLAUDIA)).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(r.status).toBe(200);
    const back = await send(CLAUDIA, true, Buffer.from(r.body));
    expect(back.body.summary).toMatchObject({ plans: 1, errors: 0, crear: 0, existentes: 1 });
  });
});