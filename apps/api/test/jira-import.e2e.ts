import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import { importFreshdesk, JIRA_ORIGIN } from '../src/tickets/freshdesk-import';
import { classify, convertJira, jiraToText, parseJiraDate, redact } from '../src/tickets/jira-convert';
import { JiraImportService, parseAgentLines } from '../src/tickets/jira-import.service';
import { TicketSlaService } from '../src/tickets/tickets.sla';
import type { PrismaService } from '../src/prisma/prisma.service';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const ADMIN = run(59000001);
const prisma = new PrismaClient();
let actorId = '';

const HEADER = ['Resumen', 'Clave de incidencia', 'Estado', 'Prioridad', 'Resolución', 'Persona asignada', 'ID de la persona asignada', 'Informador', 'ID del informador', 'Creada', 'Actualizada', 'Resuelta', 'Descripción', 'Adjunto', 'Comentario', 'Comentario'];
const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
const row = (o: { sum: string; key: string; rep: string; repId?: string; created: string; desc?: string; comments?: string[]; agent?: [string, string]; prio?: string }) =>
  [o.sum, o.key, 'Finalizada', o.prio ?? 'Medium', 'Listo', o.agent?.[0] ?? '', o.agent?.[1] ?? '', o.rep, o.repId ?? 'qm:x:rep1', o.created, o.created, o.created, o.desc ?? '', 'x;id;captura.png;https://x/1', o.comments?.[0] ?? '', o.comments?.[1] ?? ''].map(q).join(',');
const CSV = [
  HEADER.map(q).join(','),
  row({ sum: 'Re: Restablecer clave de Juan', key: 'SOP-2', rep: 'maria.perez@escuela.cl', created: '07/abr/26 10:00 AM', desc: '{color:#172B4D}*Hola*{color}, mi RUT es 12.345.678-5. Clave Provisoria: Educ++2026', agent: ['Ana Agente', 'qm:x:ag1'], comments: ['07/abr/26 11:00 AM;qm:x:ag1;Listo, la nueva clave es slep2026 {adf}{"a":1}{adf}', '07/abr/26 12:00 PM;qm:x:rep1;Gracias'] }),
  row({ sum: 'Solicitud de correo para estudiantes', key: 'SOP-1', rep: 'Pedro Sin Correo', created: '06/mar/26 9:15 AM', prio: 'Lowest' }),
  row({ sum: 'Webinar gratis', key: 'SOP-3', rep: 'seminarios@proveedor.com', created: '08/abr/26 8:00 AM' }),
].join('\r\n');

beforeAll(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE "AuditEvent","TicketEntry","Ticket","TicketCategory","TicketQueue","TicketCounter","UserRole","User" CASCADE');
  const queue = await prisma.ticketQueue.create({ data: { code: 'TIJ', name: 'TI Jira' } });
  await prisma.ticketCategory.createMany({ data: ['Restablecer o cambiar contraseña', 'Creación de cuentas', 'Otra consulta de TI'].map((name) => ({ queueId: queue.id, name })) });
  actorId = (await prisma.user.create({ data: { run: ADMIN, fullName: 'Admin', email: 'admin@ejemplo.invalid' } })).id;
});
afterAll(async () => { await prisma.$disconnect(); });

describe('conversión de Jira', () => {
  it('entiende las fechas de Jira en hora de Chile (verano e invierno)', () => {
    expect(parseJiraDate('06/abr/26 11:35 AM')).toBe('2026-04-06T15:35:00.000Z');
    expect(parseJiraDate('20/mar/26 12:05 PM')).toBe('2026-03-20T15:05:00.000Z');
    expect(parseJiraDate('12/jun/26 12:00 AM')).toBe('2026-06-12T04:00:00.000Z');
    expect(parseJiraDate('basura')).toBeNull();
  });
  it('limpia el marcado de Jira', () => {
    expect(jiraToText('{color:#172B4D}*Hola*{color} !img.png|thumbnail! [Ana|mailto:ana@x.cl] {adf}{"x":1}{adf}fin')).toBe('Hola [imagen: img.png] Ana (ana@x.cl) fin');
  });
  it('tapa claves provisorias y enmascara RUN', () => {
    const c = { n: 0 };
    const out = redact('RUN 12.345.678-5, Clave Provisoria: Educ++2026. La nueva clave es abc123 y 235689', 'enmascarar', c);
    expect(out).not.toMatch(/Educ|abc123|235689|12\.345/);
    expect(out).toContain('**.***.***-5');
    expect(redact('12.345.678-5', 'completo')).toBe('12.345.678-5');
  });
  it('clasifica por el asunto', () => {
    expect(classify('Restablecer clave de Juan', '')).toBe('Restablecer o cambiar contraseña');
    expect(classify('Solicitud de correo para estudiantes', '')).toBe('Creación de cuentas');
    expect(classify('SOLICITUD URGENTE', '')).toBe('Otra consulta de TI');
  });
  it('omite correos automáticos y arma comentarios con autor', () => {
    const c = convertJira(CSV);
    expect(c.skippedSpam.map((s) => s.key)).toEqual(['SOP-3']);
    expect(convertJira(CSV, { includeSpam: true }).tickets).toHaveLength(3);
    const t = c.tickets.find((x) => x.id === 'SOP-2') as { asunto: string; descripcion: string; conversaciones: { entrante: boolean; autor: { nombre: string }; texto: string }[] };
    expect(t.asunto).toBe('Restablecer clave de Juan');
    expect(t.descripcion).not.toMatch(/Educ|12\.345/);
    expect(t.conversaciones.map((x) => [x.entrante, x.autor.nombre])).toEqual([[false, 'Ana Agente'], [true, 'Maria Perez']]);
    expect(t.conversaciones[0].texto).not.toContain('slep2026');
  });
});

describe('importación de Jira con código correlativo', () => {
  const origin = JIRA_ORIGIN;
  const mapping = { cola: 'TIJ', tipos: { 'Restablecer o cambiar contraseña': 'Restablecer o cambiar contraseña', 'Creación de cuentas': 'Creación de cuentas', 'Otra consulta de TI': 'Otra consulta de TI' } };
  const file = () => ({ tickets: convertJira(CSV).tickets });
  it('la simulación no guarda nada', async () => {
    const r = await importFreshdesk(prisma, file(), mapping, { apply: false, actorId, origin });
    expect(r.created).toBe(2);
    expect(await prisma.ticket.count()).toBe(0);
  });
  it('numera por fecha de creación, conserva fechas y es repetible', async () => {
    const r = await importFreshdesk(prisma, file(), mapping, { apply: true, actorId, origin });
    expect(r.created).toBe(2);
    const t = await prisma.ticket.findMany({ orderBy: { createdAt: 'asc' }, include: { entries: { orderBy: { createdAt: 'asc' } }, requester: true } });
    expect(t.map((x) => [x.code, x.externalId, x.source, x.status])).toEqual([['MA-2026-0001', 'SOP-1', 'JIRA', 'CERRADO'], ['MA-2026-0002', 'SOP-2', 'JIRA', 'CERRADO']]);
    expect(t[0].priority).toBe('BAJA');
    expect(t[0].requester.fullName).toBe('Pedro Sin Correo');
    expect(t[0].requester.run.startsWith('JI-')).toBe(true);
    expect(t[1].entries.map((e) => e.kind)).toEqual(['EVENT', 'PUBLIC', 'PUBLIC']);
    expect(t[1].entries[0].body).toContain('Resolución en Jira: Listo');
    expect(t[1].createdAt.toISOString()).toBe('2026-04-07T14:00:00.000Z');
    const again = await importFreshdesk(prisma, file(), mapping, { apply: true, actorId, origin });
    expect(again.created).toBe(0);
    expect(again.existing).toBe(2);
    expect(await prisma.ticket.count()).toBe(2);
    expect((await prisma.ticketCounter.findUnique({ where: { year: 2026 } }))?.last).toBe(2);
  });
});

describe('importación desde la pantalla de administración', () => {
  const svc = new JiraImportService(prisma as unknown as PrismaService, new TicketSlaService(prisma as unknown as PrismaService));
  const admin = () => ({ id: actorId, run: ADMIN, fullName: 'Admin', roles: ['ADMIN_PLATAFORMA'], authMethod: 'claveunica' as const });
  const file = () => ({ buffer: Buffer.from(CSV, 'utf8'), size: CSV.length, originalname: 'jira.csv' }) as unknown as Express.Multer.File;
  beforeAll(async () => {
    await prisma.$executeRawUnsafe('TRUNCATE "AuditEvent","TicketEntry","Ticket","TicketCategory","TicketQueue","TicketCounter","UserRole","User" CASCADE');
    const queue = await prisma.ticketQueue.create({ data: { code: 'TIJ', name: 'TI Jira' } });
    await prisma.ticketCategory.createMany({ data: ['Restablecer o cambiar contraseña', 'Creación de cuentas', 'Otra consulta de TI'].map((name) => ({ queueId: queue.id, name })) });
    actorId = (await prisma.user.create({ data: { run: ADMIN, fullName: 'Admin', email: 'admin@ejemplo.invalid' } })).id;
    await prisma.user.create({ data: { run: run(59000002), fullName: 'Ana Agente Real', email: 'ana.agente@slepvalparaiso.cl' } });
  });
  it('interpreta la asignación de agentes escrita a mano', () => {
    expect(parseAgentLines('Ana Agente = ana.agente@slepvalparaiso.cl\n\nGustavo Salinas = mauricio@slepvalparaiso.cl; Otro = 12345678-5\nsin igual')).toEqual({
      'Ana Agente': 'ana.agente@slepvalparaiso.cl', 'Gustavo Salinas': 'mauricio@slepvalparaiso.cl', Otro: '12345678-5',
    });
  });
  it('solo la administración de la plataforma importa y el archivo es obligatorio', async () => {
    await expect(svc.run({ ...admin(), roles: ['FUNCIONARIO'] }, file(), { cola: 'TIJ' }, true)).rejects.toMatchObject({ status: 403 });
    await expect(svc.run(admin(), undefined, { cola: 'TIJ' }, true)).rejects.toMatchObject({ status: 400 });
    await expect(svc.run(admin(), file(), { cola: 'NOEXISTE' }, true)).rejects.toMatchObject({ status: 400 });
    await expect(svc.run(admin(), { buffer: Buffer.from('a,b\n1,2'), size: 7, originalname: 'x.csv' } as unknown as Express.Multer.File, { cola: 'TIJ' }, true)).rejects.toMatchObject({ status: 400 });
  });
  it('la vista previa no guarda y avisa de los agentes sin cuenta; con la asignación los reconoce', async () => {
    const pre = await svc.run(admin(), file(), { cola: 'TIJ' }, true);
    expect(pre).toMatchObject({ dryRun: true, applied: false, summary: { errors: 0, total: 3, tickets: 2, spam: 1, existing: 0 } });
    expect(pre.findings.some((f) => f.code === 'AGENTE' && f.message.includes('Ana Agente'))).toBe(true);
    expect(pre.rows.map((r) => r.tickets).reduce((a, b) => a + b, 0)).toBe(2);
    expect(await prisma.ticket.count()).toBe(0);
    const mapped = await svc.run(admin(), file(), { cola: 'TIJ', agentes: 'Ana Agente = ana.agente@slepvalparaiso.cl' }, true);
    expect(mapped.summary.matchedAgents).toBe(1);
    expect(mapped.findings.some((f) => f.code === 'AGENTE')).toBe(false);
  });
  it('aplica con la asignación, numera, asigna al agente y no duplica al repetir', async () => {
    const o = { cola: 'TIJ', agentes: 'Ana Agente = ana.agente@slepvalparaiso.cl' };
    const done = await svc.run(admin(), file(), o, false);
    expect(done).toMatchObject({ dryRun: false, applied: true, summary: { tickets: 2, errors: 0 } });
    const t = await prisma.ticket.findMany({ orderBy: { createdAt: 'asc' }, include: { assignee: true } });
    expect(t.map((x) => x.code)).toEqual(['MA-2026-0001', 'MA-2026-0002']);
    expect(t[1].assignee?.fullName).toBe('Ana Agente Real');
    const again = await svc.run(admin(), file(), o, false);
    expect(again.summary).toMatchObject({ tickets: 0, existing: 2 });
    expect(await prisma.ticket.count()).toBe(2);
  });
  it('lo importado trae plazos de la mesa (no la fecha de creación) y la primera respuesta del equipo; se pueden recalcular', async () => {
    const t = await prisma.ticket.findFirstOrThrow({ where: { externalId: 'SOP-2' } });
    expect(t.slaDueAt.getTime()).toBeGreaterThan(t.createdAt.getTime());
    expect(t.firstResponseDueAt?.getTime()).toBeGreaterThan(t.createdAt.getTime());
    expect(t.firstResponseAt?.toISOString()).toBe('2026-04-07T15:00:00.000Z'); // el primer comentario del agente
    const good = { slaDueAt: t.slaDueAt, firstResponseDueAt: t.firstResponseDueAt };
    await prisma.ticket.updateMany({ where: { source: 'JIRA' }, data: { slaDueAt: t.createdAt, firstResponseDueAt: t.createdAt, firstResponseAt: null } });
    await expect(svc.recalcSla({ ...admin(), roles: ['FUNCIONARIO'] })).rejects.toMatchObject({ status: 403 });
    const r = await svc.recalcSla(admin());
    expect(r.updated).toBe(2);
    const back = await prisma.ticket.findFirstOrThrow({ where: { externalId: 'SOP-2' } });
    expect(back.slaDueAt).toEqual(good.slaDueAt);
    expect(back.firstResponseDueAt).toEqual(good.firstResponseDueAt);
    expect(back.firstResponseAt?.toISOString()).toBe('2026-04-07T15:00:00.000Z');
    expect(r.pct).not.toBeNull();
  });  it('con el RUN completo y los correos automáticos incluidos, lo respeta', async () => {
    const pre = await svc.run(admin(), file(), { cola: 'TIJ', spam: '1', rut: 'completo' }, true);
    expect(pre.summary.spam).toBe(0);
    expect(pre.summary.tickets).toBe(1); // el tercero (correo automático) es nuevo; los otros dos ya estaban
  });
});