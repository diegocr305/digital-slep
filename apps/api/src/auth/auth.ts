import {
  CanActivate, ExecutionContext, ForbiddenException, Global, Injectable, Module, SetMetadata, UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RoleName, isSchoolOnly, normalizeRun } from '@slep/shared';
import { ActingFor, subrogationState } from '../org/subrogation';
import type { Request } from 'express';
import { loadEnv } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { AuthController } from './auth.controller';
import { CLAVEUNICA_CLIENT, GOOGLE_CLIENT } from './auth.tokens';
import { GoogleClient } from './google.client';
import { ClaveUnicaClient } from './claveunica.client';

export const IDENTITY_PROVIDER = Symbol('IDENTITY_PROVIDER');

/** Resuelve el RUN validado de quien hace la solicitud. */
export interface IdentityProvider {
  readonly kind: 'dev' | 'claveunica';
  resolveRun(req: Request): Promise<string | null>;
}

/** Solo development/test: identidad simulada por cabecera. Prohibido en producción (ver loadEnv). */
export class DevIdentityProvider implements IdentityProvider {
  readonly kind = 'dev' as const;
  async resolveRun(req: Request) {
    const h = req.header('x-dev-run');
    return h ? normalizeRun(h) || null : null;
  }
}

/** Producción: el RUN proviene de la sesión del servidor, creada tras validar ClaveÚnica en el callback. */
export class SessionIdentityProvider implements IdentityProvider {
  readonly kind = 'claveunica' as const;
  async resolveRun(req: Request) {
    return req.session?.run ?? null;
  }
}

export interface AuthUser {
  id: string;
  run: string;
  fullName: string;
  roles: RoleName[];
  /** Personas ausentes a las que reemplaza hoy por una subrogancia vigente (con sus pendientes y atribuciones). */
  acting?: ActingFor[];
  /** Quien resuelve lo suyo mientras está ausente. Con subrogante vigente, no firma ni autoriza hasta que termine la subrogancia. */
  replacedBy?: ActingFor | null;
  /** Método con que ingresó en esta sesión (dev = identidad simulada). */
  authMethod: 'claveunica' | 'google' | 'dev';
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

export const Roles = (...roles: RoleName[]) => SetMetadata('roles', roles);
export { Public } from './auth.tokens';
export const CurrentUser = createParamDecorator((_d, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);

/** Rutas que puede llamar el personal de establecimientos. Todo lo demás se les niega, aunque el endpoint no pida un perfil. */
export const SCHOOL_ALLOWED_PATHS = ['/api/v1/tickets', '/api/v1/school-portal', '/api/v1/solicitudes', '/api/v1/me', '/api/v1/config'];
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly identity: IdentityProvider,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>('public', [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    const run = await this.identity.resolveRun(req);
    if (!run) throw new UnauthorizedException();
    // Solo usuarios habilitados en el catálogo institucional (se revalida en cada solicitud).
    const user = await this.prisma.user.findUnique({ where: { run }, include: { roles: true } });
    if (!user || !user.active) throw new UnauthorizedException();
    const subs = await subrogationState(this.prisma, user.id);
    req.user = {
      id: user.id, run: user.run, fullName: user.fullName, roles: user.roles.map((r) => r.role as RoleName),
      acting: subs.acting,
      replacedBy: subs.replacedBy,
      authMethod: this.identity.kind === 'dev' ? 'dev' : (req.session?.authProvider ?? 'claveunica'),
    };

    const required = this.reflector.getAllAndOverride<RoleName[]>('roles', [ctx.getHandler(), ctx.getClass()]);
    if (required?.length && !required.some((r) => req.user!.roles.includes(r))) throw new ForbiddenException();
    if (isSchoolOnly(req.user.roles) && !SCHOOL_ALLOWED_PATHS.some((p) => req.path === p || req.path.startsWith(p + '/'))) throw new ForbiddenException();
    return true;
  }
}

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    {
      provide: IDENTITY_PROVIDER,
      useFactory: (): IdentityProvider => (loadEnv().sessionMode ? new SessionIdentityProvider() : new DevIdentityProvider()),
    },
    {
      provide: CLAVEUNICA_CLIENT,
      useFactory: (): ClaveUnicaClient | null => {
        const env = loadEnv();
        if (!env.loginMethods.includes('claveunica')) return null;
        return new ClaveUnicaClient({
          clientId: env.CLAVEUNICA_CLIENT_ID!,
          clientSecret: env.CLAVEUNICA_CLIENT_SECRET!,
          redirectUri: env.CLAVEUNICA_REDIRECT_URI!,
          logoutRedirectUri: env.CLAVEUNICA_LOGOUT_REDIRECT_URI!,
        });
      },
    },
    {
      provide: GOOGLE_CLIENT,
      useFactory: (): GoogleClient | null => {
        const env = loadEnv();
        if (!env.loginMethods.includes('google')) return null;
        return new GoogleClient({ clientId: env.GOOGLE_CLIENT_ID!, clientSecret: env.GOOGLE_CLIENT_SECRET!, redirectUri: env.GOOGLE_REDIRECT_URI!, allowedDomains: env.GOOGLE_ALLOWED_DOMAINS });
      },
    },
    {
      provide: AuthGuard,
      useFactory: (r: Reflector, p: PrismaService, i: IdentityProvider) => new AuthGuard(r, p, i),
      inject: [Reflector, PrismaService, IDENTITY_PROVIDER],
    },
  ],
  exports: [AuthGuard, IDENTITY_PROVIDER, CLAVEUNICA_CLIENT, GOOGLE_CLIENT],
})
export class AuthModule {}

export const TI_STAFF: RoleName[] = ['ADMIN_PLATAFORMA', 'ADMIN_TI', 'OPERADOR_TI'];
export const READ_ALL: RoleName[] = [...TI_STAFF, 'AUDITOR', 'CONSULTA_SERVICIOS_GENERALES'];

export function hasAny(user: AuthUser, roles: RoleName[]) {
  return user.roles.some((r) => roles.includes(r));
}
