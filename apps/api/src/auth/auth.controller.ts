import { Controller, Get, HttpCode, Inject, NotFoundException, Post, Query, Req, Res } from '@nestjs/common';
import type { User } from '@prisma/client';
import type { Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { SESSION_COOKIE } from '../app.setup';
import { AuditService } from '../audit/audit.service';
import { loadEnv } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { CLAVEUNICA_CLIENT, GOOGLE_CLIENT, Public } from './auth.tokens';
import { ClaveUnicaClient, ClaveUnicaError, createState } from './claveunica.client';
import { GoogleAuthError, GoogleClient, newLoginAttempt } from './google.client';

/** Avisos que el frontend muestra en /login. Nunca incluyen datos personales. */
type Notice = 'no_autorizado' | 'no_autorizado_google' | 'correo_repetido' | 'estado_invalido' | 'error_claveunica' | 'error_google' | 'dominio_no_permitido' | 'cancelado';

const promisify = (fn: (cb: (err?: unknown) => void) => void) => new Promise<void>((ok, ko) => fn((e) => (e ? ko(e) : ok())));

/** Un intento de ingreso (state) vive 10 minutos; el code de ClaveÚnica vence a los 5. */
const OIDC_ATTEMPT_TTL_MS = 10 * 60_000;
function sameState(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Enmascara RUN o correo para auditoría de intentos denegados (minimización de datos). */
function maskRun(run: string) {
  return run.replace(/^(\d+)(\d{3})-(.)$/, (_m, _a, b, dv) => `***${b}-${dv}`);
}
function maskEmail(email: string) {
  const [u, d] = email.split('@');
  return `${u.slice(0, 2)}***@${d}`;
}

/** Solo rutas internas (evita redirecciones abiertas a otros sitios). */
function safeReturnTo(v?: string) {
  return v && /^\/(?![\/\\])[\w\-\/.?=&%]{0,200}$/.test(v) ? v : undefined;
}

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(CLAVEUNICA_CLIENT) private readonly cu: ClaveUnicaClient | null,
    @Inject(GOOGLE_CLIENT) private readonly google: GoogleClient | null,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Mecanismos de ingreso activos (los usa la pantalla de login). */
  @Public() @Get('config')
  config() {
    const env = loadEnv();
    return {
      identityProvider: env.sessionMode ? 'session' : 'dev',
      deploymentEnv: env.DEPLOYMENT_ENV,
      loginMethods: env.loginMethods,
      claveunicaEnv: env.loginMethods.includes('claveunica') ? env.CLAVEUNICA_ENV : null,
    };
  }

  /** Aviso pendiente tras volver del proveedor (se entrega una vez y se borra). */
  @Public() @Get('notice')
  async notice(@Req() req: Request) {
    const notice = req.session?.notice ?? null;
    if (notice) {
      delete req.session.notice;
      await promisify((cb) => req.session.save(cb));
    }
    return { notice };
  }

  private async fail(req: Request, res: Response, notice: Notice, action: string, extra?: Record<string, string>) {
    await this.audit.record({ action, entity: 'Auth', diff: extra, ip: req.ip });
    req.session.notice = notice;
    await promisify((cb) => req.session.save(cb));
    res.redirect(302, '/login');
  }

  /** Crea la sesión propia de un usuario habilitado. Regenera el identificador para evitar fijación de sesión. */
  private async startSession(req: Request, res: Response, user: User, provider: 'claveunica' | 'google') {
    const returnTo = req.session.returnTo;
    await promisify((cb) => req.session.regenerate(cb));
    req.session.userId = user.id;
    req.session.run = user.run;
    req.session.authAt = Date.now();
    req.session.authProvider = provider;
    await promisify((cb) => req.session.save(cb));
    await this.audit.record({ actorId: user.id, action: 'auth.login', entity: 'User', entityId: user.id, diff: { provider }, ip: req.ip });
    res.redirect(302, returnTo ?? '/inicio');
  }

  // ---------------- ClaveÚnica ----------------

  private client(): ClaveUnicaClient {
    if (!this.cu) throw new NotFoundException();
    return this.cu;
  }

  /** Pasos 1 y 2: crea el state y redirige (pantalla completa) al formulario de ClaveÚnica. */
  @Public() @Get('claveunica/login')
  async login(@Req() req: Request, @Res() res: Response, @Query('returnTo') returnTo?: string) {
    const cu = this.client();
    const state = createState();
    req.session.oidcState = state;
    req.session.oidcStateAt = Date.now();
    const rt = safeReturnTo(returnTo);
    if (rt) req.session.returnTo = rt;
    else delete req.session.returnTo;
    await promisify((cb) => req.session.save(cb));
    res.redirect(302, cu.authorizeUrl(state));
  }

  /** Pasos 3 a 6: valida state, intercambia el código, obtiene el RUN y crea la sesión propia. */
  @Public() @Get('claveunica/callback')
  async callback(
    @Req() req: Request,
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ) {
    const cu = this.client();
    const expected = req.session.oidcState;
    const issuedAt = req.session.oidcStateAt ?? 0;
    delete req.session.oidcState; // un solo uso
    delete req.session.oidcStateAt;

    if (error) return this.fail(req, res, 'cancelado', 'auth.login.provider_error', { provider: 'claveunica', error: String(error).slice(0, 40) });
    if (!code || !state || !expected || Date.now() - issuedAt > OIDC_ATTEMPT_TTL_MS || !sameState(state, expected)) return this.fail(req, res, 'estado_invalido', 'auth.login.state_invalid', { provider: 'claveunica' });

    let run: string;
    try {
      const accessToken = await cu.exchangeCode(code, state);
      run = (await cu.userInfo(accessToken)).run;
    } catch (e) {
      return this.fail(req, res, 'error_claveunica', 'auth.login.provider_failure', { provider: 'claveunica', reason: e instanceof ClaveUnicaError ? e.code : 'UNEXPECTED' });
    }

    const user = await this.prisma.user.findUnique({ where: { run } });
    if (!user || !user.active) {
      // Cierre de sesión implícito: RUN autenticado que no está habilitado en SLEP Digital (requisito de certificación).
      await this.audit.record({ action: 'auth.login.denied', entity: 'Auth', diff: { provider: 'claveunica', run: maskRun(run), reason: user ? 'inactive' : 'not_registered' }, ip: req.ip });
      await promisify((cb) => req.session.regenerate(cb));
      req.session.notice = 'no_autorizado';
      await promisify((cb) => req.session.save(cb));
      return res.redirect(302, cu.logoutUrl());
    }
    return this.startSession(req, res, user, 'claveunica');
  }

  // ---------------- Google Workspace ----------------

  private googleClient(): GoogleClient {
    if (!this.google) throw new NotFoundException();
    return this.google;
  }

  @Public() @Get('google/login')
  async googleLogin(@Req() req: Request, @Res() res: Response, @Query('returnTo') returnTo?: string) {
    const g = this.googleClient();
    const attempt = newLoginAttempt();
    req.session.googleAttempt = attempt;
    const rt = safeReturnTo(returnTo);
    if (rt) req.session.returnTo = rt;
    else delete req.session.returnTo;
    await promisify((cb) => req.session.save(cb));
    try {
      res.redirect(302, await g.authorizeUrl(attempt));
    } catch {
      return this.fail(req, res, 'error_google', 'auth.login.provider_failure', { provider: 'google', reason: 'DISCOVERY_FAILED' });
    }
  }

  @Public() @Get('google/callback')
  async googleCallback(
    @Req() req: Request,
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ) {
    const g = this.googleClient();
    const attempt = req.session.googleAttempt;
    delete req.session.googleAttempt; // un solo uso

    if (error) return this.fail(req, res, 'cancelado', 'auth.login.provider_error', { provider: 'google', error: String(error).slice(0, 40) });
    if (!code || !state || !attempt || !sameState(state, attempt.state)) return this.fail(req, res, 'estado_invalido', 'auth.login.state_invalid', { provider: 'google' });

    let email: string;
    try {
      email = (await g.exchangeAndVerify(code, attempt)).email;
    } catch (e) {
      const reason = e instanceof GoogleAuthError ? e.code : 'UNEXPECTED';
      return this.fail(req, res, reason === 'DOMAIN_NOT_ALLOWED' ? 'dominio_no_permitido' : 'error_google', 'auth.login.provider_failure', { provider: 'google', reason });
    }

    // El correo institucional debe corresponder a exactamente un usuario habilitado.
    const matches = await this.prisma.user.findMany({ where: { email: { equals: email, mode: 'insensitive' }, active: true } });
    if (matches.length !== 1) {
      await this.audit.record({ action: 'auth.login.denied', entity: 'Auth', diff: { provider: 'google', email: maskEmail(email), reason: matches.length ? 'ambiguous_email' : 'not_registered' }, ip: req.ip });
      await promisify((cb) => req.session.regenerate(cb));
      req.session.notice = matches.length ? 'correo_repetido' : 'no_autorizado_google';
      await promisify((cb) => req.session.save(cb));
      return res.redirect(302, '/login');
    }
    return this.startSession(req, res, matches[0], 'google');
  }

  // ---------------- Cierre de sesión ----------------

  /**
   * Cierra la sesión propia. Si se ingresó con ClaveÚnica, devuelve además la URL de cierre de ClaveÚnica,
   * que el frontend abre a pantalla completa (sin iframe ni popup, según el manual).
   */
  @Public() @Post('logout') @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const userId = req.session?.userId;
    const provider = req.session?.authProvider;
    if (userId) await this.audit.record({ actorId: userId, action: 'auth.logout', entity: 'User', entityId: userId, diff: provider ? { provider } : undefined, ip: req.ip });
    if (req.session) await promisify((cb) => req.session.destroy(cb));
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return { redirect: this.cu && provider !== 'google' ? this.cu.logoutUrl() : '/login' };
  }
}
