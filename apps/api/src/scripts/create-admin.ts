/**
 * Crea o habilita el PRIMER Administrador de Plataforma (sin él nadie puede ingresar a registrar usuarios).
 * En el servidor:
 *   docker compose -f infra/compose/docker-compose.yml run --rm api node dist/scripts/create-admin.js 12.345.678-5 "Nombre Apellido" correo@slepvalparaiso.cl
 * Queda registrado en la auditoría como acción de sistema.
 */
import '../load-env-file';
import { PrismaClient } from '@prisma/client';
import { isValidRun, normalizeRun } from '@slep/shared';

async function main() {
  const [runArg, name, email] = process.argv.slice(2);
  if (!runArg || !isValidRun(runArg) || !name || name.trim().length < 3) {
    console.error('Uso: create-admin.js <RUN> "<Nombre completo>" [correo]');
    process.exit(2);
  }
  const run = normalizeRun(runArg);
  const prisma = new PrismaClient();
  try {
    const user = await prisma.$transaction(async (tx) => {
      const u = await tx.user.upsert({
        where: { run },
        update: { active: true, fullName: name.trim(), ...(email ? { email } : {}) },
        create: { run, fullName: name.trim(), email, source: 'bootstrap' },
      });
      const has = await tx.userRole.findFirst({ where: { userId: u.id, role: 'ADMIN_PLATAFORMA', orgUnitId: null } });
      if (!has) await tx.userRole.create({ data: { userId: u.id, role: 'ADMIN_PLATAFORMA' } });
      await tx.auditEvent.create({ data: { action: 'user.bootstrap_admin', entity: 'User', entityId: u.id, diff: { via: 'cli' } } });
      return u;
    });
    console.log(`Administrador de Plataforma habilitado: ${user.fullName} (${user.run.replace(/^(\d+)(\d{3})-/, '***$2-')})`);
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
