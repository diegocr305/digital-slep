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
import { CdcService, mediaState } from '../src/planning/cdc.module';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const CLAUDIA = run(67000001), REPORTA = run(67000002), REVISA = run(67000003), OTRO = run(67000004);
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
let svc: CdcService;
let planId = '';
let i1 = '', i2 = '';
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const authOf = async (r: string) => { const u = await prisma.user.findUniqueOrThrow({ where: { run: r } }); return { id: u.id, run: u.run, fullName: u.fullName, roles: [], authMethod: 'claveunica' as const }; };
const MAR = new Date('2027-03-10T15:00:00Z');
const APR = new Date('2027-04-22T15:00:00Z');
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
  const book = await buildCatalogWorkbook({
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
    await svc.review(adm, planId, { ...base, action: 'DEVOLVER', note: 'Falta respaldo del denominador', cureDeadline: '2027-03-20' }, MAR);
    const m = (await svc.report(rep, planId, i1, MAR)).months.find((x) => x.key === '2027-03')!;
    expect(m).toMatchObject({ state: 'DEVUELTO', editable: true, reviewNote: 'Falta respaldo del denominador', cureDeadline: '2027-03-20' });
    // corregir crea la versión 2; la 1 queda intacta
    await svc.saveReport(rep, planId, i1, { rows: [{ period: '2027-03', numerator: '8', denominator: '10', comment: 'v2' }] }, MAR);
    await svc.sendReport(rep, planId, i1, { period: '2027-03' }, MAR);
    const rows = await prisma.cdcReport.findMany({ where: { indicatorId: i1, periodKey: '2027-03' }, orderBy: { version: 'asc' } });
    expect(rows.map((r) => [r.version, r.status, Number(r.numerator)])).toEqual([[1, 'DEVUELTO', 9], [2, 'ENVIADO', 8]]);
    await svc.review(adm, planId, { ...base, action: 'FINALIZAR', decision: 'VALIDADO' }, MAR);
    expect((await svc.report(rep, planId, i1, MAR)).months.find((x) => x.key === '2027-03')).toMatchObject({ state: 'VALIDADO', editable: false, version: 2 });
    await svc.review(adm, planId, { ...base, action: 'REABRIR' }, MAR);
    expect((await prisma.cdcReport.findFirstOrThrow({ where: { indicatorId: i1, periodKey: '2027-03' }, orderBy: { version: 'desc' } })).status).toBe('ENVIADO');
  });
});

describe('medios de verificación (3B)', () => {
  it('solo se cargan los exigibles; varios archivos; reemplazar crea versión y conserva la anterior', async () => {
    const rep = await authOf(REPORTA);
    const m0 = await svc.media(rep, planId, i1, MAR);
    expect(m0.medios.map((m) => m.deliveries.map((d) => d.state))).toEqual([['PENDIENTE'], ['NO_EXIGIBLE', 'NO_EXIGIBLE']]);
    await fails(svc.uploadFile(rep, planId, i1, { mediumCode: 'MV-02', due: '2027-06-30' }, pdf(), MAR), 409);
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
    await svc.review(adm, planId, { ...base, action: 'REABRIR' }, MAR);
    expect((await svc.media(rep, planId, i1, MAR)).medios[0].deliveries[0].state).toBe('CARGADO');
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
