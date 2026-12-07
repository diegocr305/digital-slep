import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { addDays, computeRunDv, weekday } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { NotifyService } from '../src/notifications/notify.service';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const [ADMIN, GDP, DIRECTOR, SUB, JEFE, SOL, SOL2, OTRO, SINJEFE] = [10, 11, 12, 13, 14, 15, 16, 17, 18].map((i) => run(50000000 + i));
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
/** Primer lunes a 10 o más días: hábil y con holgura sobre las 48 horas. */
const nextMonday = (min = 10) => { let d = addDays(today(), min); while (weekday(d) !== 1) d = addDays(d, 1); return d; };

async function mk(r: string, name: string, roles: string[], managerRun?: string) {
  const u = await prisma.user.create({ data: { run: r, fullName: name, email: `${name.split(' ')[0].toLowerCase()}@ejemplo.invalid`, position: 'Analista' } });
  await prisma.userRole.createMany({ data: roles.map((role) => ({ userId: u.id, role })) });
  if (managerRun) await prisma.user.update({ where: { id: u.id }, data: { manager: { connect: { run: managerRun } } } });
  return u;
}
const importBalances = (csv: string, dryRun: boolean, who = GDP) =>
  http().post(`/api/v1/personas/balances/import?dryRun=${dryRun}`).set(as(who)).attach('file', Buffer.from(csv, 'utf8'), 'saldos.csv');
const create = (who: string, body: object) => http().post('/api/v1/permits').set(as(who)).send(body);
const sign = (who: string, id: string, sha: string) => http().post(`/api/v1/permits/${id}/sign`).set(as(who)).send({ accept: true, documentSha256: sha });
const paBody = (over: object = {}) => ({ kind: 'PERMISO_ADMINISTRATIVO', startDate: nextMonday(), days: 1, reason: 'Trámites personales', ...over });

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  closeSetup = configureApp(app, loadEnv()).close;
  await app.init();
});
afterAll(async () => {
  await app.close();
  await closeSetup();
  await prisma.$disconnect();
});
beforeEach(async () => {
  await app.get(NotifyService).flush();
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","SignatureSigner","SignatureRequest","Document","DeadlineAlert","Deadline","CaseTask","TechnicalInspection","MovementItem","Movement","AssetAssignment","Asset","Case","TeamMember","Team","UserRole","OrgMembership","OrgUnit","LeaveRequest","LeaveBalance","Holiday","User" CASCADE');
  await mk(ADMIN, 'Admin Plataforma', ['ADMIN_PLATAFORMA']);
  await mk(GDP, 'Gestora Personas', ['GESTION_PERSONAS', 'FUNCIONARIO']);
  await mk(DIRECTOR, 'Director Ejecutivo', ['DIRECTOR_EJECUTIVO']);
  await mk(SUB, 'Subdirectora Area', ['SUBDIRECTOR', 'FUNCIONARIO'], DIRECTOR);
  await mk(JEFE, 'Jefe Unidad', ['JEFATURA', 'FUNCIONARIO'], SUB);
  await mk(SOL, 'Funcionaria Solicitante', ['FUNCIONARIO'], JEFE);
  await mk(SOL2, 'Funcionario Directo', ['FUNCIONARIO'], SUB); // jefatura directa = subdirectora
  await mk(OTRO, 'Persona Ajena', ['FUNCIONARIO'], DIRECTOR);
  await mk(SINJEFE, 'Sin Jefatura', ['FUNCIONARIO']);
  const csv = `run;anio;feriado_legal;permiso_administrativo;horas_compensatorias\n${SOL};${new Date().getFullYear()};15;6;10\n${SOL2};${new Date().getFullYear()};15;6;10\n`;
  expect((await importBalances(csv, false)).body.applied).toBe(true);
});

describe('cadena de aprobación', () => {
  it('muestra a quién se derivará: jefatura directa y responsable del centro de responsabilidad', async () => {
    const r = await http().get('/api/v1/me/approval-chain').set(as(SOL));
    expect(r.body).toMatchObject({ manager: { run: JEFE }, responsible: { run: SUB } });
    const d = await http().get('/api/v1/me/approval-chain').set(as(OTRO)); // depende de Dirección
    expect(d.body.responsible.run).toBe(DIRECTOR);
  });
});

describe('permiso administrativo: flujo completo', () => {
  it('firma en secuencia solicitante -> jefatura -> responsable -> GDP, genera PDF firmado y verificación pública', async () => {
    const c = await create(SOL, paBody());
    expect(c.status).toBe(201);
    const id = c.body.id;
    expect(c.body).toMatchObject({ status: 'PENDIENTE_SOLICITANTE', kind: 'PERMISO_ADMINISTRATIVO', amount: 1, balanceAtRequest: 6 });
    expect(c.body.signers.map((s: { role: string }) => s.role)).toEqual(['SOLICITANTE', 'JEFATURA', 'RESPONSABLE', 'GDP']);
    const sha = c.body.document.sha256;
    const pdf = await http().get(`/api/v1/permits/${id}/download`).set(as(SOL));
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);

    // fuera de turno / ajeno
    expect((await sign(JEFE, id, sha)).status).toBe(409);
    expect((await sign(JEFE, id, sha)).body.code).toBe('NO_ES_SU_TURNO');
    expect((await http().get(`/api/v1/permits/${id}`).set(as(OTRO))).status).toBe(404);
    expect((await sign(SOL, id, 'a'.repeat(64))).body.code).toBe('DOCUMENTO_DISTINTO');

    expect((await sign(SOL, id, sha)).body.status).toBe('PENDIENTE_JEFATURA');
    expect((await http().get('/api/v1/permits/inbox').set(as(JEFE))).body.map((x: { id: string }) => x.id)).toEqual([id]);
    expect((await http().get('/api/v1/permits/inbox').set(as(SUB))).body).toEqual([]);
    expect((await sign(SOL, id, sha)).body.code).toBe('YA_FIRMO');
    expect((await sign(JEFE, id, sha)).body.status).toBe('PENDIENTE_RESPONSABLE');
    expect((await sign(SUB, id, sha)).body.status).toBe('PENDIENTE_GDP');
    expect((await http().get('/api/v1/permits/inbox').set(as(GDP))).body).toHaveLength(1);
    expect((await sign(OTRO, id, sha)).status).toBe(404);

    const done = await sign(GDP, id, sha);
    expect(done.body).toMatchObject({ status: 'APROBADA', document: { signatureStatus: 'FIRMA_ELECTRONICA_SIMPLE' } });
    expect(done.body.signers.every((s: { status: string }) => s.status === 'FIRMADO')).toBe(true);
    expect(done.body.signers[3].name).toBe('Gestora Personas');
    // Avisos: cada firmante recibe el suyo cuando le toca, y quien pidió el permiso recibe la aprobación.
    await app.get(NotifyService).flush();
    const sent = await prisma.auditEvent.findMany({ where: { action: { startsWith: 'mail.' } }, orderBy: { at: 'asc' } });
    const who = async (r: string) => (await prisma.user.findUniqueOrThrow({ where: { run: r } })).id;
    const tpl = (t: string) => sent.filter((m) => (m.diff as { template: string }).template === t).map((m) => m.entityId);
    expect(tpl('permiso_por_firmar')).toEqual(expect.arrayContaining([await who(JEFE), await who(SUB), await who(GDP)]));
    expect(tpl('permiso_por_firmar')).not.toContain(await who(SOL));
    expect(tpl('permiso_aprobado')).toEqual([await who(SOL)]);

    const signed = await http().get(`/api/v1/permits/${id}/download?signed=true`).set(as(SOL));
    expect(signed.status).toBe(200);
    expect(Buffer.from(signed.body).subarray(0, 4).toString()).toBe('%PDF');

    // El saldo se descuenta y la verificación pública reconoce el documento.
    const bal = await http().get('/api/v1/permits/balances').set(as(SOL));
    expect(bal.body.find((b: { kind: string }) => b.kind === 'PERMISO_ADMINISTRATIVO')).toMatchObject({ base: 6, used: 1, available: 5 });
    const v = await http().get(`/api/v1/public/verify/${done.body.document.verificationCode}`);
    expect(v.status).toBe(200);
    expect(v.body).toMatchObject({ valid: true, document: { kind: 'PERMISO', title: 'Solicitud de Permiso Administrativo', permitStatus: 'Aprobada' }, signature: { state: 'firmado' } });
    expect(JSON.stringify(v.body)).not.toContain(SOL); // RUN completo no se publica
    expect(v.body.signature.signers).toHaveLength(4);
  });

  it('si la jefatura directa es también la responsable, firma una sola vez', async () => {
    const c = await create(SOL2, paBody());
    expect(c.body.signers.map((s: { role: string }) => s.role)).toEqual(['SOLICITANTE', 'JEFATURA', 'GDP']);
  });

  it('rechazo con motivo termina el trámite y libera el saldo', async () => {
    const c = await create(SOL, paBody());
    const sha = c.body.document.sha256;
    await sign(SOL, c.body.id, sha);
    expect((await http().post(`/api/v1/permits/${c.body.id}/reject`).set(as(JEFE)).send({ reason: 'x' })).status).toBe(400);
    expect((await http().post(`/api/v1/permits/${c.body.id}/reject`).set(as(SUB)).send({ reason: 'No es su turno' })).status).toBe(403);
    const r = await http().post(`/api/v1/permits/${c.body.id}/reject`).set(as(JEFE)).send({ reason: 'Hay cierre de proyecto esa semana' });
    expect(r.body).toMatchObject({ status: 'RECHAZADA', rejection: { role: 'Jefatura directa', reason: 'Hay cierre de proyecto esa semana' } });
    expect((await sign(SUB, c.body.id, sha)).status).toBe(409);
    expect((await http().get('/api/v1/permits/balances').set(as(SOL))).body.find((b: { kind: string }) => b.kind === 'PERMISO_ADMINISTRATIVO').available).toBe(6);
    const v = await http().get(`/api/v1/public/verify/${c.body.document.verificationCode}`);
    expect(v.body.signature.state).toBe('anulado');
  });

  it('el solicitante puede anular mientras está en trámite', async () => {
    const c = await create(SOL, paBody());
    expect((await http().post(`/api/v1/permits/${c.body.id}/cancel`).set(as(OTRO))).status).toBe(404);
    expect((await http().post(`/api/v1/permits/${c.body.id}/cancel`).set(as(SOL))).body.status).toBe('ANULADA');
    expect((await http().post(`/api/v1/permits/${c.body.id}/cancel`).set(as(SOL))).status).toBe(409);
  });

  it('es idempotente con Idempotency-Key', async () => {
    const a = await http().post('/api/v1/permits').set(as(SOL)).set('Idempotency-Key', 'k-1').send(paBody());
    const b = await http().post('/api/v1/permits').set(as(SOL)).set('Idempotency-Key', 'k-1').send(paBody());
    expect(b.body.id).toBe(a.body.id);
    expect(await prisma.leaveRequest.count()).toBe(1);
  });
});

describe('reglas de la solicitud', () => {
  it('48 horas de anticipación: exige explicar la excepción y la deja registrada', async () => {
    const tomorrow = addDays(today(), 1);
    const day = weekday(tomorrow) === 6 || weekday(tomorrow) === 0 ? nextMonday(1) : tomorrow;
    const sin = await create(SOL, paBody({ startDate: day }));
    if (day === tomorrow) {
      expect(sin.status).toBe(422);
      expect(sin.body.issues[0].code).toBe('EXCEPCION');
      const con = await create(SOL, paBody({ startDate: day, exceptionReason: 'Trámite notarial urgente' }));
      expect(con.status).toBe(201);
      expect(con.body.exceptionReason).toBe('Trámite notarial urgente');
    }
  });

  it('saldo insuficiente y sin saldo cargado', async () => {
    const r = await create(SOL, paBody({ days: 6.5 }));
    expect([400, 422]).toContain(r.status);
    // OTRO no tiene saldo cargado por GDP: se permite y el documento lo indica
    const sinSaldo = await create(OTRO, paBody());
    expect(sinSaldo.status).toBe(201);
    expect(sinSaldo.body.balanceAtRequest).toBeNull();
  });

  it('no permite solapar fechas con otra solicitud vigente', async () => {
    const d = nextMonday();
    expect((await create(SOL, { kind: 'FERIADO_LEGAL', startDate: d, endDate: addDays(d, 11) })).status).toBe(201);
    const clash = await create(SOL, paBody({ startDate: addDays(d, 1) }));
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe('SOLAPAMIENTO');
  });

  it('feriado legal: cuenta días hábiles descontando festivos cargados por GDP', async () => {
    const d = nextMonday(14); // lunes
    const holiday = addDays(d, 2);
    expect((await http().put('/api/v1/personas/holidays').set(as(GDP)).send({ items: [{ date: holiday, name: 'Festivo de prueba' }] })).body.saved).toBe(1);
    expect((await http().get(`/api/v1/personas/holidays?year=${holiday.slice(0, 4)}`).set(as(GDP))).body.map((h: { date: string }) => h.date)).toContain(holiday);
    const r = await create(SOL, { kind: 'FERIADO_LEGAL', startDate: d, endDate: addDays(d, 20) }); // 3 semanas = 15 hábiles - 1 festivo
    expect(r.body.amount).toBe(14);
  });

  it('feriado legal fraccionado: una fracción debe ser de al menos 10 días (art. 104)', async () => {
    await prisma.leaveBalance.updateMany({ where: { kind: 'FERIADO_LEGAL' }, data: { base: 12 } });
    const d = nextMonday(14);
    const r = await create(SOL, { kind: 'FERIADO_LEGAL', startDate: d, endDate: addDays(d, 4) });
    expect(r.status).toBe(422);
    expect(r.body.issues[0].code).toBe('FRACCION_MINIMA');
  });

  it('permiso compensatorio en horas con horario', async () => {
    const r = await create(SOL, { kind: 'PERMISO_COMPENSATORIO', startDate: nextMonday(), hours: 3, startTime: '07:30', endTime: '16:30', reason: 'Motivos personales' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ amount: 3, unit: 'horas', startTime: '07:30' });
  });

  it('sin jefatura registrada no se puede solicitar', async () => {
    const r = await create(SINJEFE, paBody());
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('SIN_JEFATURA');
  });

  it('vista previa calcula sin crear', async () => {
    const r = await http().post('/api/v1/permits/preview').set(as(SOL)).send({ kind: 'FERIADO_LEGAL', startDate: nextMonday(), endDate: addDays(nextMonday(), 11) });
    expect(r.status).toBe(200);
    expect(r.body.computed.amount).toBe(10);
    expect(r.body.balance.available).toBe(15);
    expect(await prisma.leaveRequest.count()).toBe(0);
  });
});

describe('Gestión de Personas: saldos y listados', () => {
  const y = new Date().getFullYear();
  it('solo GDP/administración cargan saldos y festivos', async () => {
    expect((await importBalances(`run;anio;feriado_legal\n${SOL};${y};10`, true, SOL)).status).toBe(403);
    expect((await http().put('/api/v1/personas/holidays').set(as(SOL)).send({ items: [{ date: '2026-12-25', name: 'Navidad' }] })).status).toBe(403);
    expect((await http().get('/api/v1/permits/all').set(as(SOL))).status).toBe(403);
  });

  it('importación: vista previa, errores por línea y todo o nada; coma decimal y fecha de corte', async () => {
    const bad = `run;anio;feriado_legal;permiso_administrativo\n${SOL};${y};10;3\n11111111-2;${y};5;1\n${run(99999999)};${y};5;1\n${SOL};${y};abc;1`;
    const p = await importBalances(bad, true);
    expect(p.body.summary).toMatchObject({ total: 4, errores: 3 });
    expect(p.body.rows[1].errors).toContain('RUN inválido');
    expect(p.body.rows[2].errors.join()).toMatch(/No existe un usuario/);
    expect((await importBalances(bad, false)).status).toBe(422);
    const ok = `run;anio;feriado_legal;permiso_administrativo;horas_compensatorias;fecha_corte\n${SOL};${y};12,5;5;;01-03-${y}`;
    expect((await importBalances(ok, false)).body.applied).toBe(true);
    const l = await http().get(`/api/v1/personas/balances?query=Solicitante&year=${y}`).set(as(GDP));
    const fl = l.body.data[0].balances.find((b: { kind: string }) => b.kind === 'FERIADO_LEGAL');
    expect(fl).toMatchObject({ base: 12.5, available: 12.5 });
  });

  it('el saldo solo descuenta lo solicitado después de la fecha de corte', async () => {
    const c = await create(SOL, paBody());
    expect(c.status).toBe(201);
    const future = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA');
    const [yy, mm, dd] = future.split('-');
    await importBalances(`run;anio;permiso_administrativo;fecha_corte\n${SOL};${y};4;${dd}-${mm}-${yy}`, false);
    expect((await http().get('/api/v1/permits/balances').set(as(SOL))).body.find((b: { kind: string }) => b.kind === 'PERMISO_ADMINISTRATIVO')).toMatchObject({ base: 4, used: 0, available: 4 });
  });

  it('GDP ve todas las solicitudes con filtros', async () => {
    await create(SOL, paBody());
    const r = await http().get('/api/v1/permits/all?kind=PERMISO_ADMINISTRATIVO&query=Solicitante').set(as(GDP));
    expect(r.body.total).toBe(1);
    expect((await http().get('/api/v1/permits/all?status=APROBADA').set(as(GDP))).body.total).toBe(0);
  });
});
