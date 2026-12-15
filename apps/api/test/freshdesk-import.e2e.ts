import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import { htmlToText, importFreshdesk, norm, priorityOf, statusOf, mappingSchema } from '../src/tickets/freshdesk-import';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const ADMIN = run(58000001);
const AGENT = run(58000002);
const STAFF = run(58000003);
const prisma = new PrismaClient();
let actorId = '';
let agentId = '';
let staffId = '';
const MAPPING = { cola: 'TIF', categoriaPorDefecto: 'Otra consulta', tipos: { Incidente: 'Falla de equipo' }, agentes: { 'soporte.antiguo@slep.cl': AGENT } };
const ticket = (id: number, extra: Record<string, unknown> = {}) => ({
  id, asunto: `Ticket ${id}`, descripcion: '<p>Hola,<br>no funciona el <b>internet</b>&nbsp;de la escuela.</p>', estado: 5, prioridad: 2, tipo: 'Incidente',
  solicitante: { nombre: 'Directora Escuela', correo: 'Directora@Escuela.cl' }, agente: { nombre: 'Soporte', correo: 'soporte.antiguo@slep.cl' },
  creado: '2024-03-04T14:00:00Z', actualizado: '2024-03-06T10:00:00Z', vence: '2024-03-07T14:00:00Z', primeraRespuesta: '2024-03-04T15:00:00Z', resuelto: '2024-03-06T09:00:00Z', cerrado: '2024-03-06T10:00:00Z',
  conversaciones: [
    { id: 2, privada: false, entrante: false, autor: { nombre: 'Soporte', correo: 'soporte.antiguo@slep.cl' }, texto: 'Revisamos el router.', creado: '2024-03-04T15:00:00Z' },
    { id: 1, privada: true, entrante: false, autor: { nombre: 'Soporte' }, texto: 'Nota interna: cambiar equipo.', creado: '2024-03-04T14:30:00Z', adjuntos: [{ nombre: 'foto.jpg', tamano: 100 }] },
    { id: 3, privada: false, entrante: true, autor: { nombre: 'Directora Escuela', correo: 'directora@escuela.cl' }, texto: 'Gracias, ya funciona.', creado: '2024-03-05T09:00:00Z' },
  ],
  ...extra,
});

beforeAll(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE "AuditEvent","TicketEntry","Ticket","TicketCategory","TicketQueue","UserRole","User" CASCADE');
  const q = await prisma.ticketQueue.create({ data: { code: 'TIF', name: 'TI importación' } });
  await prisma.ticketCategory.createMany({ data: [{ queueId: q.id, name: 'Falla de equipo', priority: 'ALTA' }, { queueId: q.id, name: 'Otra consulta' }] });
  actorId = (await prisma.user.create({ data: { run: ADMIN, fullName: 'Admin', email: 'admin@ejemplo.invalid' } })).id;
  agentId = (await prisma.user.create({ data: { run: AGENT, fullName: 'Agente Real', email: 'agente@ejemplo.invalid' } })).id;
  staffId = (await prisma.user.create({ data: { run: STAFF, fullName: 'Directora Escuela', email: 'directora@escuela.cl' } })).id;
});
afterAll(async () => { await prisma.$disconnect(); });

describe('equivalencias', () => {
  it('traduce estados y prioridades de Freshdesk en número, inglés o español', () => {
    const m = mappingSchema.parse({ cola: 'TI', estados: { 'En revisión': 'EN_CURSO' } });
    expect([2, 'Open', 'Pendiente', 4, 'Closed', 'Waiting on Customer', 'en revision'].map((s) => statusOf(m, String(s)))).toEqual(['EN_CURSO', 'EN_CURSO', 'EN_ESPERA', 'RESUELTO', 'CERRADO', 'EN_ESPERA', 'EN_CURSO']);
    expect(['1', 'Medium', 'Alta', 'urgent', ''].map((p) => priorityOf(m, p))).toEqual(['BAJA', 'MEDIA', 'ALTA', 'URGENTE', 'MEDIA']);
    expect(statusOf(m, 'Estado raro')).toBeNull();
    expect(norm('  Én  Revisión ')).toBe('en revision');
  });
  it('convierte HTML en texto plano', () => {
    expect(htmlToText('<p>Hola,<br>mundo&nbsp;&amp; <b>más</b></p><ul><li>uno</li></ul>')).toBe('Hola,\nmundo & más\n- uno');
  });
});

describe('importación', () => {
  it('simula sin guardar nada y avisa de lo que no tiene equivalencia', async () => {
    const r = await importFreshdesk(prisma, { tickets: [ticket(101), ticket(102, { tipo: 'Rara', estado: 'Misterioso' }), ticket(103, { tipo: 'Rara', agente: { correo: 'otro@x.cl' } })] }, MAPPING, { apply: false, actorId });
    expect(r).toMatchObject({ total: 3, created: 2, skipped: 1, newRequesters: 0, matchedRequesters: 1 });
    expect(r.unmappedTypes).toEqual({ Rara: 1 });
    expect(r.unmatchedAgents).toEqual({ 'otro@x.cl': 1 });
    expect(r.problems[0].message).toMatch(/Estado sin equivalencia/);
    expect(await prisma.ticket.count()).toBe(0);
  });
  it('importa con fechas, historial, solicitante y agente originales', async () => {
    const r = await importFreshdesk(prisma, { tickets: [ticket(201)] }, MAPPING, { apply: true, actorId });
    expect(r).toMatchObject({ created: 1, skipped: 0, messages: 4 });
    const t = await prisma.ticket.findUniqueOrThrow({ where: { source_externalId: { source: 'FRESHDESK', externalId: '201' } }, include: { entries: { orderBy: { createdAt: 'asc' } }, category: true } });
    expect(t).toMatchObject({ code: 'FD-201', status: 'CERRADO', priority: 'MEDIA', requesterId: staffId, assigneeId: agentId, title: 'Ticket 201', source: 'FRESHDESK' });
    expect(t.category.name).toBe('Falla de equipo');
    expect(t.description).toBe('Hola,\nno funciona el internet de la escuela.');
    expect(t.createdAt.toISOString()).toBe('2024-03-04T14:00:00.000Z');
    expect(t.closedAt?.toISOString()).toBe('2024-03-06T10:00:00.000Z');
    expect(t.resolvedAt?.toISOString()).toBe('2024-03-06T09:00:00.000Z');
    expect(t.firstResponseAt?.toISOString()).toBe('2024-03-04T15:00:00.000Z');
    expect(t.slaDueAt.toISOString()).toBe('2024-03-07T14:00:00.000Z');
    const [origin, note, reply, back] = t.entries;
    expect(origin).toMatchObject({ kind: 'EVENT' });
    expect(origin.body).toContain('Ticket #201 importado de Freshdesk');
    expect(note).toMatchObject({ kind: 'INTERNAL', authorLabel: 'Soporte' });
    expect(note.body).toContain('foto.jpg');
    expect(reply).toMatchObject({ kind: 'PUBLIC', authorId: agentId });
    expect(back).toMatchObject({ kind: 'PUBLIC', authorId: staffId, body: 'Gracias, ya funciona.' });
    expect(t.updatedAt.toISOString()).toBe('2024-03-06T10:00:00.000Z');
    expect(await prisma.auditEvent.count({ where: { action: 'tickets.import.freshdesk' } })).toBe(1);
  });
  it('repetir la importación no duplica y sigue funcionando con tickets nuevos', async () => {
    const r = await importFreshdesk(prisma, { tickets: [ticket(201), ticket(202)] }, MAPPING, { apply: true, actorId });
    expect(r).toMatchObject({ created: 1, existing: 1 });
    expect(await prisma.ticket.count({ where: { source: 'FRESHDESK' } })).toBe(2);
  });
  it('crea cuentas inactivas para quien no está en la plataforma y un tipo inactivo si no hay equivalencia', async () => {
    const r = await importFreshdesk(prisma, { tickets: [ticket(301, { solicitante: { nombre: 'Profe Nuevo', correo: 'profe@liceo.cl' }, tipo: 'Rara' }), ticket(302, { solicitante: { nombre: 'Profe Nuevo', correo: 'PROFE@liceo.cl' } }), ticket(303, { solicitante: {} })] }, { ...MAPPING, categoriaPorDefecto: undefined }, { apply: true, actorId });
    expect(r).toMatchObject({ created: 3, newRequesters: 2 });
    const u = await prisma.user.findMany({ where: { source: 'freshdesk' }, orderBy: { fullName: 'asc' } });
    expect(u).toHaveLength(2);
    expect(u.every((x) => !x.active)).toBe(true);
    expect(u.map((x) => x.fullName)).toEqual(['Profe Nuevo', 'Solicitante sin identificar (Freshdesk)']);
    const t = await prisma.ticket.findUniqueOrThrow({ where: { source_externalId: { source: 'FRESHDESK', externalId: '301' } }, include: { category: true } });
    expect(t.category).toMatchObject({ name: 'Importado de Freshdesk', active: false });
  });
  it('un ticket abierto sin agente queda nuevo; con la opción «cerrar» se importa cerrado', async () => {
    const open = (id: number) => ticket(id, { estado: 2, agente: {}, conversaciones: [], resuelto: null, cerrado: null, primeraRespuesta: null });
    await importFreshdesk(prisma, { tickets: [open(401)] }, MAPPING, { apply: true, actorId });
    await importFreshdesk(prisma, { tickets: [open(402)] }, { ...MAPPING, abiertos: 'cerrar' }, { apply: true, actorId });
    const a = await prisma.ticket.findUniqueOrThrow({ where: { source_externalId: { source: 'FRESHDESK', externalId: '401' } } });
    const b = await prisma.ticket.findUniqueOrThrow({ where: { source_externalId: { source: 'FRESHDESK', externalId: '402' } }, include: { entries: true } });
    expect(a).toMatchObject({ status: 'NUEVO', assigneeId: null, closedAt: null });
    expect(b.status).toBe('CERRADO');
    expect(b.closedAt).not.toBeNull();
    expect(b.entries[0].body).toContain('importó como cerrado');
  });
  it('sin correo del agente (CSV) lo busca por nombre completo único', async () => {
    await importFreshdesk(prisma, { tickets: [ticket(501, { agente: { nombre: 'agente REAL' } }), ticket(502, { agente: { nombre: 'Alguien Desconocido' } })] }, MAPPING, { apply: true, actorId });
    const a = await prisma.ticket.findUniqueOrThrow({ where: { source_externalId: { source: 'FRESHDESK', externalId: '501' } } });
    const b = await prisma.ticket.findUniqueOrThrow({ where: { source_externalId: { source: 'FRESHDESK', externalId: '502' } } });
    expect(a.assigneeId).toBe(agentId);
    expect(b.assigneeId).toBeNull();
  });
  it('rechaza una cola o un tipo de solicitud que no existe', async () => {
    await expect(importFreshdesk(prisma, { tickets: [] }, { ...MAPPING, cola: 'NOPE' }, { apply: false, actorId })).rejects.toThrow(/no existe/);
    await expect(importFreshdesk(prisma, { tickets: [] }, { ...MAPPING, tipos: { X: 'Inventado' } }, { apply: false, actorId })).rejects.toThrow(/Inventado/);
  });
});
