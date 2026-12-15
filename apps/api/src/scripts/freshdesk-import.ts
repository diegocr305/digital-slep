/**
 * Importa tickets antiguos de Freshdesk a la Mesa de ayuda (ver docs/freshdesk-importacion.md).
 *   node dist/scripts/freshdesk-import.js tickets.json mapeo.json --por <RUN de quien ejecuta> [--aplicar]
 * - tickets.json: archivo normalizado que generan tools/freshdesk/descargar.cjs o convertir-csv.cjs (NO va al repositorio: tiene datos personales).
 * - mapeo.json: cola de destino, tipos, estados y agentes. Con «-» como archivo se lee la entrada estándar (solo uno de los dos).
 * - Sin --aplicar solo simula y muestra el resultado esperado, los tipos y agentes sin equivalencia y los problemas.
 * Repetirlo no duplica: los tickets ya importados se omiten. No envía correos.
 */
import '../load-env-file';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { isValidRun, normalizeRun } from '@slep/shared';
import { importFreshdesk } from '../tickets/freshdesk-import';

const read = (f: string) => JSON.parse(readFileSync(f === '-' ? 0 : f, 'utf8').replace(/^\uFEFF/, ''));
async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--aplicar');
  const por = args.includes('--por') ? args[args.indexOf('--por') + 1] : undefined;
  const files = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--por');
  if (files.length !== 2 || !por || !isValidRun(por)) { console.error('Uso: freshdesk-import.js tickets.json mapeo.json --por <RUN de quien ejecuta> [--aplicar]'); process.exit(2); }
  const prisma = new PrismaClient();
  try {
    const actor = await prisma.user.findUnique({ where: { run: normalizeRun(por) }, include: { roles: true } });
    if (!actor || !actor.roles.some((r) => r.role === 'ADMIN_PLATAFORMA')) throw new Error('Quien ejecuta debe ser administrador de la plataforma');
    const r = await importFreshdesk(prisma, read(files[0]), read(files[1]), { apply, actorId: actor.id });
    console.log(`${apply ? 'APLICADO' : 'SIMULACIÓN (nada se guardó; agregue --aplicar)'}`);
    console.log(`Tickets en el archivo: ${r.total}. ${apply ? 'Creados' : 'Se crearían'}: ${r.created}. Ya importados antes: ${r.existing}. Omitidos: ${r.skipped}.`);
    console.log(`Mensajes ${apply ? 'creados' : 'a crear'} (incluye la nota de origen): ${r.messages}.`);
    console.log(`Solicitantes: ${r.matchedRequesters} ya existían en la plataforma; ${r.newRequesters} ${apply ? 'se crearon' : 'se crearían'} como cuentas inactivas.`);
    console.log(`Tickets con agente identificado: ${r.matchedAgents}.`);
    const list = (title: string, o: Record<string, number>) => { const e = Object.entries(o).sort((a, b) => b[1] - a[1]); if (e.length) { console.log(`${title}:`); for (const [k, n] of e) console.log(`  ${n} × ${k}`); } };
    list('Agentes sin cuenta en la plataforma (quedan sin asignar; use «agentes» del mapeo si el correo es otro)', r.unmatchedAgents);
    list('Tipos de Freshdesk sin equivalencia (van a «Importado de Freshdesk» o al tipo por defecto)', r.unmappedTypes);
    if (r.problems.length) { console.log(`Problemas (${r.problems.length}):`); for (const p of r.problems.slice(0, 50)) console.log(`  #${p.ticket}: ${p.message}`); if (r.problems.length > 50) console.log(`  … y ${r.problems.length - 50} más`); }
    if (r.problems.length) process.exitCode = 1;
  } finally { await prisma.$disconnect(); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
