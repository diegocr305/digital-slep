import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AssetsModule } from './assets/assets.module';
import { AuditModule } from './audit/audit.service';
import { AuthGuard, AuthModule, AuthUser, CurrentUser, Public, READ_ALL, Roles } from './auth/auth';
import { InspectionsModule } from './inspections/inspections.module';
import { MovementsModule } from './movements/movements.module';
import { PrismaModule, PrismaService } from './prisma/prisma.service';
import { SignatureModule } from './signatures/signature.provider';
import { StorageModule } from './storage/storage';

@Controller()
export class CoreController {
  constructor(private readonly prisma: PrismaService) {}

  @Public() @Get('api/v1/health')
  health() {
    return { status: 'ok' };
  }

  @Get('api/v1/me')
  me(@CurrentUser() u: AuthUser) {
    return u;
  }

  @Get('api/v1/users') @Roles(...READ_ALL)
  users() {
    return this.prisma.user.findMany({ where: { active: true }, select: { id: true, run: true, fullName: true, email: true, position: true }, orderBy: { fullName: 'asc' }, take: 200 });
  }

  @Get('api/v1/audit/events') @Roles('ADMIN_PLATAFORMA', 'AUDITOR')
  audit() {
    return this.prisma.auditEvent.findMany({ orderBy: { at: 'desc' }, take: 200 });
  }
}

@Module({
  imports: [PrismaModule, AuditModule, AuthModule, StorageModule, SignatureModule, AssetsModule, MovementsModule, InspectionsModule],
  controllers: [CoreController],
  providers: [{ provide: APP_GUARD, useExisting: AuthGuard }],
})
export class AppModule {}
