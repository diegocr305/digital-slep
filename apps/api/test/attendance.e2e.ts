import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { D, book, employeeLine } from '../src/attendance/libro-asistencia.fixtures';
import { loadEnv } from '../src/config/env';
import { PendingService } from '../src/notifications/notifications.module';
import { NotifyService } from '../src/notifications/notify.service';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const GDP = 65000001, BOSS = 65000002, ANA = 65000003, LUIS = 65000004, SIN_JEFE = 65000005, FUERA = 65000099;
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (n: number) => ({ 'x-dev-run': run(n), [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());

// Ana: falta salida, falta entrada y un día correcto. Luis: sin marcas. Sin jefe: jornada incompleta. Fuera: no existe en la plataforma.
const ANA_DAYS: D[] = [['05|Lun', '08:10', '', '', '09:00'], ['06|Mar', '', '17:30', '', '09:00'], ['01|Jue', '08:00', '17:05']];
const LUIS_DAYS: D[] = [['09|Vie']];
const SJ_DAYS: D[] = [['07|Mie', '09:30', '14:43', '', '03:47']];
const libro = () => Buffer.from(book([
  employeeLine(1, ANA, 'ANA PEREZ', 'AREA TI', ANA_DAYS), employeeLine(2, LUIS, 'LUIS SOTO', 'AREA TI', LUIS_DAYS),
  employeeLine(3, SIN_JEFE, 'SIN JEFE', 'AREA X', SJ_DAYS), employeeLine(4, FUERA, 'PERSONA AJENA', 'AREA Y', [['05|Lun', '08:10', '', '', '09:00']]),
]), 'utf8');
const upload = (who: number, dryRun: boolean) => http().post(`/api/v1/attendance/gdp/import?dryRun=${dryRun}`).set(as(who)).attach('file', libro(), 'c-ausen.csv');
/** Arma la justificación por día: misma explicación y horas declaradas válidas para cualquier incidencia. */
const itemsFor = (idList: string[], over: Record<string, string> = {}) => idList.map((id) => ({ id, reason: 'FALLA_RELOJ', comment: 'El reloj no registró mi marca.', entry: '08:00', exit: '17:45', ...over }));
const justifyItems = (who: number, idList: string[], over: Record<string, string> = {}) => http().post('/api/v1/attendance/justify').set(as(who)).send({ items: itemsFor(idList, over) });const mine = async (who: number) => (await http().get('/api/v1/attendance/mine').set(as(who))).body as { periods: { items: { id: string; status: string; date: string }[] }[] };
const ids = async (who: number) => (await mine(who)).periods.flatMap((p) => p.items.map((i) => i.id));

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
  await app.get(NotifyService).flush(); // los avisos de la prueba anterior terminan antes de limpiar
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","AttendanceIncidence","AttendancePeriod","ModuleGrant","ModuleSetting","UserRole","OrgMembership","OrgUnit","User" CASCADE');
  const unit = await prisma.orgUnit.create({ data: { name: 'Área de Tecnología' } });
  const mk = (n: number, name: string, role: 'GESTION_PERSONAS' | 'JEFATURA' | 'FUNCIONARIO', managerId?: string) =>
    prisma.user.create({ data: { run: run(n), fullName: name, managerId, roles: { create: { role } }, memberships: { create: { orgUnitId: unit.id } } } });
  await mk(GDP, 'Gestora de Personas', 'GESTION_PERSONAS');
  const boss = await mk(BOSS, 'Jefe de Área', 'JEFATURA');
  await mk(ANA, 'Ana Pérez', 'FUNCIONARIO', boss.id);
  await mk(LUIS, 'Luis Soto', 'FUNCIONARIO', boss.id);
  await mk(SIN_JEFE, 'Sin Jefe', 'FUNCIONARIO');
});

describe('Carga del libro por GDP', () => {
  it('solo GDP carga', async () => {
    expect((await upload(BOSS, true)).status).toBe(403);
    expect((await upload(ANA, true)).status).toBe(403);
    expect((await upload(GDP, true)).status).toBe(200);
  });
  it('la vista previa avisa quién no tiene ficha ni jefatura y no escribe', async () => {
    const r = await upload(GDP, true);
    expect(r.body.summary).toMatchObject({ periodFrom: '2026-10-01', periodTo: '2026-10-31', withIncidences: 4, loadableIncidences: 4, noUser: 1, noManager: 1 });
    expect(r.body.findings.map((f: { code: string }) => f.code)).toEqual(expect.arrayContaining(['SIN_FICHA', 'SIN_JEFATURA']));
    expect(JSON.stringify(r.body)).not.toContain(run(FUERA)); // RUN enmascarado
    expect(await prisma.attendanceIncidence.count()).toBe(0);
  });
  it('aplica y es idempotente; conserva lo ya justificado al recargar', async () => {
    expect((await upload(GDP, false)).body.applied).toBe(true);
    expect(await prisma.attendanceIncidence.count()).toBe(4); // Ana 2, Luis 1, Sin jefe 1
    const [first] = await ids(ANA);
    await justifyItems(ANA, [first], { reason: 'OLVIDO_MARCA', comment: 'Olvidé marcar la salida ese día.' });
    await upload(GDP, false);
    expect(await prisma.attendanceIncidence.count()).toBe(4);
    expect((await prisma.attendanceIncidence.findUniqueOrThrow({ where: { id: first } })).status).toBe('JUSTIFICADA');
  });
});

describe('Flujo: justificar, autorizar y consolidar', () => {
  beforeEach(async () => { await upload(GDP, false); });
  const justify = (who: number, idList: string[], over: Record<string, string> = {}) => justifyItems(who, idList, over);
  const review = (who: number, idList: string[], over: object = {}) => http().post('/api/v1/attendance/review').set(as(who)).send({ ids: idList, decision: 'APROBADA', ...over });

  it('cada persona ve solo sus días', async () => {
    const m = await mine(ANA);
    expect(m.periods).toHaveLength(1);
    expect(m.periods[0].items).toHaveLength(2);
    expect((await mine(LUIS)).periods[0].items).toHaveLength(1);
  });
  it('la justificación exige motivo y es solo del dueño', async () => {
    const anaIds = await ids(ANA);
    expect((await justify(ANA, anaIds, { comment: 'corto' })).status).toBe(400);
    expect((await justify(ANA, anaIds, { reason: 'INVENTADO' })).status).toBe(400);
    expect((await justify(LUIS, anaIds)).status).toBe(404);
    expect((await justify(ANA, anaIds)).body.updated).toBe(2);
    expect((await justify(ANA, anaIds)).status).toBe(409); // ya enviada
  });
  it('solo la jefatura directa autoriza, y no antes de que la persona justifique', async () => {
    const anaIds = await ids(ANA);
    expect((await review(BOSS, anaIds)).status).toBe(409); // aún pendientes
    await justify(ANA, anaIds);
    expect((await review(LUIS, anaIds)).status).toBe(403);
    expect((await review(ANA, anaIds)).status).toBe(403); // ni ella misma
    expect((await review(BOSS, anaIds)).body.updated).toBe(2);
    expect((await prisma.attendanceIncidence.findMany({ where: { id: { in: anaIds } } })).every((i) => i.status === 'APROBADA' && i.reviewerId)).toBe(true);
  });
  it('la jefatura ve a su equipo con lo que debe revisar', async () => {
    await justify(ANA, await ids(ANA));
    const t = (await http().get('/api/v1/attendance/team').set(as(BOSS))).body;
    expect(t.isBoss).toBe(true);
    expect(t.people.map((p: { name: string; toReview: number; pending: number }) => [p.name, p.toReview, p.pending])).toEqual([['Ana Pérez', 2, 0], ['Luis Soto', 0, 1]]);
    expect((await http().get('/api/v1/attendance/team').set(as(ANA))).body).toMatchObject({ isBoss: false, people: [] });
  });
  it('rechazar exige motivo y la persona puede volver a justificar', async () => {
    const anaIds = await ids(ANA);
    await justify(ANA, anaIds);
    expect((await review(BOSS, anaIds, { decision: 'RECHAZADA' })).status).toBe(400);
    expect((await review(BOSS, anaIds, { decision: 'RECHAZADA', note: 'Falta el correo de respaldo' })).status).toBe(200);
    const m = (await mine(ANA)).periods[0].items as unknown as { status: string; reviewNote: string }[];
    expect(m.every((i) => i.status === 'RECHAZADA' && i.reviewNote === 'Falta el correo de respaldo')).toBe(true);
    expect((await justify(ANA, anaIds, { comment: 'Adjunto el correo en mi segunda explicación.' })).status).toBe(200);
  });
  it('sin jefatura solo GDP puede autorizar', async () => {
    const sj = await ids(SIN_JEFE);
    await justify(SIN_JEFE, sj);
    expect((await review(BOSS, sj)).status).toBe(403);
    expect((await review(GDP, sj)).status).toBe(200);
  });
  it('el consolidado de GDP agrupa por unidad y exporta el CSV', async () => {
    const anaIds = await ids(ANA);
    await justify(ANA, anaIds);
    await review(BOSS, anaIds);
    const period = (await http().get('/api/v1/attendance/gdp/periods').set(as(GDP))).body[0];
    expect(period).toMatchObject({ total: 4, approved: 2, pending: 2, awaiting: 0 });
    expect((await http().get(`/api/v1/attendance/gdp/periods/${period.id}`).set(as(BOSS))).status).toBe(403);
    const c = (await http().get(`/api/v1/attendance/gdp/periods/${period.id}`).set(as(GDP))).body;
    expect(c.totals).toMatchObject({ total: 4, approved: 2, pending: 2 });
    const unit = c.units.find((u: { name: string }) => u.name === 'Área de Tecnología');
    expect(unit).toMatchObject({ total: 4, approved: 2, pending: 2 });
    expect(unit.people.map((p: { name: string }) => p.name)).toEqual(['Ana Pérez', 'Luis Soto', 'Sin Jefe']);
    const csv = await http().get(`/api/v1/attendance/gdp/periods/${period.id}/export`).set(as(GDP));
    expect(csv.status).toBe(200);
    expect(csv.headers['content-disposition']).toContain('consolidado-asistencia-2026-10-01-2026-10-31.csv');
    expect(csv.text).toContain('Ana Pérez');
    expect(csv.text).toContain('Aprobada');
    expect(csv.text).toContain('El reloj no registró mi marca.');
  });
  it('un período cerrado no admite cambios ni nuevas cargas', async () => {
    const period = (await http().get('/api/v1/attendance/gdp/periods').set(as(GDP))).body[0];
    expect((await http().post(`/api/v1/attendance/gdp/periods/${period.id}/close`).set(as(BOSS))).status).toBe(403);
    expect((await http().post(`/api/v1/attendance/gdp/periods/${period.id}/close`).set(as(GDP))).status).toBe(200);
    expect((await justify(ANA, await ids(ANA))).status).toBe(409);
    expect((await upload(GDP, false)).status).toBe(422);
  });
  it('el resumen cuenta lo pendiente de cada persona', async () => {
    await justify(ANA, await ids(ANA));
    expect((await http().get('/api/v1/attendance/summary').set(as(ANA))).body).toEqual({ mine: 0, toReview: 0 });
    expect((await http().get('/api/v1/attendance/summary').set(as(BOSS))).body).toEqual({ mine: 0, toReview: 2 });
    expect((await http().get('/api/v1/attendance/summary').set(as(LUIS))).body).toEqual({ mine: 1, toReview: 0 });
  });
});

describe('Memorándum para el gestor documental', () => {
  let unitId: string;
  let periodId: string;
  beforeEach(async () => {
    await upload(GDP, false);
    const unit = await prisma.orgUnit.findFirstOrThrow({ where: { name: 'Área de Tecnología' } });
    unitId = unit.id;
    const boss = await prisma.user.findUniqueOrThrow({ where: { run: run(BOSS) } });
    await prisma.orgUnit.update({ where: { id: unitId }, data: { responsibleId: boss.id } });
    const gdp = await prisma.user.findUniqueOrThrow({ where: { run: run(GDP) } });
    await prisma.user.update({ where: { id: gdp.id }, data: { position: 'Subdirectora de Gestión y Desarrollo de Personas' } });
    await prisma.orgUnit.create({ data: { name: 'Subdirección de Gestión y Desarrollo de Personas', code: 'subdireccion_gestion_desarrollo_personas', responsibleId: gdp.id } });
    periodId = (await prisma.attendancePeriod.findFirstOrThrow()).id;
  });
  const memo = (who: number) => http().get(`/api/v1/attendance/memo/${periodId}/${unitId}`).set(as(who));

  it('lo prepara el responsable de la unidad o GDP, nadie más', async () => {
    expect((await http().get('/api/v1/attendance/memo/options').set(as(BOSS))).body.units.map((u: { name: string }) => u.name)).toEqual(['Área de Tecnología']);
    expect((await http().get('/api/v1/attendance/memo/options').set(as(ANA))).body.units).toEqual([]);
    expect((await memo(ANA)).status).toBe(403);
    expect((await memo(BOSS)).status).toBe(200);
    expect((await memo(GDP)).status).toBe(200);
  });
  it('el texto sigue el formato, sin folio ni fecha, con destinatario, remitente y anexos', async () => {
    const m = (await memo(BOSS)).body;
    expect(m.text).toContain('MEMORÁNDUM N°: ____________');
    expect(m.text).toContain('LIBRO DE ASISTENCIA MES DE OCTUBRE 2026');
    expect(m.text).toContain('Valparaíso, ____ de ____________ de ______');
    expect(m.text).toContain('A: GESTORA DE PERSONAS');
    expect(m.text).toContain('De: JEFE DE ÁREA');
    expect(m.text).toContain('funcionarios P 01 y T39');
    expect(m.text).toContain('Asistencia Ana Pérez');
    expect(m.people.map((p: { name: string }) => p.name)).toEqual(expect.arrayContaining(['Ana Pérez', 'Luis Soto']));
    expect(m.unresolved).toBeGreaterThan(0);
  });
  it('descarga el borrador y el anexo en PDF', async () => {
    const pdf = await http().get(`/api/v1/attendance/memo/${periodId}/${unitId}/pdf`).set(as(BOSS)).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(pdf.status).toBe(200);
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    const ana = await prisma.user.findUniqueOrThrow({ where: { run: run(ANA) } });
    const annex = await http().get(`/api/v1/attendance/memo/${periodId}/${unitId}/anexo/${ana.id}`).set(as(GDP));
    expect(annex.status).toBe(200);
    expect(annex.headers['content-disposition']).toContain('Asistencia Ana');
    const other = await prisma.user.create({ data: { run: run(65000050), fullName: 'Fuera De La Unidad' } });
    expect((await http().get(`/api/v1/attendance/memo/${periodId}/${unitId}/anexo/${other.id}`).set(as(GDP))).status).toBe(404);
  });
});

describe('Pendientes (campana y correo diario)', () => {
  beforeEach(async () => { await upload(GDP, false); });
  const pending = async (who: number) => (await http().get('/api/v1/me/pending').set(as(who))).body as { total: number; items: { code: string; count: number; to: string }[] };

  it('cada persona ve lo suyo: días por justificar y, la jefatura, lo que debe autorizar', async () => {
    expect((await pending(ANA)).items).toEqual([expect.objectContaining({ code: 'asistencia_justificar', count: 2, to: '/asistencia' })]);
    expect((await pending(BOSS)).total).toBe(0);
    await justifyItems(ANA, await ids(ANA), { reason: 'OLVIDO_MARCA', comment: 'Olvidé marcar ese día.' });
    expect((await pending(ANA)).total).toBe(0);
    expect((await pending(BOSS)).items).toEqual([expect.objectContaining({ code: 'asistencia_autorizar', count: 2 })]);
  });
  it('un módulo apagado no genera avisos', async () => {
    await prisma.moduleSetting.create({ data: { code: 'asistencia', enabled: false } });
    expect((await pending(ANA)).total).toBe(0);
  });
  it('el correo diario cuenta a quienes tienen pendientes; sin SMTP no envía nada', async () => {
    await prisma.user.updateMany({ where: { run: { in: [run(ANA), run(LUIS)] } }, data: { email: 'x@slepvalparaiso.cl' } });
    await prisma.user.update({ where: { run: run(LUIS) }, data: { email: 'luis@slepvalparaiso.cl' } });
    const svc = app.get(PendingService);
    const r = await svc.sendDigests({ dryRun: false });
    expect(r).toMatchObject({ mailConfigured: false, withPending: 2, sent: 0, failed: 0 });
    const only = await svc.sendDigests({ dryRun: true, only: 'luis@slepvalparaiso.cl' });
    expect(only).toMatchObject({ people: 1, withPending: 1 });
    const mail = svc.digestFor('Ana', (await svc.forUser({ id: (await prisma.user.findUniqueOrThrow({ where: { run: run(ANA) } })).id, run: run(ANA), fullName: 'Ana Pérez', roles: ['FUNCIONARIO'], authMethod: 'claveunica' })).items);
    expect(mail.subject).toMatch(/tienes 2 pendientes/);
    expect(mail.text).toContain('Días de asistencia por justificar: 2');
    expect(mail.text).toContain('/pendientes');
    expect(mail.html).toContain('href=');
  });
});

describe('Justificación por día con hora declarada', () => {
  beforeEach(async () => { await upload(GDP, false); });
  const byDate = async (who: number) => Object.fromEntries((await mine(who)).periods[0].items.map((i) => [i.date, i.id]));
  const send = (who: number, items: object[]) => http().post('/api/v1/attendance/justify').set(as(who)).send({ items });

  it('falta de salida exige la hora en que se fue, posterior a la entrada marcada', async () => {
    const d = await byDate(ANA);
    const base = { id: d['2026-10-05'], reason: 'OLVIDO_MARCA', comment: 'Olvidé marcar la salida ese día.' };
    expect((await send(ANA, [base])).body.message).toMatch(/05-10: indique la hora en que se fue/);
    expect((await send(ANA, [{ ...base, exit: '07:00' }])).body.message).toMatch(/posterior a la entrada marcada \(08:10\)/);
    expect((await send(ANA, [{ ...base, exit: '25:00' }])).status).toBe(400);
    expect((await send(ANA, [{ ...base, exit: '17:40' }])).status).toBe(200);
    const row = await prisma.attendanceIncidence.findUniqueOrThrow({ where: { id: d['2026-10-05'] } });
    expect(row).toMatchObject({ status: 'JUSTIFICADA', declaredExit: '17:40', declaredEntry: null, reason: 'OLVIDO_MARCA' });
  });
  it('falta de entrada exige la hora en que llegó; cada día guarda su propio motivo', async () => {
    const d = await byDate(ANA);
    expect((await send(ANA, [{ id: d['2026-10-06'], reason: 'ATENCION_SALUD', comment: 'Control médico en la mañana.' }])).body.message).toMatch(/indique la hora en que llegó/);
    const r = await send(ANA, [
      { id: d['2026-10-05'], reason: 'OLVIDO_MARCA', comment: 'Olvidé marcar la salida ese día.', exit: '17:40' },
      { id: d['2026-10-06'], reason: 'ATENCION_SALUD', comment: 'Control médico en la mañana.', entry: '11:15' },
    ]);
    expect(r.status).toBe(200);
    const rows = await prisma.attendanceIncidence.findMany({ where: { id: { in: [d['2026-10-05'], d['2026-10-06']] } }, orderBy: { date: 'asc' } });
    expect(rows.map((x) => [x.reason, x.declaredEntry, x.declaredExit])).toEqual([['OLVIDO_MARCA', null, '17:40'], ['ATENCION_SALUD', '11:15', null]]);
  });
  it('sin marcas: si trabajó en la oficina declara ambas horas; si estuvo en cometido puede omitirlas', async () => {
    const d = await byDate(LUIS);
    const id = d['2026-10-09'];
    expect((await send(LUIS, [{ id, reason: 'OLVIDO_MARCA', comment: 'Vine pero no marqué nada.' }])).body.message).toMatch(/llegó y en que se fue/);
    expect((await send(LUIS, [{ id, reason: 'OLVIDO_MARCA', comment: 'Vine pero no marqué nada.', entry: '09:00' }])).status).toBe(400);
    expect((await send(LUIS, [{ id, reason: 'COMETIDO', comment: 'Cometido en el Liceo Barón todo el día.' }])).status).toBe(200);
  });
  it('la jefatura ve las horas declaradas y el consolidado las exporta', async () => {
    const d = await byDate(ANA);
    await send(ANA, [{ id: d['2026-10-05'], reason: 'OLVIDO_MARCA', comment: 'Olvidé marcar la salida ese día.', exit: '17:40' }]);
    const team = (await http().get('/api/v1/attendance/team').set(as(BOSS))).body;
    expect(team.people[0].items.find((i: { date: string }) => i.date === '2026-10-05')).toMatchObject({ declaredExit: '17:40', status: 'JUSTIFICADA' });
    const period = (await http().get('/api/v1/attendance/gdp/periods').set(as(GDP))).body[0];
    const csv = (await http().get(`/api/v1/attendance/gdp/periods/${period.id}/export`).set(as(GDP))).text;
    expect(csv).toContain('Salida declarada');
    expect(csv).toContain('"17:40"');
  });
  it('un día repetido en el envío se rechaza', async () => {
    const d = await byDate(ANA);
    const it = { id: d['2026-10-05'], reason: 'OLVIDO_MARCA', comment: 'Olvidé marcar la salida ese día.', exit: '17:40' };
    expect((await send(ANA, [it, it])).status).toBe(400);
  });
});

describe('Avisos por correo de asistencia', () => {
  const mails = async (template: string) => {
    await app.get(NotifyService).flush();
    return prisma.auditEvent.findMany({ where: { action: { startsWith: 'mail.' }, diff: { path: ['template'], equals: template } } });
  };
  beforeEach(async () => {
    await prisma.user.updateMany({ data: { email: null } });
    for (const [n, mail] of [[ANA, 'ana@slepvalparaiso.cl'], [LUIS, 'luis@slepvalparaiso.cl'], [BOSS, 'jefe@slepvalparaiso.cl'], [SIN_JEFE, 'sinjefe@gmail.com']] as const) {
      await prisma.user.update({ where: { run: run(n) }, data: { email: mail } });
    }
  });
  it('al cargar el libro avisa a cada persona con días nuevos, solo a correos institucionales y sin repetir al recargar', async () => {
    await upload(GDP, false);
    const first = await mails('asistencia_por_justificar');
    expect(first).toHaveLength(3); // Ana, Luis y Sin Jefe
    expect(first.filter((m) => (m.diff as { reason?: string }).reason === 'smtp_not_configured')).toHaveLength(2);
    expect(first.filter((m) => (m.diff as { reason?: string }).reason === 'domain')).toHaveLength(1); // gmail: no se envía
    await upload(GDP, false);
    expect(await mails('asistencia_por_justificar')).toHaveLength(3);
  });
  it('al justificar avisa a la jefatura, y al decidir avisa a la persona', async () => {
    await upload(GDP, false);
    const anaIds = await ids(ANA);
    await justifyItems(ANA, anaIds);
    const boss = await prisma.user.findUniqueOrThrow({ where: { run: run(BOSS) } });
    const toBoss = await mails('asistencia_por_autorizar');
    expect(toBoss.map((m) => m.entityId)).toEqual([boss.id]);
    await http().post('/api/v1/attendance/review').set(as(BOSS)).send({ ids: anaIds, decision: 'RECHAZADA', note: 'Falta el respaldo del cometido' });
    const ana = await prisma.user.findUniqueOrThrow({ where: { run: run(ANA) } });
    expect((await mails('asistencia_rechazada')).map((m) => m.entityId)).toEqual([ana.id]);
  });
  it('sin jefatura, la justificación avisa a Gestión de Personas', async () => {
    await upload(GDP, false);
    await justifyItems(SIN_JEFE, await ids(SIN_JEFE));
    const gdp = await prisma.user.findUniqueOrThrow({ where: { run: run(GDP) } });
    expect((await mails('asistencia_por_autorizar')).map((m) => m.entityId)).toEqual([gdp.id]);
  });
  it('el correo tiene el diseño institucional, los pasos y el enlace', () => {
    const m = app.get(NotifyService).render('Ana Pérez', { subject: 'Prueba', title: 'Título', intro: ['Texto'], steps: ['Paso uno', 'Paso dos'], button: { label: 'Ir', to: '/asistencia' } });
    expect(m.subject).toBe('[QA] Prueba'); // fuera de producción el asunto lo advierte
    expect(m.html).toContain('slep-valparaiso-blanco.png');
    expect(m.html).toContain('Qué debes hacer');
    expect(m.html).toContain('Servicio Local de Educación Pública Valparaíso');
    expect(m.text).toContain('1. Paso uno');
    expect(m.text).toMatch(/Ir: http.*\/asistencia/);
    expect(m.html).not.toMatch(/<script/i);
  });
});