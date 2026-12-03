import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET debe tener al menos 32 caracteres'),
  IDENTITY_PROVIDER: z.enum(['dev', 'claveunica']).default('dev'),
  SIGNATURE_PROVIDER: z.enum(['mock', 'firmagob']).default('mock'),
  FIRMAGOB_ENABLED: z.coerce.boolean().default(false),
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./storage-dev'),
});

export type Env = z.infer<typeof schema>;

/** Validación estricta al iniciar. Los modos de simulación quedan prohibidos en producción. */
export function loadEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  const env = schema.parse(raw);
  if (env.NODE_ENV === 'production') {
    if (env.IDENTITY_PROVIDER === 'dev') throw new Error('IDENTITY_PROVIDER=dev no está permitido en producción');
    if (env.SIGNATURE_PROVIDER === 'mock') throw new Error('SIGNATURE_PROVIDER=mock no está permitido en producción');
    if (env.STORAGE_PROVIDER === 'local') throw new Error('STORAGE_PROVIDER=local no está permitido en producción');
  }
  return env;
}
