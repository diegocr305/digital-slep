/**
 * Últimos envíos de correo de la plataforma (la auditoría aún no tiene pantalla).
 *   node dist/scripts/mail-log.js             los 20 más recientes
 *   node dist/scripts/mail-log.js --ultimos 50
 * Muestra la hora (Chile), si salió (mail.sent), se omitió (mail.skipped, con el motivo) o falló (mail.failed), el tipo de aviso y el correo con la mitad oculta.
 */
import '../load-env-file';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
const mask = (e: string) => e.replace(/^(.).*(@.*)$/, '$1***$2');
async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--ultimos');
  const n = Math.min(200, Math.max(1, Number(i >= 0 ? args[i + 1] : 20) || 20));
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const prisma = app.get(PrismaService);
    const events = await prisma.auditEvent.findMany({ where: { action: { startsWith: 'mail.' } }, orderBy: { at: 'desc' }, take: n });
    const users = new Map((await prisma.user.findMany({ where: { id: { in: events.map((e) => e.entityId).filter((x): x is string => !!x) } }, select: { id: true, email: true } })).map((u) => [u.id, u.email]));
    for (const e of events) {
      const d = (e.diff ?? {}) as { template?: string; reason?: string; error?: string };
      const when = e.at.toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'medium' });
      const to = e.entityId ? users.get(e.entityId) : null;
      console.log(`${when}  ${e.action.padEnd(12)} ${(d.template ?? '').padEnd(28)} ${to ? mask(to) : '-'}${d.reason ? `  motivo: ${d.reason}` : ''}${d.error ? `  error: ${d.error}` : ''}`);
    }
    const since = new Date(Date.now() - 24 * 3_600_000);
    const counts = await prisma.auditEvent.groupBy({ by: ['action'], where: { action: { startsWith: 'mail.' }, at: { gte: since } }, _count: { _all: true } });
    console.log(`Últimas 24 horas: ${counts.map((c) => `${c.action} ${c._count._all}`).join(' · ') || 'sin envíos'}`);
  } finally {
    await app.close();
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });