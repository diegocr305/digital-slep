/**
 * Importa a la Mesa de ayuda los tickets de una exportación CSV de Jira (ver docs/mesa-de-ayuda.md).
 *   node dist/scripts/importar-jira.js --archivo "Jira.csv" --por <RUN de quien ejecuta> [--cola TI] [--aplicar]
 *        [--con-spam] [--rut completo] [--agentes agentes.json]
 * - Sin --aplicar solo simula: muestra qué se crearía, los tipos asignados y los agentes sin cuenta.
 * - Cada ticket recibe un código correlativo MA-AAAA-NNNN (por fecha de creación), igual que los tickets nuevos.
 * - Se omiten los correos automáticos (boletines, notificaciones) salvo --con-spam.
 * - Las claves provisorias se tapan y los RUN se enmascaran salvo --rut completo.
 * - agentes.json: { "Nombre en Jira": "RUN o correo en la plataforma" }.
 * Repetirlo no duplica: los tickets ya importados (clave de Jira) se omiten. No envía correos.
 */
import '../load-env-file';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { isValidRun, normalizeRun } from '@slep/shared';
import { importFreshdesk, JIRA_ORIGIN, norm } from '../tickets/freshdesk-import';
import { convertJira } from '../tickets/jira-convert';

const arg = (args: string[], name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--aplicar');
  const file = arg(args, '--archivo'), por = arg(args, '--por'), cola = arg(args, '--cola') ?? 'TI', agentsFile = arg(args, '--agentes');
  if (!file || !por || !isValidRun(por)) { console.error('Uso: importar-jira.js --archivo "Jira.csv" --por <RUN de quien ejecuta> [--cola TI] [--aplicar] [--con-spam] [--rut completo] [--agentes agentes.json]'); process.exit(2); }
  const agentes: Record<string, string> = agentsFile ? JSON.parse(readFileSync(agentsFile, 'utf8').replace(/^\uFEFF/, '')) : {};
  const conv = convertJira(readFileSync(file, 'utf8'), { includeSpam: args.includes('--con-spam'), rut: arg(args, '--rut') === 'completo' ? 'completo' : 'enmascarar' });
  const prisma = new PrismaClient();
  try {
    const actor = await prisma.user.findUnique({ where: { run: normalizeRun(por) }, include: { roles: true } });
    if (!actor || !actor.roles.some((r) => r.role === 'ADMIN_PLATAFORMA')) throw new Error('Quien ejecuta debe ser administrador de la plataforma');
    const queue = await prisma.ticketQueue.findUnique({ where: { code: cola }, include: { categories: true } });
    if (!queue) throw new Error(`La cola «${cola}» no existe`);
    const have = new Map(queue.categories.map((c) => [norm(c.name), c.name]));
    const tipos: Record<string, string> = {};
    const missing: string[] = [];
    for (const c of conv.categories) { const real = have.get(norm(c)); if (real) tipos[c] = real; else missing.push(c); }
    const r = await importFreshdesk(prisma, { tickets: conv.tickets }, { cola, tipos, agentes, estados: {}, prioridades: {}, abiertos: 'mantener' }, { apply, actorId: actor.id, origin: JIRA_ORIGIN });
    console.log(apply ? 'APLICADO' : 'SIMULACIÓN (nada se guardó; agregue --aplicar)');
    console.log(`Tickets en el CSV: ${conv.tickets.length + conv.skippedSpam.length + conv.unparsed.length}. Correos automáticos omitidos: ${conv.skippedSpam.length}. ${apply ? 'Creados' : 'Se crearían'}: ${r.created}. Ya importados antes: ${r.existing}. Omitidos por error: ${r.skipped + conv.unparsed.length}.`);
    console.log(`Mensajes ${apply ? 'creados' : 'a crear'} (incluye la nota de origen): ${r.messages}. Claves y RUN tapados: ${conv.redactions}.`);
    console.log(`Solicitantes: ${r.matchedRequesters} ya existían; ${r.newRequesters} ${apply ? 'se crearon' : 'se crearían'} como cuentas inactivas. Tickets con agente identificado: ${r.matchedAgents}.`);
    const list = (title: string, o: Record<string, number>) => { const e = Object.entries(o).sort((a, b) => b[1] - a[1]); if (e.length) { console.log(`${title}:`); for (const [k, n] of e) console.log(`  ${n} × ${k}`); } };
    const byCat: Record<string, number> = {};
    for (const t of conv.tickets) { const k = String((t as { tipo: string }).tipo); byCat[k] = (byCat[k] ?? 0) + 1; }
    list('Tipo de solicitud asignado (Jira no trae tipo; se clasificó por palabras del asunto)', byCat);
    list('Agentes de Jira sin cuenta en la plataforma (quedan sin asignar; use --agentes)', r.unmatchedAgents);
    if (missing.length) console.log(`Tipos que no existen en la cola ${cola} (van a «${JIRA_ORIGIN.fallbackCategory}»): ${missing.join(', ')}`);
    const problems = [...conv.unparsed, ...r.problems.map((p) => ({ key: p.ticket, message: p.message }))];
    if (problems.length) { console.log(`Problemas (${problems.length}):`); for (const p of problems.slice(0, 50)) console.log(`  ${p.key}: ${p.message}`); process.exitCode = 1; }
  } finally { await prisma.$disconnect(); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
