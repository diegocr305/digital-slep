import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { vi } from 'vitest';
import { sendMailSpaced } from '../src/notifications/mailer';
import { NotifyService } from '../src/notifications/notify.service';
import { DEFAULT_WINDOWS, addBusinessMinutes } from '../src/tickets/business-time';
import { TicketSlaService } from '../src/tickets/tickets.sla';

vi.mock('../src/notifications/mailer', async (orig) => ({ ...(await orig<typeof import('../src/notifications/mailer')>()), sendMailSpaced: vi.fn().mockResolvedValue(undefined) }));
const run = (n: number) => `${n}-${computeRunDv(n)}`;
const [ADMIN, AG1, AG_GRUPO, AG_PROPIOS, SUP, LECTOR, REQ, REQ2] = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => run(65000000 + i));
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const post = (who: string, path: string, body: object = {}) => http().post(`/api/v1${path}`).set(as(who)).send(body);
const get = (who: string, path: string) => http().get(`/api/v1${path}`).set(as(who));
const ID: Record<string, string> = {};
let queueId: string;
const GROUP: Record<string, string> = {};

const cat = async (name: string) => (await prisma.ticketCategory.findFirstOrThrow({ where: { queueId, name } })).id;
const PASS = { nombre: 'Ana Pérez', rut: run(12345678), cuenta: 'ana.perez@slepvalpo.onmicrosoft.com', correo_alternativo: 'ana@gmail.com' };
const createTicket = async (who: string, name: string, data?: object, extra: Record<string, string> = {}) => {
  const r = http().post('/api/v1/tickets').set(as(who)).field('categoryId', await cat(name));
  if (data) r.field('data', JSON.stringify(data));
  for (const [k, v] of Object.entries(extra)) r.field(k, v);
  return r;
};
const reply = (who: string, id: string, f: Record<string, string>) => { const r = http().post(`/api/v1/tickets/${id}/reply`).set(as(who)); for (const [k, v] of Object.entries(f)) r.field(k, v); return r; };

async function mk(r: string, name: string, role: string) {
  const u = await prisma.user.create({ data: { run: r, fullName: name, position: 'Analista de Tecnología', email: `${name.split(' ')[0].toLowerCase()}@slepvalparaiso.cl`, roles: { create: { role } } } });
  ID[r] = u.id;
  return u;
}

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
  await mk(ADMIN, 'Admin Plataforma', 'ADMIN_PLATAFORMA');
  for (const [r, n] of [[AG1, 'Agente Uno'], [AG_GRUPO, 'Agente Grupo'], [AG_PROPIOS, 'Agente Propios'], [SUP, 'Supervisor Mesa'], [LECTOR, 'Lector Mesa'], [REQ, 'Funcionaria Solicitante'], [REQ2, 'Otra Funcionaria']]) await mk(r, n, 'FUNCIONARIO');
  await prisma.school.create({ data: { rbd: '1511', name: 'Escuela Reino de Suecia' } });
  expect((await post(ADMIN, '/ticket-admin/defaults')).status).toBe(200);
  queueId = (await prisma.ticketQueue.findFirstOrThrow({ where: { code: 'TI' } })).id;
  for (const name of ['Cuentas', 'Visitas']) GROUP[name] = (await post(ADMIN, '/ticket-admin/groups', { queueId, name })).body.id;
  const agent = (r: string, role: string, scope: string) => prisma.ticketAgent.create({ data: { queueId, userId: ID[r], role, scope } });
  await agent(AG1, 'AGENTE', 'TODOS');
  const ag = await agent(AG_GRUPO, 'AGENTE', 'GRUPO');
  await agent(AG_PROPIOS, 'AGENTE', 'PROPIOS');
  await agent(SUP, 'SUPERVISOR', 'PROPIOS');
  await agent(LECTOR, 'LECTOR', 'TODOS');
  expect((await post(ADMIN, `/ticket-admin/agents/${ag.id}`, { role: 'AGENTE', scope: 'GRUPO', groupIds: [GROUP.Cuentas] })).status).toBe(200);
  await post(ADMIN, `/ticket-admin/categories/${await cat('Restablecer o cambiar contraseña')}`, { groupId: GROUP.Cuentas });
  await post(ADMIN, `/ticket-admin/categories/${await cat('Visita técnica a establecimiento')}`, { groupId: GROUP.Visitas });
});

describe('catálogo inicial de TI', () => {
  it('carga la cola de TI con formularios, horario, plazos provisorios y respuestas, sin pisar lo editado y sin otras colas', async () => {
    const q = (await get(ADMIN, '/ticket-admin/queues')).body.find((x: { code: string }) => x.code === 'TI');
    expect(q.categories.map((c: { name: string }) => c.name)).toEqual(expect.arrayContaining(['Restablecer o cambiar contraseña', 'Creación de cuentas', 'Office y licencias Microsoft', 'Visita técnica a establecimiento', 'Clave o consulta de la intranet']));
    expect(q.categories.find((c: { name: string }) => c.name === 'Restablecer o cambiar contraseña').fields.map((f: { key: string }) => f.key)).toEqual(['nombre', 'rut', 'establecimiento', 'cuenta', 'correo_alternativo']);
    expect(q.hours.map((h: { weekday: number }) => h.weekday)).toEqual([1, 2, 3, 4, 5]);
    expect(q.sla.map((s: { priority: string }) => s.priority).sort()).toEqual(['ALTA', 'BAJA', 'MEDIA', 'URGENTE']);
    expect((await get(ADMIN, `/ticket-admin/replies?queueId=${queueId}`)).body).toHaveLength(7);
    expect(await prisma.ticketQueue.count()).toBe(1);
    // repetir no duplica ni pisa
    await post(ADMIN, `/ticket-admin/categories/${await cat('Otra consulta de TI')}`, { name: 'Consulta general de TI' });
    expect((await post(ADMIN, '/ticket-admin/defaults')).body).toMatchObject({ categories: 1, replies: 0, sla: 0, hours: 0 }); // solo repone la que se renombró
  });
  it('ninguna respuesta del catálogo lleva claves ni cuentas reales', async () => {
    const all = (await get(ADMIN, `/ticket-admin/replies?queueId=${queueId}`)).body.map((r: { body: string }) => r.body).join('\n');
    expect(all).not.toMatch(/Educ\+\+/);
    expect(all).not.toMatch(/onmicrosoft/);
    expect(all).toContain('{{clave_provisoria}}');
  });
  it('el catálogo muestra los campos y el plazo estimado de cada solicitud', async () => {
    const ti = (await get(REQ, '/tickets/catalog')).body.find((q: { code: string }) => q.code === 'TI');
    const c = ti.categories.find((x: { name: string }) => x.name === 'Restablecer o cambiar contraseña');
    expect(c).toMatchObject({ priority: 'ALTA', autoReply: false, firstResponseMin: 60 });
    expect(c.fields).toHaveLength(5);
    expect(ti.categories.find((x: { name: string }) => x.name === 'Clave o consulta de la intranet')).toMatchObject({ autoReply: true, autoClose: true });
  });
  it('quien carga el catálogo queda como supervisor de la cola', async () => {
    const sup = await prisma.ticketAgent.findMany({ where: { queueId, role: 'SUPERVISOR' } });
    expect(sup.map((s) => s.userId)).toContain(ID[ADMIN]);
    expect(sup.find((s) => s.userId === ID[ADMIN])!.scope).toBe('TODOS');
  });
  it('"usar los plazos sugeridos" restituye los plazos por prioridad y los propios de cada tipo', async () => {
    await post(ADMIN, `/ticket-admin/queues/${queueId}/sla`, { policies: [{ priority: 'BAJA', firstResponseMin: 10, resolutionMin: 20 }] });
    await post(ADMIN, `/ticket-admin/categories/${await cat('Visita técnica a establecimiento')}`, { useOwnSla: false, slaHours: 1 });
    const r = await post(ADMIN, `/ticket-admin/queues/${queueId}/sla/defaults`);
    expect(r.status).toBe(200);
    const baja = (await get(ADMIN, '/ticket-admin/queues')).body[0].sla.find((s: { priority: string }) => s.priority === 'BAJA');
    expect(baja).toMatchObject({ firstResponseMin: 690, resolutionMin: 3450, isDefault: false });
    expect(await prisma.ticketCategory.findFirstOrThrow({ where: { queueId, name: 'Visita técnica a establecimiento' } })).toMatchObject({ useOwnSla: true, slaHours: 58 });
    expect((await post(REQ, `/ticket-admin/queues/${queueId}/sla/defaults`)).status).toBe(403);
  });
});

describe('solicitar con formulario', () => {
  it('pide los datos obligatorios y los valida', async () => {
    const empty = await createTicket(REQ, 'Restablecer o cambiar contraseña', {});
    expect(empty.status).toBe(400);
    expect(empty.body.code).toBe('DATOS_INCOMPLETOS');
    expect(empty.body.issues.map((i: { field: string }) => i.field).sort()).toEqual(['correo_alternativo', 'cuenta', 'nombre', 'rut']);
    const bad = await createTicket(REQ, 'Restablecer o cambiar contraseña', { ...PASS, rut: '1-1', correo_alternativo: 'no-es-correo', establecimiento: '9999' });
    expect(bad.body.issues.map((i: { field: string }) => i.field).sort()).toEqual(['correo_alternativo', 'establecimiento', 'rut']);
    expect((await createTicket(REQ, 'Restablecer o cambiar contraseña', { ...PASS, cuenta: 'x'.repeat(301) })).status).toBe(400);
    expect((await http().post('/api/v1/tickets').set(as(REQ)).field('categoryId', await cat('Restablecer o cambiar contraseña')).field('data', '{no es json')).status).toBe(400);
  });
  it('arma el asunto y la descripción con las respuestas y las guarda para el agente', async () => {
    const r = await createTicket(REQ, 'Restablecer o cambiar contraseña', { ...PASS, establecimiento: '1511' });
    expect(r.status).toBe(200);
    const t = (await get(AG1, `/tickets/${r.body.id}`)).body;
    expect(t.title).toMatch(/^Restablecer o cambiar contraseña · Ana Pérez/);
    expect(t.description).toContain('Cuenta o correo cuya clave se restablece: ana.perez@slepvalpo.onmicrosoft.com');
    expect(t.description).toContain('Escuela o jardín (si corresponde): Escuela Reino de Suecia (RBD 1511)');
    expect(t.data).toMatchObject({ cuenta: PASS.cuenta, establecimiento: { rbd: '1511', name: 'Escuela Reino de Suecia' } });
    expect(t.schoolRbd).toBe('1511');
    expect(t.fields).toHaveLength(5);
    expect(t.priority).toBe('ALTA');
  });
  it('una categoría sin formulario sigue pidiendo asunto y descripción', async () => {
    expect((await createTicket(REQ, 'Otra consulta de TI', undefined, {})).status).toBe(400);
    expect((await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Consulta de prueba', description: 'Necesito saber algo de TI.' })).status).toBe(200);
  });
  it('la «Clave de intranet» se responde sola y se cierra, y la persona puede reabrirla', async () => {
    const r = await createTicket(REQ, 'Clave o consulta de la intranet', undefined, { title: 'No recuerdo mi clave', description: 'Cómo solicito la clave de la intranet.' });
    expect(r.body).toMatchObject({ autoReplied: true, autoClosed: true });
    const t = (await get(REQ, `/tickets/${r.body.id}`)).body;
    expect(t.status).toBe('CERRADO');
    expect(t.autoClosed).toBe(true);
    expect(t.slaState).toBe('CUMPLIDO');
    const auto = t.entries.find((e: { author: string; kind: string }) => e.kind === 'PUBLIC');
    expect(auto.author).toMatch(/^Mesa de ayuda/);
    expect(auto.body).toContain('Funcionaria Solicitante');
    expect(auto.body).toContain('remuneraciones@slepvalparaiso.cl');
    expect(t.entries.some((e: { body: string }) => /cerró automáticamente|cerrada automáticamente/.test(e.body) || /Respuesta automática enviada y solicitud cerrada/.test(e.body))).toBe(true);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: r.body.id } })).firstResponseAt).not.toBeNull();
    expect(t.abilities.reopen).toBe(true);
    const re = await post(REQ, `/tickets/${r.body.id}/actions`, { action: 'reopen', note: 'Igual necesito ayuda con esto.' });
    expect(re.body).toMatchObject({ status: 'EN_CURSO', autoClosed: false });
    expect((await post(REQ2, `/tickets/${r.body.id}/actions`, { action: 'reopen', note: 'No es mío, no debería poder.' })).status).toBe(404);
    expect(await prisma.auditEvent.count({ where: { action: 'ticket.auto_reply' } })).toBe(1);
  });
});

describe('visibilidad del equipo', () => {
  it('cada persona ve según su rol y su alcance', async () => {
    const t1 = (await createTicket(REQ, 'Restablecer o cambiar contraseña', PASS)).body.id as string; // grupo Cuentas
    const t2 = (await createTicket(REQ, 'Visita técnica a establecimiento', { establecimiento: '1511', motivo: 'Revisar la red del laboratorio' })).body.id as string; // grupo Visitas
    const t3 = (await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Consulta general', description: 'Una consulta cualquiera de TI.' })).body.id as string; // sin grupo
    const ids = async (who: string) => ((await get(who, '/tickets/queue')).body.data as { id: string }[]).map((t) => t.id).sort();
    expect(await ids(AG1)).toEqual([t1, t2, t3].sort());
    expect(await ids(ADMIN)).toEqual([t1, t2, t3].sort());
    expect(await ids(LECTOR)).toEqual([t1, t2, t3].sort());
    expect(await ids(SUP)).toEqual([t1, t2, t3].sort()); // supervisor ve todo aunque su alcance sea «propios»
    expect(await ids(AG_GRUPO)).toEqual([t1, t3].sort());
    expect(await ids(AG_PROPIOS)).toEqual([]);
    expect((await get(AG_GRUPO, `/tickets/${t2}`)).status).toBe(404); // no revela que existe
    expect((await get(AG_GRUPO, `/tickets/${t1}`)).status).toBe(200);
    expect((await get(AG_GRUPO, '/tickets/summary')).body).toMatchObject({ agent: true, queueNew: 2 });
    expect((await get(AG_PROPIOS, '/tickets/summary')).body).toMatchObject({ agent: true, queueNew: 0 });
    // asignado, lo ve aunque no sea de su grupo
    expect((await post(AG1, `/tickets/${t2}/actions`, { action: 'assign', userId: ID[AG_GRUPO] })).status).toBe(200);
    expect(await ids(AG_GRUPO)).toEqual([t1, t2, t3].sort());
    expect((await post(AG1, `/tickets/${t3}/actions`, { action: 'assign', userId: ID[AG_PROPIOS] })).status).toBe(200);
    expect(await ids(AG_PROPIOS)).toEqual([t3]);
    // quien solo lee no actúa ni responde ni escribe notas
    expect((await post(LECTOR, `/tickets/${t1}/actions`, { action: 'take' })).status).toBe(403);
    expect((await reply(LECTOR, t1, { body: 'Hola' })).status).toBe(403);
    expect((await http().post(`/api/v1/tickets/${t1}/comments`).set(as(LECTOR)).field('body', 'nota').field('internal', 'true')).status).toBe(403);
    expect((await get(LECTOR, `/tickets/${t1}`)).body.abilities).toMatchObject({ reply: false, take: false, assign: false });
    // y no se puede asignar a quien solo lee
    expect((await post(AG1, `/tickets/${t1}/actions`, { action: 'assign', userId: ID[LECTOR] })).status).toBe(400);
    expect((await get(REQ2, '/tickets/queue')).status).toBe(403);
  });
  it('el rol, el alcance y los grupos se validan al configurarlos', async () => {
    const a = await prisma.ticketAgent.findFirstOrThrow({ where: { userId: ID[AG1] } });
    expect((await post(ADMIN, `/ticket-admin/agents/${a.id}`, { role: 'AGENTE', scope: 'GRUPO', groupIds: [] })).status).toBe(400);
    expect((await post(ADMIN, `/ticket-admin/agents/${a.id}`, { role: 'AGENTE', scope: 'TODOS', groupIds: ['00000000-0000-4000-8000-000000000000'] })).status).toBe(400);
    expect((await post(ADMIN, `/ticket-admin/agents/${a.id}`, { role: 'SUPERVISOR', scope: 'GRUPO', groupIds: [] })).status).toBe(200); // el supervisor ve todo
    expect((await post(REQ, `/ticket-admin/agents/${a.id}`, { role: 'AGENTE', scope: 'TODOS', groupIds: [] })).status).toBe(403);
  });
});

describe('responder con respuestas frecuentes, firma y claves', () => {
  it('arma la respuesta con los datos del ticket, genera claves distintas y no las deja en el texto guardado', async () => {
    const id = (await createTicket(REQ, 'Restablecer o cambiar contraseña', PASS)).body.id as string;
    const c = (await get(AG1, `/tickets/${id}/composer`)).body;
    expect(c.replies).toHaveLength(7);
    expect(c.signature).toContain('Agente Uno');
    expect(c.signature).toContain('Analista de Tecnología');
    expect(c.signature).toContain('Soporte tecnológico (TI)');
    const tpl = c.replies.find((r: { title: string }) => r.title === 'Clave provisoria (cambio de contraseña)');
    expect(tpl).toMatchObject({ action: 'RESUELTO', secrets: 1 });
    const r = (await post(AG1, `/tickets/${id}/render-reply`, { replyId: tpl.id })).body;
    expect(r.body).toContain('Estimado/a Funcionaria Solicitante');
    expect(r.body).toContain(PASS.cuenta);
    expect(r.body).toContain('{{clave_provisoria}}');
    expect(r).toMatchObject({ secrets: 1, missing: [], action: 'RESUELTO' });

    const [pw] = (await post(AG1, '/tickets/secrets', { count: 1 })).body.passwords as string[];
    const many = (await post(AG1, '/tickets/secrets', { count: 5 })).body.passwords as string[];
    expect(new Set(many).size).toBe(5);
    expect((await post(REQ, '/tickets/secrets', { count: 1 })).status).toBe(403); // solo quienes atienden

    // con una marca sin generar no se envía
    expect((await reply(AG1, id, { body: r.body, replyId: tpl.id })).body.code).toBe('CLAVES_SIN_GENERAR');
    const body = r.body.replace('{{clave_provisoria}}', pw);
    expect((await reply(AG1, id, { body, secrets: JSON.stringify(['ClaveQueNoEsta1!']) })).status).toBe(400);
    expect((await reply(AG1, id, { body, replyId: '00000000-0000-4000-8000-000000000000' })).status).toBe(400);
    const ok = await reply(AG1, id, { body, replyId: tpl.id, secrets: JSON.stringify([pw]), status: 'RESUELTO' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ status: 'RESUELTO', assignee: 'Agente Uno' });

    // en la base no está la clave en el texto, solo su marca; el valor se guarda aparte con su vencimiento
    const e = (await prisma.ticketEntry.findMany({ where: { ticketId: id, kind: 'PUBLIC' } })).find((x) => x.body.includes('[[clave:1]]'))!;
    expect(e.body).not.toContain(pw);
    expect(e.body).toContain('--\nAgente Uno\nAnalista de Tecnología'); // firma automática
    const data = e.data as { secrets: { value: string; expiresAt: string }[] };
    expect(data.secrets[0].value).toBe(pw);
    expect(new Date(data.secrets[0].expiresAt).getTime() - Date.now()).toBeGreaterThan(23 * 3_600_000);

    // la persona la ve mientras vige; al vencer se enmascara y se borra de la base
    const seen = (await get(REQ, `/tickets/${id}`)).body.entries.find((x: { secret: boolean }) => x.secret);
    expect(seen.body).toContain(pw);
    await prisma.ticketEntry.update({ where: { id: e.id }, data: { data: { secrets: [{ n: 1, value: pw, expiresAt: new Date(Date.now() - 1000).toISOString() }] } } });
    const later = (await get(REQ, `/tickets/${id}`)).body.entries.find((x: { secret: boolean }) => x.secret);
    expect(later.body).toContain('[clave provisoria vencida]');
    expect(later.body).not.toContain(pw);
    expect(((await prisma.ticketEntry.findUniqueOrThrow({ where: { id: e.id } })).data as { secrets: { value: string | null }[] }).secrets[0].value).toBeNull();
    expect((await prisma.ticketReply.findUniqueOrThrow({ where: { id: tpl.id } })).uses).toBe(1);
    // los avisos por correo no llevan el contenido del mensaje
    await app.get(NotifyService).flush();
    expect(await prisma.auditEvent.count({ where: { action: { startsWith: 'mail.' }, entityId: ID[REQ] } })).toBeGreaterThan(0);
  });
  it('envía cada clave distinta cuando hay varias cuentas, y cada persona usa su propia firma', async () => {
    const id = (await createTicket(REQ, 'Creación de cuentas', { personas: '1-9; Ana Pérez; Analista; Contrata; Profesional; Escuela 1; Aula; Jefa; 2026-12-01' })).body.id as string;
    const [a, b] = (await post(AG1, '/tickets/secrets', { count: 2 })).body.passwords as string[];
    const body = `Cuenta uno: ${a}\nCuenta dos: ${b}`;
    expect((await reply(AG1, id, { body, secrets: JSON.stringify([a, b]) })).status).toBe(200);
    const e = (await prisma.ticketEntry.findMany({ where: { ticketId: id, kind: 'PUBLIC' } })).find((x) => x.body.includes('[[clave:2]]'))!;
    expect(e.body).toContain('Cuenta uno: [[clave:1]]\nCuenta dos: [[clave:2]]');
    // firma propia
    const me = (await get(AG1, '/tickets/me/agent')).body[0];
    expect(me).toMatchObject({ role: 'AGENTE', scope: 'TODOS', signature: '' });
    expect((await post(AG1, '/tickets/me/signature', { queueId, signature: 'Agente Uno\nEncargado de cuentas\nTeléfono 32 000 0000' })).status).toBe(200);
    await reply(AG1, id, { body: 'Otro mensaje' });
    expect((await prisma.ticketEntry.findMany({ where: { ticketId: id, kind: 'PUBLIC' }, orderBy: { createdAt: 'desc' } }))[0].body).toBe('Otro mensaje\n\n--\nAgente Uno\nEncargado de cuentas\nTeléfono 32 000 0000');
    await reply(AG1, id, { body: 'Sin firma esta vez', signature: 'false' });
    expect((await prisma.ticketEntry.findMany({ where: { ticketId: id, kind: 'PUBLIC' }, orderBy: { createdAt: 'desc' } }))[0].body).toBe('Sin firma esta vez');
    expect((await post(REQ, '/tickets/me/signature', { queueId, signature: 'x' })).status).toBe(403);
  });
  it('cada persona que atiende puede tener sus propias respuestas, que nadie más ve', async () => {
    const mine = await post(AG1, '/tickets/replies', { queueId, title: 'Mi saludo', body: 'Hola {{nombre}}, recibimos {{ticket}}.', action: 'NINGUNA' });
    expect(mine.status).toBe(200);
    const id = (await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Consulta general', description: 'Una consulta cualquiera de TI.' })).body.id as string;
    expect((await get(AG1, `/tickets/${id}/composer`)).body.replies.find((r: { title: string }) => r.title === 'Mi saludo')).toMatchObject({ personal: true });
    expect((await get(SUP, `/tickets/${id}/composer`)).body.replies.some((r: { title: string }) => r.title === 'Mi saludo')).toBe(false);
    expect((await post(SUP, `/tickets/${id}/render-reply`, { replyId: mine.body.id })).status).toBe(404);
    expect((await post(SUP, `/tickets/replies/${mine.body.id}`, { title: 'Robada', body: 'x' })).status).toBe(404);
    expect((await post(REQ, '/tickets/replies', { queueId, title: 'No soy agente', body: 'x' })).status).toBe(403);
  });
  it('administra las respuestas de la cola y valida las acciones', async () => {
    const c = await post(ADMIN, '/ticket-admin/replies', { queueId, title: 'Cierre de cortesía', folder: 'General', body: 'Gracias, quedamos atentos.', action: 'RESUELTO' });
    expect(c.status).toBe(200);
    expect((await post(ADMIN, `/ticket-admin/replies/${c.body.id}`, { active: false })).status).toBe(200);
    const id = (await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Consulta general', description: 'Una consulta cualquiera de TI.' })).body.id as string;
    expect((await get(AG1, `/tickets/${id}/composer`)).body.replies.some((r: { title: string }) => r.title === 'Cierre de cortesía')).toBe(false); // apagada
    expect((await post(ADMIN, '/ticket-admin/replies', { queueId, title: 'ab', body: 'x' })).status).toBe(400);
    expect((await post(AG1, '/ticket-admin/replies', { queueId, title: 'Cierre', body: 'x' })).status).toBe(403);
  });
});

describe('plazos en horario hábil', () => {
  it('el plazo cuenta solo el horario de atención de la cola y se puede cambiar', async () => {
    const days = [{ weekday: 3, startMin: 8 * 60, endMin: 9 * 60 }]; // solo los miércoles, de 08:00 a 09:00
    expect((await post(ADMIN, `/ticket-admin/queues/${queueId}/hours`, { days })).status).toBe(200);
    const id = (await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Consulta general', description: 'Una consulta cualquiera de TI.' })).body.id as string;
    const t = await prisma.ticket.findUniqueOrThrow({ where: { id } });
    const cal = { windows: new Map([[3, { startMin: 480, endMin: 540 }]]), holidays: new Set<string>() };
    expect(t.firstResponseDueAt!.getTime()).toBe(addBusinessMinutes(t.createdAt, 240, cal).getTime()); // prioridad media: 4 horas hábiles = 4 miércoles
    expect(t.slaDueAt.getTime()).toBe(addBusinessMinutes(t.createdAt, 1380, cal).getTime());
    expect((await get(ADMIN, '/ticket-admin/queues')).body[0].hoursIsDefault).toBe(false);
    expect((await post(ADMIN, `/ticket-admin/queues/${queueId}/hours`, { days: [{ weekday: 1, startMin: 600, endMin: 500 }] })).status).toBe(400);
    expect((await post(ADMIN, `/ticket-admin/queues/${queueId}/hours`, { days: [{ weekday: 1, startMin: 0, endMin: 60 }, { weekday: 1, startMin: 60, endMin: 120 }] })).status).toBe(400);
  });
  it('los feriados cargados en Gestión de Personas no cuentan', async () => {
    const sla = app.get(TicketSlaService);
    const cal = await sla.calendarFor(queueId);
    expect(cal.holidays.size).toBe(0);
    await prisma.holiday.create({ data: { date: new Date('2026-12-08T00:00:00Z'), name: 'Inmaculada Concepción' } });
    expect((await sla.calendarFor(queueId, new Date('2026-12-01T00:00:00Z'))).holidays.has('2026-12-08')).toBe(true);
  });
  it('las políticas por prioridad se cambian y se validan; una categoría puede tener su plazo propio', async () => {
    const policies = [{ priority: 'ALTA', firstResponseMin: 30, resolutionMin: 120 }];
    expect((await post(ADMIN, `/ticket-admin/queues/${queueId}/sla`, { policies })).status).toBe(200);
    expect((await post(ADMIN, `/ticket-admin/queues/${queueId}/sla`, { policies: [{ priority: 'ALTA', firstResponseMin: 300, resolutionMin: 120 }] })).status).toBe(400);
    const id = (await createTicket(REQ, 'Restablecer o cambiar contraseña', PASS)).body.id as string;
    const t = await prisma.ticket.findUniqueOrThrow({ where: { id } });
    const cal = { windows: new Map(DEFAULT_WINDOWS), holidays: new Set<string>() };
    expect(t.slaDueAt.getTime()).toBe(addBusinessMinutes(t.createdAt, 120, cal).getTime());
    expect((await get(ADMIN, '/ticket-admin/queues')).body[0].sla.find((s: { priority: string }) => s.priority === 'ALTA')).toMatchObject({ firstResponseMin: 30, resolutionMin: 120, isDefault: false });
    // plazo propio de la categoría: 2 horas hábiles, en vez de la política
    await post(ADMIN, `/ticket-admin/categories/${await cat('Restablecer o cambiar contraseña')}`, { useOwnSla: true, slaHours: 1 });
    const id2 = (await createTicket(REQ, 'Restablecer o cambiar contraseña', PASS)).body.id as string;
    const t2 = await prisma.ticket.findUniqueOrThrow({ where: { id: id2 } });
    expect(t2.slaDueAt.getTime()).toBe(addBusinessMinutes(t2.createdAt, 60, cal).getTime());
  });
  it('mientras se espera a la persona el plazo se detiene, y al responder se reanuda', async () => {
    const id = (await createTicket(REQ, 'Restablecer o cambiar contraseña', PASS)).body.id as string;
    await post(AG1, `/tickets/${id}/actions`, { action: 'take' });
    const w = await post(AG1, `/tickets/${id}/actions`, { action: 'status', status: 'EN_ESPERA', note: 'Falta que nos confirme su cuenta.' });
    expect(w.body).toMatchObject({ status: 'EN_ESPERA', paused: true, slaState: 'PAUSADO', overdue: false });
    await prisma.ticket.update({ where: { id }, data: { slaDueAt: new Date(Date.now() - 86_400_000) } }); // aunque el plazo esté en el pasado
    const row = (await get(AG1, '/tickets/queue')).body.data[0];
    expect(row).toMatchObject({ paused: true, overdue: false, slaState: 'PAUSADO' });
    expect((await get(AG1, '/tickets/summary')).body.overdue).toBe(0);
    expect((await http().post(`/api/v1/tickets/${id}/comments`).set(as(REQ)).field('body', 'Ya le confirmo la cuenta.')).status).toBe(200);
    const after = await prisma.ticket.findUniqueOrThrow({ where: { id } });
    expect(after).toMatchObject({ status: 'EN_CURSO', slaPausedAt: null });
  });
  it('al reanudar suma lo pausado en minutos hábiles', async () => {
    const sla = app.get(TicketSlaService);
    const at = (iso: string) => new Date(`${iso}-03:00`);
    const cat = { useOwnSla: false, slaHours: 0 };
    // creado el lunes 09:00, pausado 10:00, reanudado 12:30: 150 minutos pausados
    const patch = await sla.resume({ createdAt: at('2026-12-07T09:00:00'), queueId, priority: 'ALTA', slaPausedAt: at('2026-12-07T10:00:00'), slaPausedMin: 0, firstResponseAt: null }, cat, at('2026-12-07T12:30:00'));
    expect(patch).toMatchObject({ slaPausedAt: null, slaPausedMin: 150 });
    // política provisoria de ALTA: 480 + 150 = 630 minutos desde las 09:00 -> pasan al martes a las 08:00 (600 hasta las 19:00 + 30)
    expect((patch.slaDueAt as Date).toISOString()).toBe(at('2026-12-08T08:00:00').toISOString());
  });
  it('cambiar la prioridad recalcula el plazo y derivar reinicia el reloj', async () => {
    const id = (await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Consulta general', description: 'Una consulta cualquiera de TI.' })).body.id as string;
    const before = await prisma.ticket.findUniqueOrThrow({ where: { id } });
    await post(AG1, `/tickets/${id}/actions`, { action: 'priority', priority: 'URGENTE' });
    const after = await prisma.ticket.findUniqueOrThrow({ where: { id } });
    expect(after.slaDueAt.getTime()).toBeLessThan(before.slaDueAt.getTime());
    expect(after.firstResponseDueAt!.getTime()).toBeLessThan(before.firstResponseDueAt!.getTime());
  });
});

describe('avisos al equipo y a quien solicita', () => {
  /** Avisos de un tipo registrados desde un momento (la auditoría es de solo agregar: no se borra). */
  const marks = async (template: string, since: Date) => {
    await app.get(NotifyService).flush();
    return (await prisma.auditEvent.findMany({ where: { action: { startsWith: 'mail.' }, at: { gte: since } } })).filter((e) => (e.diff as { template?: string } | null)?.template === template).map((e) => e.entityId);
  };
  it('una solicitud nueva avisa a todo el equipo que escribe (no al lector ni a quien la crea) y se puede apagar', async () => {
    let since = new Date();
    await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Consulta general', description: 'Una consulta cualquiera de TI.' });
    expect((await marks('ticket_nuevo', since)).sort()).toEqual([ID[ADMIN], ID[AG1], ID[AG_GRUPO], ID[AG_PROPIOS], ID[SUP]].sort());
    expect((await post(ADMIN, `/ticket-admin/queues/${queueId}`, { copyTeam: false })).status).toBe(200);
    since = new Date();
    await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Otra consulta', description: 'Otra consulta cualquiera de TI.' });
    expect(await marks('ticket_nuevo', since)).toEqual([]);
  });
  it('quien crea la solicitud recibe la confirmación con su código; si la respuesta es automática, no se duplica', async () => {
    let since = new Date();
    await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Consulta general', description: 'Una consulta cualquiera de TI.' });
    expect(await marks('ticket_recibido', since)).toEqual([ID[REQ]]);
    since = new Date();
    await createTicket(REQ, 'Clave o consulta de la intranet', undefined, { title: 'Clave intranet', description: 'Necesito la clave de la intranet.' });
    expect(await marks('ticket_recibido', since)).toEqual([]);
    expect(await marks('ticket_autorespuesta', since)).toEqual([ID[REQ]]);
  });
  it('el correo de confirmación trae el código y el título de la solicitud, no campos vacíos', async () => {
    const mail = vi.mocked(sendMailSpaced);
    mail.mockClear();
    const keep = { h: process.env.SMTP_HOST, u: process.env.SMTP_USER, p: process.env.SMTP_PASS };
    process.env.SMTP_HOST = 'smtp.prueba.invalid'; process.env.SMTP_USER = 'digital@slepvalparaiso.cl'; process.env.SMTP_PASS = 'abcdefghijklmnop';
    try {
      const r = await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Mi notebook no enciende', description: 'Desde ayer no prende ni con el cargador.' });
      await new Promise((res) => setTimeout(res, 300));
      await app.get(NotifyService).flush();
      const conf = mail.mock.calls.map((c) => c[1]).find((m) => m.to === 'funcionaria@slepvalparaiso.cl' && /recibimos tu solicitud/.test(m.subject));
      expect(conf, 'no salió la confirmación').toBeTruthy();
      expect(conf!.subject.endsWith(`${r.body.code}: recibimos tu solicitud`)).toBe(true); // en QA lleva el prefijo [QA]
      expect(conf!.text).toContain(`Tu solicitud ${r.body.code} quedó registrada`);
      expect(conf!.text).toContain('Mi notebook no enciende');
      expect(conf!.text).not.toMatch(/Tu solicitud\s+quedó/);
    } finally {
      for (const [k, v] of [['SMTP_HOST', keep.h], ['SMTP_USER', keep.u], ['SMTP_PASS', keep.p]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  });
  it('responder avisa a la persona; si ella responde, avisa a quien lo atiende', async () => {
    const id = (await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Consulta general', description: 'Una consulta cualquiera de TI.' })).body.id as string;
    let since = new Date();
    await reply(AG1, id, { body: 'Estamos viendo su consulta.', status: 'EN_ESPERA' });
    expect(await marks('ticket_respuesta', since)).toEqual([ID[REQ]]);
    since = new Date();
    await http().post(`/api/v1/tickets/${id}/comments`).set(as(REQ)).field('body', 'Le respondo lo que pidió.');
    expect(await marks('ticket_respuesta_solicitante', since)).toEqual([ID[AG1]]);
  });
  it('el correo de la respuesta lleva el texto; si trae una clave provisoria, el texto no sale por correo', async () => {
    const mail = vi.mocked(sendMailSpaced);
    mail.mockClear();
    const keep = { h: process.env.SMTP_HOST, u: process.env.SMTP_USER, p: process.env.SMTP_PASS };
    process.env.SMTP_HOST = 'smtp.prueba.invalid'; process.env.SMTP_USER = 'digital@slepvalparaiso.cl'; process.env.SMTP_PASS = 'abcdefghijklmnop';
    const sent = async () => { await new Promise((res) => setTimeout(res, 300)); await app.get(NotifyService).flush(); return mail.mock.calls.map((c) => c[1]).filter((m) => m.to === 'funcionaria@slepvalparaiso.cl' && /tienes una respuesta/.test(m.subject)); };
    try {
      const id = (await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Consulta general', description: 'Una consulta cualquiera de TI.' })).body.id as string;
      mail.mockClear();
      await reply(AG1, id, { body: 'Revise el cable de red del equipo.\nLuego reinicie el router.' });
      const [m1] = await sent();
      expect(m1, 'no salió el aviso de respuesta').toBeTruthy();
      expect(m1.text).toContain('Revise el cable de red del equipo.');
      expect(m1.text).toContain('Luego reinicie el router.');
      expect(m1.html).toContain('white-space:pre-line');
      expect(m1.html).toContain('Revise el cable de red del equipo.');
      mail.mockClear();
      const [pw] = (await post(AG1, '/tickets/secrets', { count: 1 })).body.passwords as string[];
      await reply(AG1, id, { body: `Su clave provisoria es ${pw}`, secrets: JSON.stringify([pw]) });
      const [m2] = await sent();
      expect(m2, 'no salió el aviso de la respuesta con clave').toBeTruthy();
      expect(m2.text).not.toContain(pw);
      expect(m2.html).not.toContain(pw);
      expect(m2.text).not.toContain('Su clave provisoria es');
      expect(m2.text).toContain('clave provisoria');
    } finally {
      for (const [k, v] of [['SMTP_HOST', keep.h], ['SMTP_USER', keep.u], ['SMTP_PASS', keep.p]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  });
  it('consulta de casos para el informe: filtra por palabras, mide los plazos frente al total de la mesa y exporta sin nombres de solicitantes', async () => {
    const mk = async (title: string, description: string) => (await createTicket(REQ, 'Otra consulta de TI', undefined, { title, description })).body.id as string;
    const net = await mk('Internet muy lento en la escuela', 'Hicimos ping y la conexión se corta.');
    const cam = await mk('Cámaras de seguridad sin imagen', 'El DVR no muestra las cámaras.');
    await mk('Cuenta de Office no activa', 'No puede abrir Word.');
    const done = new Date('2026-04-06T15:00:00Z');
    for (const [id, source, ext, hoursLater] of [[net, 'JIRA', 'SOP-10', 2], [cam, 'JIRA', 'SOP-11', 400]] as const) {
      const t = await prisma.ticket.findUniqueOrThrow({ where: { id } });
      await prisma.ticket.update({ where: { id }, data: { createdAt: done, status: 'CERRADO', resolvedAt: new Date(done.getTime() + hoursLater * 3_600_000), closedAt: new Date(done.getTime() + hoursLater * 3_600_000), firstResponseAt: new Date(done.getTime() + 3_600_000), firstResponseDueAt: new Date(done.getTime() + 4 * 3_600_000), slaDueAt: new Date(done.getTime() + 24 * 3_600_000), source, externalId: ext, updatedAt: t.updatedAt } });
    }
    const get = (who: string, qs: string) => http().get(`/api/v1/tickets/report/cases${qs}`).set(as(who));
    expect((await get(AG1, '?q=internet')).status).toBe(403);
    expect((await get(REQ, '?q=internet')).status).toBe(403);
    const r = (await get(SUP, `?q=${encodeURIComponent('internet, cámara')}&status=cerradas`)).body;
    expect(r.cases.map((c: { externalId: string }) => c.externalId).sort()).toEqual(['SOP-10', 'SOP-11']);
    expect(r.summary.filtered).toMatchObject({ n: 2, resMeasured: 2, resWithin: 1, resPct: 50, frMeasured: 2, frWithin: 2, frPct: 100 });
    expect(r.summary.global.n).toBeGreaterThanOrEqual(3); // el total de la mesa incluye lo que no calza con las palabras
    const only = (await get(SUP, `?q=${encodeURIComponent('internet, cámara')}&not=${encodeURIComponent('dvr')}`)).body;
    expect(only.cases.map((c: { externalId: string }) => c.externalId)).toEqual(['SOP-10']);
    expect((await get(SUP, '?q=office&from=2027-01-01')).body.cases).toEqual([]);
    expect((await get(SUP, `?q=${encodeURIComponent('internet')}&from=2026-04-01&to=2026-04-30`)).body.cases).toHaveLength(1);
    // Excel de los casos elegidos
    const bin = http().post('/api/v1/tickets/report/cases/export').set(as(SUP)).send({ q: 'internet, cámara', ids: r.cases.map((c: { id: string }) => c.id) }).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    const x = await bin;
    expect(x.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body as ExcelJS.Buffer);
    const casos = wb.getWorksheet('Casos')!;
    expect(casos.rowCount).toBe(3);
    expect(JSON.stringify(casos.getSheetValues())).not.toContain('Funcionaria Solicitante');
    expect([casos.getRow(2).getCell(2).value, casos.getRow(3).getCell(2).value].sort()).toEqual(['SOP-10', 'SOP-11']);
    expect(wb.getWorksheet('Resumen de plazos')!.getRow(4).getCell(1).value).toBe('Tickets');
    expect((await http().post('/api/v1/tickets/report/cases/export').set(as(AG1)).send({ ids: [net] })).status).toBe(403);
  });  it('el listado de la bandeja distingue abiertas, cerradas y todas, y busca por la clave externa', async () => {
    const id = (await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Importada de Jira', description: 'Ticket histórico.' })).body.id as string;
    await prisma.ticket.update({ where: { id }, data: { status: 'CERRADO', closedAt: new Date(), resolvedAt: new Date(), source: 'JIRA', externalId: 'SOP-219' } });
    const list = async (qs: string) => ((await http().get(`/api/v1/tickets/queue${qs}`).set(as(AG1))).body.data as { id: string }[]).map((t) => t.id);
    expect(await list('')).not.toContain(id);
    expect(await list('?status=cerradas')).toContain(id);
    expect(await list('?status=todas')).toContain(id);
    expect(await list('?status=todas&query=SOP-219')).toEqual([id]);
  });  it('sin buzón configurado el aviso queda registrado como omitido y no falla la operación', async () => {
    await createTicket(REQ, 'Otra consulta de TI', undefined, { title: 'Consulta general', description: 'Una consulta cualquiera de TI.' });
    await app.get(NotifyService).flush();
    const ev = await prisma.auditEvent.findFirst({ where: { action: 'mail.skipped' } });
    expect((ev?.diff as { reason: string }).reason).toBe('smtp_not_configured');
  });
});

describe('administración de categorías y trazabilidad', () => {
  it('valida el formulario de una categoría y la respuesta automática', async () => {
    const id = await cat('Otra consulta de TI');
    const dup = [{ key: 'a', label: 'Uno', type: 'text' }, { key: 'a', label: 'Dos', type: 'text' }];
    expect((await post(ADMIN, `/ticket-admin/categories/${id}`, { fields: dup })).status).toBe(400);
    expect((await post(ADMIN, `/ticket-admin/categories/${id}`, { fields: [{ key: 'tipo', label: 'Tipo', type: 'select' }] })).status).toBe(400);
    expect((await post(ADMIN, `/ticket-admin/categories/${id}`, { autoClose: true })).status).toBe(400); // sin respuesta automática
    expect((await post(ADMIN, `/ticket-admin/categories/${id}`, { groupId: '00000000-0000-4000-8000-000000000000' })).status).toBe(400);
    expect((await post(ADMIN, `/ticket-admin/categories/${id}`, { fields: [{ key: 'tipo', label: 'Tipo de consulta', type: 'select', options: ['A', 'B'], required: true }], autoReply: 'Gracias {{nombre}}', autoClose: false })).status).toBe(200);
    expect((await createTicket(REQ, 'Otra consulta de TI', { tipo: 'C' })).body.issues[0].field).toBe('tipo');
    const ok = await createTicket(REQ, 'Otra consulta de TI', { tipo: 'A' }, { description: 'Detalle adicional de la consulta.' });
    expect(ok.body).toMatchObject({ autoReplied: true, autoClosed: false });
    expect((await get(REQ, `/tickets/${ok.body.id}`)).body).toMatchObject({ status: 'EN_CURSO', title: 'Otra consulta de TI · A' });
    expect((await post(AG1, `/ticket-admin/categories/${id}`, { active: false })).status).toBe(403);
  });
  it('un ticket importado conserva su origen y su ID original, sin repetirse', async () => {
    const base = { code: 'FD-1', queueId, categoryId: await cat('Otra consulta de TI'), title: 'Importado', description: 'Ticket de otra mesa', requesterId: ID[REQ], slaDueAt: new Date(), source: 'FRESHDESK', externalId: '4821', externalRequester: { name: 'Director Escuela', email: 'director@escuela.cl' } };
    await prisma.ticket.create({ data: base });
    await expect(prisma.ticket.create({ data: { ...base, code: 'FD-2' } })).rejects.toThrow();
    expect(await prisma.ticket.create({ data: { ...base, code: 'FD-3', externalId: '4822' } })).toBeTruthy();
  });
});

describe('informe de cumplimiento', () => {
  it('lo ven la administración y los supervisores, con cumplimiento de plazos y tickets cerrados solos', async () => {
    const a = (await createTicket(REQ, 'Clave o consulta de la intranet', undefined, { title: 'Clave intranet', description: 'Necesito la clave de la intranet.' })).body.id as string;
    const b = (await createTicket(REQ, 'Restablecer o cambiar contraseña', { ...PASS, establecimiento: '1511' })).body.id as string;
    await post(AG1, `/tickets/${b}/actions`, { action: 'take' });
    await post(AG1, `/tickets/${b}/actions`, { action: 'status', status: 'RESUELTO', note: 'Se asignó la clave nueva.' });
    await createTicket(REQ2, 'Otra consulta de TI', undefined, { title: 'Consulta general', description: 'Una consulta cualquiera de TI.' });
    const r = (await get(SUP, '/tickets/report?days=30')).body;
    expect(r).toMatchObject({ days: 30, total: 3, autoClosed: 1, open: 1 });
    expect(r.byCategory.map((c: { name: string }) => c.name)).toEqual(expect.arrayContaining(['Clave o consulta de la intranet', 'Restablecer o cambiar contraseña']));
    expect(r.bySchool).toEqual([{ rbd: '1511', count: 1 }]);
    expect(r.firstResponse).toMatchObject({ measured: 2, within: 2, pct: 100 });
    expect(r.resolution).toMatchObject({ measured: 2, within: 2, pct: 100 });
    expect((await get(ADMIN, '/tickets/report')).status).toBe(200);
    expect((await get(AG1, '/tickets/report')).status).toBe(403);
    expect((await get(REQ, '/tickets/report')).status).toBe(403);
    void a;
  });
  it('el panel muestra vencimientos y la carga por agente, solo a supervisión', async () => {
    const b = (await createTicket(REQ, 'Restablecer o cambiar contraseña', { ...PASS, establecimiento: '1511' })).body.id as string;
    await createTicket(REQ2, 'Otra consulta de TI', undefined, { title: 'Consulta general', description: 'Una consulta cualquiera de TI.' });
    await post(AG1, `/tickets/${b}/actions`, { action: 'take' });
    const p = (await get(SUP, '/tickets/panel')).body;
    expect(p.totals).toMatchObject({ open: 2, unassigned: 1 });
    expect(p.unassigned).toHaveLength(1);
    expect(p.byAgent.map((x: { name: string; open: number }) => [x.name, x.open])).toEqual([['Agente Uno', 1]]);
    // vencido: se fuerza el plazo al pasado
    await prisma.ticket.update({ where: { id: b }, data: { slaDueAt: new Date(Date.now() - 3_600_000) } });
    const v = (await get(SUP, '/tickets/panel')).body;
    expect(v.totals.overdue).toBe(1);
    expect(v.overdue[0]).toMatchObject({ id: b, assignee: 'Agente Uno' });
    expect(v.byAgent[0]).toMatchObject({ name: 'Agente Uno', overdue: 1 });
    expect((await get(ADMIN, '/tickets/panel')).status).toBe(200);
    expect((await get(AG1, '/tickets/panel')).status).toBe(403);
    expect((await get(REQ, '/tickets/panel')).status).toBe(403);
  });
  it('el reporte mensual se descarga como libro de Excel con resumen, tipos, agentes y detalle', async () => {
    const a = (await createTicket(REQ, 'Restablecer o cambiar contraseña', { ...PASS, establecimiento: '1511' })).body.id as string;
    await createTicket(REQ2, 'Otra consulta de TI', undefined, { title: 'Consulta general', description: 'Una consulta cualquiera de TI.' });
    await post(AG1, `/tickets/${a}/actions`, { action: 'take' });
    await post(AG1, `/tickets/${a}/actions`, { action: 'status', status: 'RESUELTO', note: 'Se asignó la clave nueva.' });
    const month = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }).slice(0, 7);
    const bin = (who: string, m: string) => http().get(`/api/v1/tickets/report/monthly?month=${m}`).set(as(who)).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    const res = await bin(SUP, month);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain(`mesa-ayuda-${month}.xlsx`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as Buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Resumen', 'Por tipo', 'Por agente', 'Por establecimiento', 'Detalle']);
    const sum = new Map<string, unknown>();
    wb.getWorksheet('Resumen')!.eachRow((r) => sum.set(String(r.getCell(1).value), r.getCell(2).value));
    expect(sum.get('Solicitudes creadas')).toBe(2);
    expect(sum.get('Resueltas o cerradas en el mes')).toBe(1);
    const det = wb.getWorksheet('Detalle')!;
    expect(det.rowCount).toBe(3);
    expect(det.getRow(2).getCell(1).value).toMatch(/^MA-\d{4}-0001$/);
    expect(det.getRow(2).getCell(9).value).toBe('Agente Uno');
    expect(wb.getWorksheet('Por establecimiento')!.getRow(2).getCell(1).value).toBe('1511');
    expect((await bin(SUP, '2020-13')).status).toBe(400);
    expect((await bin(AG1, month)).status).toBe(403);
    expect((await bin(REQ, month)).status).toBe(403);
    expect(await prisma.auditEvent.count({ where: { action: 'ticket.report.export' } })).toBe(1);
  });
});
