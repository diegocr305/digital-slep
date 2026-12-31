/**
 * Importación de tickets desde un CSV de Jira, desde la pantalla de administración de la mesa de ayuda (misma lógica que scripts/importar-jira.ts).
 * Primero se simula (vista previa con el resumen, los avisos y los errores) y recién después se aplica. Solo la administración de la plataforma.
 */
import { BadRequestException, ForbiddenException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { AuthUser } from '../auth/auth';
import { PrismaService } from '../prisma/prisma.service';
import { JIRA_ORIGIN, importFreshdesk, norm } from './freshdesk-import';
import { AUTOMATION, convertJira } from './jira-convert';
import { TicketSlaService } from './tickets.sla';

type Severity = 'error' | 'warning' | 'info';
export type JiraImportOptions = { cola?: string; agentes?: string; spam?: string; rut?: string };

/** «Nombre en Jira = correo o RUN», una por línea (o separadas por «;»). */
export function parseAgentLines(text: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of (text ?? '').split(/[\n;]+/)) {
    const i = raw.lastIndexOf('=');
    if (i < 1) continue;
    const name = raw.slice(0, i).trim(); const target = raw.slice(i + 1).trim();
    if (name && target) out[name] = target;
  }
  return out;
}

@Injectable()
export class JiraImportService {
  constructor(private readonly prisma: PrismaService, private readonly sla: TicketSlaService) {}

  /**
   * Recalcula los plazos de lo importado de Jira con la política de la mesa (horario, feriados, prioridad y tipo), como si cada ticket se hubiera creado en su fecha,
   * y toma la primera respuesta del primer mensaje del equipo. Corrige las importaciones que quedaron con el plazo igual a la fecha de creación (todo figuraba vencido).
   */
  async recalcSla(u: AuthUser) {
    if (!u.roles.includes('ADMIN_PLATAFORMA')) throw new ForbiddenException('Solo la administración de la plataforma recalcula plazos');
    const tickets = await this.prisma.ticket.findMany({
      where: { source: JIRA_ORIGIN.source },
      include: { category: { select: { useOwnSla: true, slaHours: true } }, requester: { select: { fullName: true } }, entries: { where: { kind: 'PUBLIC' }, orderBy: { createdAt: 'asc' }, select: { createdAt: true, authorId: true, authorLabel: true } } },
    });
    const cals = new Map<string, Awaited<ReturnType<TicketSlaService['calendarFor']>>>();
    let updated = 0, within = 0, measured = 0;
    for (const t of tickets) {
      if (!cals.has(t.queueId)) cals.set(t.queueId, await this.sla.calendarFor(t.queueId));
      const due = await this.sla.dueDates({ createdAt: t.createdAt, queueId: t.queueId, priority: t.priority, slaPausedMin: t.slaPausedMin }, t.category, cals.get(t.queueId));
      const first = t.entries.find((e) => (e.authorId ? e.authorId !== t.requesterId : !!e.authorLabel && e.authorLabel !== t.requester.fullName && !AUTOMATION.has(e.authorLabel)));
      const firstResponseAt = t.firstResponseAt ?? first?.createdAt ?? null;
      await this.prisma.ticket.update({ where: { id: t.id }, data: { slaDueAt: due.slaDueAt, firstResponseDueAt: due.firstResponseDueAt, firstResponseAt } });
      updated++;
      const done = t.resolvedAt ?? t.closedAt;
      if (done) { measured++; if (done <= due.slaDueAt) within++; }
    }
    return { updated, measured, within, pct: measured ? Math.round((within / measured) * 100) : null };
  }

  async run(u: AuthUser, file: Express.Multer.File | undefined, o: JiraImportOptions, dryRun: boolean) {
    if (!u.roles.includes('ADMIN_PLATAFORMA')) throw new ForbiddenException('Solo la administración de la plataforma importa tickets');
    if (!file?.buffer?.length) throw new BadRequestException('Adjunte el archivo CSV exportado de Jira');
    const cola = (o.cola || 'TI').trim();
    let conv: ReturnType<typeof convertJira>;
    try { conv = convertJira(file.buffer.toString('utf8'), { includeSpam: o.spam === '1' || o.spam === 'true', rut: o.rut === 'completo' ? 'completo' : 'enmascarar' }); }
    catch (e) { throw new BadRequestException(e instanceof Error ? e.message : 'El archivo no es una exportación válida de Jira'); }
    const queue = await this.prisma.ticketQueue.findUnique({ where: { code: cola }, include: { categories: true } });
    if (!queue) throw new BadRequestException(`La cola «${cola}» no existe`);
    const have = new Map(queue.categories.map((c) => [norm(c.name), c.name]));
    const tipos: Record<string, string> = {};
    const missing: string[] = [];
    for (const c of conv.categories) { const real = have.get(norm(c)); if (real) tipos[c] = real; else missing.push(c); }
    const mapping = { cola, tipos, agentes: parseAgentLines(o.agentes), estados: {}, prioridades: {}, abiertos: 'mantener' as const };
    const payload = { tickets: conv.tickets };
    // Siempre se simula primero: con errores no se guarda nada.
    const sim = await importFreshdesk(this.prisma, payload, mapping, { apply: false, actorId: u.id, origin: JIRA_ORIGIN });
    const problems = [...conv.unparsed.map((p) => ({ ticket: p.key, message: p.message })), ...sim.problems];
    const findings: { severity: Severity; code: string; message: string; ref?: string }[] = [];
    for (const p of problems.slice(0, 50)) findings.push({ severity: 'error', code: 'TICKET', message: p.message, ref: p.ticket });
    if (problems.length > 50) findings.push({ severity: 'error', code: 'TICKET', message: `… y ${problems.length - 50} problemas más.` });
    for (const [name, n] of Object.entries(sim.unmatchedAgents).sort((a, b) => b[1] - a[1])) {
      findings.push({ severity: 'warning', code: 'AGENTE', message: `El agente «${name}» (${n} ticket(s)) no tiene cuenta en la plataforma: sus tickets quedarían sin asignar. Agregue «${name} = correo institucional» en la asignación de agentes.` });
    }
    if (missing.length) findings.push({ severity: 'warning', code: 'TIPO', message: `Estos tipos de solicitud no existen en la cola ${cola} y se guardarán en «${JIRA_ORIGIN.fallbackCategory}»: ${missing.join(', ')}.` });
    if (conv.skippedSpam.length) findings.push({ severity: 'info', code: 'SPAM', message: `${conv.skippedSpam.length} correo(s) automáticos (boletines, notificaciones) se omiten.` });
    if (conv.redactions) findings.push({ severity: 'info', code: 'OCULTOS', message: `${conv.redactions} clave(s) provisorias o RUN se ocultaron en los textos.` });
    if (sim.existing) findings.push({ severity: 'info', code: 'EXISTENTES', message: `${sim.existing} ticket(s) ya estaban importados y se omiten.` });
    const byCat: Record<string, number> = {};
    for (const t of conv.tickets as { tipo: string }[]) byCat[t.tipo] = (byCat[t.tipo] ?? 0) + 1;
    const rows = Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([tipo, tickets]) => ({ tipo, tickets }));
    const summary = (created: number, newRequesters: number, messages: number, matchedAgents: number) => ({
      errors: problems.length, total: conv.tickets.length + conv.skippedSpam.length + conv.unparsed.length, tickets: created, existing: sim.existing, spam: conv.skippedSpam.length,
      messages, redactions: conv.redactions, newRequesters, matchedAgents,
    });
    const preview = { dryRun, applied: false, summary: summary(sim.created, sim.newRequesters, sim.messages, sim.matchedAgents), findings, rows };
    if (dryRun) return preview;
    if (problems.length) throw new UnprocessableEntityException({ code: 'ETL_HAS_ERRORS', message: 'Corrija los errores antes de importar', ...preview });
    const done = await importFreshdesk(this.prisma, payload, mapping, { apply: true, actorId: u.id, origin: JIRA_ORIGIN });
    const after = done.problems.map((p) => ({ severity: 'error' as const, code: 'TICKET', message: p.message, ref: p.ticket }));
    return { dryRun, applied: true, summary: { ...summary(done.created, done.newRequesters, done.messages, done.matchedAgents), errors: after.length }, findings: [...findings.filter((f) => f.severity !== 'error'), ...after], rows };
  }
}
