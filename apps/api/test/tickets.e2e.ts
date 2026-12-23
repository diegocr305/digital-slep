import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { DEFAULT_WINDOWS, addBusinessMinutes } from '../src/tickets/business-time';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const ADMIN = run(64000001), AGENT = run(64000002), AGENT2 = run(64000003), FUNC = run(64000004), FUNC2 = run(64000005), INFRA = run(64000006);
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const PDF = Buffer.from('%PDF-1.4\n%%EOF');
let catTi: string, catInfra: string, queueTi: string;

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
  await prisma.$executeRawUnsafe('TRUNCATE "Holiday","user_sessions","AuditEvent","TicketEntry","Ticket","TicketAgent","TicketCategory","TicketQueue","TicketCounter","EvidenceFile","Asset","ModuleGrant","ModuleSetting","UserRole","OrgMembership","OrgUnit","User" CASCADE');
  const mk = (r: string, fullName: string, role: 'ADMIN_PLATAFORMA' | 'FUNCIONARIO') => prisma.user.create({ data: { run: r, fullName, roles: { create: { role } } } });
  await mk(ADMIN, 'Admin Plataforma', 'ADMIN_PLATAFORMA');
  const a1 = await mk(AGENT, 'Agente TI Uno', 'FUNCIONARIO');
  const a2 = await mk(AGENT2, 'Agente TI Dos', 'FUNCIONARIO');
  await mk(FUNC, 'Funcionaria Solicitante', 'FUNCIONARIO');
  await mk(FUNC2, 'Otra Funcionaria', 'FUNCIONARIO');
  const ag3 = await mk(INFRA, 'Agente Infraestructura', 'FUNCIONARIO');
  expect((await http().post('/api/v1/ticket-admin/defaults').set(as(ADMIN))).status).toBe(200);
  const qs = await prisma.ticketQueue.findMany({ include: { categories: true } });
  const ti = qs.find((q) => q.code === 'TI')!;
  // Las colas sugeridas ahora son solo TI: Infraestructura se crea aparte para probar la derivación entre colas.
  const infra = await prisma.ticketQueue.create({ data: { code: 'INFRA', name: 'Infraestructura', categories: { create: { name: 'Reparación o mantención', priority: 'MEDIA', slaHours: 120, useOwnSla: true } } }, include: { categories: true } });
  queueTi = ti.id;
  catTi = ti.categories.find((c) => c.name === 'Equipo con falla')!.id;
  catInfra = infra.categories.find((c) => c.name === 'Reparación o mantención')!.id;
  for (const u of [a1, a2]) await prisma.ticketAgent.create({ data: { queueId: ti.id, userId: u.id } });
  await prisma.ticketAgent.create({ data: { queueId: infra.id, userId: ag3.id } });
});

const create = (who: string, over: Record<string, string> = {}, file?: Buffer) => {
  const r = http().post('/api/v1/tickets').set(as(who));
  for (const [k, v] of Object.entries({ categoryId: catTi, title: 'Mi notebook no enciende', description: 'Desde ayer no prende ni con el cargador.', ...over })) r.field(k, v);
  return file ? r.attach('file', file, 'foto.pdf') : r;
};
const act = (who: string, id: string, body: object) => http().post(`/api/v1/tickets/${id}/actions`).set(as(who)).send(body);
const comment = (who: string, id: string, body: string, internal = false) => http().post(`/api/v1/tickets/${id}/comments`).set(as(who)).field('body', body).field('internal', String(internal));
const get = (who: string, id: string) => http().get(`/api/v1/tickets/${id}`).set(as(who));

describe('Solicitar y seguir', () => {
  it('cualquier persona crea un ticket con código correlativo y plazo según la categoría', async () => {
    const a = await create(FUNC);
    const b = await create(FUNC2);
    expect(a.status).toBe(200);
    expect(a.body.code).toMatch(/^MA-\d{4}-0001$/);
    expect(b.body.code).toMatch(/-0002$/);
    const t = await prisma.ticket.findUniqueOrThrow({ where: { id: a.body.id } });
    expect(t).toMatchObject({ status: 'NUEVO', priority: 'ALTA', requesterId: (await prisma.user.findUniqueOrThrow({ where: { run: FUNC } })).id });
    // Prioridad alta: 8 horas hábiles (480 min) según la política provisoria, contadas en horario de atención de TI.
  const cal = { windows: new Map(DEFAULT_WINDOWS), holidays: new Set<string>() };
  expect(t.slaDueAt.getTime()).toBe(addBusinessMinutes(t.createdAt, 480, cal).getTime());
  expect(t.firstResponseDueAt!.getTime()).toBe(addBusinessMinutes(t.createdAt, 60, cal).getTime());
  });
  it('valida categoría y datos mínimos', async () => {
    expect((await create(FUNC, { categoryId: '00000000-0000-4000-8000-000000000000' })).status).toBe(400);
    expect((await create(FUNC, { title: 'x' })).status).toBe(400);
    expect((await create(FUNC, { description: 'corta' })).status).toBe(400);
  });
  it('guarda el adjunto y solo lo descarga quien ve el ticket', async () => {
    const r = await create(FUNC, {}, PDF);
    const d = (await get(FUNC, r.body.id)).body;
    const att = d.entries.find((e: { evidence: unknown }) => e.evidence);
    expect(att.evidence.filename).toBe('foto.pdf');
    expect((await http().get(`/api/v1/tickets/${r.body.id}/evidence/${att.evidence.id}`).set(as(FUNC))).status).toBe(200);
    expect((await http().get(`/api/v1/tickets/${r.body.id}/evidence/${att.evidence.id}`).set(as(AGENT))).status).toBe(200);
    expect((await http().get(`/api/v1/tickets/${r.body.id}/evidence/${att.evidence.id}`).set(as(FUNC2))).status).toBe(404);
    expect((await create(FUNC, {}, Buffer.from('MZ ejecutable'))).status).toBe(400);
  });
  it('acepta varias evidencias a la vez (captura, PDF y video corto) y las deja como mensajes del ticket', async () => {
    const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
    const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(200)]);
    const send = (who: string, ...files: [string, Buffer, string][]) => { const r = http().post('/api/v1/tickets').set(as(who)).field('categoryId', catTi).field('title', 'Pantalla con error').field('description', 'Adjunto captura y video del error.'); for (const [f, b, n] of files) r.attach(f, b, n); return r; };
    const ok = await send(FUNC, ['files', PNG, 'captura.png'], ['files', PDF, 'informe.pdf'], ['files', MP4, 'error.mp4']);
    expect(ok.status).toBe(200);
    const d = (await get(FUNC, ok.body.id)).body;
    expect(d.entries.filter((e: { evidence: unknown }) => e.evidence).map((e: { evidence: { filename: string } }) => e.evidence.filename).sort()).toEqual(['captura.png', 'error.mp4', 'informe.pdf']);
    const video = d.entries.find((e: { evidence?: { filename: string } }) => e.evidence?.filename === 'error.mp4');
    const dl = await http().get(`/api/v1/tickets/${ok.body.id}/evidence/${video.evidence.id}`).set(as(FUNC));
    expect(dl.status).toBe(200);
    expect(dl.headers['content-type']).toBe('video/mp4');
    // más de 5, una foto HEIC o un archivo no permitido: se rechaza todo el envío y no queda nada guardado
    const before = await prisma.evidenceFile.count();
    expect((await send(FUNC, ...Array.from({ length: 6 }, (_, i) => ['files', PNG, `c${i}.png`] as [string, Buffer, string]))).status).toBeGreaterThanOrEqual(400);
    const heic = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), Buffer.alloc(64)]);
    expect((await send(FUNC, ['files', PNG, 'ok.png'], ['files', heic, 'foto.heic'])).status).toBe(400);
    expect((await send(FUNC, ['files', PNG, 'ok.png'], ['files', Buffer.from('MZ ejecutable'), 'virus.exe'])).status).toBe(400);
    expect(await prisma.evidenceFile.count()).toBe(before);
    // también al comentar: varias evidencias, cada una queda como mensaje
    const c = await http().post(`/api/v1/tickets/${ok.body.id}/comments`).set(as(FUNC)).field('body', 'Más pruebas').attach('files', PNG, 'otra.png').attach('files', MP4, 'otro.mp4');
    expect(c.status).toBe(200);
    const after = (await get(FUNC, ok.body.id)).body.entries.filter((e: { evidence: unknown }) => e.evidence);
    expect(after).toHaveLength(5);
  });
  it('cada persona ve solo lo suyo', async () => {
    const r = await create(FUNC);
    expect((await get(FUNC2, r.body.id)).status).toBe(404);
    expect((await http().get('/api/v1/tickets/mine').set(as(FUNC))).body.total).toBe(1);
    expect((await http().get('/api/v1/tickets/mine').set(as(FUNC2))).body.total).toBe(0);
    expect((await http().get('/api/v1/tickets/queue').set(as(FUNC))).status).toBe(403);
  });
});

describe('Atención por la cola', () => {
  it('la cola solo muestra los tickets de las colas que atiende cada agente', async () => {
    await create(FUNC);
    await create(FUNC, { categoryId: catInfra, title: 'Gotera en oficina 3', description: 'Cae agua del techo cuando llueve.' });
    const ti = (await http().get('/api/v1/tickets/queue').set(as(AGENT))).body;
    expect(ti.total).toBe(1);
    expect(ti.data[0].queue).toMatch(/TI/);
    const infra = (await http().get('/api/v1/tickets/queue').set(as(INFRA))).body;
    expect(infra.data[0].queue).toBe('Infraestructura');
    expect((await http().get('/api/v1/tickets/queue').set(as(ADMIN))).body.total).toBe(2);
  });
  it('tomar, esperar respuesta, resolver y confirmar', async () => {
    const id = (await create(FUNC)).body.id;
    expect((await act(FUNC, id, { action: 'take' })).status).toBe(403);
    const taken = await act(AGENT, id, { action: 'take' });
    expect(taken.body).toMatchObject({ status: 'EN_CURSO', assignee: 'Agente TI Uno' });
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id } })).firstResponseAt).not.toBeNull();

    expect((await act(AGENT, id, { action: 'status', status: 'EN_ESPERA' })).status).toBe(400); // sin nota
    expect((await act(AGENT, id, { action: 'status', status: 'EN_ESPERA', note: '¿Qué luz muestra el cargador?' })).body.status).toBe('EN_ESPERA');
    expect((await comment(FUNC, id, 'Una luz verde fija.')).status).toBe(200); // al responder vuelve a En curso
    expect((await get(FUNC, id)).body.status).toBe('EN_CURSO');

    const res = await act(AGENT, id, { action: 'status', status: 'RESUELTO', note: 'Se reemplazó el cargador.' });
    expect(res.body.status).toBe('RESUELTO');
    expect(res.body.abilities).toMatchObject({ comment: true, close: true });
    expect((await act(FUNC2, id, { action: 'confirm' })).status).toBe(404);
    const done = await act(FUNC, id, { action: 'confirm', rating: 5, comment: 'Rápido' });
    expect(done.body).toMatchObject({ status: 'CERRADO', rating: 5 });
    expect((await comment(FUNC, id, 'Gracias')).status).toBe(400); // cerrado
    expect((await act(AGENT, id, { action: 'status', status: 'EN_CURSO' })).status).toBe(409);
  });
  it('el solicitante puede reabrir una solicitud resuelta', async () => {
    const id = (await create(FUNC)).body.id;
    await act(AGENT, id, { action: 'status', status: 'RESUELTO', note: 'Listo, reiniciado.' });
    expect((await act(FUNC, id, { action: 'reopen', note: 'xx' })).status).toBe(400);
    const r = await act(FUNC, id, { action: 'reopen', note: 'Sigue sin encender.' });
    expect(r.body.status).toBe('EN_CURSO');
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id } })).resolvedAt).toBeNull();
  });
  it('fusiona un ticket duplicado en otro: se cierra, deja nota interna en el destino y se puede reabrir', async () => {
    const a = (await create(FUNC)).body;
    const b = (await create(FUNC2, { title: 'Lo mismo, otra vez' })).body;
    expect((await act(FUNC2, b.id, { action: 'merge', targetCode: a.code })).status).toBe(403); // solo quien atiende la cola
    expect((await act(AGENT, b.id, { action: 'merge', targetCode: b.code })).status).toBe(400); // consigo misma
    expect((await act(AGENT, b.id, { action: 'merge', targetCode: 'MA-2000-9999' })).status).toBe(400); // no existe
    const m = await act(AGENT, b.id, { action: 'merge', targetCode: a.code.toLowerCase(), note: 'Es la misma falla de la sala 3.' });
    expect(m.status).toBe(200);
    expect(m.body).toMatchObject({ status: 'CERRADO', mergedInto: { code: a.code } });
    // quien pidió la duplicada ve el aviso, pero no accede al ticket destino
    const mine = (await get(FUNC2, b.id)).body;
    expect(mine.entries.some((e: { body: string }) => e.body.includes(`se unió a ${a.code}`))).toBe(true);
    expect(mine.mergedInto.id).toBeNull();
    expect((await get(FUNC2, a.id)).status).toBe(404);
    // el destino registra la fusión solo para quienes atienden
    const dest = (await get(AGENT, a.id)).body;
    expect(dest.mergedFrom.map((x: { code: string }) => x.code)).toEqual([b.code]);
    expect(dest.entries.some((e: { kind: string; body: string }) => e.kind === 'INTERNAL' && e.body.includes(b.code) && e.body.includes('Lo mismo, otra vez'))).toBe(true);
    expect((await get(FUNC, a.id)).body.entries.some((e: { body: string }) => e.body.includes(b.code))).toBe(false);
    // no se fusiona en un ticket cerrado
    const c = (await create(FUNC2)).body;
    expect((await act(AGENT, c.id, { action: 'merge', targetCode: b.code })).status).toBe(409);
    // quien pidió la duplicada puede reabrirla si no era lo mismo
    const re = await act(FUNC2, b.id, { action: 'reopen', note: 'No era lo mismo: es otro equipo.' });
    expect(re.status).toBe(200);
    expect(re.body.status).toBe('EN_CURSO');
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: b.id } })).mergedIntoId).toBeNull();
    expect((await get(AGENT, a.id)).body.mergedFrom).toEqual([]);
  });
  it('asignar solo a quien atiende la cola', async () => {
    const id = (await create(FUNC)).body.id;
    const other = (await prisma.user.findUniqueOrThrow({ where: { run: INFRA } })).id;
    expect((await act(AGENT, id, { action: 'assign', userId: other })).status).toBe(400);
    const two = (await prisma.user.findUniqueOrThrow({ where: { run: AGENT2 } })).id;
    const r = await act(AGENT, id, { action: 'assign', userId: two });
    expect(r.body).toMatchObject({ status: 'EN_CURSO', assignee: 'Agente TI Dos' });
  });
  it('derivar a otra cola reinicia la asignación y el plazo', async () => {
    const id = (await create(FUNC)).body.id;
    await act(AGENT, id, { action: 'take' });
    const r = await act(AGENT, id, { action: 'transfer', categoryId: catInfra, note: 'Es una falla eléctrica del edificio' });
    expect(r.body).toMatchObject({ status: 'NUEVO', assignee: null, queue: 'Infraestructura' });
    expect((await get(AGENT, id)).status).toBe(404); // ya no atiende esa cola
    expect((await get(INFRA, id)).status).toBe(200);
  });
  it('las notas internas no las ve quien solicita', async () => {
    const id = (await create(FUNC)).body.id;
    expect((await comment(FUNC, id, 'nota', true)).status).toBe(403);
    expect((await comment(AGENT, id, 'Revisar garantía antes de cambiar', true)).status).toBe(200);
    expect((await comment(AGENT, id, 'Estamos revisando su caso.')).status).toBe(200);
    const mine = (await get(FUNC, id)).body.entries.map((e: { body: string }) => e.body);
    const answer = mine.find((b: string) => b.startsWith('Estamos revisando su caso.'));
    expect(answer).toBeTruthy();
    expect(answer).toContain('--\nAgente TI Uno'); // la respuesta pública de quien atiende lleva su firma
    expect(mine).not.toContain('Revisar garantía antes de cambiar');
    expect((await get(AGENT, id)).body.entries.map((e: { body: string }) => e.body)).toContain('Revisar garantía antes de cambiar');
  });
  it('cancelar: solo quien solicita y mientras esté abierto', async () => {
    const id = (await create(FUNC)).body.id;
    expect((await act(AGENT, id, { action: 'cancel' })).status).toBe(403);
    expect((await act(FUNC, id, { action: 'cancel', note: 'Ya lo resolví' })).body.status).toBe('CANCELADO');
    expect((await act(FUNC, id, { action: 'cancel' })).status).toBe(409);
  });
  it('el resumen cuenta lo pendiente de cada rol', async () => {
    const id = (await create(FUNC)).body.id;
    await create(FUNC2);
    const agent = (await http().get('/api/v1/tickets/summary').set(as(AGENT))).body;
    expect(agent).toMatchObject({ agent: true, queueNew: 2 });
    await act(AGENT, id, { action: 'status', status: 'RESUELTO', note: 'Resuelto el problema.' });
    expect((await http().get('/api/v1/tickets/summary').set(as(FUNC))).body).toMatchObject({ agent: false, mineOpen: 1, waitingOnMe: 1 });
  });
  it('marca los vencidos', async () => {
    const id = (await create(FUNC)).body.id;
    await prisma.ticket.update({ where: { id }, data: { slaDueAt: new Date(Date.now() - 3_600_000) } });
    expect((await http().get('/api/v1/tickets/queue').set(as(AGENT))).body.data[0].overdue).toBe(true);
    expect((await http().get('/api/v1/tickets/summary').set(as(AGENT))).body.overdue).toBe(1);
  });
});

describe('Administración de la mesa', () => {
  it('solo la administración crea colas, categorías y agentes', async () => {
    expect((await http().get('/api/v1/ticket-admin/queues').set(as(FUNC))).status).toBe(403);
    expect((await http().get('/api/v1/ticket-admin/queues').set(as(AGENT))).status).toBe(403);
    const q = await http().post('/api/v1/ticket-admin/queues').set(as(ADMIN)).send({ code: 'gdp', name: 'Gestión de Personas' });
    expect(q.status).toBe(200);
    expect((await http().post('/api/v1/ticket-admin/queues').set(as(ADMIN)).send({ code: 'GDP', name: 'Duplicada' })).status).toBe(409);
    const c = await http().post('/api/v1/ticket-admin/categories').set(as(ADMIN)).send({ queueId: q.body.id, name: 'Certificado laboral', slaHours: 48 });
    expect(c.status).toBe(200);
    expect((await http().post('/api/v1/ticket-admin/agents').set(as(ADMIN)).send({ queueId: q.body.id, run: FUNC2 })).status).toBe(200);
    expect((await http().get('/api/v1/tickets/queue').set(as(FUNC2))).status).toBe(200); // ahora atiende una cola
    expect((await http().get('/api/v1/tickets/catalog').set(as(FUNC))).body.map((x: { code: string }) => x.code)).toContain('GDP');
  });
  it('una categoría o cola apagada deja de ofrecerse', async () => {
    await http().post(`/api/v1/ticket-admin/categories/${catTi}`).set(as(ADMIN)).send({ active: false });
    expect((await create(FUNC)).status).toBe(400);
    await http().post(`/api/v1/ticket-admin/queues/${queueTi}`).set(as(ADMIN)).send({ active: false });
    expect((await http().get('/api/v1/tickets/catalog').set(as(FUNC))).body.map((x: { code: string }) => x.code)).not.toContain('TI');
  });
  it('no quita a un agente con tickets abiertos asignados', async () => {
    const id = (await create(FUNC)).body.id;
    await act(AGENT, id, { action: 'take' });
    const agentRow = await prisma.ticketAgent.findFirstOrThrow({ where: { user: { run: AGENT } } });
    expect((await http().post(`/api/v1/ticket-admin/agents/${agentRow.id}/remove`).set(as(ADMIN))).status).toBe(409);
  });
  it('apagar el módulo corta el acceso en el servidor', async () => {
    await http().patch('/api/v1/admin/modules/mesa_ayuda').set(as(ADMIN)).send({ enabled: false });
    expect((await http().get('/api/v1/tickets/mine').set(as(FUNC))).status).toBe(403);
    expect((await http().get('/api/v1/me/modules').set(as(FUNC))).body.map((m: { code: string }) => m.code)).not.toContain('mesa_ayuda');
  });
  it('ampliar la audiencia de la administración de la mesa a una persona', async () => {
    expect((await http().get('/api/v1/ticket-admin/queues').set(as(FUNC2))).status).toBe(403);
    const u = (await prisma.user.findUniqueOrThrow({ where: { run: FUNC2 } })).id;
    expect((await http().post('/api/v1/admin/modules/mesa_ayuda_admin/grants').set(as(ADMIN)).send({ kind: 'USER', ref: u })).status).toBe(200);
    expect((await http().get('/api/v1/ticket-admin/queues').set(as(FUNC2))).status).toBe(200);
  });
});
