import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { NotifyService } from '../src/notifications/notify.service';
import { sendMail } from '../src/notifications/mailer';

// Los correos no salen: se capturan para leer el código y comprobar a quién se escribe.
vi.mock('../src/notifications/mailer', async (orig) => ({ ...(await orig<typeof import('../src/notifications/mailer')>()), sendMail: vi.fn().mockResolvedValue(undefined) }));
const mailMock = vi.mocked(sendMail);

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const [OIRS, ADMIN, ANA, LUIS, SUB, JEFE, OTRO] = [91, 92, 93, 94, 95, 96, 97].map((i) => run(56000000 + i));
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const ID: Record<string, string> = {};
const CITIZEN = 'vecina@slepvalparaiso.cl';
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const csrf = { [CSRF_HEADER]: CSRF_VALUE };
const pub = (url: string, body: object = {}) => http().post(`/api/v1/oirs/public${url}`).set(csrf).send(body);
const get = (who: string, url: string) => http().get(`/api/v1/oirs${url}`).set(as(who));
const post = (who: string, url: string, body: object = {}) => http().post(`/api/v1/oirs${url}`).set(as(who)).send(body);

async function mk(r: string, name: string, roles: string[]) {
  const u = await prisma.user.create({ data: { run: r, fullName: name, email: `${name.split(' ')[0].toLowerCase()}@slepvalparaiso.cl`, position: `Cargo de ${name.split(' ')[0]}` } });
  await prisma.userRole.createMany({ data: roles.map((role) => ({ userId: u.id, role })) });
  ID[r] = u.id;
}
/** Último código de 6 dígitos que se envió por correo. */
const lastCode = () => {
  const texts = mailMock.mock.calls.map((c) => c[1].text).filter((t) => /Código: \d{6}/.test(t));
  return /Código: (\d{6})/.exec(texts[texts.length - 1])![1];
};
const mailsTo = (to: string) => mailMock.mock.calls.filter((c) => c[1].to === to).map((c) => c[1]);

/** Verifica el correo y devuelve el permiso para crear una solicitud. */
async function entryToken(email = CITIZEN) {
  await prisma.oirsEmailCode.deleteMany({ where: { email } });
  expect((await pub('/code', { email })).status).toBe(200);
  const v = await pub('/verify', { email, code: lastCode() });
  expect(v.status).toBe(200);
  return v.body.token as string;
}
const FORM = { category: 'solicitud', name: 'Vecina de Prueba', subject: 'Certificado de matrícula', description: 'Necesito un certificado de matrícula de mi hijo.', sensitive: false, consent: true };
async function newRequest(patch: object = {}, email = CITIZEN) {
  const token = await entryToken(email);
  const r = await pub('/requests', { ...FORM, token, ...patch });
  expect(r.status).toBe(201);
  const row = await prisma.oirsRequest.findUniqueOrThrow({ where: { code: r.body.code } });
  return { ...r.body, id: row.id, tracking: r.body.trackingCode as string };
}

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  closeSetup = configureApp(app, loadEnv()).close;
  await app.init();
  vi.spyOn(NotifyService.prototype, 'config').mockReturnValue({ host: 'smtp.test', port: 465, user: 'u', pass: 'p', from: 'oirs@test' });
});
afterAll(async () => {
  await app.close();
  await closeSetup();
  await prisma.$disconnect();
});
beforeEach(async () => {
  await app.get(NotifyService).flush();
  mailMock.mockClear();
  mailMock.mockResolvedValue(undefined);
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","OirsEvent","OirsResponse","OirsAssignment","OirsRequest","OirsEmailCode","OirsTemplate","OirsSetting","UserRole","User" CASCADE');
  await mk(OIRS, 'Olga Oirs', ['OIRS']);
  await mk(ADMIN, 'Admin Plataforma', ['ADMIN_PLATAFORMA']);
  await mk(ANA, 'Ana Planificacion', ['FUNCIONARIO']);
  await mk(LUIS, 'Luis Presupuesto', ['FUNCIONARIO']);
  await mk(SUB, 'Sara Subdireccion', ['SUBDIRECTOR']);
  await mk(JEFE, 'Jorge Jefatura', ['JEFATURA']);
  await mk(OTRO, 'Otra Funcionaria', ['FUNCIONARIO']);
});

describe('página pública', () => {
  it('en QA o desarrollo marca como de ejemplo lo que falta validar', async () => {
    const r = await http().get('/api/v1/oirs/public/info');
    expect(r.status).toBe(200);
    expect(r.body.demo).toBe(true);
    expect(r.body.pendingValidation.join(' ')).toMatch(/Plazos/);
    expect(r.body.policy.categories.map((c: { code: string }) => c.code)).toEqual(['SOLICITUD', 'SUGERENCIA', 'FELICITACION', 'RECLAMO']);
    expect(r.body.policy.categories.find((c: { code: string }) => c.code === 'RECLAMO').days).toBe(10);
    expect(r.body.contact.validated).toBe(false);
  });
});

describe('ingreso con correo verificado', () => {
  it('pide el código, lo verifica y crea la solicitud con su código de seguimiento', async () => {
    const created = await newRequest();
    expect(created.code).toMatch(/^OIRS-\d{4}-0001$/);
    expect(created.trackingCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const row = await prisma.oirsRequest.findUniqueOrThrow({ where: { id: created.id } });
    expect(row).toMatchObject({ status: 'INGRESADA', channel: 'CORREO_VERIFICADO', identityValidated: false, email: CITIZEN, category: 'SOLICITUD' });
    expect(mailsTo(CITIZEN).some((m) => m.subject.includes('Recibimos'))).toBe(true);
  });
  it('el correo del caso es el verificado, aunque el cuerpo traiga otro', async () => {
    const token = await entryToken();
    const r = await pub('/requests', { ...FORM, token, email: 'otra@slepvalparaiso.cl' });
    expect(r.status).toBe(201);
    expect((await prisma.oirsRequest.findFirstOrThrow()).email).toBe(CITIZEN);
  });
  it('el permiso sirve una sola vez', async () => {
    const token = await entryToken();
    expect((await pub('/requests', { ...FORM, token })).status).toBe(201);
    const again = await pub('/requests', { ...FORM, token });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('PERMISO_USADO');
  });
  it('sin aceptar el aviso de privacidad no se crea', async () => {
    const token = await entryToken();
    expect((await pub('/requests', { ...FORM, token, consent: false })).status).toBe(400);
  });
  it('rechaza un permiso inventado o alterado', async () => {
    const r = await pub('/requests', { ...FORM, token: '2b0e2d6e-6a7f-4a49-9c1f-0f1f2a3b4c5d.9999999999999.firmafalsa' });
    expect(r.status).toBe(401);
  });
  it('un código incorrecto no sirve y a los 5 intentos se bloquea', async () => {
    await prisma.oirsEmailCode.deleteMany();
    await pub('/code', { email: CITIZEN });
    const good = lastCode();
    const bad = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await pub('/verify', { email: CITIZEN, code: bad })).body.code).toBe('CODIGO_INVALIDO');
    const blocked = await pub('/verify', { email: CITIZEN, code: good });
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('CODIGO_BLOQUEADO');
  });
  it('exige esperar un minuto entre códigos', async () => {
    expect((await pub('/code', { email: CITIZEN })).status).toBe(200);
    const second = await pub('/code', { email: CITIZEN });
    expect(second.status).toBe(429);
    expect(second.body.code).toBe('ESPERE_UN_MINUTO');
  });
  it('el campo trampa no envía nada', async () => {
    const r = await pub('/code', { email: CITIZEN, website: 'http://spam' });
    expect(r.status).toBe(200);
    expect(mailMock).not.toHaveBeenCalled();
    expect(await prisma.oirsEmailCode.count()).toBe(0);
  });
  it('en QA no escribe a correos fuera del dominio institucional', async () => {
    const r = await pub('/code', { email: 'persona@gmail.com' });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('CORREO_NO_PERMITIDO_EN_QA');
  });
  it('sin SMTP en QA devuelve el código en pantalla para poder probar', async () => {
    vi.spyOn(NotifyService.prototype, 'config').mockReturnValueOnce(null);
    const r = await pub('/code', { email: CITIZEN });
    expect(r.status).toBe(200);
    expect(r.body.devCode).toMatch(/^\d{6}$/);
  });
  it('valida el RUN si se informa', async () => {
    const token = await entryToken();
    expect((await pub('/requests', { ...FORM, token, run: '11.111.111-2' })).status).toBe(400);
  });
});

describe('consulta del estado', () => {
  it('con el código de seguimiento y un código al correo muestra el estado', async () => {
    const c = await newRequest();
    await prisma.oirsEmailCode.deleteMany({ where: { email: CITIZEN } });
    expect((await pub('/track/code', { trackingCode: c.tracking, email: CITIZEN })).status).toBe(200);
    const t = await pub('/track', { trackingCode: c.tracking, email: CITIZEN, code: lastCode() });
    expect(t.status).toBe(200);
    expect(t.body).toMatchObject({ code: c.code, status: 'Recibida', response: null });
  });
  it('no revela si el código de seguimiento existe', async () => {
    const c = await newRequest();
    mailMock.mockClear();
    await prisma.oirsEmailCode.deleteMany({ where: { email: CITIZEN } });
    const wrongMail = await pub('/track/code', { trackingCode: c.tracking, email: 'otro@slepvalparaiso.cl' });
    const wrongCode = await pub('/track/code', { trackingCode: 'ZZZZ-ZZZZ-ZZZZ', email: CITIZEN });
    expect(wrongMail.status).toBe(200);
    expect(wrongCode.status).toBe(200);
    expect(Object.keys(wrongMail.body).sort()).toEqual(Object.keys(wrongCode.body).sort());
    expect(mailMock.mock.calls.filter((c) => /Código: \d{6}/.test(c[1].text))).toHaveLength(0);
  });
  it('un código de otra persona no abre el caso', async () => {
    const c = await newRequest();
    const other = await newRequest({}, 'otra@slepvalparaiso.cl');
    await prisma.oirsEmailCode.deleteMany({ where: { email: 'otra@slepvalparaiso.cl' } });
    await pub('/track/code', { trackingCode: other.tracking, email: 'otra@slepvalparaiso.cl' });
    // Con su propio código puede ver su caso, pero no el de otra persona.
    const t = await pub('/track', { trackingCode: c.tracking, email: 'otra@slepvalparaiso.cl', code: lastCode() });
    expect(t.status).toBe(404);
  });
});
describe('bandejas y permisos', () => {
  it('solo OIRS ve la bandeja completa', async () => {
    await newRequest();
    expect((await get(OIRS, '/requests')).body).toHaveLength(1);
    expect((await get(ADMIN, '/requests')).status).toBe(200);
    expect((await get(ANA, '/requests')).status).toBe(403);
  });
  it('una persona sin derivaciones no abre el caso', async () => {
    const c = await newRequest();
    expect((await get(ANA, `/requests/${c.id}`)).status).toBe(403);
  });
  it('solo OIRS deriva', async () => {
    const c = await newRequest();
    const r = await post(ANA, `/requests/${c.id}/assign`, { assignees: [{ userId: ID[LUIS], instruction: 'Responder por favor' }] });
    expect(r.status).toBe(403);
  });
});

describe('derivación a varias áreas', () => {
  const assign = (id: string, who: string[], instruction = 'Revisar y aportar la respuesta') => post(OIRS, `/requests/${id}/assign`, { assignees: who.map((w) => ({ userId: ID[w], instruction })) });

  it('con dos áreas, el caso pasa a revisión solo cuando ambas responden, y OIRS cierra con una sola respuesta', async () => {
    const c = await newRequest();
    const a = await assign(c.id, [ANA, LUIS]);
    expect(a.status).toBe(200);
    expect(a.body.status).toBe('DERIVADA');
    expect(a.body.assignments.map((x: { seq: number }) => x.seq)).toEqual([1, 2]);
    const [asgAna, asgLuis] = a.body.assignments.map((x: { id: string }) => x.id);

    // Cada una ve solo su derivación y no ve los datos de contacto del ciudadano.
    const mine = await get(ANA, `/requests/${c.id}`);
    expect(mine.status).toBe(200);
    expect(mine.body.citizen).toBeNull();
    expect(mine.body.assignments).toHaveLength(1);
    expect((await get(ANA, '/requests?scope=mine')).body).toHaveLength(1);

    expect((await post(ANA, `/assignments/${asgAna}/respond`, { contribution: 'Aporte de Planificación: sí corresponde.' })).status).toBe(200);
    expect((await prisma.oirsRequest.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('DERIVADA');
    // No puede aprobar con un aporte pendiente.
    const early = await post(OIRS, `/requests/${c.id}/approve`, { body: 'Respuesta final' });
    expect(early.status).toBe(409);

    expect((await post(LUIS, `/assignments/${asgLuis}/respond`, { contribution: 'Aporte de Presupuesto: hay disponibilidad.' })).status).toBe(200);
    expect((await prisma.oirsRequest.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('EN_REVISION');

    // OIRS observa un aporte: vuelve a esa persona y el caso a DERIVADA.
    const obs = await post(OIRS, `/requests/${c.id}/observe`, { assignmentIds: [asgLuis], observation: 'Indique el monto exacto.' });
    expect(obs.status).toBe(200);
    expect(obs.body.status).toBe('DERIVADA');
    expect(obs.body.assignments.find((x: { id: string }) => x.id === asgLuis).status).toBe('OBSERVADA');
    expect((await post(LUIS, `/assignments/${asgLuis}/respond`, { contribution: 'Disponibilidad confirmada por $1.000.000.' })).status).toBe(200);

    mailMock.mockClear();
    const ok = await post(OIRS, `/requests/${c.id}/approve`, { body: 'Estimada vecina:\n\nSu solicitud fue acogida.', templateCode: 'respuesta_general' });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('CERRADA');
    expect(ok.body.responses).toHaveLength(1);
    expect(ok.body.responses[0].signature.split('\n')).toEqual(['Ana Planificacion · Cargo de Ana', 'Luis Presupuesto · Cargo de Luis', 'Servicio Local de Educación Pública Valparaíso']);
    const toCitizen = mailsTo(CITIZEN);
    expect(toCitizen).toHaveLength(1);
    expect(toCitizen[0].text).toContain('Su solicitud fue acogida.');
    expect(toCitizen[0].text).toContain('Luis Presupuesto');
  });

  it('una derivación devuelta no impide cerrar si las demás respondieron', async () => {
    const c = await newRequest();
    const a = await assign(c.id, [ANA, LUIS]);
    const [asgAna, asgLuis] = a.body.assignments.map((x: { id: string }) => x.id);
    expect((await post(LUIS, `/assignments/${asgLuis}/return`, { reason: 'No es de mi área' })).status).toBe(200);
    expect((await post(ANA, `/assignments/${asgAna}/respond`, { contribution: 'Aporte suficiente.' })).body.status).toBe('EN_REVISION');
    const ok = await post(OIRS, `/requests/${c.id}/approve`, { body: 'Respuesta final' });
    expect(ok.body.status).toBe('CERRADA');
    expect(ok.body.responses[0].signature).not.toContain('Luis');
  });

  it('si todas se devuelven, el caso vuelve a INGRESADA', async () => {
    const c = await newRequest();
    const a = await assign(c.id, [ANA]);
    const back = await post(ANA, `/assignments/${a.body.assignments[0].id}/return`, { reason: 'Corresponde a otra área' });
    expect(back.body.status).toBe('INGRESADA');
  });

  it('solo la persona asignada actúa sobre su derivación', async () => {
    const c = await newRequest();
    const a = await assign(c.id, [ANA]);
    const id = a.body.assignments[0].id;
    expect((await post(OTRO, `/assignments/${id}/respond`, { contribution: 'Intento ajeno' })).status).toBe(403);
    expect((await post(OIRS, `/assignments/${id}/respond`, { contribution: 'Ni OIRS responde por ella' })).status).toBe(403);
  });

  it('no duplica una derivación vigente a la misma persona', async () => {
    const c = await newRequest();
    await assign(c.id, [ANA]);
    const dup = await assign(c.id, [ANA]);
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('ASIGNACION_DUPLICADA');
  });

  it('OIRS puede anular una derivación y responder directamente después', async () => {
    const c = await newRequest();
    const a = await assign(c.id, [ANA]);
    const direct = await post(OIRS, `/requests/${c.id}/direct-response`, { body: 'Respuesta directa' });
    expect(direct.status).toBe(409);
    expect(direct.body.code).toBe('ASIGNACION_ACTIVA');
    expect((await post(OIRS, `/assignments/${a.body.assignments[0].id}/annul`, { reason: 'Se resuelve en OIRS' })).body.status).toBe('INGRESADA');
    const ok = await post(OIRS, `/requests/${c.id}/direct-response`, { body: 'Respuesta directa', templateCode: 'respuesta_general' });
    expect(ok.body.status).toBe('CERRADA');
    expect(ok.body.responses[0]).toMatchObject({ kind: 'DIRECTA', signature: 'Olga Oirs · Cargo de Olga\nServicio Local de Educación Pública Valparaíso' });
  });

  it('el cuerpo exige contenido y la plantilla debe existir', async () => {
    const c = await newRequest();
    expect((await post(OIRS, `/requests/${c.id}/direct-response`, { body: 'x' })).status).toBe(400);
    expect((await post(OIRS, `/requests/${c.id}/direct-response`, { body: 'Respuesta válida', templateCode: 'no_existe' })).status).toBe(400);
  });
});

describe('reclamos y denuncias', () => {
  it('no se derivan a cualquier funcionario', async () => {
    const c = await newRequest({ category: 'reclamo', subject: 'Reclamo por trato' });
    const r = await post(OIRS, `/requests/${c.id}/assign`, { assignees: [{ userId: ID[ANA], instruction: 'Atender el reclamo' }] });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('GRUPO_NO_AUTORIZADO');
  });
  it('van a una subdirección', async () => {
    const c = await newRequest({ category: 'reclamo', subject: 'Reclamo por trato' });
    const r = await post(OIRS, `/requests/${c.id}/assign`, { assignees: [{ userId: ID[SUB], instruction: 'Atender el reclamo' }] });
    expect(r.status).toBe(200);
    expect(r.body.assignments[0].groupKind).toBe('SUBDIRECCION');
  });
  it('a una jefatura solo con fundamento', async () => {
    const c = await newRequest({ category: 'reclamo', subject: 'Reclamo por trato' });
    const sin = await post(OIRS, `/requests/${c.id}/assign`, { assignees: [{ userId: ID[JEFE], instruction: 'Atender el reclamo' }] });
    expect(sin.body.code).toBe('FUNDAMENTO_OBLIGATORIO');
    const con = await post(OIRS, `/requests/${c.id}/assign`, { assignees: [{ userId: ID[JEFE], instruction: 'Atender el reclamo', reason: 'Subdirectora con licencia médica' }] });
    expect(con.status).toBe(200);
    expect(con.body.assignments[0]).toMatchObject({ groupKind: 'JEFATURA', authorizationReason: 'Subdirectora con licencia médica' });
  });
  it('el listado de personas elegibles para un reclamo solo trae subdirecciones y jefaturas', async () => {
    const r = await get(OIRS, '/responders?category=reclamo');
    expect(r.body.map((x: { fullName: string }) => x.fullName).sort()).toEqual(['Jorge Jefatura', 'Sara Subdireccion']);
    expect((await get(OIRS, '/responders?category=solicitud')).body.length).toBeGreaterThan(3);
  });
  it('tiene plazo de 10 días hábiles y la solicitud de 20', async () => {
    const rec = await newRequest({ category: 'reclamo', subject: 'Reclamo por trato' });
    const sol = await newRequest({}, 'otra@slepvalparaiso.cl');
    const [a, b] = await Promise.all([rec, sol].map((x) => prisma.oirsRequest.findUniqueOrThrow({ where: { id: x.id } })));
    const days = (d: Date, from: Date) => Math.round((d.getTime() - from.getTime()) / 86_400_000);
    expect(days(a.dueAt, a.createdAt)).toBeLessThan(days(b.dueAt, b.createdAt));
  });
});

describe('entrega de la respuesta', () => {
  it('con dato sensible y sin identidad validada, la respuesta se retira en forma presencial y no se envía por correo', async () => {
    const c = await newRequest({ sensitive: true });
    expect((await prisma.oirsRequest.findUniqueOrThrow({ where: { id: c.id } }))).toMatchObject({ deliveryMode: 'PRESENCIAL', deliveryStatus: 'PENDIENTE_RETIRO' });
    mailMock.mockClear();
    const r = await post(OIRS, `/requests/${c.id}/direct-response`, { body: 'Contenido reservado: no debe viajar por correo.' });
    expect(r.body.status).toBe('CERRADA');
    const mail = mailsTo(CITIZEN)[0];
    expect(mail.text).not.toContain('Contenido reservado');
    expect(mail.text).toContain('retirarla');
    expect((await post(OIRS, `/requests/${c.id}/delivered`, { note: 'Retiró con cédula' })).body.deliveryStatus).toBe('ENTREGADA');
  });
  it('si el correo falla, el caso queda con error de envío y se puede reintentar', async () => {
    const c = await newRequest();
    mailMock.mockRejectedValue(new Error('smtp caído'));
    const r = await post(OIRS, `/requests/${c.id}/direct-response`, { body: 'Respuesta que no sale' });
    expect(r.body.status).toBe('ERROR_ENVIO');
    expect(r.body.responses[0]).toMatchObject({ status: 'ERROR_ENVIO' });
    expect((await prisma.oirsRequest.findUniqueOrThrow({ where: { id: c.id } })).closedAt).toBeNull();
    mailMock.mockResolvedValue(undefined);
    const retry = await post(OIRS, `/requests/${c.id}/retry-send`);
    expect(retry.body.status).toBe('CERRADA');
    expect(retry.body.responses[0].status).toBe('ENVIADA');
  });
  it('no se reintenta un caso que no tiene error de envío', async () => {
    const c = await newRequest();
    expect((await post(OIRS, `/requests/${c.id}/retry-send`)).status).toBe(409);
  });
  it('la persona ve la respuesta al consultar con su código', async () => {
    const c = await newRequest();
    await post(OIRS, `/requests/${c.id}/direct-response`, { body: 'Su certificado está disponible.' });
    await prisma.oirsEmailCode.deleteMany({ where: { email: CITIZEN } });
    await pub('/track/code', { trackingCode: c.tracking, email: CITIZEN });
    const t = await pub('/track', { trackingCode: c.tracking.toLowerCase(), email: CITIZEN.toUpperCase(), code: lastCode() });
    expect(t.status).toBe(200);
    expect(t.body.status).toBe('Respondida');
    expect(t.body.response.body).toBe('Su certificado está disponible.');
  });
});

describe('valores por validar', () => {
  it('solo la administración cambia los plazos y deja constancia de que se validaron', async () => {
    const cur = (await get(ADMIN, '/admin/settings')).body;
    const value = { ...cur.policy.value, RECLAMO: { days: 15, internalDays: 5, basis: 'Norma de ejemplo' } };
    const denied = await http().put('/api/v1/oirs/admin/settings/policy').set(as(OIRS)).send({ value, validated: true });
    expect(denied.status).toBe(403);
    const ok = await http().put('/api/v1/oirs/admin/settings/policy').set(as(ADMIN)).send({ value, validated: true });
    expect(ok.status).toBe(200);
    const info = (await http().get('/api/v1/oirs/public/info')).body;
    expect(info.policy.validated).toBe(true);
    expect(info.policy.categories.find((c: { code: string }) => c.code === 'RECLAMO').days).toBe(15);
    expect(info.pendingValidation.join(' ')).not.toMatch(/Plazos/);
  });
});
