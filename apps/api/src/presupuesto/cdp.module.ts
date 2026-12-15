import {
  BadRequestException, Body, Controller, Delete, Get, Header, HttpCode, Inject, Module, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, IDENTITY_PROVIDER, IdentityProvider } from '../auth/auth';
import { RequireModule } from '../catalog/modules.module';
import { MAX_EVIDENCE } from '../common/evidence';
import { parse } from '../common/zod';
import { loadEnv } from '../config/env';
import { SigningContext } from '../documents/signature-common';
import { CdpService } from './cdp.service';

const signSchema = z.object({ accept: z.boolean(), documentSha256: z.string().length(64) });
const activeSchema = z.object({ active: z.boolean() });

/** Solicitudes de CDP: las ve y usa cualquier funcionario (pedir, visar, firmar). */
/** Respuesta PDF en línea (se muestra en el visor del navegador). */
function pdf(res: Response, f: { data: Buffer; name: string }) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename="${f.name}"`);
  res.send(f.data);
}@Controller('api/v1/presupuesto')
@RequireModule('cdp')
export class CdpController {
  constructor(private readonly svc: CdpService, @Inject(IDENTITY_PROVIDER) private readonly identity: IdentityProvider) {}
  /** Evidencia del firmante, construida solo con datos del servidor (misma lógica que permisos y actas). */
  private signingContext(req: Request): SigningContext {
    const simulated = this.identity.kind === 'dev';
    const provider = simulated ? 'dev' : (req.session?.authProvider ?? 'claveunica');
    return {
      simulated, provider,
      authMethod: provider === 'dev' ? 'dev-simulado' : provider === 'google' ? 'google:workspace' : `claveunica:${loadEnv().CLAVEUNICA_ENV}`,
      authAt: req.session?.authAt ? new Date(req.session.authAt) : null, ip: req.ip, userAgent: req.get('user-agent') ?? undefined,
    };
  }
  @Get('options') options() { return this.svc.options(); }
  @Get('requests/mine') mine(@CurrentUser() u: AuthUser) { return this.svc.listMine(u); }
  @Get('requests/to-approve') toApprove(@CurrentUser() u: AuthUser) { return this.svc.listToApprove(u); }
  @Get('requests/to-sign') toSign(@CurrentUser() u: AuthUser) { return this.svc.listToSign(u); }
  @Post('requests') create(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.create(u, b); }
  @Put('requests/:id') update(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.update(u, id, b); }
  @Get('requests/:id') get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.detail(id, u); }

  @Post('requests/:id/attachments') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_EVIDENCE, files: 1 } }))
  attach(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body('kind') kind: string, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.svc.addAttachment(u, id, kind, file);
  }
  @Delete('requests/:id/attachments/:aid')
  detach(@Param('id', ParseUUIDPipe) id: string, @Param('aid', ParseUUIDPipe) aid: string, @CurrentUser() u: AuthUser) { return this.svc.removeAttachment(u, id, aid); }
  @Get('requests/:id/attachments/:aid/download')
  async download(@Param('id', ParseUUIDPipe) id: string, @Param('aid', ParseUUIDPipe) aid: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const { file, data } = await this.svc.downloadAttachment(u, id, aid);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename.replace(/"/g, '')}"`);
    res.send(data);
  }

  @Post('requests/:id/submit') @HttpCode(200) submit(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.submit(u, id); }
  @Post('requests/:id/visar') @HttpCode(200) visar(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.visar(u, id); }
  @Post('requests/:id/return') @HttpCode(200) back(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.returnBack(u, id, b); }
  @Post('requests/:id/reject') @HttpCode(200) reject(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.reject(u, id, b); }
  @Post('requests/:id/desist') @HttpCode(200) desist(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.desist(u, id, b); }
  @Post('requests/:id/sign') @HttpCode(200)
  sign(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Req() req: Request, @Body() b: unknown) { return this.svc.sign(u, id, this.signingContext(req), parse(signSchema, b)); }
  @Post('requests/:id/decline') @HttpCode(200) decline(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.decline(u, id, b); }
  @Post('requests/preview') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  async previewNew(@CurrentUser() u: AuthUser, @Body() b: unknown, @Res() res: Response) { pdf(res, await this.svc.previewRequestDraft(u, b)); }
  @Get('requests/:id/preview') @Header('Cache-Control', 'private, no-store')
  async previewSaved(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response) { pdf(res, await this.svc.previewRequest(u, id)); }
  @Post('requests/:id/cdp/preview') @HttpCode(200) @Header('Cache-Control', 'private, no-store')
  async previewCdpForm(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown, @Res() res: Response) { pdf(res, await this.svc.previewCdpBody(u, id, b)); }
  @Get('requests/:id/cdp/preview') @Header('Cache-Control', 'private, no-store')
  async previewCdpDraft(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response) { pdf(res, await this.svc.previewCdpSaved(u, id)); }
  @Get('requests/:id/certificates/:cdpId/pdf') @Header('Cache-Control', 'private, no-store')
  async certificate(@Param('id', ParseUUIDPipe) id: string, @Param('cdpId', ParseUUIDPipe) cdpId: string, @CurrentUser() u: AuthUser, @Query('which') which: string | undefined, @Res() res: Response) {
    const f = await this.svc.downloadCertificate(u, id, cdpId, which === 'signed' ? 'signed' : 'original');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${f.name}"`);
    res.send(f.data);
  }
}

/** Bandeja de Presupuesto: revisión, preparación y emisión del CDP, y libro. Solo el perfil Presupuesto. */
@Controller('api/v1/presupuesto/tray')
@RequireModule('cdp_bandeja')
export class CdpTrayController {
  constructor(private readonly svc: CdpService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: { status?: string; assignee?: string; program?: string; query?: string; page?: number }) { return this.svc.tray(u, q); }
  @Get('signers') signers() { return this.svc.eligibleSigners(); }
  @Get('staff') staff() { return this.svc.presupuestoStaff(); }
  @Get('next-number') async next(@Query('program') program: string, @Query('year') year: string) {
    if (!/^P0[12]$/.test(program ?? '')) throw new BadRequestException('Programa inválido');
    return { number: await this.svc.suggestedNumber(program, Number(year) || new Date().getUTCFullYear()) };
  }
  @Post('requests/:id/take') @HttpCode(200) take(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.take(u, id); }
  @Post('requests/:id/assign') @HttpCode(200) assign(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.assign(u, id, b); }
  @Post('requests/:id/form-number') @HttpCode(200) formNumber(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.setFormNumber(u, id, b); }
  @Put('requests/:id/cdp') saveCdp(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.saveCdp(u, id, b); }
  @Post('requests/:id/cdp/send-to-sign') @HttpCode(200) send(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.sendToSign(u, id, b); }
  @Post('requests/:id/cdp/void') @HttpCode(200) voidCdp(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.voidCdp(u, id, b); }
  @Post('requests/:id/cdp/replace') @HttpCode(200) replace(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.replaceCdp(u, id, b); }
  @Get('book') book(@CurrentUser() u: AuthUser, @Query() q: { year?: string; program?: string; status?: string; query?: string; page?: number }) { return this.svc.book(u, q); }
  @Get('book/export') @Header('Cache-Control', 'private, no-store')
  async exportBook(@CurrentUser() u: AuthUser, @Query() q: { year?: string; program?: string; status?: string; query?: string }, @Res() res: Response) {
    const csv = await this.svc.exportBook(u, q);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'attachment; filename="libro-cdp.csv"');
    res.send(csv);
  }
}

/** Administración de Presupuesto: firmantes del CDP y catálogos. Solo el perfil Presupuesto. */
@Controller('api/v1/presupuesto/admin')
@RequireModule('cdp_admin')
export class CdpAdminController {
  constructor(private readonly svc: CdpService) {}
  @Get('signers') signers() { return this.svc.listSigners(); }
  @Post('signers') @HttpCode(200) addSigner(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.addSigner(u, b); }
  @Post('signers/:id/active') @HttpCode(200) signerActive(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.setSignerActive(u, id, parse(activeSchema, b).active); }
  @Get('people') people(@Query('query') query?: string) { return this.svc.people(query); }
  @Get('catalog/:kind') catalog(@Param('kind') kind: string) { return this.svc.listCatalog(kind); }
  @Post('catalog-import') @HttpCode(200) importCatalog(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.importCatalog(u, b); }
  @Post('catalog-items/:id/active') @HttpCode(200) itemActive(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.setCatalogActive(u, id, parse(activeSchema, b).active); }
}

@Module({ controllers: [CdpController, CdpTrayController, CdpAdminController], providers: [CdpService], exports: [CdpService] })
export class CdpModule {}
