import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { addBusinessDays, computeRunDv } from '@slep/shared';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { NotifyService } from '../src/notifications/notify.service';
import { LEGAL_TEMPLATE_SEEDS } from '../src/legal/legal.templates';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const [PADMIN, JADMIN, ABOG, FISCAL, ACTUARIO, OTRO, LECTOR, INCULP, ESCUELA] = [30, 31, 32, 33, 34, 35, 36, 37, 38].map((i) => run(52000000 + i));
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const ID: Record<string, string> = {};
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const post = (who: string, path: string, body: object = {}) => http().post(`/api/v1${path}`).set(as(who)).send(body);
const get = (who: string, path: string) => http().get(`/api/v1${path}`).set(as(who));
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const NONE = new Set<string>();
const mk = async (r: string, name: string, roles: string[]) => { const u = await prisma.user.create({ data: { run: r, fullName: name, email: `${name.split(' ')[0].toLowerCase()}@ejemplo.invalid`, position: 'Analista', roles: { create: roles.map((role) => ({ role })) } } }); ID[r] = u.id; return u; };
const modulesOf = async (who: string) => (await get(who, '/me/modules')).body.map((m: { code: string }) => m.code);
const SUMARIO = (over: object = {}) => ({ type: 'SUMARIO', regime: 'P01', title: 'Sumario de prueba por hechos ficticios', subject: 'Hechos ficticios para pruebas', rexNumber: '4321', rexDate: today(), externalRef: 'ZCP-FICTICIO-1', fiscalId: ID[FISCAL], actuarioId: ID[ACTUARIO], ...over });
const newCase = async (over: object = {}, who = ABOG) => { const r = await post(who, '/legal/cases', SUMARIO(over)); expect(r.status).toBe(200); return r.body as { id: string; code: string }; };
const detail = async (who: string, id: string) => (await get(who, `/legal/cases/${id}`)).body;
const pdfBuffer = async (pages = 2) => { const d = await PDFDocument.create(); for (let i = 0; i < pages; i++) d.addPage(); return Buffer.from(await d.save()); };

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
  await prisma.$executeRawUnsafe('TRUNCATE "Holiday","user_sessions","AuditEvent","LegalFile","EvidenceFile","LegalDocumentVersion","LegalDocument","LegalTemplate","LegalEvent","LegalDeadline","LegalHearing","LegalParty","LegalAccess","LegalCase","LegalCounter","ModuleGrant","ModuleSetting","UserRole","OrgMembership","OrgUnit","User" CASCADE');
  await mk(PADMIN, 'Admin Plataforma', ['ADMIN_PLATAFORMA']);
  await mk(JADMIN, 'Jefa Juridica', ['JURIDICA_ADMIN', 'JURIDICA', 'FUNCIONARIO']);
  await mk(ABOG, 'Abogada Equipo', ['JURIDICA', 'FUNCIONARIO']);
  await mk(FISCAL, 'Fiscal Designado', ['FUNCIONARIO']);
  await mk(ACTUARIO, 'Actuaria Designada', ['FUNCIONARIO']);
  await mk(OTRO, 'Persona Ajena', ['FUNCIONARIO']);
  await mk(LECTOR, 'Persona Lectora', ['FUNCIONARIO']);
  await mk(INCULP, 'Persona Inculpada', ['FUNCIONARIO']);
  await mk(ESCUELA, 'Directora Escuela', ['ESTABLECIMIENTO']);
  expect((await post(PADMIN, '/legal-admin/defaults')).body.created).toBe(LEGAL_TEMPLATE_SEEDS.length);
  // Jurídica administra a su equipo: la abogada ve solo el submódulo de sumarios.
  expect((await post(JADMIN, '/legal-admin/team', { userId: ID[ABOG], modules: ['juridica_sumarios'] })).status).toBe(200);
});

describe('equipo y submódulos de Jurídica', () => {
  it('asigna el perfil genérico y habilita submódulos por persona', async () => {
    expect(await modulesOf(ABOG)).toEqual(expect.arrayContaining(['juridica_sumarios']));
    expect(await modulesOf(ABOG)).not.toContain('juridica_recursos');
    expect(await modulesOf(ABOG)).not.toContain('juridica_admin');
    expect(await modulesOf(OTRO)).not.toContain('juridica_sumarios');
    expect(await modulesOf(JADMIN)).toEqual(expect.arrayContaining(['juridica_sumarios', 'juridica_recursos', 'juridica_judicial', 'juridica_admin']));
    const roles = (await prisma.userRole.findMany({ where: { userId: ID[ABOG] } })).map((r) => r.role).sort();
    expect(roles).toEqual(['FUNCIONARIO', 'JURIDICA']);
    // Ampliar y reducir los submódulos de la persona.
    expect((await post(JADMIN, `/legal-admin/team/${ID[ABOG]}`, { modules: ['juridica_sumarios', 'juridica_recursos'] })).status).toBe(200);
    expect(await modulesOf(ABOG)).toContain('juridica_recursos');
    expect((await post(JADMIN, `/legal-admin/team/${ID[ABOG]}`, { modules: [] })).status).toBe(200);
    expect(await modulesOf(ABOG)).not.toContain('juridica_sumarios');
  });
  it('solo la administración de Jurídica gestiona el equipo; designar a otra administradora lo hace la plataforma', async () => {
    expect((await get(ABOG, '/legal-admin')).status).toBe(403);
    expect((await post(ABOG, '/legal-admin/team', { userId: ID[OTRO], modules: [] })).status).toBe(403);
    expect((await post(JADMIN, '/legal-admin/team', { userId: ID[OTRO], modules: [], admin: true })).status).toBe(403);
    expect((await post(PADMIN, '/legal-admin/team', { userId: ID[OTRO], modules: ['juridica_judicial'], admin: true })).status).toBe(200);
    expect(await modulesOf(OTRO)).toContain('juridica_admin');
    expect((await post(JADMIN, `/legal-admin/team/${ID[OTRO]}/remove`)).status).toBe(403);
    expect((await post(ABOG, '/legal-admin/team', { userId: ID[ESCUELA], modules: [] })).status).toBe(403);
    expect((await post(PADMIN, '/legal-admin/team', { userId: ID[ESCUELA], modules: [] })).status).toBe(400); // personal de establecimientos
  });
  it('apagar un submódulo lo cierra para todos y el personal de establecimientos no entra a Jurídica', async () => {
    expect((await post(JADMIN, '/legal-admin/modules/juridica_sumarios', { enabled: false })).status).toBe(200);
    expect((await get(ABOG, '/legal/cases?module=juridica_sumarios')).body.items).toEqual([]);
    expect((await post(ABOG, '/legal/cases', SUMARIO())).status).toBe(403);
    expect((await get(ESCUELA, '/legal/cases')).status).toBe(403);
  });
});

describe('expediente de sumario', () => {
  it('se abre con código, plazo de investigación en días hábiles y designaciones; es reservado', async () => {
    expect((await post(ABOG, '/legal/cases', SUMARIO({ regime: undefined }))).status).toBe(400); // el régimen es obligatorio
    expect((await post(OTRO, '/legal/cases', SUMARIO())).status).toBe(403);
    const c = await newCase();
    expect(c.code).toBe(`SUM-${today().slice(0, 4)}-001`);
    expect((await newCase()).code).toBe(`SUM-${today().slice(0, 4)}-002`);
    const d = await detail(ABOG, c.id);
    expect(d).toMatchObject({ stage: 'INSTRUCCION', regime: 'P01', rexNumber: '4321', reserved: true });
    expect(d.deadlines[0]).toMatchObject({ code: 'INVESTIGACION', days: 20, status: 'VIGENTE', dueDate: addBusinessDays(today(), 20, NONE) });
    expect(d.access.map((a: { role: string }) => a.role).sort()).toEqual(['ABOGADO', 'ACTUARIO', 'FISCAL']);
    // Lo ven quienes tienen una calidad; los demás reciben «no existe».
    expect((await get(FISCAL, `/legal/cases/${c.id}`)).status).toBe(200);
    expect((await get(OTRO, `/legal/cases/${c.id}`)).status).toBe(404);
    expect((await get(JADMIN, `/legal/cases/${c.id}`)).status).toBe(200);
    expect((await get(ABOG, '/legal/cases?module=juridica_sumarios')).body.items).toHaveLength(2);
    expect((await get(OTRO, '/legal/cases')).body.items).toEqual([]);
    // Quien se designa recibe el submódulo para poder entrar.
    expect(await modulesOf(FISCAL)).toContain('juridica_sumarios');
    expect(await modulesOf(FISCAL)).not.toContain('juridica_admin');
  });
  it('la investigación sumaria usa los plazos de su régimen', async () => {
    const c = await newCase({ type: 'INVESTIGACION_SUMARIA', regime: 'P02' });
    const d = await detail(ABOG, c.id);
    expect(c.code).toMatch(/^ISU-/);
    expect(d.deadlines[0]).toMatchObject({ code: 'INVESTIGACION', days: 5, dueDate: addBusinessDays(today(), 5, NONE) });
    expect(d.access.find((a: { userId: string }) => a.userId === ID[FISCAL]).role).toBe('INVESTIGADOR');
  });
  it('recorre las etapas con sus hitos y cada hito arranca o cumple los plazos que corresponden', async () => {
    const c = await newCase();
    const ms = (code: string, extra: object = {}) => post(FISCAL, `/legal/cases/${c.id}/milestones`, { code, date: today(), ...extra });
    expect((await ms('NOTIFICACION_INCULPADO')).body.deadlines.some((x: { code: string }) => x.code === 'RECUSACION')).toBe(true);
    let d = (await ms('CIERRE_INVESTIGACION')).body;
    expect(d.stage).toBe('ACUSACION');
    expect(d.deadlines.find((x: { code: string }) => x.code === 'INVESTIGACION').status).toBe('CUMPLIDO');
    expect(d.deadlines.find((x: { code: string }) => x.code === 'CARGOS')).toMatchObject({ days: 3, dueDate: addBusinessDays(today(), 3, NONE) });
    d = (await ms('FORMULACION_CARGOS')).body;
    const descargos = d.deadlines.find((x: { code: string; status: string }) => x.code === 'DESCARGOS' && x.status === 'VIGENTE');
    expect(descargos).toMatchObject({ days: 5, dueDate: addBusinessDays(today(), 5, NONE) });
    // Los descargos se pueden ampliar solo hasta 10 días hábiles.
    const limit = addBusinessDays(today(), 10, NONE);
    expect((await post(FISCAL, `/legal/cases/${c.id}/deadlines/${descargos.id}/extend`, { dueDate: addBusinessDays(today(), 11, NONE), reason: 'Solicitud del inculpado' })).status).toBe(409);
    expect((await post(FISCAL, `/legal/cases/${c.id}/deadlines/${descargos.id}/extend`, { dueDate: limit, reason: 'Solicitud del inculpado' })).status).toBe(200);
    d = await detail(FISCAL, c.id);
    expect(d.deadlines.find((x: { id: string }) => x.id === descargos.id)).toMatchObject({ dueDate: limit, originalDueDate: addBusinessDays(today(), 5, NONE), extended: true });
    d = (await ms('DESCARGOS_RECIBIDOS')).body;
    expect(d.deadlines.find((x: { code: string; status: string }) => x.code === 'VISTA' && x.status === 'VIGENTE')).toMatchObject({ days: 5 });
    expect((await ms('VISTA_FISCAL')).body.stage).toBe('RESOLUCION');
    expect((await ms('RESOLUCION_DIRECTOR')).body.stage).toBe('IMPUGNACION');
    expect((await ms('NOTIFICACION_RESOLUCION')).body.deadlines.find((x: { code: string }) => x.code === 'REPOSICION')).toMatchObject({ days: 5 });
    // Volver a investigar (el Director ordena nuevas diligencias) es un cambio de etapa con razón.
    expect((await post(FISCAL, `/legal/cases/${c.id}/stage`, { stage: 'INVESTIGACION', reason: 'Ordena nuevas diligencias' })).body.stage).toBe('INVESTIGACION');
    const closed = (await ms('TERMINO', { note: 'Resolución notificada y firme' })).body;
    expect(closed.stage).toBe('CERRADO');
    expect(closed.closedAt).toBeTruthy();
    expect(closed.deadlines.filter((x: { status: string }) => x.status === 'VIGENTE')).toHaveLength(0);
    expect((await ms('NOTIFICACION_INCULPADO')).status).toBe(409); // cerrado: no admite más
    const kinds = closed.events.map((e: { kind: string }) => e.kind);
    expect(kinds).toEqual(expect.arrayContaining(['APERTURA', 'HITO', 'PLAZO', 'ETAPA']));
  });
  it('valida las fechas de los hitos y que el hito exista', async () => {
    const c = await newCase();
    const ms = (code: string, date: string) => post(FISCAL, `/legal/cases/${c.id}/milestones`, { code, date });
    expect((await ms('NOPE', today())).status).toBe(400);
    expect((await ms('CIERRE_INVESTIGACION', '2999-01-01')).status).toBe(400);
    expect((await ms('CIERRE_INVESTIGACION', '2000-01-01')).status).toBe(400);
  });
  it('los feriados no cuentan como días hábiles', async () => {
    const t = today();
    const next = addBusinessDays(t, 1, NONE);
    await prisma.holiday.create({ data: { date: new Date(`${next}T00:00:00Z`), name: 'Feriado de prueba' } });
    const c = await newCase();
    expect((await detail(ABOG, c.id)).deadlines[0].dueDate).toBe(addBusinessDays(t, 20, new Set([next])));
    expect(addBusinessDays(t, 20, new Set([next]))).not.toBe(addBusinessDays(t, 20, NONE));
  });
});

describe('calidades y equipo del expediente', () => {
  it('cada calidad tiene sus atribuciones: conducir, trabajar o solo leer', async () => {
    const c = await newCase();
    expect((await post(ABOG, `/legal/cases/${c.id}/access`, { userId: ID[LECTOR], role: 'LECTOR' })).status).toBe(200);
    const ms = (who: string) => post(who, `/legal/cases/${c.id}/milestones`, { code: 'NOTIFICACION_INCULPADO', date: today() });
    expect((await ms(ACTUARIO)).status).toBe(403); // el actuario no conduce
    expect((await ms(LECTOR)).status).toBe(403);
    const party = { kind: 'TESTIGO', fullName: 'Testigo Ficticio', run: run(11111111), position: 'Docente' };
    expect((await post(LECTOR, `/legal/cases/${c.id}/parties`, party)).status).toBe(403);
    expect((await post(ACTUARIO, `/legal/cases/${c.id}/parties`, party)).status).toBe(200); // sí trabaja
    expect((await get(LECTOR, `/legal/cases/${c.id}`)).status).toBe(200);
    expect((await ms(FISCAL)).status).toBe(200);
    // Solo administra el equipo quien administra Jurídica o la abogada responsable.
    expect((await post(FISCAL, `/legal/cases/${c.id}/access`, { userId: ID[OTRO], role: 'COLABORADOR' })).status).toBe(403);
  });
  it('el cambio de fiscal conserva el historial, revoca lo anterior y quita el acceso', async () => {
    const c = await newCase();
    expect((await get(FISCAL, `/legal/cases/${c.id}`)).status).toBe(200);
    const r = await post(ABOG, `/legal/cases/${c.id}/access`, { userId: ID[OTRO], role: 'FISCAL', note: 'Nueva designación' });
    expect(r.status).toBe(200);
    const fiscales = r.body.access.filter((a: { role: string }) => a.role === 'FISCAL');
    expect(fiscales).toHaveLength(2);
    expect(fiscales.filter((a: { toAt: string | null }) => !a.toAt)).toHaveLength(1);
    expect(r.body.events.some((e: { body: string }) => /reemplazado\/a por Persona Ajena/.test(e.body))).toBe(true);
    expect((await get(FISCAL, `/legal/cases/${c.id}`)).status).toBe(404); // el anterior ya no lo ve
    expect(await modulesOf(FISCAL)).not.toContain('juridica_sumarios');
    expect((await get(OTRO, `/legal/cases/${c.id}`)).status).toBe(200);
    expect(await modulesOf(OTRO)).toContain('juridica_sumarios');
    // Terminar el acceso de alguien lo cierra con su razón.
    const acc = r.body.access.find((a: { userId: string; toAt: string | null }) => a.userId === ID[ACTUARIO] && !a.toAt);
    expect((await post(ABOG, `/legal/cases/${c.id}/access/${acc.id}/end`, { note: 'Rec' })).status).toBe(400);
    expect((await post(ABOG, `/legal/cases/${c.id}/access/${acc.id}/end`, { note: 'Termina su designación' })).status).toBe(200);
    expect((await get(ACTUARIO, `/legal/cases/${c.id}`)).status).toBe(404);
  });
  it('quien es inculpado no puede intervenir en el expediente', async () => {
    const c = await newCase();
    const p = await post(FISCAL, `/legal/cases/${c.id}/parties`, { kind: 'INCULPADO', fullName: 'Persona Inculpada', run: INCULP });
    expect(p.status).toBe(200);
    const r = await post(ABOG, `/legal/cases/${c.id}/access`, { userId: ID[INCULP], role: 'COLABORADOR' });
    expect(r.status).toBe(409);
    expect(r.body.message).toMatch(/no puede intervenir/);
    expect((await get(INCULP, `/legal/cases/${c.id}`)).status).toBe(404);
  });
});

describe('diligencias y notificaciones', () => {
  it('programa, reprograma con razón, registra la comparecencia y los intentos de notificación', async () => {
    const c = await newCase();
    const party = (await post(FISCAL, `/legal/cases/${c.id}/parties`, { kind: 'TESTIGO', fullName: 'Testigo Ficticio', position: 'Docente' })).body.id;
    const h = await post(FISCAL, `/legal/cases/${c.id}/hearings`, { partyId: party, kind: 'DECLARACION', modality: 'VIDEO', date: addBusinessDays(today(), 2, NONE), time: '10:30', place: 'Enlace de videoconferencia' });
    expect(h.status).toBe(200);
    const id = h.body.id;
    const at = (await detail(FISCAL, c.id)).hearings[0].scheduledAt as string;
    expect(new Date(at).getUTCMinutes()).toBe(30);
    expect((await post(FISCAL, `/legal/cases/${c.id}/hearings/${id}/reschedule`, { date: addBusinessDays(today(), 3, NONE), time: '11:00', reason: 'x' })).status).toBe(400);
    expect((await post(ACTUARIO, `/legal/cases/${c.id}/hearings/${id}/reschedule`, { date: addBusinessDays(today(), 3, NONE), time: '11:00', reason: 'La persona pidió otra fecha' })).status).toBe(200);
    let d = await detail(FISCAL, c.id);
    expect(d.hearings[0].status).toBe('REPROGRAMADA');
    expect(d.events.some((e: { body: string }) => /reprogramada .* La persona pidió otra fecha/.test(e.body))).toBe(true);
    expect((await post(FISCAL, `/legal/cases/${c.id}/hearings/${id}/result`, { status: 'NO_COMPARECE' })).status).toBe(400);
    expect((await post(FISCAL, `/legal/cases/${c.id}/hearings/${id}/result`, { status: 'NO_COMPARECE', note: 'No se conectó' })).status).toBe(200);
    expect((await post(FISCAL, `/legal/cases/${c.id}/hearings/${id}/reschedule`, { date: addBusinessDays(today(), 4, NONE), time: '09:00', reason: 'Nueva citación' })).status).toBe(200);
    // Notificación formal: la confirmación de agenda no cuenta; dos intentos infructuosos advierten.
    const n = (outcome: string) => post(FISCAL, `/legal/cases/${c.id}/notices`, { partyId: party, subject: 'Citación a declarar', via: 'PERSONAL', outcome });
    expect((await n('INFRUCTUOSA')).body.hint).toBeNull();
    expect((await n('INFRUCTUOSA')).body.hint).toMatch(/carta certificada/);
    d = await detail(FISCAL, c.id);
    expect(Object.values(d.failedNotices)).toEqual([2]);
  });
});

describe('documentos, versiones y foliación', () => {
  it('genera desde una plantilla, no permite finalizar con datos pendientes y numera las fojas', async () => {
    const c = await newCase({ actuarioId: undefined });
    const party = (await post(FISCAL, `/legal/cases/${c.id}/parties`, { kind: 'TESTIGO', fullName: 'Testigo Ficticio', run: run(11111111), position: 'Docente' })).body.id;
    const created = await post(FISCAL, `/legal/cases/${c.id}/documents`, { templateCode: 'acta_declaracion', partyId: party });
    expect(created.status).toBe(200);
    const doc = (await get(FISCAL, `/legal/cases/${c.id}/documents/${created.body.id}`)).body;
    expect(doc.content).toContain('Testigo Ficticio');
    expect(doc.content).toContain(c.code);
    expect(doc.content).toContain('Fiscal Designado');
    expect(doc.missing).toEqual(['actuario']); // sin actuario designado, queda pendiente
    const blocked = await post(FISCAL, `/legal/cases/${c.id}/documents/${created.body.id}/finalize`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('VARIABLES_PENDIENTES');
    expect((await post(ABOG, `/legal/cases/${c.id}/access`, { userId: ID[ACTUARIO], role: 'ACTUARIO' })).status).toBe(200);
    // Se completa a mano.
    expect((await post(FISCAL, `/legal/cases/${c.id}/documents/${created.body.id}`, { content: doc.content.replace('{{actuario}}', 'Actuaria Designada') })).body).toMatchObject({ version: 1, created: false });
    const fin = await post(FISCAL, `/legal/cases/${c.id}/documents/${created.body.id}/finalize`);
    expect(fin.status).toBe(200);
    expect(fin.body).toMatchObject({ version: 1, folioFrom: 1 });
    expect(fin.body.folioTo).toBeGreaterThanOrEqual(fin.body.folioFrom);
    const pdf = await get(FISCAL, `/legal/cases/${c.id}/documents/${created.body.id}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
    expect(Buffer.from(pdf.body).subarray(0, 4).toString()).toBe('%PDF');
    // La versión final no se edita: una corrección es una versión nueva y exige razón.
    const fix = (reason?: string) => post(FISCAL, `/legal/cases/${c.id}/documents/${created.body.id}`, { content: `${doc.content.replace('{{actuario}}', 'Actuaria Designada')}\nRectificación: se corrige el lugar.`, reason });
    expect((await fix()).status).toBe(400);
    expect((await fix('Se corrige el lugar de la diligencia')).body).toMatchObject({ version: 2, created: true });
    const d1 = await detail(FISCAL, c.id);
    expect(d1.documents[0]).toMatchObject({ currentVersion: 2, status: 'BORRADOR' });
    expect(d1.documents[0].versions.map((v: { version: number; status: string }) => `${v.version}:${v.status}`)).toEqual(['2:BORRADOR', '1:FINAL']);
    const fin2 = await post(FISCAL, `/legal/cases/${c.id}/documents/${created.body.id}/finalize`);
    expect(fin2.body.folioFrom).toBe(fin.body.folioTo + 1);
    // La versión 1 sigue disponible y verificable.
    expect((await get(FISCAL, `/legal/cases/${c.id}/documents/${created.body.id}/pdf?version=1`)).status).toBe(200);
    const idx = (await detail(FISCAL, c.id)).index;
    expect(idx.map((i: { folioFrom: number }) => i.folioFrom)).toEqual([1, fin.body.folioTo + 1]);
    expect((await post(LECTOR, `/legal/cases/${c.id}/documents`, { templateCode: 'portada' })).status).toBe(404);
  });
  it('guarda el texto con formato saneado, lo dibuja en el PDF y convierte los textos antiguos', async () => {
    const c = await newCase();
    const created = await post(FISCAL, `/legal/cases/${c.id}/documents`, { title: 'Acta con formato' });
    const id = created.body.id;
    const dirty = '<h2 style="text-align:center;color:red">Acta de prueba</h2><p>Primero <strong>importante</strong>, luego <em>énfasis</em> y <u>subrayado</u> <script>alert(1)</script>con texto suficiente para el documento.</p><ul><li><p>Uno</p></li><li><p>Dos</p></li></ul><ol><li><p>Paso</p></li></ol><blockquote><p>Cita textual</p></blockquote><hr><p onclick="x()">Cierre &amp; firma</p>texto suelto';
    expect((await post(FISCAL, `/legal/cases/${c.id}/documents/${id}`, { content: dirty })).status).toBe(200);
    const saved = (await get(FISCAL, `/legal/cases/${c.id}/documents/${id}`)).body.content as string;
    expect(saved).toContain('<h2 style="text-align: center">Acta de prueba</h2>');
    expect(saved).toContain('<strong>importante</strong>');
    expect(saved).not.toMatch(/script|onclick|color:red|alert/);
    expect(saved).toContain('<p>Cierre &amp; firma</p><p>texto suelto</p>');
    const fin = await post(FISCAL, `/legal/cases/${c.id}/documents/${id}/finalize`);
    expect(fin.status).toBe(200);
    const pdf = await get(FISCAL, `/legal/cases/${c.id}/documents/${id}/pdf`).buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (x: Buffer) => chunks.push(x)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    const loaded = await PDFDocument.load(pdf.body as Buffer);
    expect(loaded.getPageCount()).toBe(fin.body.folioTo - fin.body.folioFrom + 1);
    const text = (pdf.body as Buffer).toString('latin1');
    expect(text).toContain('%PDF');
    expect(text).toMatch(/Helvetica-Bold/);
    expect(text).toMatch(/Helvetica-Oblique/);
    // Un documento antiguo, en texto plano, se abre como HTML y se puede finalizar.
    const old = await prisma.legalDocument.create({ data: { caseId: c.id, title: 'Antiguo', createdById: ID[FISCAL], versions: { create: { version: 1, content: 'ACTA ANTIGUA\nPrimera línea & más texto del acta antigua.\n\nSegunda línea del documento.', createdById: ID[FISCAL] } } } });
    const o = (await get(FISCAL, `/legal/cases/${c.id}/documents/${old.id}`)).body;
    expect(o.content).toBe('<p><strong>ACTA ANTIGUA</strong></p><p>Primera línea &amp; más texto del acta antigua.</p><p></p><p>Segunda línea del documento.</p>');
    expect((await post(FISCAL, `/legal/cases/${c.id}/documents/${old.id}/finalize`)).status).toBe(200);
    // Los datos del expediente entran escapados: un nombre con «<» o «&» no rompe el documento.
    await post(FISCAL, `/legal/cases/${c.id}/parties`, { kind: 'TESTIGO', fullName: 'Testigo <b>& Cía', position: 'Docente' });
    const party = (await detail(FISCAL, c.id)).parties[0].id;
    const withParty = await post(FISCAL, `/legal/cases/${c.id}/documents`, { templateCode: 'citacion_declarar', partyId: party });
    const html = (await get(FISCAL, `/legal/cases/${c.id}/documents/${withParty.body.id}`)).body.content as string;
    expect(html).toContain('Testigo &lt;b&gt;&amp; Cía');
    expect(html).not.toContain('<b>');
  });  it('las plantillas solo se ofrecen al tipo de expediente que corresponde y su edición sube la versión sin tocar lo ya generado', async () => {
    const c = await newCase();
    expect((await post(FISCAL, `/legal/cases/${c.id}/documents`, { templateCode: 'escrito_judicial' })).status).toBe(400);
    const d = await detail(FISCAL, c.id);
    expect(d.templates.map((t: { code: string }) => t.code)).toContain('citacion_declarar');
    expect(d.templates.map((t: { code: string }) => t.code)).not.toContain('escrito_judicial');
    const doc = await post(FISCAL, `/legal/cases/${c.id}/documents`, { templateCode: 'portada' });
    const tpl = (await get(JADMIN, '/legal-admin/templates')).body.find((t: { code: string }) => t.code === 'portada');
    expect((await post(JADMIN, `/legal-admin/templates/${tpl.id}`, { name: tpl.name, folder: tpl.folder, types: tpl.types, body: `${tpl.body}\nTexto nuevo de la plantilla`, active: true })).status).toBe(200);
    expect((await get(JADMIN, '/legal-admin/templates')).body.find((t: { code: string }) => t.code === 'portada').version).toBe(2);
    expect((await get(FISCAL, `/legal/cases/${c.id}/documents/${doc.body.id}`)).body.content).not.toContain('Texto nuevo');
    expect((await post(ABOG, '/legal-admin/templates', { code: 'x_y', name: 'No', types: ['SUMARIO'], body: 'Texto suficiente para plantilla' })).status).toBe(403);
  });
});

describe('archivos y bitácora', () => {
  it('foliá los PDF, valida el formato y verifica la integridad al descargar', async () => {
    const c = await newCase();
    const up = (buf: Buffer, name: string) => http().post(`/api/v1/legal/cases/${c.id}/files`).set(as(FISCAL)).field('title', 'Denuncia recibida').field('kind', 'ANTECEDENTE').attach('file', buf, name);
    const a = await up(await pdfBuffer(3), 'denuncia.pdf');
    expect(a.status).toBe(200);
    const b = await up(await pdfBuffer(2), 'anexo.pdf');
    expect(b.status).toBe(200);
    expect((await up(Buffer.from('texto plano no permitido'), 'x.txt')).status).toBe(400);
    const d = await detail(FISCAL, c.id);
    expect(d.files.map((f: { folioFrom: number; folioTo: number }) => [f.folioFrom, f.folioTo])).toEqual([[1, 3], [4, 5]]);
    const dl = await get(FISCAL, `/legal/cases/${c.id}/files/${a.body.id}`);
    expect(dl.status).toBe(200);
    expect((await get(OTRO, `/legal/cases/${c.id}/files/${a.body.id}`)).status).toBe(404);
    expect((await get(LECTOR, `/legal/cases/${c.id}/files/${a.body.id}`)).status).toBe(404);
    // Cada descarga queda en la auditoría.
    expect(await prisma.auditEvent.count({ where: { action: 'legal.file.download' } })).toBe(1);
  });
});

describe('pendientes', () => {
  it('avisa los plazos por vencer y las diligencias de hoy solo a quienes intervienen', async () => {
    const c = await newCase();
    expect((await post(FISCAL, `/legal/cases/${c.id}/deadlines`, { label: 'Entrega de informe', startDate: today(), dueDate: today() })).status).toBe(200);
    await post(FISCAL, `/legal/cases/${c.id}/hearings`, { kind: 'DECLARACION', modality: 'PRESENCIAL', date: today(), time: '15:00', place: 'Oficina' });
    const mine = (await get(FISCAL, '/me/pending')).body.items.map((i: { code: string }) => i.code);
    expect(mine).toEqual(expect.arrayContaining(['juridica_plazos', 'juridica_diligencias']));
    expect((await get(OTRO, '/me/pending')).body.items.map((i: { code: string }) => i.code)).not.toContain('juridica_plazos');
    const list = (await get(FISCAL, '/legal/cases')).body.items[0];
    expect(list.next).toMatchObject({ label: 'Entrega de informe', state: 'HOY' });
  });
});

describe('descargos, recursos y procesos judiciales', () => {
  it('cada submódulo atiende sus tipos y exige estar habilitado', async () => {
    const rec = { type: 'RECURSO', title: 'Recurso de reposición ficticio', rexNumber: '88', rexDate: today() };
    expect((await post(ABOG, '/legal/cases', rec)).status).toBe(403); // la abogada no tiene ese submódulo
    expect((await post(JADMIN, `/legal-admin/team/${ID[ABOG]}`, { modules: ['juridica_sumarios', 'juridica_recursos', 'juridica_judicial'] })).status).toBe(200);
    const r = await post(ABOG, '/legal/cases', rec);
    expect(r.status).toBe(200);
    const d = await detail(ABOG, r.body.id);
    expect(r.body.code).toMatch(/^REC-/);
    expect(d.stage).toBe('RECEPCION');
    expect(d.deadlines[0]).toMatchObject({ code: 'PLAZO_RECURSO', days: 5, provisional: true });
    expect(d.templates.map((t: { code: string }) => t.code)).toEqual(expect.arrayContaining(['resolucion_recurso', 'oficio_respuesta', 'constancia_recepcion']));
    const m = await post(ABOG, `/legal/cases/${r.body.id}/milestones`, { code: 'RECURSO_PRESENTADO', date: today() });
    expect(m.body.stage).toBe('ADMISIBILIDAD');
    expect(m.body.deadlines.find((x: { code: string }) => x.code === 'PLAZO_RECURSO').status).toBe('CUMPLIDO');
    const des = await post(ABOG, '/legal/cases', { type: 'DESCARGOS', title: 'Descargos ficticios', rexDate: today() });
    expect(des.body.code).toMatch(/^DES-/);
    const jud = await post(ABOG, '/legal/cases', { type: 'JUDICIAL', title: 'Causa ficticia', externalRef: 'RIT O-1-2026' });
    expect(jud.body.code).toMatch(/^JUD-/);
    const dj = await detail(ABOG, jud.body.id);
    expect(dj.deadlines).toEqual([]);
    expect(dj.templates.map((t: { code: string }) => t.code)).toEqual(expect.arrayContaining(['escrito_judicial', 'oficio_tribunal', 'informe_juridico']));
    // Por módulo: el listado de recursos no mezcla sumarios.
    await newCase();
    expect((await get(ABOG, '/legal/cases?module=juridica_recursos')).body.items.map((i: { type: string }) => i.type).sort()).toEqual(['DESCARGOS', 'RECURSO']);
    expect((await get(ABOG, '/legal/cases?module=juridica_sumarios')).body.items.map((i: { type: string }) => i.type)).toEqual(['SUMARIO']);
  });
  it('un plazo manual por días hábiles o por fecha, y cancelar exige razón', async () => {
    const jud = (await post(JADMIN, '/legal/cases', { type: 'JUDICIAL', title: 'Causa ficticia', abogadoId: ID[ABOG] })).body;
    const add = (b: object) => post(ABOG, `/legal/cases/${jud.id}/deadlines`, b);
    expect((await add({ label: 'Contestar demanda', startDate: today(), days: 10 })).body.dueDate).toBe(addBusinessDays(today(), 10, NONE));
    expect((await add({ label: 'Ambos', startDate: today(), days: 3, dueDate: today() })).status).toBe(400);
    const d = (await detail(ABOG, jud.id)).deadlines[0];
    expect((await post(ABOG, `/legal/cases/${jud.id}/deadlines/${d.id}/close`, { status: 'CANCELADO' })).status).toBe(400);
    expect((await post(ABOG, `/legal/cases/${jud.id}/deadlines/${d.id}/close`, { status: 'CUMPLIDO' })).status).toBe(200);
    expect((await post(ABOG, `/legal/cases/${jud.id}/deadlines/${d.id}/close`, { status: 'CUMPLIDO' })).status).toBe(409);
  });
});
