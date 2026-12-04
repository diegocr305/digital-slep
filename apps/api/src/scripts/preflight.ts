/**
 * Verificación previa al arranque, ejecutada DENTRO del contenedor de la API (mismas credenciales y red que en producción):
 *   docker compose -f infra/compose/docker-compose.yml run --rm --no-deps api node dist/scripts/preflight.js
 * 1. Configuración válida (loadEnv).
 * 2. Base de datos con el usuario de la aplicación: conecta, lee, y NO puede crear tablas (privilegios mínimos).
 * 3. Almacenamiento: escribe, consulta, lee (verificando el hash) y elimina un objeto de prueba.
 */
import '../load-env-file';
import { PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { loadEnv } from '../config/env';
import { LocalDevStorage, S3CompatibleStorage, sha256 } from '../storage/storage';

async function step(name: string, fn: () => Promise<string | void>) {
  try {
    const detail = await fn();
    console.log(`OK    ${name}${detail ? ` (${detail})` : ''}`);
    return true;
  } catch (e) {
    console.log(`FALLA ${name}: ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}

async function main() {
  let env: ReturnType<typeof loadEnv>;
  try {
    env = loadEnv();
    console.log(`OK    configuración (ambiente=${env.DEPLOYMENT_ENV}, NODE_ENV=${env.NODE_ENV}, ingreso=${env.sessionMode ? env.loginMethods.join('+') : 'simulado'}, firma=${env.SIGNATURE_PROVIDER}, almacenamiento=${env.STORAGE_PROVIDER})`);
  } catch (e) {
    console.log(`FALLA configuración: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }

  const prisma = new PrismaClient();
  const results: boolean[] = [];
  results.push(await step('base de datos: conexión', async () => {
    const r = await prisma.$queryRaw<{ u: string; v: string }[]>`select current_user as u, split_part(version(), ' ', 2) as v`;
    return `usuario ${r[0].u}, PostgreSQL ${r[0].v}`;
  }));
  results.push(await step('base de datos: lectura de tablas', async () => `${await prisma.user.count()} usuarios`));
  results.push(await step('base de datos: privilegios mínimos (no puede crear tablas)', async () => {
    try {
      await prisma.$executeRawUnsafe('CREATE TABLE _preflight_no_debe_existir (i int)');
    } catch (e) {
      // Solo cuenta como correcto un permiso denegado (SQLSTATE 42501); cualquier otro error es una falla real.
      if (/42501|permission denied/i.test(String((e as Error).message))) return 'permiso denegado, como se espera';
      throw e;
    }
    await prisma.$executeRawUnsafe('DROP TABLE _preflight_no_debe_existir');
    throw new Error('el usuario de la aplicación PUEDE crear tablas: revisar infra/sql/01-crear-base-y-roles.sql');
  }));
  await prisma.$disconnect();

  const storage = env.STORAGE_PROVIDER === 's3' ? S3CompatibleStorage.fromEnv(env) : new LocalDevStorage(env.STORAGE_LOCAL_DIR);
  const key = `_preflight/${new Date().toISOString().slice(0, 10)}/${randomBytes(8).toString('hex')}.txt`;
  const data = Buffer.from(`preflight ${new Date().toISOString()}`);
  results.push(await step(`almacenamiento: escritura (${env.STORAGE_PROVIDER}${env.S3_BUCKET ? ` ${env.S3_BUCKET}` : ''})`, async () => { await storage.put(key, data, 'text/plain'); }));
  results.push(await step('almacenamiento: consulta y lectura con hash', async () => {
    if (!(await storage.head(key))) throw new Error('el objeto no aparece');
    if (sha256(await storage.get(key)) !== sha256(data)) throw new Error('el contenido leído no coincide');
  }));
  results.push(await step('almacenamiento: eliminación del objeto de prueba', async () => { await storage.delete(key); }));

  const ok = results.every(Boolean);
  console.log(ok ? 'PREFLIGHT OK' : 'PREFLIGHT CON FALLAS');
  process.exit(ok ? 0 : 1);
}
main();
