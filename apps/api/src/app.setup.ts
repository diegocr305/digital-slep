import { INestApplication } from '@nestjs/common';
import connectPgSimple from 'connect-pg-simple';
import type { NextFunction, Request, Response } from 'express';
import session from 'express-session';
import helmet from 'helmet';
import { Pool } from 'pg';
import { Env } from './config/env';
import { pgPoolConfig } from './config/pg-pool';

declare module 'express-session' {
  interface SessionData {
    oidcState?: string;
    /** Momento (ms) en que se emitió el state: el intento de ingreso vence a los 10 minutos. */
    oidcStateAt?: number;
    userId?: string;
    run?: string;
    /** Momento (ms) de la última autenticación: respalda la firma electrónica simple. */
    authAt?: number;
    /** Método con que ingresó la persona. */
    authProvider?: 'claveunica' | 'google';
    /** Intento de ingreso con Google en curso (state, nonce y verificador PKCE). */
    googleAttempt?: { state: string; nonce: string; codeVerifier: string };
    /** Ruta interna a la que volver después del ingreso. */
    returnTo?: string;
    notice?: 'no_autorizado' | 'no_autorizado_google' | 'correo_repetido' | 'estado_invalido' | 'error_claveunica' | 'error_google' | 'dominio_no_permitido' | 'cancelado';
  }
}

export const SESSION_COOKIE = 'slep.sid';
/** Cabecera que el frontend envía en toda petición que modifica datos. Un sitio externo no puede agregarla sin CORS. */
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'slep-digital';

/** Configuración HTTP compartida por main.ts y las pruebas e2e. */
export function configureApp(app: INestApplication, env: Env) {
  const http = app.getHttpAdapter().getInstance();
  // Detrás de Nginx: necesario para cookies Secure y la IP real del cliente.
  http.set('trust proxy', 1);
  http.disable('x-powered-by');

  app.use(helmet());

  const PgStore = connectPgSimple(session);
  const pool = new Pool(pgPoolConfig(env.DATABASE_URL, env.DATABASE_CA_FILE));
  app.use(
    session({
      name: SESSION_COOKIE,
      secret: env.SESSION_SECRET,
      store: new PgStore({ pool, tableName: 'user_sessions', createTableIfMissing: false }),
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        httpOnly: true,
        // Lax permite que la cookie viaje en la redirección de vuelta desde ClaveÚnica (GET de nivel superior).
        sameSite: 'lax',
        secure: env.APP_BASE_URL.startsWith('https://'),
        maxAge: env.SESSION_MAX_AGE_MINUTES * 60_000,
        path: '/',
      },
    }),
  );

  // CSRF: toda petición que modifica datos debe traer la cabecera propia del frontend.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.get(CSRF_HEADER) !== CSRF_VALUE) return res.status(403).json({ code: 'CSRF_REJECTED' });
    next();
  });

  app.enableShutdownHooks();
  return { close: () => pool.end() };
}
