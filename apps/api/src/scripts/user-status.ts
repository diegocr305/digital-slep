/**
 * Activa o desactiva a una persona desde la consola del servidor (por ejemplo, el usuario de prueba que repite el correo del administrador).
 * No permite dejar la plataforma sin ningún administrador activo. Queda en la auditoría como acción de sistema.
 *   docker compose -f infra/compose/docker-compose.yml run --rm --no-deps api-qa node dist/scripts/user-status.js <RUN> activar|desactivar
 */
import '../load-env-file';
import { PrismaClient } from '@prisma/client';
import { isValidRun, normalizeRun } from '@slep/shared';

async function main() {
  const [runArg, action] = process.argv.slice(2);
  if (!runArg || !isValidRun(runArg) || !['activar', 'desactivar'].includes(action ?? '')) {
    console.error('Uso: user-status.js <RUN> activar|desactivar');
    process.exit(2);
  }
  const run = normalizeRun(runArg);
  const active = action === 'activar';
  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findUnique({ where: { run }, include: { roles: true } });
    if (!user) { console.error('No existe una persona con ese RUN'); process.exit(1); }
    if (!active && user.roles.some((r) => r.role === 'ADMIN_PLATAFORMA')) {
      const others = await prisma.user.count({ where: { active: true, id: { not: user.id }, roles: { some: { role: 'ADMIN_PLATAFORMA' } } } });
      if (!others) { console.error('Es el único administrador de plataforma activo: cree otro con create-admin.js antes de desactivarlo'); process.exit(1); }
    }
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { active } }),
      prisma.auditEvent.create({ data: { action: active ? 'user.activate' : 'user.deactivate', entity: 'User', entityId: user.id, diff: { via: 'cli' } } }),
    ]);
    console.log(`${user.fullName} (${run.replace(/^(\d+)(\d{3})-/, '***$2-')}) quedó ${active ? 'activo' : 'inactivo'}.`);
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
