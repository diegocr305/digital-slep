import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  /** URL pública de la aplicación (origen único web + API). */
  APP_BASE_URL: z.string().url().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1),
  /** CA del servidor PostgreSQL (bundle RDS de AWS) para verificar TLS en la conexión de sesiones (pg). */
  DATABASE_CA_FILE: z.string().optional(),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET debe tener al menos 32 caracteres'),
  SESSION_MAX_AGE_MINUTES: z.coerce.number().int().positive().default(480),
  /** Antigüedad máxima de la autenticación ClaveÚnica para firmar con firma electrónica simple. */
  FES_MAX_AUTH_AGE_MINUTES: z.coerce.number().int().positive().default(30),
  IDENTITY_PROVIDER: z.enum(['dev', 'claveunica']).default('dev'),
  /** sandbox | qa | production: solo informativo y para auditoría; los endpoints oficiales son los mismos. */
  CLAVEUNICA_ENV: z.enum(['sandbox', 'qa', 'production']).default('sandbox'),
  CLAVEUNICA_CLIENT_ID: z.string().optional(),
  CLAVEUNICA_CLIENT_SECRET: z.string().optional(),
  CLAVEUNICA_REDIRECT_URI: z.string().url().optional(),
  CLAVEUNICA_LOGOUT_REDIRECT_URI: z.string().url().optional(),
  /** mock = simulación (solo dev/test) | disabled = sin firma electrónica, solo firma manuscrita digitalizada | firmagob */
  SIGNATURE_PROVIDER: z.enum(['mock', 'disabled', 'firmagob']).default('mock'),
  FIRMAGOB_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./storage-dev'),
  /** Bucket privado de Lightsail (API compatible S3). Credenciales: cadena por defecto del SDK o claves de acceso. */
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_ENDPOINT: z.string().url().optional(),
  /** Solo para servicios compatibles que lo exigen (p. ej. MinIO en pruebas locales). Lightsail no lo necesita. */
  S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  /** Tamaño máximo de PDF subido (firma manuscrita digitalizada). */
  UPLOAD_MAX_MB: z.coerce.number().positive().default(10),
});

export type Env = z.infer<typeof schema>;

/** Validación estricta al iniciar. Los modos de simulación quedan prohibidos en producción. */
export function loadEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  const env = schema.parse(raw);
  if (env.IDENTITY_PROVIDER === 'claveunica') {
    const missing = (['CLAVEUNICA_CLIENT_ID', 'CLAVEUNICA_CLIENT_SECRET', 'CLAVEUNICA_REDIRECT_URI', 'CLAVEUNICA_LOGOUT_REDIRECT_URI'] as const)
      .filter((k) => !env[k]);
    if (missing.length) throw new Error(`Faltan variables de ClaveÚnica: ${missing.join(', ')}`);
    for (const k of ['CLAVEUNICA_REDIRECT_URI', 'CLAVEUNICA_LOGOUT_REDIRECT_URI'] as const) {
      const u = new URL(env[k]!);
      if (u.search) throw new Error(`${k} no debe incluir query (manual ClaveÚnica)`);
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname)) throw new Error(`${k} no puede usar una dirección IP (manual ClaveÚnica)`);
    }
  }
  if (env.STORAGE_PROVIDER === 's3' && !env.S3_BUCKET) throw new Error('STORAGE_PROVIDER=s3 requiere S3_BUCKET');
  if (!!env.S3_ACCESS_KEY_ID !== !!env.S3_SECRET_ACCESS_KEY) throw new Error('S3_ACCESS_KEY_ID y S3_SECRET_ACCESS_KEY van juntas');
  if (env.NODE_ENV === 'production') {
    if (env.IDENTITY_PROVIDER === 'dev') throw new Error('IDENTITY_PROVIDER=dev no está permitido en producción');
    if (env.SIGNATURE_PROVIDER === 'mock') throw new Error('SIGNATURE_PROVIDER=mock no está permitido en producción');
    if (env.STORAGE_PROVIDER === 'local') throw new Error('STORAGE_PROVIDER=local no está permitido en producción');
    for (const k of ['APP_BASE_URL', 'CLAVEUNICA_REDIRECT_URI', 'CLAVEUNICA_LOGOUT_REDIRECT_URI'] as const) {
      if (env[k] && !env[k]!.startsWith('https://')) throw new Error(`${k} debe usar HTTPS en producción`);
    }
  }
  return env;
}
