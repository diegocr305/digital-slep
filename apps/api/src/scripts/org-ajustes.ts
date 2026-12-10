/**
 * Ajustes de estructura y cargos que no vienen en la carga de Gestión de Personas y que esa carga no deshace.
 * Lee un archivo JSON (que NO va al repositorio: tiene nombres de personas) y aplica, en este orden:
 *   - cargosVacantes: cargo sin titular que ejerce otra persona como subrogante. { nombre, reportaA, dependen[], ejerce | null, documento? }
 *   - cargosLocales:  cargo adicional de una persona, visible en el organigrama. { persona, cargo }
 *   - perfiles:       perfil de la plataforma para una persona (no quita perfiles). { persona, perfil }
 *   - firmantesCdp:   firmante del CDP. { persona, puesto: "PRESUPUESTO" | "SUBDIRECCION", calidad }
 * Las personas se buscan por RUN o por nombre (todas las palabras deben coincidir y la persona debe ser única).
 * Repetirlo no duplica nada. Todo queda en la auditoría. Sin --aplicar solo muestra lo que haría.
 *   node dist/scripts/org-ajustes.js ajustes.json --por <RUN de quien ejecuta> [--aplicar]
 *   En el servidor el script corre dentro de un contenedor: el archivo se entrega por la entrada estándar con «-» (ver docs/organigrama.md).
 * Ejemplo de archivo: docs/organigrama.md (sección «Cargos y ajustes»).
 */
import '../load-env-file';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { ROLES, isValidRun, normalizeRun } from '@slep/shared';
import { z } from 'zod';
import { ensureVacantPost } from '../org/posts';

const person = z.string().trim().min(2);
const fileSchema = z.object({
  cargosVacantes: z.array(z.object({ nombre: z.string().trim().min(3), reportaA: person, dependen: z.array(person).default([]), ejerce: person.nullable(), documento: z.string().trim().nullish() })).default([]),
  cargosLocales: z.array(z.object({ persona: person, cargo: z.string().trim().min(3).max(120) })).default([]),
  perfiles: z.array(z.object({ persona: person, perfil: z.enum(ROLES as unknown as [string, ...string[]]) })).default([]),
  firmantesCdp: z.array(z.object({ persona: person, puesto: z.enum(['PRESUPUESTO', 'SUBDIRECCION']), calidad: z.string().trim().min(3).max(160) })).default([]),
});
const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const mask = (run: string) => run.replace(/^(\d+)(\d{3})-/, '***$2-');

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--aplicar');
  const por = args.includes('--por') ? args[args.indexOf('--por') + 1] : undefined;
  const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--por');
  if (!file || !por || !isValidRun(por)) { console.error('Uso: org-ajustes.js ajustes.json --por <RUN de quien ejecuta> [--aplicar]'); process.exit(2); }
  const cfg = fileSchema.parse(JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\uFEFF/, '')));
  const prisma = new PrismaClient();
  let problems = 0;
  try {
    const actor = await prisma.user.findUnique({ where: { run: normalizeRun(por) }, include: { roles: true } });
    if (!actor || !actor.roles.some((r) => r.role === 'ADMIN_PLATAFORMA' || r.role === 'GESTION_PERSONAS')) throw new Error('Quien ejecuta debe ser administrador de la plataforma o de Gestión de Personas');
    const users = await prisma.user.findMany({ where: { active: true, source: { not: 'cargo' } }, include: { roles: true } });
    const find = (q: string) => {
      const found = isValidRun(q) ? users.filter((u) => u.run === normalizeRun(q)) : users.filter((u) => slug(q).split(' ').every((w) => slug(u.fullName).split(' ').includes(w)));
      if (found.length !== 1) { problems++; console.log(`✗ «${q}»: ${found.length ? `${found.length} coincidencias (${found.map((u) => u.fullName).join('; ')}): use el RUN` : 'no se encontró a una persona activa'}`); return null; }
      return found[0];
    };
    const say = (done: boolean, text: string) => console.log(`${done ? '✓' : '·'} ${text}`);

    for (const c of cfg.cargosVacantes) {
      const boss = find(c.reportaA);
      const members = c.dependen.map(find);
      const acting = c.ejerce ? find(c.ejerce) : null;
      if (!boss || members.some((m) => !m) || (c.ejerce && !acting)) continue;
      const input = { name: c.nombre, reportsToId: boss.id, memberIds: members.map((m) => m!.id), actingId: acting?.id ?? null, document: c.documento ?? null, createdById: actor.id };
      const label = `Cargo vacante «${c.nombre}»: reporta a ${boss.fullName}; dependen ${members.map((m) => m!.fullName).join(', ') || 'nadie'}; ${acting ? `lo ejerce ${acting.fullName} (S)` : 'sin subrogante (suben a la jefatura)'}`;
      if (!apply) { say(false, label); continue; }
      const r = await prisma.$transaction(async (tx) => {
        const res = await ensureVacantPost(tx, input);
        await tx.auditEvent.create({ data: { actorId: actor.id, action: 'org.post.vacant', entity: 'User', entityId: res.postId, diff: { name: c.nombre, ...res, actingId: acting?.id ?? null } } });
        return res;
      });
      say(true, `${label} [${r.created ? 'cargo creado' : 'cargo existente'}, ${r.moved} persona(s) movida(s), subrogancia ${r.subrogation}]`);
    }

    for (const c of cfg.cargosLocales) {
      const u = find(c.persona);
      if (!u) continue;
      const has = u.localPositions.includes(c.cargo);
      say(apply && !has, `${u.fullName} (${mask(u.run)}): cargo «${c.cargo}» ${has ? 'ya estaba' : apply ? 'agregado' : 'se agregaría'}`);
      if (apply && !has) {
        await prisma.$transaction([
          prisma.user.update({ where: { id: u.id }, data: { localPositions: { push: c.cargo } } }),
          prisma.auditEvent.create({ data: { actorId: actor.id, action: 'org.position.add', entity: 'User', entityId: u.id, diff: { cargo: c.cargo } } }),
        ]);
        u.localPositions.push(c.cargo);
      }
    }

    for (const c of cfg.perfiles) {
      const u = find(c.persona);
      if (!u) continue;
      if (c.perfil === 'ADMIN_PLATAFORMA') { problems++; console.log('✗ ADMIN_PLATAFORMA no se asigna por aquí (use create-admin.js)'); continue; }
      const has = u.roles.some((r) => r.role === c.perfil && !r.orgUnitId);
      say(apply && !has, `${u.fullName} (${mask(u.run)}): perfil ${c.perfil} ${has ? 'ya lo tenía' : apply ? 'agregado' : 'se agregaría'}`);
      if (apply && !has) {
        await prisma.$transaction([
          prisma.userRole.create({ data: { userId: u.id, role: c.perfil } }),
          prisma.auditEvent.create({ data: { actorId: actor.id, action: 'user.role.grant', entity: 'User', entityId: u.id, diff: { role: c.perfil, via: 'org-ajustes' } } }),
        ]);
        u.roles.push({ id: '', userId: u.id, role: c.perfil, orgUnitId: null });
      }
    }

    for (const c of cfg.firmantesCdp) {
      const u = find(c.persona);
      if (!u) continue;
      const has = await prisma.cdpSigner.findFirst({ where: { userId: u.id, slot: c.puesto, capacity: c.calidad, active: true } });
      say(apply && !has, `${u.fullName} (${mask(u.run)}): firmante del CDP por ${c.puesto} como «${c.calidad}» ${has ? 'ya estaba' : apply ? 'agregado' : 'se agregaría'}`);
      if (apply && !has) {
        const row = await prisma.cdpSigner.create({ data: { userId: u.id, slot: c.puesto, capacity: c.calidad } });
        await prisma.auditEvent.create({ data: { actorId: actor.id, action: 'cdp.signer.create', entity: 'CdpSigner', entityId: row.id, diff: { slot: c.puesto, capacity: c.calidad, via: 'org-ajustes' } } });
      }
    }
    const others = await prisma.cdpSigner.findMany({ where: { active: true }, orderBy: [{ slot: 'asc' }, { createdAt: 'asc' }] });
    if (cfg.firmantesCdp.length) {
      const names = new Map((await prisma.user.findMany({ where: { id: { in: others.map((o) => o.userId) } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
      console.log('\nFirmantes del CDP vigentes (si sobra alguno, se apaga en Administrar Presupuesto > Firmantes):');
      for (const o of others) console.log(`  ${o.slot}: ${names.get(o.userId) ?? '?'} · ${o.capacity}`);
    }
    if (!apply) console.log('\nVista previa: repita con --aplicar para guardar.');
    process.exitCode = problems ? 1 : 0;
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
