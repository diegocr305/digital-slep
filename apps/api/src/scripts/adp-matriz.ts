/**
 * Carga la matriz de monitoreo del ADP II sobre los convenios de la plataforma (ver docs/adp-ii-matriz.md).
 *   node dist/scripts/adp-matriz.js matriz.xlsx --por <RUN de quien ejecuta> [--aplicar]
 * - matriz.xlsx: el Excel de Planificación (queda fuera del repositorio: trae el nombre del directivo). Lo normal es cargarlo desde la plataforma (Planificación > ADP II > Administrar); este script es la alternativa por consola.
 * - Sin --aplicar solo muestra lo que cambiaría. Repetirlo no duplica nada.
 */
import '../load-env-file';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { isValidRun, normalizeRun } from '@slep/shared';
import { applyMatriz } from '../planning/adp-matriz';
import { parseMatrizXlsx } from '../planning/adp-matriz-xlsx';

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--aplicar');
  const por = args.includes('--por') ? args[args.indexOf('--por') + 1] : undefined;
  const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--por');
  if (!file || !por || !isValidRun(por)) { console.error('Uso: adp-matriz.js matriz.xlsx --por <RUN de quien ejecuta> [--aplicar]'); process.exit(2); }
  const prisma = new PrismaClient();
  try {
    const actor = await prisma.user.findUnique({ where: { run: normalizeRun(por) }, include: { roles: true } });
    if (!actor || !actor.roles.some((r) => r.role === 'ADMIN_PLATAFORMA' || r.role === 'PLANIFICACION_CONTROL')) throw new Error('Quien ejecuta debe ser administrador de la plataforma o de Planificación');
    const parsed = await parseMatrizXlsx(readFileSync(file));
    for (const pr of parsed.problems) console.log(`! ${pr}`);
    const lines = await applyMatriz(prisma, parsed.matriz, { apply, actorId: actor.id });
    console.log(apply ? 'APLICADO' : 'SIMULACIÓN (nada se guardó; agregue --aplicar)');
    const mark = { ok: '✓', info: '·', warn: '!', error: '✗' } as const;
    for (const l of lines) console.log(`${mark[l.level]} ${l.text}`);
    if (lines.some((l) => l.level === 'error')) process.exitCode = 1;
  } finally { await prisma.$disconnect(); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });