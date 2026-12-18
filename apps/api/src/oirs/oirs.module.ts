/** OIRS: página pública para la ciudadanía y bandejas del personal. Ver docs/oirs.md. */
import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AuditModule } from '../audit/audit.service';
import { AuthUser, CurrentUser, Public } from '../auth/auth';
import { PrismaModule } from '../prisma/prisma.service';
import { OirsService } from './oirs.service';

const ctxOf = (req: Request) => ({ ip: req.ip });

/** Sin sesión: la persona se identifica con un correo verificado por código. */
@Controller('api/v1/oirs/public')
export class OirsPublicController {
  constructor(private readonly svc: OirsService) {}
  @Public() @Get('info') info() { return this.svc.info(); }
  /** `website` es un campo trampa: las personas no lo ven, los programas automáticos lo llenan. */
  @Public() @Post('code') @HttpCode(200) async code(@Req() req: Request, @Body() b: { website?: string }) {
    if (b?.website) return { sent: true, maskedEmail: '***' };
    return this.svc.sendEntryCode(b, ctxOf(req));
  }
  @Public() @Post('verify') @HttpCode(200) verify(@Body() b: unknown) { return this.svc.verifyEntryCode(b); }
  @Public() @Post('requests') create(@Body() b: unknown) { return this.svc.createRequest(b); }
  @Public() @Post('track/code') @HttpCode(200) trackCode(@Req() req: Request, @Body() b: { website?: string }) {
    if (b?.website) return { sent: true, maskedEmail: '***' };
    return this.svc.sendTrackingCode(b, ctxOf(req));
  }
  @Public() @Post('track') @HttpCode(200) track(@Body() b: unknown) { return this.svc.track(b); }
}

/** El acceso se decide en cada acción: OIRS ve y deriva todo; cada persona ve solo lo que se le derivó. */
@Controller('api/v1/oirs')
export class OirsController {
  constructor(private readonly svc: OirsService) {}
  @Get('requests') list(@CurrentUser() u: AuthUser, @Query('scope') scope?: string, @Query('status') status?: string) { return this.svc.list(u, { scope, status }); }
  @Get('requests/:id') detail(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.detail(u, id); }
  @Get('responders') responders(@CurrentUser() u: AuthUser, @Query('category') category: string, @Query('query') query?: string) { return this.svc.responders(u, category, query); }
  @Get('templates') templates() { return this.svc.templates(); }

  @Post('requests/:id/assign') @HttpCode(200) assign(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.svc.assign(u, id, b); }
  @Post('requests/:id/direct-response') @HttpCode(200) direct(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.svc.directResponse(u, id, b); }
  @Post('requests/:id/approve') @HttpCode(200) approve(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.svc.approve(u, id, b); }
  @Post('requests/:id/observe') @HttpCode(200) observe(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.svc.observe(u, id, b); }
  @Post('requests/:id/retry-send') @HttpCode(200) retry(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.retrySend(u, id); }
  @Post('requests/:id/delivered') @HttpCode(200) delivered(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.svc.markDelivered(u, id, b); }

  @Post('assignments/:id/accept') @HttpCode(200) accept(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.accept(u, id); }
  @Post('assignments/:id/return') @HttpCode(200) back(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.svc.returnToOirs(u, id, b); }
  @Post('assignments/:id/respond') @HttpCode(200) respond(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.svc.respond(u, id, b); }
  @Post('assignments/:id/annul') @HttpCode(200) annul(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.svc.annul(u, id, b); }

  @Get('admin/settings') settings(@CurrentUser() u: AuthUser) { return this.svc.settingsForAdmin(u); }
  @Put('admin/settings/:key') setting(@CurrentUser() u: AuthUser, @Param('key') key: string, @Body() b: unknown) { return this.svc.updateSetting(u, key, b); }
  @Put('admin/templates/:code') template(@CurrentUser() u: AuthUser, @Param('code') code: string, @Body() b: unknown) { return this.svc.upsertTemplate(u, code, b); }
}

@Module({ imports: [PrismaModule, AuditModule], controllers: [OirsPublicController, OirsController], providers: [OirsService], exports: [OirsService] })
export class OirsModule {}
