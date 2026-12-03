import {
  Body, ConflictException, Controller, Get, Header, Headers, HttpCode, Inject, Module, Param, ParseUUIDPipe, Post, Query, Req, Res, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createMovementSchema } from '@slep/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { AuthUser, CurrentUser, IDENTITY_PROVIDER, IdentityProvider, Roles, TI_STAFF } from '../auth/auth';
import { loadEnv } from '../config/env';
import { SigningContext } from '../documents/signature-common';
import { parse } from '../common/zod';
import { MovementsService } from './movements.service';

const signSchema = z.object({ accept: z.literal(true, { errorMap: () => ({ message: 'Debe aceptar expresamente el documento' }) }), documentSha256: z.string().regex(/^[a-f0-9]{64}$/) });

@Controller('api/v1/movements')
export class MovementsController {
  constructor(private readonly svc: MovementsService, @Inject(IDENTITY_PROVIDER) private readonly identity: IdentityProvider) {}

  /** Evidencia del firmante, construida SOLO con datos del servidor (sesión e identidad validada). */
  private signingContext(req: Request): SigningContext {
    const simulated = this.identity.kind === 'dev';
    const provider = simulated ? 'dev' : (req.session?.authProvider ?? 'claveunica');
    return {
      simulated,
      provider,
      authMethod: provider === 'dev' ? 'dev-simulado' : provider === 'google' ? 'google:workspace' : `claveunica:${loadEnv().CLAVEUNICA_ENV}`,
      authAt: req.session?.authAt ? new Date(req.session.authAt) : null,
      ip: req.ip,
      userAgent: req.get('user-agent') ?? undefined,
    };
  }

  /** Firma electrónica simple, paso 1 (TI): genera el acta final con QR y designa a los firmantes. */
  @Post(':id/simple-signature') @Roles(...TI_STAFF)
  startSimpleSignature(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.initiateSimpleSignature(id, u);
  }

  /** Firma electrónica simple, paso 2 (cada firmante con su propia sesión). */
  @Post(':id/simple-signature/sign') @HttpCode(200)
  signSimple(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Req() req: Request, @Body() body: unknown) {
    return this.svc.signSimple(id, u, this.signingContext(req), parse(signSchema, body));
  }

  @Get()
  list(@CurrentUser() u: AuthUser, @Query() q: { status?: string; page?: number; pageSize?: number }) {
    return this.svc.list(u, q);
  }

  @Post() @Roles(...TI_STAFF)
  create(@Body() body: unknown, @CurrentUser() u: AuthUser, @Headers('idempotency-key') key?: string) {
    return this.svc.createDraft(parse(createMovementSchema, body), u, key);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.get(id, u);
  }

  @Post(':id/submit') @Roles(...TI_STAFF) @HttpCode(200)
  submit(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.submit(id, u);
  }

  @Post(':id/approve') @Roles('ADMIN_PLATAFORMA', 'ADMIN_TI') @HttpCode(200)
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.approve(id, u);
  }

  @Post(':id/observe') @Roles('ADMIN_PLATAFORMA', 'ADMIN_TI') @HttpCode(200)
  observe(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.observe(id, u);
  }

  @Post(':id/cancel') @Roles('ADMIN_PLATAFORMA', 'ADMIN_TI') @HttpCode(200)
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.cancel(id, u);
  }

  @Post(':id/close') @Roles(...TI_STAFF) @HttpCode(200)
  close(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.close(id, u);
  }

  @Post(':id/documents/preview') @Roles(...TI_STAFF)
  preview(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.preview(id, u);
  }

  /** Firma manuscrita, paso 1: genera el acta final para imprimir y firmar. */
  @Post(':id/documents/finalize') @Roles(...TI_STAFF)
  finalize(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.finalizeForManualSignature(id, u);
  }

  /** Firma manuscrita, paso 2: sube el PDF escaneado con las firmas (campo multipart "file"). */
  @Post(':id/documents/signed-scan') @Roles(...TI_STAFF)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: Number(process.env.UPLOAD_MAX_MB ?? 10) * 1024 * 1024, files: 1 } }))
  uploadSigned(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @UploadedFile() file?: Express.Multer.File) {
    return this.svc.uploadManualSignature(id, u, file?.buffer);
  }
  /** Inicia la firma con el proveedor configurado (en dev/test es una simulación sin validez). */
  @Post(':id/signatures') @Roles(...TI_STAFF)
  sign(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Headers('idempotency-key') key?: string) {
    if (!key) throw new ConflictException('Se requiere la cabecera Idempotency-Key');
    return this.svc.sign(id, u, key);
  }
}

@Controller('api/v1/documents')
export class DocumentsController {
  constructor(private readonly svc: MovementsService) {}

  @Get(':id/download') @Header('Content-Type', 'application/pdf') @Header('Cache-Control', 'private, no-store')
  async download(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Query('signed') signed: string | undefined, @Res() res: Response) {
    const data = await this.svc.download(id, u, signed === 'true' ? 'signed' : 'original');
    res.setHeader('Content-Disposition', `inline; filename="acta-${randomUUID().slice(0, 8)}.pdf"`);
    res.send(data);
  }
}

@Module({ controllers: [MovementsController, DocumentsController], providers: [MovementsService], exports: [MovementsService] })
export class MovementsModule {}
