/**
 * Pasar el organigrama de un ambiente a otro (por ejemplo, de QA a producción) sin volver a armarlo a mano.
 * Exporta un libro de Excel con las unidades, sus integrantes y los roles por unidad; el mismo libro se importa en el otro ambiente,
 * primero como vista previa. Importar es repetible: crea y actualiza, nunca borra ni quita nada.
 */
import { BadRequestException, Controller, Get, HttpCode, Injectable, Post, Query, Res, UnprocessableEntityException, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ROLES, isValidRun, normalizeRun } from '@slep/shared';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { AuditService } from '../../audit/audit.service';
import { AuthUser, CurrentUser, Roles } from '../../auth/auth';
import { RequireModule } from '../../catalog/modules.module';
import { maskRun } from '../../documents/signature-common';
import { PrismaService } from '../../prisma/prisma.service';
export const KINDS = ['DIRECCION', 'SUBDIRECCION', 'AREA', 'UNIDAD'] as const;
const CODE_RE = /^[a-z0-9][a-z0-9_.\-]{0,119}$/;
const SHEETS = { units: 'Unidades', members: 'Integrantes', roles: 'Roles por unidad' } as const;
export type Severity = 'error' | 'warning' | 'info';
export interface TransferFinding { severity: Severity; code: string; message: string; run?: string }
const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
/** Texto de una celda, sea cual sea su tipo (texto, número, texto con formato, fórmula). */
function cellText(c: ExcelJS.Cell): string {
  const v = c.value as unknown;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    const o = v as { richText?: { text: string }[]; text?: string; result?: unknown };
    if (o.richText) return o.richText.map((r) => r.text).join('').trim();
    if (o.text !== undefined) return String(o.text).trim();
    if (o.result !== undefined) return String(o.result ?? '').trim();
    return '';
  }
  return String(v).trim();
}
function readSheet(ws: ExcelJS.Worksheet | undefined, columns: string[]) {
  const rows: { line: number; v: Record<string, string> }[] = [];
  if (!ws) return { rows, missing: columns };
  const header = new Map<string, number>();
  ws.getRow(1).eachCell((c, n) => header.set(cellText(c).toLowerCase(), n));
  const missing = columns.filter((c) => !header.has(c));
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const v: Record<string, string> = {};
    for (const c of columns) v[c] = header.has(c) ? cellText(row.getCell(header.get(c)!)) : '';
    if (Object.values(v).some((x) => x)) rows.push({ line: n, v });
  });
  return { rows, missing };
}
const yes = (s: string) => ['si', 'sí', 'true', '1', 'x'].includes(s.trim().toLowerCase());
const HEAD = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B2559' } } } as const;
function addTable(wb: ExcelJS.Workbook, name: string, headers: string[], rows: string[][], widths: number[]) {
  const ws = wb.addWorksheet(name);
  ws.addRow(headers).eachCell((c) => { c.font = HEAD.font; c.fill = HEAD.fill; });
  for (const r of rows) ws.addRow(r);
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}
interface UnitRow { line: number; code: string; name: string; kind: string; parentCode: string; responsibleRun: string }
interface MemberRow { line: number; run: string; unitCode: string; head: boolean }
interface RoleRow { line: number; run: string; role: string; unitCode: string }
export interface TransferResult {
  dryRun: boolean; applied: boolean;
  summary: { unidades: { crear: number; actualizar: number; sin_cambios: number }; integrantes: { crear: number; actualizar: number; sin_cambios: number; omitidos: number }; roles: { crear: number; sin_cambios: number; omitidos: number }; errores: number; advertencias: number };
  findings: TransferFinding[];
}
@Injectable()
export class OrgTransferService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}
  private assertAdmin(u: AuthUser) {
    if (!u.roles.includes('ADMIN_PLATAFORMA')) throw new BadRequestException('Solo la administración de la plataforma pasa el organigrama entre ambientes');
  }
  async exportBook(u: AuthUser): Promise<Buffer> {
    this.assertAdmin(u);
    const units = await this.prisma.orgUnit.findMany({ include: { responsible: { select: { run: true } } }, orderBy: { name: 'asc' } });
    const byId = new Map(units.map((x) => [x.id, x]));
    const used = new Set(units.map((x) => x.code).filter((c): c is string => !!c));
    const codes = new Map<string, string>();
    const codeOf = (x: (typeof units)[number], depth = 0): string => {
      const known = codes.get(x.id);
      if (known) return known;
      let c = x.code;
      if (!c) {
        const parent = x.parentId && depth < 30 ? byId.get(x.parentId) : undefined;
        const base = [parent ? codeOf(parent, depth + 1) : '', slug(x.name)].filter(Boolean).join('.') || 'unidad';
        c = base;
        for (let i = 2; used.has(c); i++) c = `${base}-${i}`;
        used.add(c);
      }
      codes.set(x.id, c);
      return c;
    };
    const depthOf = (x: (typeof units)[number]) => { let d = 0; for (let p = x.parentId ? byId.get(x.parentId) : undefined; p && d < 30; p = p.parentId ? byId.get(p.parentId) : undefined) d++; return d; };
    const ordered = [...units].sort((a, b) => depthOf(a) - depthOf(b) || a.name.localeCompare(b.name, 'es'));
    const memberships = await this.prisma.orgMembership.findMany({ include: { user: { select: { run: true, fullName: true } } } });
    const unitRoles = await this.prisma.userRole.findMany({ where: { orgUnitId: { not: null } }, include: { user: { select: { run: true } } } });
    const wb = new ExcelJS.Workbook();
    wb.creator = 'SLEP Digital';
    const help = wb.addWorksheet('Léeme');
    for (const line of [
      'Organigrama de SLEP Digital: libro para pasar a otro ambiente.',
      '',
      'Cómo usarlo en producción (Administración → Cargar organigrama → «Pasar el organigrama entre ambientes»):',
      '1. Importar este libro. Primero «Vista previa»; si no hay errores, «Importar».',
      '2. Importar los usuarios (Administración → Usuarios → Carga masiva con el CSV exportado).',
      '3. Volver a importar este mismo libro: ahora que las personas existen, se asignan sus unidades, jefaturas y roles.',
      'Importar es repetible: crea y actualiza, pero nunca borra unidades, integrantes ni roles.',
      '',
      'No cambie los nombres de las hojas ni de las columnas. «codigo» identifica cada unidad entre ambientes; si una unidad no tenía código, se generó uno.',
    ]) help.addRow([line]);
    help.getColumn(1).width = 120;
    addTable(wb, SHEETS.units, ['codigo', 'nombre', 'tipo', 'codigo_padre', 'responsable_run'],
      ordered.map((x) => [codeOf(x), x.name, x.kind, x.parentId && byId.get(x.parentId) ? codeOf(byId.get(x.parentId)!) : '', x.responsible?.run ?? '']), [48, 48, 16, 48, 18]);
    addTable(wb, SHEETS.members, ['run', 'nombre', 'codigo_unidad', 'jefatura'],
      memberships.filter((m) => byId.has(m.orgUnitId)).sort((a, b) => a.user.fullName.localeCompare(b.user.fullName, 'es')).map((m) => [m.user.run, m.user.fullName, codeOf(byId.get(m.orgUnitId)!), m.isHead ? 'si' : 'no']), [16, 40, 48, 10]);
    addTable(wb, SHEETS.roles, ['run', 'rol', 'codigo_unidad'],
      unitRoles.filter((r) => r.orgUnitId && byId.has(r.orgUnitId)).map((r) => [r.user.run, r.role, codeOf(byId.get(r.orgUnitId!)!)]), [16, 28, 48]);
    await this.audit.record({ actorId: u.id, action: 'org.export', entity: 'OrgUnit', diff: { units: units.length, members: memberships.length, roles: unitRoles.length } });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
  async importBook(buf: Buffer, u: AuthUser, dryRun: boolean): Promise<TransferResult> {
    this.assertAdmin(u);
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf as unknown as ExcelJS.Buffer); } catch { throw new BadRequestException('El archivo no es un libro de Excel (.xlsx) válido'); }
    const us = readSheet(wb.getWorksheet(SHEETS.units), ['codigo', 'nombre', 'tipo', 'codigo_padre', 'responsable_run']);
    if (!wb.getWorksheet(SHEETS.units) || us.missing.length) throw new BadRequestException(`La hoja «${SHEETS.units}» debe tener las columnas: codigo, nombre, tipo, codigo_padre, responsable_run`);
    const ms = readSheet(wb.getWorksheet(SHEETS.members), ['run', 'codigo_unidad', 'jefatura']);
    const rs = readSheet(wb.getWorksheet(SHEETS.roles), ['run', 'rol', 'codigo_unidad']);
    if (wb.getWorksheet(SHEETS.members) && ms.missing.length) throw new BadRequestException(`La hoja «${SHEETS.members}» debe tener las columnas: run, nombre, codigo_unidad, jefatura`);
    if (wb.getWorksheet(SHEETS.roles) && rs.missing.length) throw new BadRequestException(`La hoja «${SHEETS.roles}» debe tener las columnas: run, rol, codigo_unidad`);
    if (us.rows.length + ms.rows.length + rs.rows.length > 20_000) throw new BadRequestException('El libro tiene demasiadas filas');
    const findings: TransferFinding[] = [];
    const add = (severity: Severity, code: string, message: string, run?: string) => findings.push({ severity, code, message, ...(run ? { run: maskRun(run) } : {}) });
    const units: UnitRow[] = us.rows.map((r) => ({ line: r.line, code: r.v.codigo.toLowerCase(), name: r.v.nombre, kind: r.v.tipo.toUpperCase() || 'UNIDAD', parentCode: r.v.codigo_padre.toLowerCase(), responsibleRun: r.v.responsable_run }));
    const codes = new Set<string>();
    for (const x of units) {
      if (!CODE_RE.test(x.code)) add('error', 'CODIGO_INVALIDO', `Unidades, fila ${x.line}: código inválido «${x.code}» (use letras minúsculas, números, punto, guion o guion bajo)`);
      else if (codes.has(x.code)) add('error', 'CODIGO_REPETIDO', `Unidades, fila ${x.line}: el código «${x.code}» está repetido`);
      codes.add(x.code);
      if (!x.name || x.name.length > 200) add('error', 'NOMBRE_INVALIDO', `Unidades, fila ${x.line}: falta el nombre o es demasiado largo`);
      if (!(KINDS as readonly string[]).includes(x.kind)) add('error', 'TIPO_INVALIDO', `Unidades, fila ${x.line}: tipo «${x.kind}» no válido (${KINDS.join(', ')})`);
      if (x.parentCode && x.parentCode === x.code) add('error', 'PADRE_INVALIDO', `Unidades, fila ${x.line}: una unidad no puede depender de sí misma`);
      if (x.responsibleRun && !isValidRun(x.responsibleRun)) add('error', 'RUN_INVALIDO', `Unidades, fila ${x.line}: el RUN del responsable no es válido`);
    }
    for (const x of units) if (x.parentCode && !codes.has(x.parentCode)) add('error', 'PADRE_INEXISTENTE', `Unidades, fila ${x.line}: la unidad padre «${x.parentCode}» no está en la hoja`);
    const parentOf = new Map(units.map((x) => [x.code, x.parentCode]));
    for (const x of units) {
      const seen = new Set<string>();
      for (let c: string | undefined = x.code; c; c = parentOf.get(c)) { if (seen.has(c)) { add('error', 'CICLO', `La unidad «${x.code}» forma un ciclo en el organigrama`); break; } seen.add(c); }
    }
    const members: MemberRow[] = ms.rows.map((r) => ({ line: r.line, run: r.v.run, unitCode: r.v.codigo_unidad.toLowerCase(), head: yes(r.v.jefatura) }));
    const roleRows: RoleRow[] = rs.rows.map((r) => ({ line: r.line, run: r.v.run, role: r.v.rol.toUpperCase(), unitCode: r.v.codigo_unidad.toLowerCase() }));
    for (const m of members) {
      if (!isValidRun(m.run)) add('error', 'RUN_INVALIDO', `Integrantes, fila ${m.line}: RUN inválido`);
      if (!codes.has(m.unitCode)) add('error', 'UNIDAD_INEXISTENTE', `Integrantes, fila ${m.line}: la unidad «${m.unitCode}» no está en la hoja de unidades`);
    }
    for (const r of roleRows) {
      if (!isValidRun(r.run)) add('error', 'RUN_INVALIDO', `Roles por unidad, fila ${r.line}: RUN inválido`);
      if (!(ROLES as readonly string[]).includes(r.role)) add('error', 'ROL_INVALIDO', `Roles por unidad, fila ${r.line}: rol «${r.role}» no existe`);
      if (!codes.has(r.unitCode)) add('error', 'UNIDAD_INEXISTENTE', `Roles por unidad, fila ${r.line}: la unidad «${r.unitCode}» no está en la hoja de unidades`);
    }
    const summary: TransferResult['summary'] = { unidades: { crear: 0, actualizar: 0, sin_cambios: 0 }, integrantes: { crear: 0, actualizar: 0, sin_cambios: 0, omitidos: 0 }, roles: { crear: 0, sin_cambios: 0, omitidos: 0 }, errores: 0, advertencias: 0 };
    const finish = (applied: boolean): TransferResult => {
      summary.errores = findings.filter((f) => f.severity === 'error').length;
      summary.advertencias = findings.filter((f) => f.severity === 'warning').length;
      return { dryRun, applied, summary, findings };
    };
    if (findings.some((f) => f.severity === 'error')) {
      const r = finish(false);
      throw new UnprocessableEntityException({ code: 'ORG_IMPORT_HAS_ERRORS', message: 'Corrija los errores antes de importar', ...r });
    }
    // Lo que ya existe en este ambiente.
    const existing = await this.prisma.orgUnit.findMany({ select: { id: true, code: true, name: true, kind: true, parentId: true, responsibleId: true } });
    const byCode = new Map(existing.filter((e) => e.code).map((e) => [e.code!, e]));
    const uncoded = existing.filter((e) => !e.code);
    const runs = [...new Set([...units.map((x) => x.responsibleRun), ...members.map((m) => m.run), ...roleRows.map((r) => r.run)].filter(Boolean).map((r) => normalizeRun(r)))];
    const people = new Map((await this.prisma.user.findMany({ where: { run: { in: runs } }, select: { id: true, run: true } })).map((p) => [p.run, p.id]));
    const found = new Map<string, (typeof existing)[number] | undefined>();
    for (const x of units) found.set(x.code, byCode.get(x.code) ?? uncoded.find((e) => e.name === x.name));
    const idByCode = new Map([...found].filter(([, v]) => v).map(([k, v]) => [k, v!.id]));
    const parentIdOf = (code: string) => { const p = parentOf.get(code); return p ? idByCode.get(p) ?? null : null; };
    for (const x of units) {
      const e = found.get(x.code);
      const respId = x.responsibleRun ? people.get(normalizeRun(x.responsibleRun)) ?? null : null;
      if (x.responsibleRun && !respId) add('warning', 'RESPONSABLE_SIN_USUARIO', `«${x.code}»: el responsable aún no existe en este ambiente; se asignará al repetir la importación`, x.responsibleRun);
      const changed = !e || e.code !== x.code || e.name !== x.name || e.kind !== x.kind || (!!x.parentCode && !idByCode.has(x.parentCode)) || (e.parentId ?? null) !== (x.parentCode ? idByCode.get(x.parentCode) ?? null : null) || (!!respId && e.responsibleId !== respId);
      summary.unidades[!e ? 'crear' : changed ? 'actualizar' : 'sin_cambios']++;
    }
    const personIds = [...people.values()];
    const currentMembers = new Map((await this.prisma.orgMembership.findMany({ where: { userId: { in: personIds } }, select: { userId: true, orgUnitId: true, isHead: true } })).map((m) => [`${m.userId}|${m.orgUnitId}`, m]));
    const missingPeople = new Set<string>();
    const memberPlan: { userId: string; unitCode: string; head: boolean; existing: boolean; changed: boolean }[] = [];
    for (const m of members) {
      const userId = people.get(normalizeRun(m.run));
      if (!userId) { summary.integrantes.omitidos++; missingPeople.add(normalizeRun(m.run)); continue; }
      const unitId = idByCode.get(m.unitCode);
      const cur = unitId ? currentMembers.get(`${userId}|${unitId}`) : undefined;
      const changed = !cur || cur.isHead !== m.head;
      summary.integrantes[!cur ? 'crear' : changed ? 'actualizar' : 'sin_cambios']++;
      memberPlan.push({ userId, unitCode: m.unitCode, head: m.head, existing: !!cur, changed });
    }
    const currentRoles = new Set((await this.prisma.userRole.findMany({ where: { userId: { in: personIds }, orgUnitId: { not: null } }, select: { userId: true, role: true, orgUnitId: true } })).map((r) => `${r.userId}|${r.role}|${r.orgUnitId}`));
    const rolePlan: { userId: string; role: string; unitCode: string }[] = [];
    for (const r of roleRows) {
      const userId = people.get(normalizeRun(r.run));
      if (!userId) { summary.roles.omitidos++; missingPeople.add(normalizeRun(r.run)); continue; }
      const unitId = idByCode.get(r.unitCode);
      if (unitId && currentRoles.has(`${userId}|${r.role}|${unitId}`)) summary.roles.sin_cambios++;
      else { summary.roles.crear++; rolePlan.push({ userId, role: r.role, unitCode: r.unitCode }); }
    }
    if (missingPeople.size) add('warning', 'PERSONAS_SIN_USUARIO', `${missingPeople.size} persona(s) del libro todavía no existen en este ambiente: sus unidades, jefaturas y roles se omiten. Importe los usuarios y repita esta importación.`);
    const extra = existing.filter((e) => !units.some((x) => found.get(x.code)?.id === e.id)).length;
    if (extra) add('info', 'UNIDADES_NO_ESTAN_EN_EL_LIBRO', `${extra} unidad(es) de este ambiente no están en el libro: no se tocan.`);
    if (dryRun) return finish(false);
    await this.prisma.$transaction(async (tx) => {
      const ids = new Map<string, string>();
      for (const x of units) {
        const e = found.get(x.code);
        ids.set(x.code, e ? (await tx.orgUnit.update({ where: { id: e.id }, data: { code: x.code, name: x.name, kind: x.kind } })).id : (await tx.orgUnit.create({ data: { code: x.code, name: x.name, kind: x.kind } })).id);
      }
      for (const x of units) {
        const respId = x.responsibleRun ? people.get(normalizeRun(x.responsibleRun)) : undefined;
        await tx.orgUnit.update({ where: { id: ids.get(x.code)! }, data: { parentId: x.parentCode ? ids.get(x.parentCode)! : null, ...(respId ? { responsibleId: respId } : {}) } });
      }
      for (const m of memberPlan) {
        if (!m.changed) continue;
        const orgUnitId = ids.get(m.unitCode)!;
        await tx.orgMembership.upsert({ where: { userId_orgUnitId: { userId: m.userId, orgUnitId } }, update: { isHead: m.head }, create: { userId: m.userId, orgUnitId, isHead: m.head } });
      }
      if (rolePlan.length) await tx.userRole.createMany({ data: rolePlan.map((r) => ({ userId: r.userId, role: r.role, orgUnitId: ids.get(r.unitCode)! })), skipDuplicates: true });
      await this.audit.record({ actorId: u.id, action: 'org.import', entity: 'OrgUnit', diff: { unidades: summary.unidades, integrantes: summary.integrantes, roles: summary.roles } }, tx);
    }, { timeout: 60_000 });
    return finish(true);
  }
}
@Controller('api/v1/admin/org-transfer')
@RequireModule('organigrama')
@Roles('ADMIN_PLATAFORMA')
export class OrgTransferController {
  constructor(private readonly svc: OrgTransferService) {}
  @Get('export')
  async export(@CurrentUser() u: AuthUser, @Res() res: Response) {
    const buffer = await this.svc.exportBook(u);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="organigrama-slep-digital.xlsx"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  }
  /** Libro .xlsx en el campo multipart "file". ?dryRun=true (por defecto) solo simula. */
  @Post('import') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 3 * 1024 * 1024, files: 1 } }))
  import(@UploadedFile() file: Express.Multer.File | undefined, @Query('dryRun') dryRun: string | undefined, @CurrentUser() u: AuthUser) {
    if (!file?.buffer?.length) throw new BadRequestException('Adjunte el libro de Excel del organigrama');
    return this.svc.importBook(file.buffer, u, dryRun !== 'false');
  }
}
