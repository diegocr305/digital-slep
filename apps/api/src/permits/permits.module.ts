import {
  BadRequestException, Body, Controller, Delete, Get, Header, Headers, HttpCode, Inject, Module, Param, ParseUUIDPipe, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { permitRequestSchema } from '@slep/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, IDENTITY_PROVIDER, IdentityProvider, Roles } from '../auth/auth';
import { RequireModule } from '../catalog/modules.module';
import { parse } from '../common/zod';
import { loadEnv } from '../config/env';
import { SigningContext } from '../documents/signature-common';
import { decodeCsv } from '../users/users.module';
import { PermitsService } from './permits.service';

const signSchema = z.object({ accept: z.literal(true, { errorMap: () => ({ message: 'Debe aceptar expresamente el documento' }) }), documentSha256: z.string().regex(/^[a-f0-9]{64}$/) });
const rejectSchema = z.object({ reason: z.string().trim().min(5, 'Indique el motivo (mínimo 5 caracteres)').max(300) });
const holidaysSchema = z.object({ items: z.array(z.object({ date: z.string(), name: z.string().min(1).max(100) })).min(1).max(100) });

/** Solicitudes de permisos: cualquier usuario habilitado solicita; firma quien corresponde según la cadena de jefaturas. */
@Controller('api/v1/permits')
@RequireModule('permisos')
export class PermitsController {
  constructor(private readonly svc: PermitsService, @Inject(IDENTITY_PROVIDER) private readonly identity: IdentityProvider) {}

  /** Evidencia del firmante, construida solo con datos del servidor (misma lógica que las actas). */
  private signingContext(req: Request): SigningContext {
    const simulated = this.identity.kind === 'dev';
    const provider = simulated ? 'dev' : (req.session?.authProvider ?? 'claveunica');
    return {
      simulated, provider,
      authMethod: provider === 'dev' ? 'dev-simulado' : provider === 'google' ? 'google:workspace' : `claveunica:${loadEnv().CLAVEUNICA_ENV}`,
      authAt: req.session?.authAt ? new Date(req.session.authAt) : null,
      ip: req.ip, userAgent: req.get('user-agent') ?? undefined,
    };
  }

  @Get('balances')
  balances(@CurrentUser() u: AuthUser, @Query('year') year?: string) {
    return this.svc.myBalances(u, Number(year) || new Date().getFullYear());
  }

  @Get('mine')
  mine(@CurrentUser() u: AuthUser) {
    return this.svc.listMine(u);
  }

  @Get('inbox')
  inbox(@CurrentUser() u: AuthUser) {
    return this.svc.inbox(u);
  }

  @Get('all') @Roles('GESTION_PERSONAS', 'ADMIN_PLATAFORMA', 'AUDITOR')
  all(@CurrentUser() u: AuthUser, @Query() q: { status?: string; kind?: string; query?: string; page?: number }) {
    return this.svc.listAll(u, q);
  }

  @Post('preview') @HttpCode(200)
  preview(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.preview(parse(permitRequestSchema, body), u);
  }

  @Post()
  create(@CurrentUser() u: AuthUser, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    return this.svc.create(parse(permitRequestSchema, body), u, key);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.get(id, u);
  }

  @Post(':id/sign') @HttpCode(200)
  sign(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Req() req: Request, @Body() body: unknown) {
    return this.svc.sign(id, u, this.signingContext(req), parse(signSchema, body));
  }

  @Post(':id/reject') @HttpCode(200)
  reject(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.reject(id, u, parse(rejectSchema, body).reason);
  }

  @Post(':id/cancel') @HttpCode(200)
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.cancel(id, u);
  }

  @Get(':id/download') @Header('Content-Type', 'application/pdf') @Header('Cache-Control', 'private, no-store')
  async download(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Query('signed') signed: string | undefined, @Res() res: Response) {
    const data = await this.svc.download(id, u, signed === 'true' ? 'signed' : 'original');
    res.setHeader('Content-Disposition', `inline; filename="solicitud-${id.slice(0, 8)}.pdf"`);
    res.send(data);
  }
}

/** Administración de Gestión de Personas: saldos de cada funcionario y festivos. */
@Controller('api/v1/personas')
@RequireModule('personas')
export class PersonasController {
  constructor(private readonly svc: PermitsService) {}

  @Get('balances')
  list(@Query() q: { query?: string; year?: number; page?: number }) {
    return this.svc.listBalances(q);
  }

  /** CSV en el campo multipart "file". ?dryRun=true (por defecto) solo valida. */
  @Post('balances/import') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024, files: 1 } }))
  importBalances(@UploadedFile() file: Express.Multer.File | undefined, @Query('dryRun') dryRun: string | undefined, @CurrentUser() u: AuthUser) {
    if (!file?.buffer?.length) throw new BadRequestException('Adjunte el archivo CSV');
    return this.svc.importBalances(decodeCsv(file.buffer), u, dryRun !== 'false');
  }

  @Get('holidays')
  holidays(@Query('year') year?: string) {
    return this.svc.listHolidays(Number(year) || new Date().getFullYear());
  }

  @Put('holidays')
  saveHolidays(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.svc.saveHolidays(parse(holidaysSchema, body).items, u);
  }

  @Delete('holidays/:date')
  deleteHoliday(@Param('date') date: string, @CurrentUser() u: AuthUser) {
    return this.svc.deleteHoliday(date, u);
  }
}

@Module({ controllers: [PermitsController, PersonasController], providers: [PermitsService], exports: [PermitsService] })
export class PermitsModule {}
