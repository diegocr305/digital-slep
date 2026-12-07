/**
 * Correo diario con los pendientes de cada persona (firmas, asistencia, mesa de ayuda, equipos por recuperar).
 * Se programa con cron en el servidor, una vez por ambiente (ver docs/deployment.md, «Avisos por correo»).
 *   node dist/scripts/send-digest.js            envía (si SMTP_HOST está configurado)
 *   node dist/scripts/send-digest.js --prueba   solo cuenta, no envía
 *   node dist/scripts/send-digest.js --solo correo@slepvalparaiso.cl   envía solo a esa persona (para probar la casilla)
 */
import '../load-env-file';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { PendingService } from '../notifications/notifications.module';

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--prueba');
  const i = args.indexOf('--solo');
  const only = i >= 0 ? args[i + 1] : undefined;
  if (i >= 0 && !only) { console.error('Uso: send-digest.js [--prueba] [--solo correo]'); process.exit(2); }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const r = await app.get(PendingService).sendDigests({ dryRun, only });
    if (!r.mailConfigured && !dryRun) console.log('SMTP no configurado (SMTP_HOST, SMTP_USER, SMTP_PASS): no se envió ningún correo.');
    console.log(`Personas revisadas: ${r.people} · con pendientes: ${r.withPending} · enviados: ${r.sent} · con error: ${r.failed}`);
    for (const e of r.errors) console.log(`  ${e}`);
    process.exitCode = r.failed ? 1 : 0;
  } finally {
    await app.close();
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });