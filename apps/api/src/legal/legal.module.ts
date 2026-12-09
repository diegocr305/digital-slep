import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { AuthUser, CurrentUser } from '../auth/auth';
import { RequireModule } from '../catalog/modules.module';
import { MAX_EVIDENCE } from '../common/evidence';
import { LegalAdminService } from './legal-admin.service';
import { LegalService } from './legal.service';

const UUID = new ParseUUIDPipe();

/** Expedientes jurídicos. El acceso se decide en el servicio: submódulo habilitado y calidad asignada en el expediente (son reservados). */
@Controller('api/v1/legal')
export class LegalController {
  constructor(private readonly svc: LegalService) {}
  @Get('people') people(@CurrentUser() u: AuthUser, @Query('query') query?: string) { return this.svc.people(u, query); }
  @Get('pending') pending(@CurrentUser() u: AuthUser) { return this.svc.pendingFor(u); }
  @Get('cases') list(@CurrentUser() u: AuthUser, @Query() q: { module?: string; status?: string; query?: string; stage?: string }) { return this.svc.list(u, q); }
  @Post('cases') @HttpCode(200) create(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.create(u, b); }
  @Get('cases/:id') get(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.svc.get(u, id); }
  @Post('cases/:id') @HttpCode(200) update(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.update(u, id, b); }
  @Post('cases/:id/stage') @HttpCode(200) stage(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.setStage(u, id, b); }
  @Post('cases/:id/milestones') @HttpCode(200) milestone(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.milestone(u, id, b); }
  @Post('cases/:id/deadlines') @HttpCode(200) addDeadline(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.addDeadline(u, id, b); }
  @Post('cases/:id/deadlines/:did/extend') @HttpCode(200) extend(@Param('id', UUID) id: string, @Param('did', UUID) did: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.extendDeadline(u, id, did, b); }
  @Post('cases/:id/deadlines/:did/close') @HttpCode(200) closeDeadline(@Param('id', UUID) id: string, @Param('did', UUID) did: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.closeDeadline(u, id, did, b); }
  @Post('cases/:id/parties') @HttpCode(200) addParty(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.addParty(u, id, b); }
  @Post('cases/:id/parties/:pid') @HttpCode(200) updateParty(@Param('id', UUID) id: string, @Param('pid', UUID) pid: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.updateParty(u, id, pid, b); }
  @Post('cases/:id/access') @HttpCode(200) addAccess(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.addAccess(u, id, b); }
  @Post('cases/:id/access/:aid/end') @HttpCode(200) endAccess(@Param('id', UUID) id: string, @Param('aid', UUID) aid: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.endAccess(u, id, aid, b); }
  @Post('cases/:id/hearings') @HttpCode(200) addHearing(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.addHearing(u, id, b); }
  @Post('cases/:id/hearings/:hid/reschedule') @HttpCode(200) reschedule(@Param('id', UUID) id: string, @Param('hid', UUID) hid: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.rescheduleHearing(u, id, hid, b); }
  @Post('cases/:id/hearings/:hid/result') @HttpCode(200) result(@Param('id', UUID) id: string, @Param('hid', UUID) hid: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.hearingResult(u, id, hid, b); }
  @Post('cases/:id/notices') @HttpCode(200) notice(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.addNotice(u, id, b); }
  @Post('cases/:id/documents') @HttpCode(200) createDocument(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.createDocument(u, id, b); }
  @Get('cases/:id/documents/:did') document(@Param('id', UUID) id: string, @Param('did', UUID) did: string, @CurrentUser() u: AuthUser, @Query('version') version?: string) { return this.svc.documentDetail(u, id, did, version ? Number(version) : undefined); }
  @Post('cases/:id/documents/:did') @HttpCode(200) saveDocument(@Param('id', UUID) id: string, @Param('did', UUID) did: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.saveDocument(u, id, did, b); }
  @Post('cases/:id/documents/:did/finalize') @HttpCode(200) finalize(@Param('id', UUID) id: string, @Param('did', UUID) did: string, @CurrentUser() u: AuthUser) { return this.svc.finalizeDocument(u, id, did); }
  @Get('cases/:id/documents/:did/pdf')
  async pdf(@Param('id', UUID) id: string, @Param('did', UUID) did: string, @CurrentUser() u: AuthUser, @Res() res: Response, @Query('version') version?: string) {
    const { data, filename } = await this.svc.downloadDocument(u, id, did, version ? Number(version) : undefined);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(data);
  }
  @Post('cases/:id/files') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_EVIDENCE } }))
  upload(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown, @UploadedFile() f?: Express.Multer.File) { return this.svc.upload(u, id, b, f); }
  @Get('cases/:id/files/:fid')
  async file(@Param('id', UUID) id: string, @Param('fid', UUID) fid: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.downloadFile(u, id, fid);
    res.setHeader('Content-Type', f.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${f.filename.replace(/"/g, '')}"`);
    res.send(f.data);
  }
}

/** Administración de Jurídica: equipo, submódulos y plantillas. */
@Controller('api/v1/legal-admin')
@RequireModule('juridica_admin')
export class LegalAdminController {
  constructor(private readonly svc: LegalAdminService) {}
  @Get() overview() { return this.svc.overview(); }
  @Post('team') @HttpCode(200) add(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.addMember(u, b); }
  @Post('team/:id') @HttpCode(200) update(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.updateMember(u, id, b); }
  @Post('team/:id/remove') @HttpCode(200) remove(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.svc.removeMember(u, id); }
  @Post('modules/:code') @HttpCode(200) module(@Param('code') code: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.setModule(u, code, b); }
  @Get('templates') templates() { return this.svc.templates(); }
  @Post('templates') @HttpCode(200) create(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.saveTemplate(u, b); }
  @Post('templates/:id') @HttpCode(200) save(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.saveTemplate(u, b, id); }
  @Post('defaults') @HttpCode(200) defaults(@CurrentUser() u: AuthUser) { return this.svc.defaults(u); }
}

@Module({ controllers: [LegalController, LegalAdminController], providers: [LegalService, LegalAdminService], exports: [LegalService] })
export class LegalModule {}
