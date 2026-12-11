import { Body, Controller, Get, Header, HttpCode, Inject, Module, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthUser, CurrentUser, IDENTITY_PROVIDER, IdentityProvider } from '../auth/auth';
import { RequireModule } from '../catalog/modules.module';
import { loadEnv } from '../config/env';
import { SigningContext } from '../documents/signature-common';
import { renderLetter } from './letter.pdf';
import { SolicitudesService } from './solicitudes.service';

/** Solicitudes con aprobación: pedir, responder observaciones, revisar y cerrar. Lo abre cualquier persona; cada trámite define quién lo revisa. */
@Controller('api/v1/solicitudes')
@RequireModule('solicitudes')
export class SolicitudesController {
  constructor(private readonly svc: SolicitudesService, @Inject(IDENTITY_PROVIDER) private readonly identity: IdentityProvider) {}
  /** Evidencia de quien decide, construida solo con datos del servidor (misma lógica que permisos y CDP). */
  private signingContext(req: Request): SigningContext {
    const simulated = this.identity.kind === 'dev';
    const provider = simulated ? 'dev' : (req.session?.authProvider ?? 'claveunica');
    return {
      simulated, provider,
      authMethod: provider === 'dev' ? 'dev-simulado' : provider === 'google' ? 'google:workspace' : `claveunica:${loadEnv().CLAVEUNICA_ENV}`,
      authAt: req.session?.authAt ? new Date(req.session.authAt) : null, ip: req.ip, userAgent: req.get('user-agent') ?? undefined,
    };
  }
  @Get('catalog') catalog(@CurrentUser() u: AuthUser) { return this.svc.catalog(u); }
  @Get('mine') mine(@CurrentUser() u: AuthUser) { return this.svc.listMine(u); }
  @Get('to-review') toReview(@CurrentUser() u: AuthUser) { return this.svc.listToReview(u); }
  @Get('all') all(@CurrentUser() u: AuthUser, @Query('status') status?: string) { return this.svc.listAll(u, status); }
  @Post() @HttpCode(200) create(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.create(u, b); }
  @Get(':id') detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.detail(u, id); }
  @Post(':id/review') @HttpCode(200) review(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Req() req: Request, @Body() b: unknown) { return this.svc.review(u, this.signingContext(req), id, b); }
  @Post(':id/respond') @HttpCode(200) respond(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.respond(u, id, b); }
  @Post(':id/cancel') @HttpCode(200) cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.cancel(u, id); }
  @Post(':id/letter') @HttpCode(200) letter(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.issueLetter(u, id); }
  @Post(':id/docdigital') @HttpCode(200) docDigital(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.registerSend(u, id, b); }
  @Get(':id/letter.pdf') @Header('Cache-Control', 'private, no-store')
  async letterPdf(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const d = await this.svc.letterData(u, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="carta-${d.number}-${d.year}.pdf"`);
    res.send(await renderLetter(d));
  }
}

/** Administración de los trámites: formulario, quién revisa, períodos y carta. Solo la administración de la plataforma. */
@Controller('api/v1/solicitudes-admin')
@RequireModule('solicitudes_admin')
export class SolicitudesAdminController {
  constructor(private readonly svc: SolicitudesService) {}
  @Get('types') types() { return this.svc.adminList(); }
  @Get('people') people(@Query('query') query?: string) { return this.svc.people(query); }
  @Post('defaults') @HttpCode(200) defaults(@CurrentUser() u: AuthUser) { return this.svc.defaults(u); }
  @Post('types') @HttpCode(200) create(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.createType(u, b); }
  @Post('types/:id') @HttpCode(200) update(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.updateType(u, id, b); }
}

@Module({ controllers: [SolicitudesController, SolicitudesAdminController], providers: [SolicitudesService] })
export class SolicitudesModule {}
