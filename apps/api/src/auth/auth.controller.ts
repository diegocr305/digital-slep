import { Controller, Get, HttpCode, Inject, NotFoundException, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { SESSION_COOKIE } from '../app.setup';
import { AuditService } from '../audit/audit.service';
import { loadEnv } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { CLAVEUNICA_CLIENT, Public } from './auth.tokens';
import { ClaveUnicaClient, ClaveUnicaError, createState } from './claveunica.client';

/** Avisos que el frontend muestra en /login. Nunca incluyen datos personales. */
type Notice = 'no_autorizado' | 'estado_invalido' | 'error_claveunica' | 'cancelado';

const promisify = (fn: (cb: (err?: unknown) => void) => void) => new Promise<void>((ok, ko) => fn((e) => (e ? ko(e) : ok())));

function sameState(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Enmascara el RUN para auditoría de intentos denegados (minimización de datos). */
function maskRun(run: string) {
  return run.replace(/^(\d+)(\d{3})-(.)$/, (_m, _a, b, dv) => `***${b}-${dv}`);
}

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(CLAVEUNICA_CLIENT) private readonly cu: ClaveUnicaClient | null,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private client(): ClaveUnicaClient {
    if (!this.cu) throw new NotFoundException();
    return this.cu;
  }

  /** Qué mecanismo de ingreso está activo (lo usa la pantalla de login). */
  @Public() @Get('config')
  config() {
    const env = loadEnv();
    return { identityProvider: env.IDENTITY_PROVIDER, claveunicaEnv: env.IDENTITY_PROVIDER === 'claveunica' ? env.CLAVEUNICA_ENV : null };
  }

  /** Aviso pendiente tras volver de ClaveÚnica (se entrega una vez y se borra). */
  @Public() @Get('notice')
  async notice(@Req() req: Request) {
    const notice = req.session?.notice ?? null;
    if (notice) {
      delete req.session.notice;
      await promisify((cb) => req.session.save(cb));
    }
    return { notice };
  }

  /** Pasos 1 y 2: crea el state y redirige (pantalla completa) al formulario de ClaveÚnica. */
  @Public() @Get('claveunica/login')
  async login(@Req() req: Request, @Res() res: Response, @Query('returnTo') returnTo?: string) {
    const cu = this.client();
    const state = createState();
    req.session.oidcState = state;
    // Solo rutas internas (evita redirecciones abiertas a otros sitios).
    if (returnTo && /^\/(?![\/\\])[\w\-\/.?=&%]{0,200}$/.test(returnTo)) req.session.returnTo = returnTo;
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
    delete req.session.oidcState; // un solo uso

    const fail = async (notice: Notice, action: string, extra?: Record<string, string>) => {
      await this.audit.record({ action, entity: 'Auth', diff: extra, ip: req.ip });
      req.session.notice = notice;
      await promisify((cb) => req.session.save(cb));
      res.redirect(302, '/login');
    };

    if (error) return fail('cancelado', 'auth.login.provider_error', { error: String(error).slice(0, 40) });
    if (!code || !state || !expected || !sameState(state, expected)) return fail('estado_invalido', 'auth.login.state_invalid');

    let run: string;
    try {
      const accessToken = await cu.exchangeCode(code, state);
      run = (await cu.userInfo(accessToken)).run;
    } catch (e) {
      return fail('error_claveunica', 'auth.login.provider_failure', { reason: e instanceof ClaveUnicaError ? e.code : 'UNEXPECTED' });
    }

    const user = await this.prisma.user.findUnique({ where: { run } });
    if (!user || !user.active) {
      // Cierre de sesión implícito: RUN autenticado que no está habilitado en SLEP Digital (requisito de certificación).
      await this.audit.record({ action: 'auth.login.denied', entity: 'Auth', diff: { run: maskRun(run), reason: user ? 'inactive' : 'not_registered' }, ip: req.ip });
      await promisify((cb) => req.session.regenerate(cb));
      req.session.notice = 'no_autorizado';
      await promisify((cb) => req.session.save(cb));
      return res.redirect(302, cu.logoutUrl());
    }

    // Nueva sesión para evitar fijación de sesión.
    const returnTo = req.session.returnTo;
    await promisify((cb) => req.session.regenerate(cb));
    req.session.userId = user.id;
    req.session.run = user.run;
    req.session.authAt = Date.now();
    await promisify((cb) => req.session.save(cb));
    await this.audit.record({ actorId: user.id, action: 'auth.login', entity: 'User', entityId: user.id, diff: { provider: 'claveunica' }, ip: req.ip });
    res.redirect(302, returnTo ?? '/inicio');
  }

  /**
   * Paso 7: cierra la sesión propia y devuelve la URL de cierre de ClaveÚnica.
   * El frontend navega a ella a pantalla completa (sin iframe ni popup, según el manual).
   */
  @Public() @Post('logout') @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const userId = req.session?.userId;
    if (userId) await this.audit.record({ actorId: userId, action: 'auth.logout', entity: 'User', entityId: userId, ip: req.ip });
    if (req.session) await promisify((cb) => req.session.destroy(cb));
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return { redirect: this.cu ? this.cu.logoutUrl() : '/login' };
  }
}
