/**
 * Diagnóstico de ingreso, sin modificar nada. Muestra los últimos ingresos rechazados (RUN y correo enmascarados) y,
 * si se indica un RUN o un correo, si existe en la plataforma, si está activo y si el correo se repite.
 * En el servidor:
 *   docker compose -f infra/compose/docker-compose.yml run --rm --no-deps api-qa node dist/scripts/login-check.js [RUN | correo]
 */
import '../load-env-file';
import { PrismaClient } from '@prisma/client';
import { isValidRun, normalizeRun } from '@slep/shared';

const mask = (run: string) => run.replace(/^(\d+)(\d{3})-/, '***$2-');
async function main() {
  const arg = process.argv[2]?.trim();
  const prisma = new PrismaClient();
  try {
    const denied = await prisma.auditEvent.findMany({ where: { action: 'auth.login.denied' }, orderBy: { at: 'desc' }, take: 8 });
    console.log('Últimos ingresos rechazados:');
    if (!denied.length) console.log('  (ninguno)');
    for (const d of denied) console.log(`  ${d.at.toISOString()}  ${JSON.stringify(d.diff)}`);
    if (!arg) return;
    const users = arg.includes('@')
      ? await prisma.user.findMany({ where: { email: { equals: arg, mode: 'insensitive' } }, include: { roles: true } })
      : isValidRun(arg) ? await prisma.user.findMany({ where: { run: normalizeRun(arg) }, include: { roles: true } }) : [];
    console.log(`\nPersonas con ${arg.includes('@') ? 'ese correo' : 'ese RUN'}: ${users.length}`);
    for (const u of users) {
      const sameEmail = u.email ? await prisma.user.count({ where: { email: { equals: u.email, mode: 'insensitive' }, active: true } }) : 0;
      console.log(`  ${mask(u.run)} · ${u.fullName} · ${u.active ? 'activo' : 'INACTIVO'} · perfiles: ${u.roles.map((r) => r.role).join(', ') || 'ninguno'} · activos con su correo: ${sameEmail}`);
    }
    if (arg.includes('@') && users.filter((u) => u.active).length > 1) console.log('\nEl correo está en más de una persona activa: Google no puede identificar a quién corresponde. Desactive las sobrantes con user-status.js.');
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
