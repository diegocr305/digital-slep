import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { NotifyService } from '../src/notifications/notify.service';
import { buildCatalogWorkbook, templatePlan } from '../src/planning/etl/catalogo-xlsx';
import { CdcService, mediaState, monthDeadline, reportable, settingsOf } from '../src/planning/cdc.module';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const CLAUDIA = run(67000001), REPORTA = run(67000002), REVISA = run(67000003), OTRO = run(67000004);
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
let svc: CdcService;
let planId = '';
let i1 = '', i2 = '';
let book: Awaited<ReturnType<typeof buildCatalogWorkbook>>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const authOf = async (r: string) => { const u = await prisma.user.findUniqueOrThrow({ where: { run: r } }); return { id: u.id, run: u.run, fullName: u.fullName, roles: [], authMethod: 'claveunica' as const }; };
// A mes vencido: el 10 de abril se reporta hasta marzo; el 22 de mayo, hasta abril.
const MAR = new Date('2027-04-10T15:00:00Z');
const APR = new Date('2027-05-22T15:00:00Z');
const pdf = (name = 'plan.pdf', extra = '') => ({ buffer: Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\n${extra}%%EOF`), size: 40, originalname: name }) as unknown as Express.Multer.File;
const code = (e: unknown) => (e as { status?: number }).status;
const fails = async (p: Promise<unknown>, status: number) => { await expect(p).rejects.toMatchObject({ status }); };

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  closeSetup = configureApp(app, loadEnv()).close;
  await app.init();
  svc = app.get(CdcService);
});
afterAll(async () => { await app.close(); await closeSetup(); await prisma.$disconnect(); });
beforeEach(async () => {
  await app.get(NotifyService).flush();
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","CdcEvent","CdcMediaFile","CdcMediaDelivery","CdcMonitoring","CdcReport","MonitoringReport","MonitoringIndicator","MonitoringPlan","EvidenceFile","InstrumentGrant","UserRole","User" CASCADE');
  const mk = (r: string, name: string, email: string) => prisma.user.create({ data: { run: r, fullName: name, email } });
  const c = await mk(CLAUDIA, 'Claudia Planificación', 'claudia@slepvalparaiso.cl');
  const rep = await mk(REPORTA, 'Responsable ATP', 'reporta@slepvalparaiso.cl');
  const rev = await mk(REVISA, 'Revisa CDC', 'revisa@slepvalparaiso.cl');
  await mk(OTRO, 'Sin Acceso', 'otro@slepvalparaiso.cl');
  await prisma.instrumentGrant.createMany({ data: [
    { userId: c.id, instrument: 'PLANIFICACION', role: 'administrador', resources: ['*'] },
    { userId: rep.id, instrument: 'CDC', role: 'reporta', resources: ['CDC-2027-I01'] },
    { userId: rev.id, instrument: 'CDC', role: 'revisa', resources: ['*'] },
  ] });
  // Catálogo por el libro de Excel (la misma vía que usará Planificación).
  const t = templatePlan();
  book = await buildCatalogWorkbook({
    ...t, code: 'CDC-2027', title: 'Convenio de Desempeño Colectivo 2027', periodFrom: '2027-01-01', periodTo: '2027-12-31', resolution: 'Res. Ex. 123/2026',
    indicators: [
      { ...t.indicators[0], code: 'CDC-2027-I01', medios: [{ code: 'MV-01', name: 'Plan de trabajo', periodicity: 'PUNTUAL', due: ['2027-03-31'], notes: null }, { code: 'MV-02', name: 'Informe', periodicity: 'SEMESTRAL', due: ['2027-06-30', '2027-12-31'], notes: null }] },
      { ...t.indicators[1], code: 'CDC-2027-I02', group: 'Gestión Educativa', medios: [] },
    ],
  });
  const up = await http().post('/api/v1/planning/monitoring/import?dryRun=false').set(as(CLAUDIA)).attach('file', book, 'cdc.xlsx');
  expect(up.status).toBe(200);
  const plan = await prisma.monitoringPlan.findUniqueOrThrow({ where: { code: 'CDC-2027' }, include: { indicators: { orderBy: { position: 'asc' } } } });
  planId = plan.id; i1 = plan.indicators[0].id; i2 = plan.indicators[1].id;
});

describe('estado de un medio', () => {
  it('no exigible hasta el mes del plazo; vencido si pasó sin carga', () => {
    expect(mediaState(undefined, '2027-06-30', '2027-05-31')).toBe('NO_EXIGIBLE');
    expect(mediaState(undefined, '2027-06-30', '2027-06-01')).toBe('PENDIENTE');
    expect(mediaState(undefined, '2027-06-30', '2027-07-01')).toBe('VENCIDO');
    expect(mediaState('CARGADO', '2027-06-30', '2027-05-01')).toBe('CARGADO');
  });
});

describe('acceso', () => {
  it('cada persona ve solo sus indicadores y quien no tiene acceso queda fuera', async () => {
    const rep = await authOf(REPORTA);
    const plans = await svc.plans(rep);
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ code: 'CDC-2027', profile: 'RESPONSABLE', indicators: 1, resolution: 'Res. Ex. 123/2026' });
    expect((await svc.cover(rep, planId, MAR)).items.map((i) => i.code)).toEqual(['CDC-2027-I01']);
    const adm = await authOf(CLAUDIA);
    expect((await svc.cover(adm, planId, MAR)).items).toHaveLength(2);
    expect((await svc.plans(adm))[0].profile).toBe('PLANIFICACION');
    await fails(svc.plans(await authOf(OTRO)), 403);
    await fails(svc.cover(await authOf(OTRO), planId, MAR), 404);
    await fails(svc.report(rep, planId, i2, MAR), 404);
    expect((await http().get('/api/v1/planning/cdc/plans').set(as(OTRO))).status).toBe(403);
    expect((await http().get('/api/v1/planning/cdc/plans').set(as(REPORTA))).body).toHaveLength(1);
  });

  it('la ficha se entrega completa y en solo lectura, con los medios del convenio', async () => {
    const f = await svc.ficha(await authOf(REPORTA), planId, i1);
    expect(f.indicator).toMatchObject({ code: 'CDC-2027-I01', formula: expect.stringContaining('Actividades') });
    expect(f.medios.map((m) => m.code)).toEqual(['MV-01', 'MV-02']);
  });
});

describe('reporte mensual (3A)', () => {
  it('el mes futuro no se habilita; guardar, enviar y quedar en solo lectura', async () => {
    const rep = await authOf(REPORTA);
    const r0 = await svc.report(rep, planId, i1, MAR);
    expect(r0.months.find((m) => m.key === '2027-03')).toMatchObject({ state: 'SIN_DATOS', editable: true });
    expect(r0.months.find((m) => m.key === '2027-04')).toMatchObject({ state: 'FUTURO', editable: false });
    await fails(svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-04', numerator: '1', denominator: '2' }] }, MAR), 409);
    await fails(svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-03', numerator: '5' }] }, MAR), 400);
    await fails(svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-03', numerator: '5', denominator: '0' }] }, MAR), 400);
    await fails(svc.sendReport(rep, planId, i1, { period: '2027-03' }, MAR), 409);
    expect(await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-01', numerator: '10', denominator: '100' }, { period: '2027-03', numerator: '', denominator: '', comment: 'sin datos' }] }, MAR)).toEqual({ saved: 2 });
    await fails(svc.sendReport(rep, planId, i1, { period: '2027-03' }, MAR), 422); // sin numerador ni denominador
    await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-03', numerator: '9', denominator: '10' }] }, MAR);
    const sent = await svc.sendReport(rep, planId, i1, { period: '2027-03' }, MAR);
    expect(sent).toMatchObject({ sent: true, version: 1 });
    expect(sent.mediaMissing).toEqual(['MV-01 · Plan de trabajo']); // no bloquea, pero avisa
    const after = (await svc.report(rep, planId, i1, MAR)).months.find((m) => m.key === '2027-03')!;
    expect(after).toMatchObject({ state: 'ENVIADO', editable: false, result: 90 });
    await fails(svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-03', numerator: '1', denominator: '2' }] }, MAR), 409);
    // el borrador de enero sigue editable y no fue enviado
    expect((await svc.report(rep, planId, i1, MAR)).months[0]).toMatchObject({ state: 'BORRADOR', editable: true });
    // otra persona sin asignación no reporta
    await fails(svc.saveReport(await authOf(REVISA), planId, i1, { rows: [{ period: '2027-01', numerator: '1', denominator: '2' }] }, MAR), 403);
  });

  it('devolución, versión nueva, validación; la entrega original se conserva', async () => {
    const rep = await authOf(REPORTA); const adm = await authOf(CLAUDIA);
    await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-03', numerator: '9', denominator: '10', comment: 'v1' }] }, MAR);
    await svc.sendReport(rep, planId, i1, { period: '2027-03' }, MAR);
    const base = { kind: 'REPORTE', indicatorId: i1, periodKey: '2027-03' };
    await fails(svc.review(rep, planId, { ...base, action: 'FINALIZAR', decision: 'VALIDADO' }, MAR), 403);
    await fails(svc.review(adm, planId, { ...base, action: 'DEVOLVER', decision: 'OBSERVADO' }, MAR), 400); // falta observación y plazo
    await fails(svc.review(adm, planId, { ...base, action: 'DEVOLVER', decision: 'OBSERVADO', note: 'Falta respaldo del denominador' }, MAR), 400); // falta plazo
    await fails(svc.review(adm, planId, { ...base, action: 'DEVOLVER', note: 'Falta respaldo del denominador', cureDeadline: '2027-03-01' }, MAR), 400); // plazo pasado
    // guardar una revisión no cambia el estado ni avisa
    await svc.review(adm, planId, { ...base, action: 'GUARDAR', decision: 'OBSERVADO', note: 'borrador' }, MAR);
    expect((await svc.report(rep, planId, i1, MAR)).months.find((m) => m.key === '2027-03')!.state).toBe('ENVIADO');
    // no se finaliza como validada una entrega con observaciones pendientes
    await fails(svc.review(adm, planId, { ...base, action: 'FINALIZAR', decision: 'OBSERVADO', note: 'x' }, MAR), 422);
    await fails(svc.review(adm, planId, { ...base, action: 'FINALIZAR', decision: 'VALIDADO', note: 'quedó una observación' }, MAR), 422);
    await svc.review(adm, planId, { ...base, action: 'DEVOLVER', note: 'Falta respaldo del denominador', cureDeadline: '2027-04-20' }, MAR);
    const m = (await svc.report(rep, planId, i1, MAR)).months.find((x) => x.key === '2027-03')!;
    expect(m).toMatchObject({ state: 'DEVUELTO', editable: true, reviewNote: 'Falta respaldo del denominador', cureDeadline: '2027-04-20' });
    // corregir crea la versión 2; la 1 queda intacta
    await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-03', numerator: '8', denominator: '10', comment: 'v2' }] }, MAR);
    await svc.sendReport(rep, planId, i1, { period: '2027-03' }, MAR);
    const rows = await prisma.cdcReport.findMany({ where: { indicatorId: i1, periodKey: '2027-03' }, orderBy: { version: 'asc' } });
    expect(rows.map((r) => [r.version, r.status, Number(r.numerator)])).toEqual([[1, 'DEVUELTO', 9], [2, 'ENVIADO', 8]]);
    await svc.review(adm, planId, { ...base, action: 'FINALIZAR', decision: 'VALIDADO' }, MAR);
    expect((await svc.report(rep, planId, i1, MAR)).months.find((x) => x.key === '2027-03')).toMatchObject({ state: 'VALIDADO', editable: false, version: 2 });
    // solo Planificacion reabre, con el motivo; el mes vuelve al equipo como devuelto, con plazo para subsanar
    await fails(svc.review(rep, planId, { ...base, action: 'REABRIR', note: 'quiero cambiarlo' }, MAR), 403);
    await fails(svc.review(adm, planId, { ...base, action: 'REABRIR' }, MAR), 400);
    await fails(svc.review(adm, planId, { ...base, action: 'REABRIR', note: 'Cambio de criterio de la DEP', cureDeadline: '2027-04-01' }, MAR), 400);
    await svc.review(adm, planId, { ...base, action: 'REABRIR', note: 'Cambio de criterio de la DEP', cureDeadline: '2027-04-30' }, MAR);
    const reopened = await prisma.cdcReport.findFirstOrThrow({ where: { indicatorId: i1, periodKey: '2027-03' }, orderBy: { version: 'desc' } });
    expect(reopened).toMatchObject({ status: 'DEVUELTO', reviewNote: 'Cambio de criterio de la DEP' });
    expect((await svc.report(rep, planId, i1, MAR)).months.find((x) => x.key === '2027-03')).toMatchObject({ state: 'DEVUELTO', editable: true, cureDeadline: '2027-04-30' });
    expect((await prisma.cdcEvent.findFirstOrThrow({ where: { type: 'REPORTE_REABIERTO' } })).note).toBe('Cambio de criterio de la DEP');
  });
});

describe('medios de verificación (3B)', () => {
  it('solo se cargan los exigibles; varios archivos; reemplazar crea versión y conserva la anterior', async () => {
    const rep = await authOf(REPORTA);
    const m0 = await svc.media(rep, planId, i1, MAR);
    expect(m0.medios.map((m) => m.deliveries.map((d) => d.state))).toEqual([['VENCIDO'], ['NO_EXIGIBLE', 'NO_EXIGIBLE']]);
    // carga anticipada: un medio que aun no es exigible se puede subir (por ejemplo un borrador para Planificacion)
    expect(m0.medios[1].deliveries[0].canUpload).toBe(true);
    await svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-02', due: '2027-06-30' }, pdf('borrador.pdf'), MAR);
    expect((await svc.media(rep, planId, i1, MAR)).medios[1].deliveries[0]).toMatchObject({ state: 'CARGADO' });
    await fails(svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-09', due: '2027-06-30' }, pdf(), MAR), 400);
    await fails(svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-01', due: '2027-03-31' }, { buffer: Buffer.from('MZ ejecutable'), size: 13, originalname: 'a.exe' } as Express.Multer.File, MAR), 400);
    await fails(svc.uploadFile(await authOf(REVISA), planId, i1, { mediumCode: 'MV-01', due: '2027-03-31' }, pdf(), MAR), 403);
    const a = await svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-01', due: '2027-03-31' }, pdf('Plan de trabajo.pdf'), MAR);
    await svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-01', due: '2027-03-31' }, pdf('Resolución.pdf', 'otro'), MAR);
    let d = (await svc.media(rep, planId, i1, MAR)).medios[0].deliveries[0];
    expect(d).toMatchObject({ state: 'CARGADO' });
    expect(d.files.filter((f) => f.current).map((f) => f.name).sort()).toEqual(['Plan de trabajo.pdf', 'Resolucion.pdf']);
    const first = d.files.find((f) => f.version === 1 && f.name === 'Plan de trabajo.pdf')!;
    const rep2 = await svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-01', due: '2027-03-31', replaceSlot: first.slot }, pdf('Plan de trabajo v2.pdf', 'v2'), MAR);
    expect(rep2.version).toBe(2);
    d = (await svc.media(rep, planId, i1, MAR)).medios[0].deliveries[0];
    expect(d.files).toHaveLength(3); // las versiones anteriores se conservan
    expect(d.files.filter((f) => f.current)).toHaveLength(2);
    expect(d.files.find((f) => f.id === a.id)!.current).toBe(false);
    // descarga: quien tiene acceso al indicador la obtiene; quien no, no
    expect((await svc.fileData(rep, rep2.id)).name).toBe('Plan de trabajo v2.pdf');
    await expect(svc.fileData(await authOf(OTRO), rep2.id)).rejects.toMatchObject({ status: 404 });
  });

  it('un medio admite hasta 10 archivos', async () => {
    const rep = await authOf(REPORTA);
    for (let k = 0; k < 10; k++) await svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-01', due: '2027-03-31' }, pdf(`a${k}.pdf`, String(k)), MAR);
    await fails(svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-01', due: '2027-03-31' }, pdf('a11.pdf', 'x'), MAR), 409);
  });

  it('revisión por medio: guardar, devolver con plazo, volver a cargar, validar; un medio validado no se cambia', async () => {
    const rep = await authOf(REPORTA); const adm = await authOf(CLAUDIA);
    await svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-01', due: '2027-03-31' }, pdf(), MAR);
    const base = { kind: 'MEDIO', indicatorId: i1, mediumCode: 'MV-01', dueDate: '2027-03-31' };
    const list = await svc.reviewList(adm, planId, {}, MAR);
    expect(list.counters).toMatchObject({ mediaToReview: 1, mediaObserved: 0, mediaValidated: 0 });
    expect(list.items).toHaveLength(1);
    await fails(svc.review(adm, planId, { ...base, action: 'FINALIZAR', decision: 'OBSERVADO' }, MAR), 422);
    await svc.review(adm, planId, { ...base, action: 'GUARDAR', decision: 'OBSERVADO', note: 'Complementar los respaldos', cureDeadline: '2027-04-15' }, MAR);
    expect(((await svc.reviewList(adm, planId, {}, MAR)).items[0] as { draft: { note: string } }).draft.note).toBe('Complementar los respaldos');
    await svc.review(adm, planId, { ...base, action: 'DEVOLVER', note: 'Complementar los respaldos de las actividades', cureDeadline: '2027-04-15' }, MAR);
    expect((await svc.reviewList(adm, planId, {}, MAR)).counters).toMatchObject({ mediaToReview: 0, mediaObserved: 1 });
    let d = (await svc.media(rep, planId, i1, MAR)).medios[0].deliveries[0];
    expect(d).toMatchObject({ state: 'OBSERVADO', reviewNote: 'Complementar los respaldos de las actividades', cureDeadline: '2027-04-15' });
    // el responsable repara: sube otro archivo y vuelve a revisión
    await svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-01', due: '2027-03-31' }, pdf('Respaldo.pdf', 'z'), MAR);
    expect((await svc.media(rep, planId, i1, MAR)).medios[0].deliveries[0].state).toBe('CARGADO');
    await svc.review(adm, planId, { ...base, action: 'FINALIZAR', decision: 'VALIDADO' }, MAR);
    d = (await svc.media(rep, planId, i1, MAR)).medios[0].deliveries[0];
    expect(d).toMatchObject({ state: 'VALIDADO', canUpload: false });
    await fails(svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-01', due: '2027-03-31' }, pdf('otro.pdf', 'q'), MAR), 409);
    await fails(svc.review(adm, planId, { ...base, action: 'REABRIR' }, MAR), 400); // falta el motivo
    await svc.review(adm, planId, { ...base, action: 'REABRIR', note: 'El informe cambio de version' }, MAR);
    expect((await svc.media(rep, planId, i1, MAR)).medios[0].deliveries[0]).toMatchObject({ state: 'OBSERVADO', reviewNote: 'El informe cambio de version', canUpload: true });
    // nadie sin revisión asignada revisa
    await fails(svc.review(rep, planId, { ...base, action: 'FINALIZAR', decision: 'VALIDADO' }, MAR), 403);
  });
});

describe('monitoreo de Planificación (3C) e historial (5)', () => {
  it('solo quien revisa; no modifica el reporte original y guarda versiones', async () => {
    const rep = await authOf(REPORTA); const adm = await authOf(CLAUDIA); const rev = await authOf(REVISA);
    await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-03', numerator: '9', denominator: '10', comment: 'original' }] }, MAR);
    await svc.sendReport(rep, planId, i1, { period: '2027-03' }, MAR);
    await fails(svc.monitoring(rep, planId, i1, MAR), 403);
    await fails(svc.saveMonitoring(rep, planId, i1, { rows: [{ period: '2027-03', numerator: '1', denominator: '2' }] }, MAR), 403);
    await fails(svc.saveMonitoring(adm, planId, i1, { rows: [{ period: '2027-04', numerator: '1', denominator: '2' }] }, MAR), 409);
    expect(await svc.saveMonitoring(rev, planId, i1, { rows: [{ period: '2027-03', numerator: '8', denominator: '10', comment: 'efectivo' }] }, MAR)).toEqual({ saved: 1 });
    expect(await svc.saveMonitoring(rev, planId, i1, { rows: [{ period: '2027-03', numerator: '8', denominator: '10', comment: 'efectivo' }] }, MAR)).toEqual({ saved: 0 });
    expect(await svc.saveMonitoring(adm, planId, i1, { rows: [{ period: '2027-03', numerator: '7', denominator: '10', comment: 'ajuste' }] }, MAR)).toEqual({ saved: 1 });
    const mon = await svc.monitoring(rev, planId, i1, MAR);
    const m = mon.months.find((x) => x.key === '2027-03')!;
    expect(m.reported).toMatchObject({ numerator: 9, denominator: 10, result: 90, status: 'ENVIADO' });
    expect(m.monitoring).toMatchObject({ version: 2, numerator: 7, result: 70 });
    expect((await prisma.cdcReport.findFirstOrThrow({ where: { indicatorId: i1, periodKey: '2027-03' } })).comment).toBe('original');
    // el historial muestra reportes, monitoreos y actuaciones; el responsable no ve el monitoreo
    const h = await svc.history(adm, planId, i1);
    expect(h.reports).toHaveLength(1);
    expect(h.monitoring.map((x) => x.version)).toEqual([2, 1]);
    expect(h.events.map((e) => e.type)).toEqual(expect.arrayContaining(['REPORTE_ENVIADO', 'MONITOREO_GUARDADO']));
    expect((await svc.history(rep, planId, i1)).monitoring).toEqual([]);
  });
});

describe('pendientes y Excel', () => {
  it('pendientes del responsable (mes sin enviar y medio por cargar) y de quien revisa', async () => {
    const rep = await authOf(REPORTA); const rev = await authOf(REVISA);
    const p0 = await svc.pendingFor(rep, APR);
    expect(p0.toReport.map((x) => x.label.replace(/ ·.*/, ''))).toEqual(['CDC-2027', 'CDC-2027']);
    expect(p0.toReport.some((x) => x.to.endsWith('vista=medios'))).toBe(true);
    expect(await svc.pendingFor(await authOf(OTRO), APR)).toEqual({ toReport: [], observed: [], toReview: [] });
    await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-01', numerator: '1', denominator: '2' }, { period: '2027-02', numerator: '1', denominator: '2' }, { period: '2027-03', numerator: '1', denominator: '2' }, { period: '2027-04', numerator: '1', denominator: '2' }] }, APR);
    for (const m of ['2027-01', '2027-02', '2027-03', '2027-04']) await svc.sendReport(rep, planId, i1, { period: m }, APR);
    expect((await svc.pendingFor(rep, APR)).toReport.some((x) => x.to.endsWith('vista=reporte'))).toBe(false);
    expect((await svc.pendingFor(rev, APR)).toReview.length).toBeGreaterThan(0);
  });

  it('el CDC ya no aparece en los pendientes genéricos de monitoreo', async () => {
    const r = await http().get('/api/v1/me/pending').set(as(REPORTA));
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain('CDC-2027 · CDC-2027-I01 · Enero');
  });

  it('plantilla y carga de reportes desde Excel: vista previa, errores, borradores y meses enviados omitidos', async () => {
    const rep = await authOf(REPORTA);
    await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-02', numerator: '3', denominator: '4' }] }, MAR);
    await svc.sendReport(rep, planId, i1, { period: '2027-02' }, MAR);
    const tpl = await svc.reportTemplate(rep, planId, MAR);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(tpl.buffer as unknown as ExcelJS.Buffer);
    const ws = wb.getWorksheet('Reportes')!;
    expect(ws.rowCount).toBe(1 + 3); // un indicador asignado × enero, febrero y marzo
    ws.getRow(2).getCell(4).value = 10; ws.getRow(2).getCell(5).value = 20; // enero
    ws.getRow(3).getCell(4).value = 5; ws.getRow(3).getCell(5).value = 5; // febrero: ya enviado
    ws.getRow(4).getCell(4).value = 7; // marzo: falta el denominador
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const bad = await svc.importReports(rep, planId, buf, true, MAR);
    expect(bad.summary.errors).toBe(1);
    expect(bad.findings.map((f) => f.code)).toEqual(expect.arrayContaining(['PAR', 'YA_ENVIADO']));
    await expect(svc.importReports(rep, planId, buf, false, MAR)).rejects.toMatchObject({ status: 422 });
    ws.getRow(4).getCell(5).value = 8;
    const ok = Buffer.from(await wb.xlsx.writeBuffer());
    const pre = await svc.importReports(rep, planId, ok, true, MAR);
    expect(pre.summary).toMatchObject({ errors: 0, rows: 2, crear: 2 });
    expect(await prisma.cdcReport.count({ where: { indicatorId: i1, periodKey: { in: ['2027-01', '2027-03'] } } })).toBe(0);
    expect((await svc.importReports(rep, planId, ok, false, MAR)).applied).toBe(true);
    const rows = await prisma.cdcReport.findMany({ where: { indicatorId: i1 }, orderBy: { periodKey: 'asc' } });
    expect(rows.map((r) => [r.periodKey, r.status, r.source])).toEqual([['2027-01', 'BORRADOR', 'excel'], ['2027-02', 'ENVIADO', 'plataforma'], ['2027-03', 'BORRADOR', 'excel']]);
    // quien no reporta el indicador no puede cargarlo
    await expect(svc.importReports(await authOf(REVISA), planId, ok, true, MAR)).resolves.toMatchObject({ summary: { errors: expect.any(Number) } });
    expect((await svc.importReports(await authOf(REVISA), planId, ok, true, MAR)).findings.some((f) => f.code === 'SIN_PERMISO')).toBe(true);
  });

  it('matriz en Excel con el estado y el resultado de cada mes', async () => {
    const rep = await authOf(REPORTA);
    await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-03', numerator: '9', denominator: '10' }] }, MAR);
    await svc.sendReport(rep, planId, i1, { period: '2027-03' }, MAR);
    const r = await http().get(`/api/v1/planning/cdc/plans/${planId}/matrix`).set(as(CLAUDIA)).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(r.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(r.body as ExcelJS.Buffer);
    const ws = wb.getWorksheet('Resumen')!;
    expect(ws.rowCount).toBe(3);
    expect(ws.getRow(2).getCell(1).value).toBe('CDC-2027-I01');
    expect(code(new Error())).toBeUndefined();
  });
});

describe('calendario a mes vencido, parametros y cierre', () => {
  it('un mes se reporta desde el dia 1 del mes siguiente; el plazo lo fija Planificacion y vencido solo marca atrasado', async () => {
    expect(reportable('2027-03', '2027-04-01')).toBe(true);
    expect(reportable('2027-04', '2027-04-30')).toBe(false);
    expect(monthDeadline('2027-12', 15)).toBe('2028-01-15');
    const rep = await authOf(REPORTA); const adm = await authOf(CLAUDIA);
    expect((await svc.report(rep, planId, i1, new Date('2027-04-12T15:00:00Z'))).months.find((m) => m.key === '2027-03')).toMatchObject({ deadline: '2027-04-15', late: false });
    const late = (await svc.report(rep, planId, i1, new Date('2027-04-20T15:00:00Z'))).months.find((m) => m.key === '2027-03')!;
    expect(late).toMatchObject({ late: true, editable: true }); // atrasado, pero se puede ingresar
    expect((await svc.cover(rep, planId, new Date('2027-04-20T15:00:00Z'))).items[0]).toMatchObject({ monthsDue: 3, monthsLate: 3 });
    expect(await svc.settings(rep, planId)).toEqual({ reportDeadlineDay: 15, closingDate: '2028-01-15', reminderDay: 1 });
    await fails(svc.saveSettings(rep, planId, { reportDeadlineDay: 5, closingDate: '2028-01-31', reminderDay: 2 }), 403);
    await fails(svc.saveSettings(adm, planId, { reportDeadlineDay: 40, closingDate: '2028-01-31', reminderDay: 2 }), 400);
    await svc.saveSettings(adm, planId, { reportDeadlineDay: 5, closingDate: '2028-01-31', reminderDay: 2 });
    expect((await svc.report(rep, planId, i1, new Date('2027-04-12T15:00:00Z'))).months.find((m) => m.key === '2027-03')).toMatchObject({ deadline: '2027-04-05', late: true });
    expect(await prisma.cdcEvent.count({ where: { type: 'PARAMETROS' } })).toBe(1);
  });
  it('hasta el 15 de enero del año siguiente se completan los antecedentes; despues solo lo devuelto con plazo vigente', async () => {
    const rep = await authOf(REPORTA); const adm = await authOf(CLAUDIA);
    const DEC = new Date('2027-12-10T15:00:00Z'); const FEB = new Date('2028-02-01T15:00:00Z'); const JAN10 = new Date('2028-01-10T15:00:00Z');
    expect((await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-11', numerator: '1', denominator: '2' }] }, DEC)).saved).toBe(1);
    await svc.sendReport(rep, planId, i1, { period: '2027-11' }, DEC);
    // el reporte de diciembre se ingresa en enero, a mes vencido
    expect((await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-12', numerator: '3', denominator: '4' }] }, JAN10)).saved).toBe(1);
    await svc.sendReport(rep, planId, i1, { period: '2027-12' }, JAN10);
    await svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-02', due: '2027-12-31' }, pdf('Informe final.pdf'), JAN10);
    expect((await svc.media(rep, planId, i1, FEB)).closingDate).toBe('2028-01-15');
    await fails(svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-10', numerator: '1', denominator: '2' }] }, FEB), 409);
    await fails(svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-01', due: '2027-03-31' }, pdf('tarde.pdf', 't'), FEB), 409);
    // Planificacion devuelve con plazo vigente: se puede corregir aunque haya pasado el cierre
    await svc.review(adm, planId, { kind: 'REPORTE', indicatorId: i1, periodKey: '2027-12', action: 'DEVOLVER', note: 'Falta respaldo del denominador', cureDeadline: '2028-02-20' }, JAN10);
    expect((await svc.report(rep, planId, i1, FEB)).months.find((m) => m.key === '2027-12')).toMatchObject({ state: 'DEVUELTO', editable: true });
    expect((await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-12', numerator: '4', denominator: '4' }] }, FEB)).saved).toBe(1);
    await svc.sendReport(rep, planId, i1, { period: '2027-12' }, FEB);
    // Planificacion puede ampliar el plazo
    await svc.saveSettings(adm, planId, { reportDeadlineDay: 15, closingDate: '2028-03-01', reminderDay: 1 });
    expect((await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-10', numerator: '1', denominator: '2' }] }, FEB)).saved).toBe(1);
  });
});

describe('bloqueo temporal de la edicion', () => {
  it('Planificacion bloquea mientras revisa y habilita despues; el equipo no puede editar ni cargar y se le avisa al habilitar', async () => {
    const rep = await authOf(REPORTA); const adm = await authOf(CLAUDIA);
    await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-03', numerator: '9', denominator: '10' }] }, MAR);
    await fails(svc.setLock(rep, planId, { locked: true, scope: 'PLAN' }), 403);
    expect(await svc.setLock(adm, planId, { locked: true, scope: 'EQUIPO', equipo: 'Apoyo Técnico-Pedagógico', note: 'En revisión de Planificación' })).toEqual({ changed: 1 });
    const r = await svc.report(rep, planId, i1, MAR);
    expect(r).toMatchObject({ locked: true, lockNote: 'En revisión de Planificación' });
    expect(r.months.find((m) => m.key === '2027-03')!.editable).toBe(false);
    expect((await svc.cover(rep, planId, MAR)).items[0]).toMatchObject({ locked: true });
    await fails(svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-03', numerator: '1', denominator: '2' }] }, MAR), 409);
    await fails(svc.sendReport(rep, planId, i1, { period: '2027-03' }, MAR), 409);
    await fails(svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-01', due: '2027-03-31' }, pdf(), MAR), 409);
    expect((await svc.media(rep, planId, i1, MAR)).medios[0].deliveries[0].canUpload).toBe(false);
    // la revision de Planificacion sigue funcionando y el bloqueo queda en el historial
    expect((await svc.history(adm, planId, i1)).events.map((e) => e.type)).toContain('EDICION_BLOQUEADA');
    await app.get(NotifyService).flush();
    expect(await svc.setLock(adm, planId, { locked: true, scope: 'EQUIPO', equipo: 'Apoyo Técnico-Pedagógico' })).toEqual({ changed: 0 });
    await svc.setLock(adm, planId, { locked: false, scope: 'INDICADOR', indicatorId: i1 });
    await app.get(NotifyService).flush();
    expect((await prisma.auditEvent.findMany({ where: { action: { startsWith: 'mail.' } } })).some((a) => (a.diff as { template?: string })?.template === 'cdc_edicion_habilitada')).toBe(true);
    expect((await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-03', numerator: '8', denominator: '10' }] }, MAR)).saved).toBe(1);
  });
  it('el bloqueo y los parametros se conservan al volver a cargar el catalogo', async () => {
    const adm = await authOf(CLAUDIA);
    await svc.setLock(adm, planId, { locked: true, scope: 'PLAN' });
    await svc.saveSettings(adm, planId, { reportDeadlineDay: 7, closingDate: '2028-02-15', reminderDay: 3 });
    await svc.addResolution(adm, planId, { kind: 'RESOLUCION', number: '05844/2026' }, pdf('rex.pdf'));
    const up = await http().post('/api/v1/planning/monitoring/import?dryRun=false').set(as(CLAUDIA)).attach('file', book, 'cdc.xlsx');
    expect(up.status).toBe(200);
    expect(await svc.settings(adm, planId)).toMatchObject({ reportDeadlineDay: 7, reminderDay: 3 });
    expect(await svc.resolutions(adm, planId)).toHaveLength(1);
    expect((await svc.cover(adm, planId, MAR)).items.every((i) => i.locked)).toBe(true);
  });
  it('Planificacion quita una resolucion adjuntada por error y quien reporta no puede', async () => {
    const adm = await authOf(CLAUDIA); const rep = await authOf(REPORTA);
    const before = await svc.resolutions(adm, planId);
    const extra = await svc.addResolution(adm, planId, { kind: 'RESOLUCION', number: 'duplicada' }, pdf('otra.pdf'));
    await expect(svc.removeResolution(rep, planId, String(extra.id))).rejects.toThrow();
    await svc.removeResolution(adm, planId, String(extra.id));
    expect(await svc.resolutions(adm, planId)).toHaveLength(before.length);
    await expect(svc.removeResolution(adm, planId, String(extra.id))).rejects.toThrow();
  });
});

describe('resultados, cumplimiento y reporte para la DEP', () => {
  const validate = async (period: string, num: string, den: string, ind = i1, now = APR) => {
    const rep = await authOf(REPORTA); const adm = await authOf(CLAUDIA);
    await svc.saveReport(adm, planId, ind, { rows: [{ period, numerator: num, denominator: den }] }, now);
    await svc.sendReport(adm, planId, ind, { period }, now);
    await svc.review(await authOf(REVISA), planId, { kind: 'REPORTE', indicatorId: ind, periodKey: period, action: 'FINALIZAR', decision: 'VALIDADO' }, now);
    return rep;
  };
  it('usa solo lo validado: ultimo mes validado, cumplimiento de la meta, ponderado y global del equipo', async () => {
    const rep = await authOf(REPORTA); const adm = await authOf(CLAUDIA);
    await prisma.monitoringIndicator.update({ where: { id: i1 }, data: { weight: 40, goalValue: 80 } });
    await prisma.monitoringIndicator.update({ where: { id: i2 }, data: { weight: 60, goalValue: 50, group: 'Apoyo Técnico-Pedagógico' } });
    // reportado y sin validar: no cuenta
    await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-01', numerator: '1', denominator: '10' }] }, APR);
    await svc.sendReport(rep, planId, i1, { period: '2027-01' }, APR);
    expect((await svc.results(rep, planId, APR)).indicators[0]).toMatchObject({ monthsValidated: 0, result: null, compliance: null });
    await validate('2027-02', '6', '10');   // 60 %
    await validate('2027-03', '8', '10');   // 80 % acumulado a marzo
    await validate('2027-03', '1', '1', i2); // 100 % sobre meta 50 -> tope 100
    const r = await svc.results(adm, planId, APR);
    expect(r.official).toBe(false);
    const a = r.indicators.find((x) => x.id === i1)!; const b = r.indicators.find((x) => x.id === i2)!;
    expect(a).toMatchObject({ lastPeriod: '2027-03', monthsValidated: 2, result: 80, compliance: 100, weighted: 40, mode: 'ULTIMO' });
    expect(b).toMatchObject({ result: 100, compliance: 100, weighted: 60 });
    expect(r.teams).toEqual([{ team: 'Apoyo Técnico-Pedagógico', indicators: 2, withResult: 2, weightSum: 100, score: 100, complete: true, increment: '8 %' }]);
    // modo suma: acumula los meses validados (6+8)/(10+10) = 70 %
    await prisma.monitoringIndicator.update({ where: { id: i1 }, data: { extra: { acumulado: 'SUMA', medios: [] } } });
    expect((await svc.results(adm, planId, APR)).indicators.find((x) => x.id === i1)).toMatchObject({ mode: 'SUMA', numerator: 14, denominator: 20, result: 70, compliance: 87.5, weighted: 35 });
    // el equipo ve solo sus indicadores; quien no tiene acceso, nada
    expect((await svc.results(rep, planId, APR)).indicators.map((x) => x.id)).toEqual([i1]);
    await fails(svc.results(await authOf(OTRO), planId, APR), 404);
    // reabrir un mes validado lo saca del resultado hasta que se valide de nuevo
    await svc.review(adm, planId, { kind: 'REPORTE', indicatorId: i1, periodKey: '2027-03', action: 'REABRIR', note: 'La DEP cambio el criterio' }, APR);
    expect((await svc.results(adm, planId, APR)).indicators.find((x) => x.id === i1)).toMatchObject({ lastPeriod: '2027-02', monthsValidated: 1 });
  });
  it('el reporte consolidado para la DEP trae numerador y denominador validados, y solo lo descarga quien revisa', async () => {
    await validate('2027-03', '8', '10');
    const dl = (who: string) => http().get(`/api/v1/planning/cdc/plans/${planId}/dep-report`).set(as(who));
    expect((await dl(REPORTA)).status).toBe(403);
    expect((await dl(CLAUDIA)).status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await svc.depReport(await authOf(CLAUDIA), planId, APR)).buffer as unknown as ExcelJS.Buffer);
    const ws = wb.getWorksheet('Numerador y denominador')!;
    const head = (ws.getRow(1).values as unknown[]).slice(1) as string[];
    const row = (ws.getRow(2).values as unknown[]).slice(1);
    expect(row[0]).toBe('CDC-2027-I01');
    expect(row[head.findIndex((h) => /^Marzo.* · numerador$/.test(h))]).toBe(8);
    expect(row[head.findIndex((h) => /^Marzo.* · denominador$/.test(h))]).toBe(10);
    expect(row[head.indexOf('Resultado')]).toBe(80);
    expect(wb.getWorksheet('Cumplimiento por equipo')!.rowCount).toBeGreaterThan(1);
  });
});

describe('resolucion, carga de meses ya validados y recordatorio mensual', () => {
  it('Planificacion adjunta la resolucion y sus modificaciones; el equipo las consulta y descarga', async () => {
    const adm = await authOf(CLAUDIA); const rep = await authOf(REPORTA);
    await fails(svc.addResolution(rep, planId, { kind: 'RESOLUCION' }, pdf()), 403);
    await fails(svc.addResolution(adm, planId, { kind: 'RESOLUCION' }, undefined), 400);
    await fails(svc.addResolution(adm, planId, { kind: 'OTRO' }, pdf()), 400);
    const a = await svc.addResolution(adm, planId, { kind: 'RESOLUCION', number: '05844/2026', date: '2026-12-23', note: 'Aprueba el convenio 2027' }, pdf('rex 05844.pdf'));
    const m = await svc.addResolution(adm, planId, { kind: 'MODIFICACION', number: '00120/2027', note: 'Cambia la ponderacion del indicador 3' }, pdf('modificacion.pdf', 'm'));
    const list = await svc.resolutions(rep, planId);
    expect(list.map((x) => [x.kind, x.number])).toEqual([['RESOLUCION', '05844/2026'], ['MODIFICACION', '00120/2027']]);
    expect(JSON.stringify(list)).not.toContain('evidenceId');
    expect((await svc.resolutionFile(rep, planId, a.id as string)).name).toBe('rex 05844.pdf');
    await expect(svc.resolutionFile(await authOf(OTRO), planId, m.id as string)).rejects.toMatchObject({ status: 404 });
    expect((await svc.history(adm, planId, i1)).events).toBeDefined();
    expect(await prisma.cdcEvent.count({ where: { type: 'RESOLUCION_ADJUNTA' } })).toBe(2);
  });
  it('la carga de meses ya validados exige confirmar el estado y la revision del indicador', async () => {
    const rep = await authOf(REPORTA); const adm = await authOf(CLAUDIA);
    const tpl = await svc.reportTemplate(adm, planId, MAR);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(tpl.buffer as unknown as ExcelJS.Buffer);
    const ws = wb.getWorksheet('Reportes')!;
    ws.getRow(2).getCell(4).value = 5; ws.getRow(2).getCell(5).value = 10; // enero del indicador 1
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const noPerm = await svc.importReports(rep, planId, buf, true, MAR, 'VALIDADO');
    expect(noPerm.findings.map((f) => f.code)).toContain('SIN_PERMISO');
    const pre = await svc.importReports(adm, planId, buf, true, MAR, 'VALIDADO');
    expect(pre.summary).toMatchObject({ estado: 'VALIDADO', errors: 0, rows: 1 });
    expect(await prisma.cdcReport.count()).toBe(0);
    expect((await svc.importReports(adm, planId, buf, false, MAR, 'VALIDADO')).applied).toBe(true);
    const row = await prisma.cdcReport.findFirstOrThrow({ where: { indicatorId: i1, periodKey: '2027-01' } });
    expect(row).toMatchObject({ status: 'VALIDADO', source: 'excel' });
    expect(Number(row.result)).toBe(50);
    expect((await svc.results(adm, planId, MAR)).indicators.find((x) => x.id === i1)).toMatchObject({ lastPeriod: '2027-01', result: 50 });
    // un mes validado no lo modifica el equipo
    await fails(svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-01', numerator: '9', denominator: '10' }] }, MAR), 409);
    // por la ruta HTTP, el estado debe ser valido
    const bad = await http().post(`/api/v1/planning/cdc/plans/${planId}/report-import?estado=OTRO`).set(as(CLAUDIA)).attach('file', buf, 'r.xlsx');
    expect(bad.status).toBe(400);
  });
  it('un correo al mes a quienes reportan, una sola vez por convenio y mes', async () => {
    const dry = await svc.remind(APR, { dryRun: true });
    expect(dry).toMatchObject({ plans: 1, people: 1, sent: 0 });
    expect(await prisma.cdcEvent.count({ where: { type: 'RECORDATORIO_MENSUAL' } })).toBe(0);
    const first = await svc.remind(APR);
    await app.get(NotifyService).flush();
    expect(first).toMatchObject({ people: 1, sent: 1 });
    const mails = await prisma.auditEvent.findMany({ where: { action: { startsWith: 'mail.' } } });
    expect(mails.filter((m) => (m.diff as { template?: string })?.template === 'cdc_recordatorio_mensual')).toHaveLength(1);
    const again = await svc.remind(APR);
    expect(again.sent).toBe(0);
    expect(again.skipped[0]).toContain('ya se envió');
    // el mes siguiente vuelve a avisar; antes del dia fijado por Planificacion, no
    await svc.saveSettings(await authOf(CLAUDIA), planId, { reportDeadlineDay: 15, closingDate: '2028-01-15', reminderDay: 5 });
    expect((await svc.remind(new Date('2027-06-02T15:00:00Z'))).skipped[0]).toContain('desde el día 5');
    expect((await svc.remind(new Date('2027-06-05T15:00:00Z'))).sent).toBe(1);
    // quien administra puede reenviarlo a mano; el equipo no
    await fails(svc.remindNow(await authOf(REPORTA), planId, APR), 403);
    expect((await svc.remindNow(await authOf(CLAUDIA), planId, APR)).sent).toBe(1);
  });
});