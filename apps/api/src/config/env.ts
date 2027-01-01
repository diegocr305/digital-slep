import { z } from 'zod';

export const LOGIN_METHODS = ['claveunica', 'google'] as const;
export type LoginMethod = (typeof LOGIN_METHODS)[number];

const csv = z.string().default('').transform((s) => s.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** Ambiente de despliegue. QA corre con NODE_ENV=production pero sus documentos se declaran de prueba. */
  DEPLOYMENT_ENV: z.enum(['production', 'qa', 'development']).optional(),
  PORT: z.coerce.number().default(3000),
  /** URL pública de la aplicación (origen único web + API). */
  APP_BASE_URL: z.string().url().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1),
  /** CA del servidor PostgreSQL (bundle RDS de AWS) para verificar TLS en la conexión de sesiones (pg). */
  DATABASE_CA_FILE: z.string().optional(),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET debe tener al menos 32 caracteres'),
  SESSION_MAX_AGE_MINUTES: z.coerce.number().int().positive().default(480),
  /**
   * dev = identidad simulada por cabecera (solo desarrollo/pruebas).
   * session = ingreso real con los métodos de LOGIN_METHODS. "claveunica" se mantiene como alias de session con ClaveÚnica.
   */
  IDENTITY_PROVIDER: z.enum(['dev', 'session', 'claveunica']).default('dev'),
  /** Métodos de ingreso habilitados, separados por coma: claveunica, google. */
  LOGIN_METHODS: csv,
  /** Antigüedad máxima de la autenticación para firmar con firma electrónica simple. */
  FES_MAX_AUTH_AGE_MINUTES: z.coerce.number().int().positive().default(30),
  /** Métodos de ingreso aceptados como respaldo de la firma electrónica simple (lo define Jurídica). */
  /** Métodos de ingreso con los que se puede marcar asistencia desde el celular (en producción, claveunica; google solo en pruebas). */
  MARCAJE_ALLOWED_METHODS: z.string().default('claveunica,google').transform((s) => s.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)),
  FES_ALLOWED_METHODS: z.string().default('claveunica,google').transform((s) => s.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)),
  /** sandbox | qa | production: solo informativo y para auditoría; los endpoints oficiales son los mismos. */
  CLAVEUNICA_ENV: z.enum(['sandbox', 'qa', 'production']).default('sandbox'),
  CLAVEUNICA_CLIENT_ID: z.string().optional(),
  CLAVEUNICA_CLIENT_SECRET: z.string().optional(),
  CLAVEUNICA_REDIRECT_URI: z.string().url().optional(),
  CLAVEUNICA_LOGOUT_REDIRECT_URI: z.string().url().optional(),
  /** Google Workspace (cuentas institucionales). */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().url().optional(),
  GOOGLE_ALLOWED_DOMAINS: csv,
  /** mock = simulación (solo dev/test) | disabled = sin firma electrónica avanzada | firmagob */
  SIGNATURE_PROVIDER: z.enum(['mock', 'disabled', 'firmagob']).default('mock'),
  FIRMAGOB_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./storage-dev'),
  /** Bucket privado de Lightsail (API compatible S3). Credenciales: cadena por defecto del SDK o claves de acceso. */
  S3_BUCKET: z.string().optional(),
  /** Prefijo por ambiente dentro del bucket compartido (p. ej. "qa/"). Vacío en producción. */
  STORAGE_PREFIX: z.string().regex(/^([a-z0-9-]+\/)?$/, 'STORAGE_PREFIX debe ser vacío o del tipo "qa/"').default(''),
  S3_REGION: z.string().default('us-east-1'),
  S3_ENDPOINT: z.string().url().optional(),
  /** Solo para servicios compatibles que lo exigen (p. ej. un simulador S3 en pruebas locales). Lightsail no lo necesita. */
  S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  /** Tamaño máximo de PDF subido (firma manuscrita digitalizada). */
  UPLOAD_MAX_MB: z.coerce.number().positive().default(10),
  /**
   * Correo saliente (avisos de pendientes). Sin SMTP_HOST no se envía nada: el resumen solo se informa en la consola.
   * Google Workspace: smtp.gmail.com, puerto 465 (TLS) o 587 (STARTTLS), usuario = la casilla y una clave de aplicación.
   */
  /** Llave con que se cifran las claves de aplicación de las casillas por sede (mínimo 32 caracteres). Si falta, se usa SESSION_SECRET. */
  MAIL_SECRET_KEY: z.string().min(32, 'MAIL_SECRET_KEY debe tener al menos 32 caracteres').optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: z.string().optional().transform((s) => s?.trim()),
  /** La clave de aplicación de Google se muestra en grupos de 4 con espacios; se ignoran para que pegarla tal cual también funcione. */
  SMTP_PASS: z.string().optional().transform((s) => s?.replace(/\s+/g, '')),
  MAIL_FROM: z.string().optional(),
  /** Espera aleatoria, en segundos, entre un aviso y el siguiente (3 y 7 en producción). 0 = sin espera. */
  MAIL_SPACING_MIN_S: z.coerce.number().min(0).max(120).default(0),
  MAIL_SPACING_MAX_S: z.coerce.number().min(0).max(120).default(0),
  /** Segundos que vale un QR de la tableta desde que se muestra (por defecto 120). La tableta lo renueva cada 25 s. */
  MARCAJE_QR_TTL_SECONDS: z.coerce.number().int().min(30).max(600).default(120),
  /** Tope de comprobantes de marca por correo en 24 horas, por casilla (Google permite 2.000 mensajes por día y por casilla; el resto queda para los demás avisos). */
  MARCAJE_RECEIPT_MAX_24H: z.coerce.number().int().min(0).default(1000),
  /** Dominios a los que se envían avisos (los correos institucionales). */
  MAIL_ALLOWED_DOMAINS: z.string().default('slepvalparaiso.cl').transform((s) => s.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)),
});

export type Env = Omit<z.infer<typeof schema>, 'DEPLOYMENT_ENV'> & {
  DEPLOYMENT_ENV: 'production' | 'qa' | 'development';
  /** Ingreso real con sesión de servidor (no simulado). */
  sessionMode: boolean;
  /** Métodos de ingreso efectivos. */
  loginMethods: LoginMethod[];
};

function assertRedirectUri(name: string, value: string, production: boolean) {
  const u = new URL(value);
  if (u.search) throw new Error(`${name} no debe incluir query`);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname)) throw new Error(`${name} no puede usar una dirección IP`);
  if (production && u.protocol !== 'https:') throw new Error(`${name} debe usar HTTPS en producción`);
}

/** Validación estricta al iniciar. Los modos de simulación quedan prohibidos en producción. */
export function loadEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.parse(raw);
  const production = parsed.NODE_ENV === 'production';
  const sessionMode = parsed.IDENTITY_PROVIDER !== 'dev';
  let methods = parsed.LOGIN_METHODS;
  if (parsed.IDENTITY_PROVIDER === 'claveunica' && !methods.length) methods = ['claveunica'];
  const unknown = methods.filter((m) => !(LOGIN_METHODS as readonly string[]).includes(m));
  if (unknown.length) throw new Error(`LOGIN_METHODS desconocidos: ${unknown.join(', ')}`);
  if (sessionMode && !methods.length) throw new Error('Defina LOGIN_METHODS (claveunica, google)');
  const DEPLOYMENT_ENV = parsed.DEPLOYMENT_ENV ?? (production ? 'production' : 'development');
  if (DEPLOYMENT_ENV === 'production' && !production) throw new Error('DEPLOYMENT_ENV=production requiere NODE_ENV=production');
  const env: Env = { ...parsed, DEPLOYMENT_ENV, sessionMode, loginMethods: sessionMode ? (methods as LoginMethod[]) : [] };

  if (env.loginMethods.includes('claveunica')) {
    const missing = (['CLAVEUNICA_CLIENT_ID', 'CLAVEUNICA_CLIENT_SECRET', 'CLAVEUNICA_REDIRECT_URI', 'CLAVEUNICA_LOGOUT_REDIRECT_URI'] as const).filter((k) => !env[k]);
    if (missing.length) throw new Error(`Faltan variables de ClaveÚnica: ${missing.join(', ')}`);
    assertRedirectUri('CLAVEUNICA_REDIRECT_URI', env.CLAVEUNICA_REDIRECT_URI!, production);
    assertRedirectUri('CLAVEUNICA_LOGOUT_REDIRECT_URI', env.CLAVEUNICA_LOGOUT_REDIRECT_URI!, production);
  }
  if (env.loginMethods.includes('google')) {
    const missing = (['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'] as const).filter((k) => !env[k]);
    if (missing.length) throw new Error(`Faltan variables de Google: ${missing.join(', ')}`);
    if (!env.GOOGLE_ALLOWED_DOMAINS.length) throw new Error('GOOGLE_ALLOWED_DOMAINS es obligatorio: solo se aceptan cuentas institucionales');
    assertRedirectUri('GOOGLE_REDIRECT_URI', env.GOOGLE_REDIRECT_URI!, production);
  }
  if (env.STORAGE_PROVIDER === 's3' && !env.S3_BUCKET) throw new Error('STORAGE_PROVIDER=s3 requiere S3_BUCKET');
  if (!!env.S3_ACCESS_KEY_ID !== !!env.S3_SECRET_ACCESS_KEY) throw new Error('S3_ACCESS_KEY_ID y S3_SECRET_ACCESS_KEY van juntas');
  if (production) {
    if (!sessionMode) throw new Error('IDENTITY_PROVIDER=dev no está permitido en producción');
    if (env.SIGNATURE_PROVIDER === 'mock') throw new Error('SIGNATURE_PROVIDER=mock no está permitido en producción');
    if (env.STORAGE_PROVIDER === 'local') throw new Error('STORAGE_PROVIDER=local no está permitido en producción');
    if (!env.APP_BASE_URL.startsWith('https://')) throw new Error('APP_BASE_URL debe usar HTTPS en producción');
  }
  return env;
}

/** Etiqueta del ambiente de pruebas de ClaveÚnica (null en producción o si ClaveÚnica no está habilitada). */
export function claveUnicaTestEnv(env: Env) {
  return env.loginMethods.includes('claveunica') && env.CLAVEUNICA_ENV !== 'production' ? env.CLAVEUNICA_ENV : null;
}
