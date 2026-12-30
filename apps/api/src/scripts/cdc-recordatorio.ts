/**
 * Recordatorio mensual del CDC: un correo a quienes reportan cada indicador, a mes vencido (ver docs/cdc-antecedentes.md).
 * Se programa con cron una vez al día; cada convenio recibe el aviso una sola vez al mes, desde el día que fije Planificación (por defecto el 1).
 *   node dist/scripts/cdc-recordatorio.js            envía (si SMTP_HOST está configurado)
 *   node dist/scripts/cdc-recordatorio.js --prueba   solo cuenta, no envía
 *   node dist/scripts/cdc-recordatorio.js --forzar   envía aunque ya se haya enviado este mes
 */
import '../load-env-file';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { NotifyService } from '../notifications/notify.service';
import { CdcService } from '../planning/cdc.module';

async function main() {
  const args = process.argv.slice(2);
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const dryRun = args.includes('--prueba');
    const r = await app.get(CdcService).remind(new Date(), { dryRun, force: args.includes('--forzar') });
    if (!dryRun) {
      if (!app.get(NotifyService).config() && r.sent) console.log('SMTP no configurado (SMTP_HOST, SMTP_USER, SMTP_PASS): no se envió ningún correo.');
      await app.get(NotifyService).flush();
    }
    console.log(`Convenios: ${r.plans} · personas con pendientes: ${r.people} · ${dryRun ? 'a enviar' : 'enviados'}: ${dryRun ? r.people : r.sent}`);
    for (const s of r.skipped) console.log(`  ${s}`);
  } finally {
    await app.close();
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
