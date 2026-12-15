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
const [ADMIN, DIRECTOR, SUB, JEFE, SOL, ANALISTA, ENC, OTRO, PRES_SOL] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => run(63000000 + i));
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const API = '/api/v1/presupuesto';
const PDF = (tag = 'a') => Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\n% ${tag}\ntrailer<<>>\n%%EOF`);
const ID: Record<string, string> = {};

async function mk(r: string, name: string, roles: string[], managerRun?: string) {
  const u = await prisma.user.create({ data: { run: r, fullName: name, email: `${name.split(' ')[0].toLowerCase()}@ejemplo.invalid`, position: 'Analista' } });
  await prisma.userRole.createMany({ data: roles.map((role) => ({ userId: u.id, role })) });
  if (managerRun) await prisma.user.update({ where: { id: u.id }, data: { manager: { connect: { run: managerRun } } } });
  ID[r] = u.id;
  return u;
}
const formBody = (over: object = {}) => ({
  program: 'P02', title: 'P02 Renovación licencias simulador', subsidy: 'SEP', inPac: true, pacCode: '1132470-5-PC25',
  items: [{ quantity: 1, detail: 'Licencia anual', unitPrice: 4_000_000 }], ...over,
});
const cdpJson = (over: object = {}) => ({
  activity: 'P02 Renovación licencias simulador', financing: 'SEP', budgetFolio: '344', projectCode: '0', subtitle: '29', item: '07', assignment: '001', exerciseYear: new Date().getUTCFullYear(),
  totalBudget: 17_596_000, committed: 5_281_547, actAmount: 4_760_000, balanceSource: 'Consulta del sistema contable del 30-10', balanceDate: '2026-10-30', observations: '',
  lines: [{ rbd: '1517', subsidy: 'SEP', name: 'Liceo Matilde Brandau de Ross', amount: 4_760_000 }], ...over,
});
const attach = (who: string, id: string, kind: string, tag = kind) => http().post(`${API}/requests/${id}/attachments`).set(as(who)).field('kind', kind).attach('file', PDF(tag), `${kind}.pdf`);
const detail = async (who: string, id: string) => (await http().get(`${API}/requests/${id}`).set(as(who))).body;
const post = (who: string, path: string, body: object = {}) => http().post(`${API}${path}`).set(as(who)).send(body);
const YEAR = new Date().getUTCFullYear();

/** Solicitud con todos sus adjuntos, enviada. */
async function submitted(who = SOL, over: object = {}) {
  const c = await http().post(`${API}/requests`).set(as(who)).send(formBody(over));
  expect(c.status).toBe(201);
  const id = c.body.id as string;
  expect((await attach(who, id, 'BASES')).status).toBe(200);
  if ((over as { subsidy?: string }).subsidy === undefined || (over as { subsidy?: string }).subsidy === 'SEP') expect((await attach(who, id, 'PME')).status).toBe(200);
  const s = await post(who, `/requests/${id}/submit`);
  expect(s.status).toBe(200);
  return id;
}
/** Enviada y con todas las visaciones: queda en Presupuesto. */
async function inPresupuesto(who = SOL, over: object = {}) {
  const id = await submitted(who, over);
  const d = await detail(who, id);
  for (const a of d.route as { approverId: string }[]) {
    const run = Object.keys(ID).find((k) => ID[k] === a.approverId)!;
    expect((await post(run, `/requests/${id}/visar`)).status).toBe(200);
  }
  expect((await detail(who, id)).status).toBe('PRESUPUESTO');
  return id;
}
async function configure() {
  const imp = (kind: string, text: string) => post(ANALISTA, '/admin/catalog-import', { kind, text, dryRun: false });
  expect((await imp('LEY', `${YEAR};Ley N°21.796`)).body.applied).toBe(true);
  expect((await imp('IMPUTACION', '29 07 001;Programas computacionales')).body.applied).toBe(true);
  expect((await imp('PAC', '1132470-5-PC25;INSUMOS Y EQUIPOS TECNOLOGICOS')).body.applied).toBe(true);
  const add = (userId: string, slot: string, capacity: string, extra: object = {}) => post(ANALISTA, '/admin/signers', { userId, slot, capacity, ...extra });
  const a = await add(ID[ENC], 'PRESUPUESTO', 'Encargada de Presupuesto');
  const b = await add(ID[ENC], 'SUBDIRECCION', 'Subdirectora de Planificación y Control de Gestión (s)');
  expect(a.status).toBe(200);
  expect(b.status).toBe(200);
  return { presupuesto: a.body.id as string, subdireccion: b.body.id as string };
}
/** Lleva una solicitud en Presupuesto hasta el certificado en firma. */
async function inSignature(id: string, sg: { presupuesto: string; subdireccion: string }, over: object = {}) {
  expect((await post(ANALISTA, `/tray/requests/${id}/take`)).status).toBe(200);
  expect((await attach(ANALISTA, id, 'SALDO')).status).toBe(200);
  expect((await http().put(`${API}/tray/requests/${id}/cdp`).set(as(ANALISTA)).send(cdpJson(over))).status).toBe(200);
  const r = await post(ANALISTA, `/tray/requests/${id}/cdp/send-to-sign`, { signers: { PRESUPUESTO: sg.presupuesto, SUBDIRECCION: sg.subdireccion } });
  expect(r.status).toBe(200);
  return r.body;
}
const sign = (who: string, id: string, sha: string) => post(who, `/requests/${id}/sign`, { accept: true, documentSha256: sha });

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
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","CdpLine","Cdp","CdpEvent","CdpApproval","CdpAttachment","CdpVersion","CdpRequest","CdpSigner","CdpCatalog","EvidenceFile","SignatureSigner","SignatureRequest","Document","Case","UserRole","OrgMembership","OrgUnit","User" CASCADE');
  await mk(ADMIN, 'Admin Plataforma', ['ADMIN_PLATAFORMA']);
  await mk(DIRECTOR, 'Director Ejecutivo', ['DIRECTOR_EJECUTIVO']);
  await mk(SUB, 'Subdirectora Area', ['SUBDIRECTOR', 'FUNCIONARIO'], DIRECTOR);
  await mk(JEFE, 'Jefe Unidad', ['JEFATURA', 'FUNCIONARIO'], SUB);
  await mk(SOL, 'Funcionaria Requirente', ['FUNCIONARIO'], JEFE);
  await mk(ANALISTA, 'Analista Presupuesto', ['PRESUPUESTO', 'FUNCIONARIO'], SUB);
  await mk(ENC, 'Encargada Presupuesto', ['PRESUPUESTO', 'FUNCIONARIO'], SUB);
  await mk(OTRO, 'Persona Ajena', ['FUNCIONARIO'], DIRECTOR);
  await mk(PRES_SOL, 'Analista Que Compra', ['PRESUPUESTO', 'FUNCIONARIO'], SUB);
});

describe('solicitud del requirente', () => {
  it('se completa antes de enviar: bases técnicas y, en SEP, la evidencia del PME', async () => {
    const c = await http().post(`${API}/requests`).set(as(SOL)).send(formBody());
    const id = c.body.id as string;
    expect(c.body.code).toMatch(/^SC-\d{4}-0001$/);
    const first = await post(SOL, `/requests/${id}/submit`);
    expect(first.status).toBe(400);
    expect(first.body.message).toMatch(/Bases técnicas/);
    expect(first.body.message).toMatch(/PME/);
    await attach(SOL, id, 'BASES');
    expect((await post(SOL, `/requests/${id}/submit`)).body.message).toMatch(/PME/);
    await attach(SOL, id, 'PME');
    const ok = await post(SOL, `/requests/${id}/submit`);
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('JEFATURA');
    expect(ok.body.route.map((r: { stage: string }) => r.stage)).toEqual(['JEFATURA', 'SUBDIRECCION']);
    expect(ok.body.totals).toMatchObject({ net: 4_000_000, tax: 760_000, total: 4_760_000 });
  });
  it('una compra fuera del PAC pide su justificación; el nombre «P01» con programa P02 solo avisa', async () => {
    const id = (await http().post(`${API}/requests`).set(as(SOL)).send(formBody({ inPac: false, pacCode: '', subsidy: 'REGULAR', title: 'P01 Bases técnicas conectividad' }))).body.id;
    await attach(SOL, id, 'BASES');
    expect((await post(SOL, `/requests/${id}/submit`)).body.message).toMatch(/fuera del PAC/);
    await attach(SOL, id, 'PAC');
    expect((await post(SOL, `/requests/${id}/submit`)).status).toBe(200);
    const d = await detail(SOL, id);
    expect(d.checks.find((c: { code: string }) => c.code === 'PROGRAMA')).toMatchObject({ ok: false, blocking: false });
  });
  it('solo quien la hizo, su ruta, Presupuesto y auditoría la ven', async () => {
    const id = await submitted();
    expect((await http().get(`${API}/requests/${id}`).set(as(OTRO))).status).toBe(404);
    expect((await http().get(`${API}/requests/${id}`).set(as(JEFE))).status).toBe(200);
    expect((await http().get(`${API}/requests/${id}`).set(as(ANALISTA))).status).toBe(200);
    const mine = await http().get(`${API}/requests/mine`).set(as(OTRO));
    expect(mine.body).toEqual([]);
    const att = (await detail(SOL, id)).attachments[0].id;
    expect((await http().get(`${API}/requests/${id}/attachments/${att}/download`).set(as(OTRO))).status).toBe(404);
    expect((await http().get(`${API}/requests/${id}/attachments/${att}/download`).set(as(JEFE))).status).toBe(200);
  });
});

describe('visaciones', () => {
  it('si la jefatura está ausente sin subrogante, la visación pasa al siguiente nivel y el registro dice (S)', async () => {
    const id = await submitted();
    expect((await detail(SOL, id)).route[0].approverName).toBe('Jefe Unidad');
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
    const sub = await http().post('/api/v1/subrogations').set(as(ADMIN)).send({ absentId: ID[JEFE], substituteId: null, fromDate: today, toDate: null, reason: 'LICENCIA' });
    expect(sub.status).toBe(200);
    const d = await detail(SOL, id);
    expect(d.route[0]).toMatchObject({ approverName: 'Subdirectora Area (S)', approverId: ID[JEFE], state: 'PENDIENTE' });
    expect((await http().get(`${API}/requests/to-approve`).set(as(JEFE))).body).toEqual([]);
    expect((await http().get(`${API}/requests/to-approve`).set(as(SUB))).body.map((x: { id: string }) => x.id)).toContain(id);
    expect((await post(JEFE, `/requests/${id}/visar`)).status).toBe(403); // el ausente ya no visa lo suyo
    expect((await post(SUB, `/requests/${id}/visar`)).status).toBe(200);
    const approval = await prisma.cdpApproval.findFirstOrThrow({ where: { requestId: id } });
    expect(approval).toMatchObject({ approverId: ID[JEFE], approverName: 'Subdirectora Area (S)', decision: 'VISADO' });
  });  it('jefatura directa y luego responsable del centro de responsabilidad; nadie visa fuera de turno ni lo propio', async () => {
    const id = await submitted();
    const bell = await http().get('/api/v1/me/pending').set(as(JEFE));
    expect(bell.body.items.find((i: { code: string }) => i.code === 'cdp_visar')?.count).toBe(1);
    expect((await post(SOL, `/requests/${id}/visar`)).status).toBe(403);
    expect((await post(SUB, `/requests/${id}/visar`)).status).toBe(403); // aún no es su turno
    expect((await post(OTRO, `/requests/${id}/visar`)).status).toBe(403);
    const a = await post(JEFE, `/requests/${id}/visar`);
    expect(a.body.status).toBe('SUBDIRECCION');
    expect((await post(JEFE, `/requests/${id}/visar`)).status).toBe(403); // ya visó
    const b = await post(SUB, `/requests/${id}/visar`);
    expect(b.body.status).toBe('PRESUPUESTO');
    expect(b.body.route.map((r: { state: string }) => r.state)).toEqual(['VISADO', 'VISADO']);
    const caps = b.body.events.map((e: { capacity: string; action: string }) => `${e.action}:${e.capacity}`);
    expect(caps).toEqual(expect.arrayContaining(['VISADA:Jefatura directa', 'VISADA:Subdirección o responsable del centro de responsabilidad']));
  });
  it('si la jefatura directa es el responsable, hay una sola visación', async () => {
    const id = await submitted(JEFE); // su jefatura directa es la subdirección
    const d = await detail(JEFE, id);
    expect(d.route).toHaveLength(1);
    expect((await post(SUB, `/requests/${id}/visar`)).body.status).toBe('PRESUPUESTO');
  });
  it('devolver exige motivo; un cambio no sustantivo conserva las visaciones y uno sustantivo las reabre', async () => {
    const id = await inPresupuesto();
    expect((await post(ANALISTA, `/requests/${id}/return`, { reason: 'corta' })).status).toBe(400);
    const back = await post(ANALISTA, `/requests/${id}/return`, { reason: 'Falta la aprobación de UATP del equipo', fields: [{ field: 'UATP', message: 'Adjunte la aprobación' }] });
    expect(back.body.status).toBe('DEVUELTA');
    expect(back.body.returned).toMatchObject({ by: 'Analista de Presupuesto', fields: [{ field: 'UATP' }] });
    expect((await http().get('/api/v1/me/pending').set(as(SOL))).body.items.some((i: { code: string }) => i.code === 'cdp_devueltas')).toBe(true);
    // agrega un adjunto que no cambia la compra: vuelve directo a Presupuesto
    expect((await attach(SOL, id, 'UATP')).status).toBe(200);
    const again = await post(SOL, `/requests/${id}/submit`);
    expect(again.body.status).toBe('PRESUPUESTO');
    expect(again.body.version).toBe(2);
    // cambia la cantidad: se vuelven a pedir las visaciones
    await post(ANALISTA, `/requests/${id}/return`, { reason: 'Revise la cantidad solicitada' });
    expect((await http().put(`${API}/requests/${id}`).set(as(SOL)).send(formBody({ items: [{ quantity: 2, detail: 'Licencia anual', unitPrice: 4_000_000 }] }))).status).toBe(200);
    const third = await post(SOL, `/requests/${id}/submit`);
    expect(third.body.status).toBe('JEFATURA');
    expect(third.body.route.map((r: { state: string }) => r.state)).toEqual(['PENDIENTE', 'ESPERA']);
    expect(third.body.totals.total).toBe(9_520_000);
  });
  it('rechazar y desistir cierran la solicitud', async () => {
    const a = await submitted();
    expect((await post(JEFE, `/requests/${a}/reject`, { reason: 'No corresponde a la unidad' })).body.status).toBe('RECHAZADA');
    expect((await post(SOL, `/requests/${a}/submit`)).status).toBe(409);
    const b = await submitted();
    expect((await post(SOL, `/requests/${b}/desist`, { reason: 'Ya no se necesita' })).body.status).toBe('DESISTIDA');
    expect((await post(JEFE, `/requests/${b}/visar`)).status).toBe(403);
  });
});

describe('Presupuesto', () => {
  it('quien tiene el perfil Presupuesto no revisa su propia solicitud', async () => {
    const id = await submitted(PRES_SOL);
    const d = await detail(PRES_SOL, id);
    expect(d.route).toHaveLength(1); // su jefatura directa es la subdirección
    await post(SUB, `/requests/${id}/visar`);
    expect((await post(PRES_SOL, `/tray/requests/${id}/take`)).status).toBe(409);
    expect((await post(ANALISTA, `/tray/requests/${id}/take`)).status).toBe(200);
    expect((await post(ANALISTA, `/tray/requests/${id}/assign`, { userId: ID[PRES_SOL] })).status).toBe(409);
    expect((await post(ENC, `/tray/requests/${id}/take`)).status).toBe(409); // ya asignada
  });
  it('los demás no entran a la bandeja, la administración ni el libro', async () => {
    for (const who of [SOL, JEFE, OTRO]) {
      expect((await http().get(`${API}/tray`).set(as(who))).status).toBe(403);
      expect((await http().get(`${API}/tray/book`).set(as(who))).status).toBe(403);
      expect((await http().get(`${API}/admin/signers`).set(as(who))).status).toBe(403);
    }
    expect((await http().get(`${API}/tray`).set(as(ANALISTA))).status).toBe(200);
    expect((await post(SOL, '/admin/catalog-import', { kind: 'LEY', text: '2026;Ley', dryRun: false })).status).toBe(403);
  });
  it('el catálogo se previsualiza antes de guardar y señala las líneas con error', async () => {
    const prev = await post(ANALISTA, '/admin/catalog-import', { kind: 'IMPUTACION', text: '22 04 002;Recursos\nmala;x', dryRun: true });
    expect(prev.body).toMatchObject({ applied: false, summary: { entries: 1, errors: 1 } });
    expect((await http().get(`${API}/admin/catalog/IMPUTACION`).set(as(ANALISTA))).body).toEqual([]);
    const bad = await post(ANALISTA, '/admin/catalog-import', { kind: 'IMPUTACION', text: 'mala;x', dryRun: false });
    expect(bad.body.applied).toBe(false);
  });
  it('un firmante vencido no se puede designar y la vigencia se respeta', async () => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await post(ANALISTA, '/admin/signers', { userId: ID[ENC], slot: 'PRESUPUESTO', capacity: 'Encargada de Presupuesto (subrogante anterior)', validTo: yesterday });
    expect((await http().get(`${API}/tray/signers`).set(as(ANALISTA))).body).toEqual([]);
    expect((await post(ANALISTA, '/admin/signers', { userId: ID[ENC], slot: 'PRESUPUESTO', capacity: 'Profesional de Presupuesto', validFrom: '2026-05-02', validTo: '2026-05-01' })).status).toBe(400);
  });
});

describe('emisión del CDP', () => {
  it('bloquea sin saldo, sin ley del año o sin respaldo, y lo deja registrado', async () => {
    const sg = await configure();
    const id = await inPresupuesto();
    await post(ANALISTA, `/tray/requests/${id}/take`);
    const saved = await http().put(`${API}/tray/requests/${id}/cdp`).set(as(ANALISTA)).send(cdpJson({ totalBudget: 5_000_000 }));
    expect(saved.status).toBe(200);
    expect(saved.body.problems.map((p: { code: string }) => p.code)).toEqual(expect.arrayContaining(['SALDO_INSUFICIENTE', 'RESPALDO_SALDO']));
    const blocked = await post(ANALISTA, `/tray/requests/${id}/cdp/send-to-sign`, { signers: { PRESUPUESTO: sg.presupuesto, SUBDIRECCION: sg.subdireccion } });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('CDP_BLOQUEADO');
    expect(blocked.body.issues.map((p: { code: string }) => p.code)).toEqual(expect.arrayContaining(['SALDO_INSUFICIENTE', 'RESPALDO_SALDO']));
    expect((await detail(ANALISTA, id)).events.some((e: { action: string }) => e.action === 'CDP_BLOQUEADO')).toBe(true);
    expect(await prisma.auditEvent.count({ where: { action: 'cdp.blocked' } })).toBe(1);
    expect((await detail(ANALISTA, id)).status).toBe('PRESUPUESTO');
    // imputación fuera del catálogo y distribución que no cuadra
    await attach(ANALISTA, id, 'SALDO');
    const wrong = await http().put(`${API}/tray/requests/${id}/cdp`).set(as(ANALISTA)).send(cdpJson({ subtitle: '22', item: '04', assignment: '002', lines: [{ rbd: '1517', subsidy: 'SEP', name: 'Liceo', amount: 1_000_000 }] }));
    expect(wrong.body.problems.map((p: { code: string }) => p.code)).toEqual(expect.arrayContaining(['IMPUTACION_INCONSISTENTE', 'DISTRIBUCION_NO_CUADRA']));
    expect((await post(ANALISTA, `/tray/requests/${id}/cdp/send-to-sign`, { signers: { PRESUPUESTO: sg.presupuesto, SUBDIRECCION: sg.subdireccion } })).status).toBe(409);
  });
  it('se distribuye en dos fuentes, se asigna número y firma la misma persona en dos calidades, siempre a la vista', async () => {
    const sg = await configure();
    const id = await inPresupuesto();
    const lines = [{ rbd: '1517', subsidy: 'SEP', name: 'Liceo A', amount: 2_000_000 }, { rbd: '1525', subsidy: 'FAEP', name: 'Liceo B', amount: 2_760_000 }];
    const sent = await inSignature(id, sg, { lines });
    expect(sent.status).toBe('EN_FIRMA');
    expect(sent.cdp).toMatchObject({ number: 1, status: 'EN_FIRMA' }); // Presupuesto ve el certificado en firma
    expect((await detail(SOL, id)).cdp).toBeNull(); // el requirente aún no
    expect((await http().get(`${API}/requests/${id}/certificates/${(await prisma.cdp.findFirst({ where: { requestId: id } }))!.id}/pdf`).set(as(SOL))).status).toBe(404);
    const cdp = (await prisma.cdp.findFirst({ where: { requestId: id }, include: { lines: true } }))!;
    expect(cdp).toMatchObject({ number: 1, status: 'EN_FIRMA' });
    expect(cdp.lines).toHaveLength(2);
    expect(Number(cdp.finalBalance)).toBe(17_596_000 - 5_281_547 - 4_760_000);

    const e1 = await detail(ENC, id);
    expect(e1.signing).toMatchObject({ myTurn: true, signAs: 'Encargada de Presupuesto', position: 1, total: 2 });
    expect(e1.abilities.sign).toBe(true);
    expect((await sign(SOL, id, e1.signing.documentSha256)).status).toBe(403);
    expect((await sign(JEFE, id, e1.signing.documentSha256)).status).toBe(403);
    expect((await sign(ENC, id, 'a'.repeat(64))).body.code).toBe('DOCUMENTO_DISTINTO');
    expect((await http().get('/api/v1/me/pending').set(as(ENC))).body.items.some((i: { code: string }) => i.code === 'cdp_firmar')).toBe(true);

    const s1 = await sign(ENC, id, e1.signing.documentSha256);
    expect(s1.status).toBe(200);
    expect(s1.body.status).toBe('EN_FIRMA');
    expect(s1.body.signing).toMatchObject({ myTurn: true, signAs: 'Subdirectora de Planificación y Control de Gestión (s)', position: 2 });
    const s2 = await sign(ENC, id, e1.signing.documentSha256);
    expect(s2.status).toBe(200);
    expect(s2.body.status).toBe('EMITIDA');
    expect(s2.body.cdp).toMatchObject({ number: 1, status: 'EMITIDO' });
    const firmas = s2.body.events.filter((e: { action: string }) => e.action === 'FIRMA').map((e: { capacity: string; reason: string }) => `${e.capacity} | ${e.reason}`);
    expect(firmas[0]).toMatch(/^Firma como Encargada de Presupuesto \| Firma 1 de 2/);
    expect(firmas[1]).toMatch(/^Firma como Subdirectora de Planificación y Control de Gestión \(s\) \| Firma 2 de 2 \(la misma persona firma en otra calidad\)/);
    expect((await sign(ENC, id, e1.signing.documentSha256)).status).toBe(409); // nada más que firmar
    expect(await prisma.auditEvent.count({ where: { action: 'cdp.issued' } })).toBe(1);

    // el requirente descarga solo el certificado firmado
    const dl = await http().get(`${API}/requests/${id}/certificates/${cdp.id}/pdf?which=signed`).set(as(SOL)).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(dl.status).toBe(200);
    expect(dl.headers['content-type']).toMatch(/application\/pdf/);
    expect((dl.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    expect((await http().get(`${API}/requests/${id}/certificates/${cdp.id}/pdf?which=original`).set(as(SOL))).status).toBe(404);
    expect((await http().get(`${API}/requests/${id}/certificates/${cdp.id}/pdf?which=signed`).set(as(OTRO))).status).toBe(404);

    // verificación pública: muestra la calidad con que firmó cada firma
    const code = s2.body.signing.verificationCode as string;
    const v = await http().get(`/api/v1/public/verify/${code}`);
    expect(v.status).toBe(200);
    expect(v.body.document).toMatchObject({ kind: 'CDP', cdpStatus: 'Emitido', cdp: { number: 1, amount: 4_760_000 } });
    expect(v.body.signature.signers.map((s: { role: string }) => s.role)).toEqual(['Encargada de Presupuesto', 'Subdirectora de Planificación y Control de Gestión (s)']);
    expect(v.body.events.map((e: { label: string }) => e.label)).toEqual(expect.arrayContaining(['Certificado final generado para firma electrónica simple', 'Firmas completas: documento firmado']));
    expect(JSON.stringify(v.body)).not.toContain(ENC); // RUN siempre enmascarado
  });
  it('el libro lista los CDP, se filtra y se exporta sin fórmulas', async () => {
    const sg = await configure();
    const id = await inPresupuesto();
    await inSignature(id, sg, { activity: '=SUMA(A1:A2) licencias' });
    const sha = (await detail(ENC, id)).signing.documentSha256;
    await sign(ENC, id, sha);
    await sign(ENC, id, sha);
    const book = await http().get(`${API}/tray/book?status=EMITIDO`).set(as(ANALISTA));
    expect(book.body.total).toBe(1);
    expect(book.body.rows[0]).toMatchObject({ number: 1, program: 'P02', budgetFolio: '344', imputation: '29 07 001', actAmount: 4_760_000, statusLabel: 'Emitido' });
    expect((await http().get(`${API}/tray/book?status=ANULADO`).set(as(ANALISTA))).body.total).toBe(0);
    const csv = await http().get(`${API}/tray/book/export`).set(as(ANALISTA));
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain(`"'=SUMA(A1:A2) licencias"`);
    expect(csv.text).toContain('"Emitido"');
  });
  it('dos envíos simultáneos (a firma o de la solicitud) dejan uno solo', async () => {
    const sg = await configure();
    const id = await inPresupuesto();
    await post(ANALISTA, `/tray/requests/${id}/take`);
    await attach(ANALISTA, id, 'SALDO');
    await http().put(`${API}/tray/requests/${id}/cdp`).set(as(ANALISTA)).send(cdpJson());
    const body = { signers: { PRESUPUESTO: sg.presupuesto, SUBDIRECCION: sg.subdireccion } };
    const both = await Promise.all([post(ANALISTA, `/tray/requests/${id}/cdp/send-to-sign`, body), post(ANALISTA, `/tray/requests/${id}/cdp/send-to-sign`, body)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.signatureRequest.count({ where: { document: { case: { cdp: { requestId: id } } } } })).toBe(1);
    // envío de la solicitud
    const c = await http().post(`${API}/requests`).set(as(SOL)).send(formBody({ subsidy: 'REGULAR' }));
    await attach(SOL, c.body.id, 'BASES');
    const twice = await Promise.all([post(SOL, `/requests/${c.body.id}/submit`), post(SOL, `/requests/${c.body.id}/submit`)]);
    expect(twice.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await detail(SOL, c.body.id)).version).toBe(1);
  });
  it('el número no se repite dentro del año y del programa', async () => {
    const sg = await configure();
    const a = await inPresupuesto();
    await inSignature(a, sg);
    const b = await inPresupuesto();
    await post(ANALISTA, `/tray/requests/${b}/take`);
    await attach(ANALISTA, b, 'SALDO');
    await http().put(`${API}/tray/requests/${b}/cdp`).set(as(ANALISTA)).send(cdpJson());
    const dup = await post(ANALISTA, `/tray/requests/${b}/cdp/send-to-sign`, { number: 1, signers: { PRESUPUESTO: sg.presupuesto, SUBDIRECCION: sg.subdireccion } });
    expect(dup.status).toBe(409);
    expect(dup.body.issues.map((p: { code: string }) => p.code)).toContain('NUMERO_REPETIDO');
    expect((await http().get(`${API}/tray/next-number?program=P02&year=${YEAR}`).set(as(ANALISTA))).body.number).toBe(2);
  });
  it('quien hizo la solicitud no puede ser firmante de su certificado', async () => {
    const sg = await configure();
    const own = await post(ANALISTA, '/admin/signers', { userId: ID[SOL], slot: 'PRESUPUESTO', capacity: 'Profesional de Presupuesto' });
    const id = await inPresupuesto();
    await post(ANALISTA, `/tray/requests/${id}/take`);
    await attach(ANALISTA, id, 'SALDO');
    await http().put(`${API}/tray/requests/${id}/cdp`).set(as(ANALISTA)).send(cdpJson());
    const r = await post(ANALISTA, `/tray/requests/${id}/cdp/send-to-sign`, { signers: { PRESUPUESTO: own.body.id, SUBDIRECCION: sg.subdireccion } });
    expect(r.status).toBe(409);
    expect(r.body.issues.map((p: { code: string }) => p.code)).toContain('FIRMANTE_ES_REQUIRENTE');
  });
  it('un firmante puede devolver el certificado: vuelve a Presupuesto y el número se conserva', async () => {
    const sg = await configure();
    const id = await inPresupuesto();
    await inSignature(id, sg);
    const d = await detail(ENC, id);
    expect((await post(ENC, `/requests/${id}/decline`, { reason: 'corto' })).status).toBe(400);
    const back = await post(ENC, `/requests/${id}/decline`, { reason: 'El saldo informado no coincide con la consulta' });
    expect(back.body.status).toBe('PRESUPUESTO');
    expect(await prisma.cdp.findFirst({ where: { requestId: id } })).toMatchObject({ number: 1, status: 'BORRADOR' });
    expect((await sign(ENC, id, d.signing.documentSha256)).status).toBe(409);
    const again = await post(ANALISTA, `/tray/requests/${id}/cdp/send-to-sign`, { signers: { PRESUPUESTO: sg.presupuesto, SUBDIRECCION: sg.subdireccion } });
    expect(again.status).toBe(200);
    expect(await prisma.cdp.findFirst({ where: { requestId: id } })).toMatchObject({ number: 1, status: 'EN_FIRMA' });
    expect(await prisma.document.count({ where: { case: { cdp: { requestId: id } } } })).toBe(2);
  });
  it('rectificar conserva el certificado anterior hasta que el nuevo se emite; anular lo deja sin efecto', async () => {
    const sg = await configure();
    const id = await inPresupuesto();
    await inSignature(id, sg);
    const sha1 = (await detail(ENC, id)).signing;
    await sign(ENC, id, sha1.documentSha256);
    const done = await sign(ENC, id, sha1.documentSha256);
    const oldCode = done.body.signing.verificationCode as string;
    expect((await post(ANALISTA, `/tray/requests/${id}/cdp/replace`, { reason: 'Corrige el monto comprometido' })).body.status).toBe('PRESUPUESTO');
    expect((await http().get(`/api/v1/public/verify/${oldCode}`)).body.document.cdpStatus).toBe('Emitido'); // sigue vigente
    expect((await http().put(`${API}/tray/requests/${id}/cdp`).set(as(ANALISTA)).send(cdpJson({ committed: 5_000_000 }))).status).toBe(200);
    expect((await post(ANALISTA, `/tray/requests/${id}/cdp/send-to-sign`, { signers: { PRESUPUESTO: sg.presupuesto, SUBDIRECCION: sg.subdireccion } })).status).toBe(200);
    const sha2 = (await detail(ENC, id)).signing;
    expect(sha2.documentSha256).not.toBe(sha1.documentSha256);
    await sign(ENC, id, sha2.documentSha256);
    const fin = await sign(ENC, id, sha2.documentSha256);
    expect(fin.body.cdp).toMatchObject({ number: 2, status: 'EMITIDO', replacesId: expect.any(String) });
    const old = await http().get(`/api/v1/public/verify/${oldCode}`);
    expect(old.body.document.cdpStatus).toBe('Reemplazado por otro CDP');
    expect(old.body.signature.state).toBe('anulado');
    const book = await http().get(`${API}/tray/book`).set(as(ANALISTA));
    expect(book.body.rows.map((r: { number: number; status: string }) => `${r.number}:${r.status}`)).toEqual(['2:EMITIDO', '1:REEMPLAZADO']);
    // anulación
    expect((await post(ANALISTA, `/tray/requests/${id}/cdp/void`, { reason: 'Se desistió de la compra' })).body.status).toBe('ANULADA');
    expect((await http().get(`/api/v1/public/verify/${fin.body.signing.verificationCode}`)).body.document.cdpStatus).toBe('Anulado');
  });
});

describe('vista previa de los documentos', () => {
  const pdfOf = (r: { status: number; headers: Record<string, string>; body: Buffer }) => { expect(r.status).toBe(200); expect(r.headers['content-type']).toMatch(/application\/pdf/); expect(r.headers['content-disposition']).toMatch(/^inline/); expect(r.body.subarray(0, 5).toString()).toBe('%PDF-'); return r.body; };
  const binary = (req: request.Test) => req.buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
  it('el requirente ve la solicitud aunque el formulario esté a medias y sin guardar', async () => {
    const empty = pdfOf(await binary(http().post(`${API}/requests/preview`).set(as(SOL)).send({})));
    expect(empty.length).toBeGreaterThan(1500);
    const half = pdfOf(await binary(http().post(`${API}/requests/preview`).set(as(SOL)).send({ title: 'Compra de licencias', items: [{ quantity: 2, detail: 'Licencia', unitPrice: 1000 }, { quantity: 'mala' }] })));
    expect(half.length).toBeGreaterThan(empty.length);
    expect((await http().post(`${API}/requests/preview`).send({})).status).toBeGreaterThanOrEqual(401);
  });
  it('la solicitud guardada se ve en cualquier estado, solo por quien puede verla', async () => {
    const id = await submitted();
    pdfOf(await binary(http().get(`${API}/requests/${id}/preview`).set(as(SOL))));
    pdfOf(await binary(http().get(`${API}/requests/${id}/preview`).set(as(ANALISTA))));
    expect((await http().get(`${API}/requests/${id}/preview`).set(as(OTRO))).status).toBe(404);
    const draft = (await http().post(`${API}/requests`).set(as(SOL)).send(formBody())).body.id as string;
    pdfOf(await binary(http().get(`${API}/requests/${draft}/preview`).set(as(SOL))));
  });
  it('Presupuesto ve el certificado con lo que lleva el formulario, completo o no, y con el borrador guardado', async () => {
    await configure();
    const id = await inPresupuesto();
    expect((await post(ANALISTA, `/tray/requests/${id}/take`)).status).toBe(200);
    expect((await http().get(`${API}/requests/${id}/cdp/preview`).set(as(ANALISTA))).body.code).toBe('SIN_CDP');
    pdfOf(await binary(http().post(`${API}/requests/${id}/cdp/preview`).set(as(ANALISTA)).send({})));
    pdfOf(await binary(http().post(`${API}/requests/${id}/cdp/preview`).set(as(ANALISTA)).send({ activity: 'Licencias', actAmount: 'x', lines: [{ rbd: '1517', amount: 100 }] })));
    expect((await attach(ANALISTA, id, 'SALDO')).status).toBe(200);
    expect((await http().put(`${API}/tray/requests/${id}/cdp`).set(as(ANALISTA)).send(cdpJson())).status).toBe(200);
    pdfOf(await binary(http().get(`${API}/requests/${id}/cdp/preview`).set(as(ANALISTA))));
    expect((await http().post(`${API}/requests/${id}/cdp/preview`).set(as(SOL)).send({})).status).toBe(403);
    expect((await http().get(`${API}/requests/${id}/cdp/preview`).set(as(OTRO))).status).toBe(404);
  });
});