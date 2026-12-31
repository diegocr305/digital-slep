import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { AuthUser, CurrentUser } from '../auth/auth';
import { RequireModule } from '../catalog/modules.module';
import { MAX_TICKET_FILES, MAX_VIDEO } from '../common/evidence';
import { JiraImportOptions, JiraImportService } from './jira-import.service';
import { SchoolPortalController, SchoolPortalService, SchoolStaffAdminController } from './school-portal';
import { TicketAdminService } from './tickets-admin.service';
import { TicketsService } from './tickets.service';
import { TicketSlaService } from './tickets.sla';

export { TicketsService } from './tickets.service';

type UploadedSet = { file?: Express.Multer.File[]; files?: Express.Multer.File[] };
const filesOf = (f?: UploadedSet) => [...(f?.file ?? []), ...(f?.files ?? [])];
/** Mesa de ayuda: solicitar, seguir y, para quienes atienden, responder. */
@Controller('api/v1/tickets')
@RequireModule('mesa_ayuda')
export class TicketsController {
  constructor(private readonly svc: TicketsService) {}
  @Get('catalog') catalog(@CurrentUser() u: AuthUser) { return this.svc.catalog(u); }
  @Get('summary') summary(@CurrentUser() u: AuthUser) { return this.svc.summary(u); }
  @Get('schools') schools() { return this.svc.schools(); }
  @Get('mine') mine(@CurrentUser() u: AuthUser, @Query('scope') scope?: string, @Query('page') page?: string) { return this.svc.mine(u, scope, Number(page) || 1); }
  @Get('queue') queue(@CurrentUser() u: AuthUser, @Query() q: { queueId?: string; status?: string; who?: string; query?: string; sla?: string; page?: number }) { return this.svc.queue(u, q); }
  @Get('panel') panel(@CurrentUser() u: AuthUser, @Query() q: { queueId?: string }) { return this.svc.panel(u, q); }
  @Get('report/monthly')
  async monthly(@CurrentUser() u: AuthUser, @Res() res: Response, @Query() q: { month?: string; queueId?: string }) {
    const { month, buffer } = await this.svc.monthly(u, q);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="mesa-ayuda-${month}.xlsx"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  }
  /** Consulta de casos para informes: tickets que calzan con unas palabras, su cumplimiento de plazos y el contraste con toda la mesa. */
  @Get('report/cases') cases(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) { return this.svc.cases(u, q); }
  @Post('report/cases/export') @HttpCode(200)
  async casesExport(@CurrentUser() u: AuthUser, @Body() b: unknown, @Res() res: Response) {
    const buffer = await this.svc.casesExport(u, b);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'attachment; filename="casos-mesa-de-ayuda.xlsx"');
    res.send(buffer);
  }
  @Get('report') report(@CurrentUser() u: AuthUser, @Query() q: { queueId?: string; days?: number }) { return this.svc.report(u, q); }
  @Get('replies') replies(@CurrentUser() u: AuthUser, @Query('queueId') queueId?: string) { return this.svc.listReplies(u, queueId); }
  @Post('replies') @HttpCode(200) createReply(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.saveOwnReply(u, b); }
  @Post('replies/:id') @HttpCode(200) updateReply(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.saveOwnReply(u, b, id); }
  @Post('secrets') @HttpCode(200) secrets(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.secrets(u, b); }
  @Get('me/agent') agentSettings(@CurrentUser() u: AuthUser) { return this.svc.agentSettings(u); }
  @Post('me/signature') @HttpCode(200) setSignature(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.setSignature(u, b); }

  @Post() @HttpCode(200)
  @UseInterceptors(FileFieldsInterceptor([{ name: 'file', maxCount: 1 }, { name: 'files', maxCount: MAX_TICKET_FILES }], { limits: { fileSize: MAX_VIDEO, files: MAX_TICKET_FILES } }))
  create(@CurrentUser() u: AuthUser, @Body() body: unknown, @UploadedFiles() f?: UploadedSet) { return this.svc.create(u, body, filesOf(f)); }

  @Get(':id') get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.get(u, id); }
  @Get(':id/composer') composer(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.composer(u, id); }
  @Post(':id/render-reply') @HttpCode(200) renderReply(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.renderReply(u, id, b); }

  @Post(':id/comments') @HttpCode(200)
  @UseInterceptors(FileFieldsInterceptor([{ name: 'file', maxCount: 1 }, { name: 'files', maxCount: MAX_TICKET_FILES }], { limits: { fileSize: MAX_VIDEO, files: MAX_TICKET_FILES } }))
  comment(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() body: unknown, @UploadedFiles() f?: UploadedSet) { return this.svc.comment(u, id, body, filesOf(f)); }

  @Post(':id/reply') @HttpCode(200)
  @UseInterceptors(FileFieldsInterceptor([{ name: 'file', maxCount: 1 }, { name: 'files', maxCount: MAX_TICKET_FILES }], { limits: { fileSize: MAX_VIDEO, files: MAX_TICKET_FILES } }))
  reply(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() body: unknown, @UploadedFiles() f?: UploadedSet) { return this.svc.reply(u, id, body, filesOf(f)); }

  @Post(':id/actions') @HttpCode(200) act(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() body: unknown) { return this.svc.act(u, id, body); }

  @Get(':id/evidence/:evidenceId')
  async evidence(@Param('id', ParseUUIDPipe) id: string, @Param('evidenceId', ParseUUIDPipe) evidenceId: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const { file, data } = await this.svc.download(u, id, evidenceId);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename.replace(/"/g, '')}"`);
    res.send(data);
  }
}

/** Administración de la mesa: colas, categorías con su formulario, equipo y visibilidad, horario, plazos y respuestas. */
@Controller('api/v1/ticket-admin')
@RequireModule('mesa_ayuda_admin')
export class TicketAdminController {
  constructor(private readonly svc: TicketAdminService, private readonly jira: JiraImportService) {}
  /** Importa tickets de un CSV de Jira: vista previa (dryRun=true, por defecto) y aplicación (dryRun=false). Solo la administración de la plataforma. */
  /** Recalcula los plazos de lo ya importado de Jira. */
  @Post('import-jira/recalc-sla') @HttpCode(200) recalcSla(@CurrentUser() u: AuthUser) { return this.jira.recalcSla(u); }
  @Post('import-jira') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } }))
  importJira(@UploadedFile() f: Express.Multer.File | undefined, @Query() q: JiraImportOptions & { dryRun?: string }, @CurrentUser() u: AuthUser) { return this.jira.run(u, f, q, q.dryRun !== 'false'); }
  @Get('queues') list() { return this.svc.adminList(); }
  @Post('defaults') @HttpCode(200) defaults(@CurrentUser() u: AuthUser) { return this.svc.defaults(u); }
  @Post('queues') @HttpCode(200) createQueue(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.createQueue(u, b); }
  @Post('queues/:id') @HttpCode(200) updateQueue(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.updateQueue(u, id, b); }
  @Post('queues/:id/hours') @HttpCode(200) hours(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.setHours(u, id, b); }
  @Post('queues/:id/sla') @HttpCode(200) sla(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.setSla(u, id, b); }
  @Post('queues/:id/sla/defaults') @HttpCode(200) slaDefaults(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.applySuggestedSla(u, id); }
  @Post('categories') @HttpCode(200) createCategory(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.createCategory(u, b); }
  @Post('categories/:id') @HttpCode(200) updateCategory(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.updateCategory(u, id, b); }
  @Post('agents') @HttpCode(200) addAgent(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.addAgent(u, b); }
  @Post('agents/:id') @HttpCode(200) updateAgent(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.updateAgent(u, id, b); }
  @Post('agents/:id/remove') @HttpCode(200) removeAgent(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) { return this.svc.removeAgent(u, id); }
  @Post('groups') @HttpCode(200) createGroup(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.createGroup(u, b); }
  @Post('groups/:id') @HttpCode(200) updateGroup(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.updateGroup(u, id, b); }
  @Get('replies') replies(@Query('queueId', ParseUUIDPipe) queueId: string) { return this.svc.listReplies(queueId); }
  @Post('replies') @HttpCode(200) createReply(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.createReply(u, b); }
  @Post('replies/:id') @HttpCode(200) updateReply(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.updateReply(u, id, b); }
}

@Module({ controllers: [TicketsController, TicketAdminController, SchoolPortalController, SchoolStaffAdminController], providers: [TicketsService, TicketAdminService, JiraImportService, TicketSlaService, SchoolPortalService], exports: [TicketsService, TicketSlaService] })
export class TicketsModule {}
