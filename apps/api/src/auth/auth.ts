import {
  CanActivate, ExecutionContext, ForbiddenException, Global, Injectable, Module, SetMetadata, UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RoleName, normalizeRun } from '@slep/shared';
import type { Request } from 'express';
import { loadEnv } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';

export const IDENTITY_PROVIDER = Symbol('IDENTITY_PROVIDER');

/** Resuelve el RUN validado de quien hace la solicitud. ClaveÚnica se implementa en la Fase D. */
export interface IdentityProvider {
  resolveRun(req: Request): Promise<string | null>;
}

/** Solo development/test: identidad simulada por cabecera. Jamás en producción (ver loadEnv). */
export class DevIdentityProvider implements IdentityProvider {
  async resolveRun(req: Request) {
    const h = req.header('x-dev-run');
    return h ? normalizeRun(h) || null : null;
  }
}

export interface AuthUser {
  id: string;
  run: string;
  fullName: string;
  roles: RoleName[];
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

export const Roles = (...roles: RoleName[]) => SetMetadata('roles', roles);
export const Public = () => SetMetadata('public', true);
export const CurrentUser = createParamDecorator((_d, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);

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
    // Solo usuarios habilitados en el catálogo institucional.
    const user = await this.prisma.user.findUnique({ where: { run }, include: { roles: true } });
    if (!user || !user.active) throw new UnauthorizedException();
    req.user = { id: user.id, run: user.run, fullName: user.fullName, roles: user.roles.map((r) => r.role as RoleName) };

    const required = this.reflector.getAllAndOverride<RoleName[]>('roles', [ctx.getHandler(), ctx.getClass()]);
    if (required?.length && !required.some((r) => req.user!.roles.includes(r))) throw new ForbiddenException();
    return true;
  }
}

@Global()
@Module({
  providers: [
    {
      provide: IDENTITY_PROVIDER,
      useFactory: (): IdentityProvider => {
        const env = loadEnv();
        if (env.IDENTITY_PROVIDER === 'dev') return new DevIdentityProvider();
        throw new Error('ClaveÚnica pendiente (Fase D)');
      },
    },
    {
      provide: AuthGuard,
      useFactory: (r: Reflector, p: PrismaService, i: IdentityProvider) => new AuthGuard(r, p, i),
      inject: [Reflector, PrismaService, IDENTITY_PROVIDER],
    },
  ],
  exports: [AuthGuard, IDENTITY_PROVIDER],
})
export class AuthModule {}

export const TI_STAFF: RoleName[] = ['ADMIN_PLATAFORMA', 'ADMIN_TI', 'OPERADOR_TI'];
export const READ_ALL: RoleName[] = [...TI_STAFF, 'AUDITOR', 'CONSULTA_SERVICIOS_GENERALES'];

export function hasAny(user: AuthUser, roles: RoleName[]) {
  return user.roles.some((r) => roles.includes(r));
}
