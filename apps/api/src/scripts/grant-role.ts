/**
 * Agrega un perfil de la plataforma a personas, buscándolas por RUN o por nombre (todas las palabras deben coincidir y la persona debe ser única).
 * No quita perfiles. No asigna el de administrador de la plataforma (para eso, create-admin.js). Queda en la auditoría.
 *   node dist/scripts/grant-role.js GESTION_PERSONAS "Martin Gandara" "Cristian Padilla" "Leonardo Semann" [--aplicar]
 * Sin --aplicar solo muestra a quién encontró.
 */
import '../load-env-file';
import { PrismaClient } from '@prisma/client';
import { ROLES, isValidRun, normalizeRun } from '@slep/shared';

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const mask = (run: string) => run.replace(/^(\d+)(\d{3})-/, '***$2-');

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--aplicar');
  const [role, ...who] = args.filter((a) => a !== '--aplicar');
  if (!role || !(ROLES as readonly string[]).includes(role) || role === 'ADMIN_PLATAFORMA' || !who.length) {
    console.error(`Uso: grant-role.js <PERFIL> "<nombre o RUN>" ... [--aplicar]\nPerfiles: ${ROLES.filter((r) => r !== 'ADMIN_PLATAFORMA').join(', ')}`);
    process.exit(2);
  }
  const prisma = new PrismaClient();
  let problems = 0;
  try {
    const users = await prisma.user.findMany({ where: { active: true }, include: { roles: true, memberships: { include: { orgUnit: true }, take: 1 } } });
    for (const q of who) {
      const found = isValidRun(q) ? users.filter((u) => u.run === normalizeRun(q)) : users.filter((u) => slug(q).split(' ').every((w) => slug(u.fullName).split(' ').includes(w)));
      if (found.length !== 1) { problems++; console.log(`✗ «${q}»: ${found.length ? `${found.length} coincidencias (${found.map((u) => u.fullName).join('; ')}): use el RUN` : 'no se encontró a una persona activa'}`); continue; }
      const u = found[0];
      const has = u.roles.some((r) => r.role === role && !r.orgUnitId);
      console.log(`${has ? '=' : apply ? '✓' : '·'} ${u.fullName} (${mask(u.run)}) · ${u.memberships[0]?.orgUnit.name ?? 'sin unidad'} · ${has ? `ya tiene ${role}` : apply ? `se agregó ${role}` : `se agregaría ${role}`}`);
      if (!has && apply) {
        await prisma.$transaction([
          prisma.userRole.create({ data: { userId: u.id, role } }),
          prisma.auditEvent.create({ data: { action: 'user.role.grant', entity: 'User', entityId: u.id, diff: { role, via: 'cli' } } }),
        ]);
      }
    }
    if (!apply) console.log('\nVista previa: repita con --aplicar para guardar.');
    process.exitCode = problems ? 1 : 0;
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
