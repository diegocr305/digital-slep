import { Controller, Get, Inject, Module, Query } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { CatalogModule, RequireModule } from './catalog/modules.module';
import { AttendanceModule } from './attendance/attendance.module';
import { NotificationsModule } from './notifications/notifications.module';
import { MailModule } from './notifications/notify.service';
import { AssetsModule } from './assets/assets.module';
import { InventarioModule } from './assets/etl/inventario.module';
import { RecoveryModule } from './assets/recovery.service';
import { AuditModule } from './audit/audit.service';
import { AuthGuard, AuthModule, AuthUser, CurrentUser, Public, READ_ALL, Roles } from './auth/auth';
import { InspectionsModule } from './inspections/inspections.module';
import { MovementsModule } from './movements/movements.module';
import { PrismaModule, PrismaService } from './prisma/prisma.service';
import { SIGNATURE_PROVIDER, SignatureModule, SignatureProvider } from './signatures/signature.provider';
import { UsersModule } from './users/users.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { VerificationModule } from './verification/verification.module';
import { StorageModule } from './storage/storage';
import { OrgEtlModule } from './org/etl/org-etl.module';
import { OrgModule } from './org/hierarchy';
import { OrgChartModule } from './org/org-chart.module';
import { PermitsModule } from './permits/permits.module';
import { AdpEeModule } from './planning/adp-ee.module';
import { CalendarModule } from './planning/calendar.module';
import { CdcModule } from './planning/cdc.module';
import { MonitoringModule } from './planning/monitoring.module';
import { PlanningAccessModule } from './planning/planning-access';
import { SchoolsModule } from './planning/schools.module';
import { TicketsModule } from './tickets/tickets.module';
import { CdpModule } from './presupuesto/cdp.module';
import { SubrogationModule } from './org/subrogation.module';
import { ProceduresModule } from './procedures/procedures.module';
import { SolicitudesModule } from './solicitudes/solicitudes.module';
import { AdpIiModule } from './planning/adp-ii.module';
import { MarcajeModule } from './marcaje/marcaje.module';
import { OirsModule } from './oirs/oirs.module';
import { LegalModule } from './legal/legal.module';

@Controller()
export class CoreController {
  constructor(private readonly prisma: PrismaService, @Inject(SIGNATURE_PROVIDER) private readonly signer: SignatureProvider) {}

  @Public() @Get('api/v1/health')
  health() {
    return { status: 'ok' };
  }

  /** Capacidades activas, para que la interfaz no ofrezca acciones no disponibles. */
  @Get('api/v1/config')
  config() {
    // simple: firma electrónica simple (siempre disponible). provider/enabled: firma electrónica avanzada (FirmaGob).
    return { signature: { simple: true, provider: this.signer.name, enabled: this.signer.enabled, legallyValid: this.signer.legallyValid } };
  }

  @Get('api/v1/me')
  me(@CurrentUser() u: AuthUser) {
    return u;
  }

  @Get('api/v1/users') @Roles(...READ_ALL)
  users(@Query('query') query?: string) {
    const s = query?.trim();
    const where = { active: true, ...(s ? { OR: [{ fullName: { contains: s, mode: 'insensitive' as const } }, { run: { contains: s.replace(/\./g, '').toUpperCase() } }] } : {}) };
    return this.prisma.user.findMany({ where, select: { id: true, run: true, fullName: true, email: true, position: true }, orderBy: { fullName: 'asc' }, take: 200 });
  }

  @Get('api/v1/audit/events') @RequireModule('auditoria')
  audit() {
    return this.prisma.auditEvent.findMany({ orderBy: { at: 'desc' }, take: 200 });
  }
}

@Module({
  imports: [PrismaModule, AuditModule, MailModule, AuthModule, CatalogModule, OrgModule, OrgChartModule, SubrogationModule, ProceduresModule, SolicitudesModule, AdpIiModule, MarcajeModule, OirsModule, OrgEtlModule, StorageModule, SignatureModule, AssetsModule, InventarioModule, RecoveryModule, MovementsModule, InspectionsModule, UsersModule, PermitsModule, PlanningAccessModule, SchoolsModule, AdpEeModule, MonitoringModule, CdcModule, CalendarModule, CdpModule, TicketsModule, LegalModule, AttendanceModule, NotificationsModule, DashboardModule, VerificationModule],
  controllers: [CoreController],
  providers: [{ provide: APP_GUARD, useExisting: AuthGuard }],
})
export class AppModule {}
