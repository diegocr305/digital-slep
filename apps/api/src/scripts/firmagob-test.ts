/**
 * Prueba de integración con FirmaGob.
 *
 * Ambiente TEST (firmas SIN validez), con los datos genéricos del manual; no requiere credenciales:
 *   node dist/scripts/firmagob-test.js test desatendida
 *   node dist/scripts/firmagob-test.js test atendida <OTP>     (OTP de la semilla de prueba del manual, Anexo A)
 *
 * Ambiente PRODUCCIÓN: usa FIRMAGOB_API_TOKEN_KEY, FIRMAGOB_SECRET y FIRMAGOB_ENTITY del entorno y un titular real
 * con certificado vigente. Genera una firma VÁLIDA, por lo que exige confirmación explícita:
 *   node dist/scripts/firmagob-test.js production atendida <OTP> <RUN sin DV> "<Propósito>" --confirmo-firma-real
 */
import '../load-env-file';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderActa } from '../documents/acta.pdf';
import { FIRMAGOB_TEST_SANDBOX, FirmaGobClient } from '../signatures/firmagob.client';

async function main() {
  const [envArg = 'test', mode = 'desatendida', otp, runArg, purposeArg, confirm] = process.argv.slice(2);
  if (envArg !== 'test' && envArg !== 'production') throw new Error('Ambiente: test | production');
  const env: 'test' | 'production' = envArg;
  if (mode === 'atendida' && !otp) throw new Error('La firma atendida requiere el código OTP del titular');
  if (env === 'production' && confirm !== '--confirmo-firma-real') throw new Error('En producción la firma es real: agregue --confirmo-firma-real');

  const cfg = env === 'test'
    ? { env, apiTokenKey: FIRMAGOB_TEST_SANDBOX.apiTokenKey, secret: FIRMAGOB_TEST_SANDBOX.secret, entity: FIRMAGOB_TEST_SANDBOX.entity }
    : { env, apiTokenKey: req('FIRMAGOB_API_TOKEN_KEY'), secret: req('FIRMAGOB_SECRET'), entity: req('FIRMAGOB_ENTITY') };
  const holder = env === 'test'
    ? (mode === 'atendida' ? FIRMAGOB_TEST_SANDBOX.attended : FIRMAGOB_TEST_SANDBOX.unattended)
    : { run: runArg, purpose: purposeArg };
  if (!holder.run || !holder.purpose) throw new Error('Indique RUN (sin DV) y propósito');

  const pdf = await renderActa({
    actaId: '00000000-0000-4000-8000-000000000000', version: 1, createdAt: new Date(), type: 'ENTREGA_INICIAL',
    recipient: { name: 'PRUEBA DE INTEGRACIÓN FIRMAGOB', run: '0-0' }, operatorName: 'SLEP Digital',
    items: [{ position: 1, description: 'Documento de prueba', brandModel: '-', serialOrInventory: '-', condition: 'N' }],
    watermark: env === 'test' ? 'PRUEBA FIRMAGOB - SIN VALIDEZ' : 'PRUEBA DE INTEGRACIÓN',
  });
  const client = new FirmaGobClient(cfg);
  console.log(`Ambiente ${env} (${client.url}) · firma ${mode} · RUN ${holder.run} · propósito "${holder.purpose}"`);
  const r = await client.signPdf({ run: holder.run, purpose: holder.purpose, otp: mode === 'atendida' ? otp : undefined, pdf, description: 'Prueba de integración SLEP Digital' });
  const out = join(tmpdir(), `firmagob-${env}-${Date.now()}.pdf`);
  writeFileSync(out, r.signedPdf);
  console.log(`OK: PDF firmado (${r.signedPdf.length} bytes, solicitud ${r.requestId ?? '-'}) guardado en ${out}`);
}

function req(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`Falta ${name}`);
  return v;
}

main().catch((e) => {
  console.error('FALLA:', e instanceof Error ? e.message : e);
  process.exit(1);
});
