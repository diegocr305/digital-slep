import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const ADMIN = run(62000001), CLAUDIA = run(62000002), COORD = run(62000003), COMISION = run(62000004), OTRO = run(62000005);
const DIR1 = run(62000010), DIR2 = run(62000011), DIR3 = run(62000012);
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());

const directorio = (d1 = DIR1) => [
  ',RBD,Establecimiento,Director,RUT,Email Institucional,Celular,Dirección',
  `1,1511,Centro Educativo Reino de Suecia,Juan Salas,${d1},juan.salas@slepvalparaiso.cl,911111111,Calle 1`,
  `2,1533,Escuela Alemania,Gustavo Andrade,${DIR2},gustavo@gmail.com,922222222 933333333,Calle 2`,
  `3,1533,Escuela Alemania,Otro Nombre,${DIR3},otro@slepvalparaiso.cl,,Calle 2`,
].join('\n');

async function convenios(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('CONVENIO');
  ws.addRow(['Establecimiento', 'RBD', 'Director/a', 'Año de inicio', 'Fecha de inicio', 'Fecha de término', 'Estado del convenio', 'Área de gestión', 'Objetivo', 'Indicador', 'Fórmula de cálculo', 'Meta año 1', 'Meta año 2', 'Meta año 3', 'Meta año 4', 'Meta año 5', 'Ponderación indicador (una vez)', 'Supuestos', 'N° verificador', 'Medio de verificación', 'Nota técnica', 'Disposiciones complementarias']);
  const row = (rbd: string, school: string, dir: string, y: number, ind: string, w: string, n: number, medio: string, estado = 'En seguimiento') =>
    ws.addRow([school, rbd, dir, y, `${y}-06-01`, `${y + 5}-06-01`, estado, 'LIDERAZGO', 'Objetivo', ind, 'A/B', '80%', '90%', '100%', '100%', '-', w, '-', n, medio, 'Nota', '']);
  row('1511', 'Centro Educativo Reino de Suecia', 'Juan Salas', 2022, 'Indicador uno', '0.6', 1, 'Plan de trabajo');
  row('1511', 'Centro Educativo Reino de Suecia', 'Juan Salas', 2022, 'Indicador uno', '', 2, 'Informe final');
  row('1511', 'Centro Educativo Reino de Suecia', 'Juan Salas', 2022, 'Indicador dos', '30%', 1, 'Acta');
  row('1533', 'Escuela Alemania', 'Gustavo Andrade', 2023, 'Indicador A', '0.5', 1, 'Informe', 'Cerrado por renuncia');
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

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
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","AdpRecord","EvidenceFile","AdpVerifier","AdpIndicator","AdpAgreement","SchoolDirector","School","InstrumentGrant","UserRole","OrgMembership","OrgUnit","User" CASCADE');
  const mk = async (r: string, fullName: string, role?: 'ADMIN_PLATAFORMA') => {
    const u = await prisma.user.create({ data: { run: r, fullName } });
    if (role) await prisma.userRole.create({ data: { userId: u.id, role } });
    return u;
  };
  await mk(ADMIN, 'Admin Plataforma', 'ADMIN_PLATAFORMA');
  const claudia = await mk(CLAUDIA, 'Claudia Planificación');
  const coord = await mk(COORD, 'Coordinación UATP');
  const com = await mk(COMISION, 'Comisión Evaluadora');
  await mk(OTRO, 'Persona Sin Acceso');
  await prisma.instrumentGrant.create({ data: { userId: claudia.id, instrument: 'PLANIFICACION', role: 'administrador', resources: ['*'] } });
  await prisma.instrumentGrant.create({ data: { userId: coord.id, instrument: 'ADP_EE', role: 'coordinacion', resources: ['1511'] } });
  await prisma.instrumentGrant.create({ data: { userId: com.id, instrument: 'ADP_EE', role: 'comision', resources: ['1511'], canEvaluate: true, reference: { number: 'REX 100/2026', year: 2026 } } });
});

const importSchools = (who: string, dryRun: boolean, csv = directorio()) => http().post(`/api/v1/planning/schools/import?dryRun=${dryRun}`).set(as(who)).attach('file', Buffer.from(csv, 'utf8'), 'd.csv');
const importAgreements = async (who: string, dryRun: boolean) => http().post(`/api/v1/planning/adp-ee/import?dryRun=${dryRun}`).set(as(who)).attach('file', await convenios(), 'c.xlsx');

describe('Mantenedor de establecimientos y directores', () => {
  it('solo la administración carga el directorio', async () => {
    expect((await importSchools(OTRO, true)).status).toBe(403);
    expect((await importSchools(COORD, true)).status).toBe(403);
    expect((await importSchools(CLAUDIA, true)).status).toBe(200);
  });
  it('la vista previa marca inconsistencias y no escribe', async () => {
    const r = await importSchools(CLAUDIA, true);
    expect(r.body.summary).toMatchObject({ schools: 2, directors: 2, crear: 2, errors: 0 });
    const codes = r.body.findings.map((f: { code: string }) => f.code);
    expect(codes).toEqual(expect.arrayContaining(['RBD_REPETIDO', 'CORREO_NO_INSTITUCIONAL', 'DOS_CELULARES']));
    expect(await prisma.school.count()).toBe(0);
  });
  it('aplica, es idempotente y guarda el historial al cambiar de director', async () => {
    expect((await importSchools(CLAUDIA, false)).body.applied).toBe(true);
    expect(await prisma.school.count()).toBe(2);
    expect((await prisma.user.findUniqueOrThrow({ where: { run: DIR1 } })).source).toBe('directorio');
    expect((await importSchools(CLAUDIA, false)).body.summary).toMatchObject({ crear: 0, directoresNuevos: 0, cambiosDeDirector: 0 });
    expect(await prisma.schoolDirector.count()).toBe(2);
    const r = await importSchools(CLAUDIA, false, directorio(DIR3));
    expect(r.body.summary.cambiosDeDirector).toBe(1);
    const school = await prisma.school.findUniqueOrThrow({ where: { rbd: '1511' }, include: { directors: true } });
    expect(school.directors).toHaveLength(2);
    expect(school.directors.filter((d) => !d.endedAt)).toHaveLength(1);
  });
  it('el listado oculta contactos a quien no administra', async () => {
    await importSchools(CLAUDIA, false);
    const a = (await http().get('/api/v1/planning/schools').set(as(CLAUDIA))).body;
    expect(a[0].director.email).toBeTruthy();
    const c = (await http().get('/api/v1/planning/schools').set(as(COORD))).body;
    expect(c[0].director.email).toBeNull();
    expect((await http().get('/api/v1/planning/schools').set(as(OTRO))).status).toBe(403);
  });
});

describe('Accesos por instrumento', () => {
  it('solo la administración asigna y quita; valida el perfil', async () => {
    const body = { run: OTRO, instrument: 'ADP_EE', role: 'coordinacion', resources: ['1511'] };
    expect((await http().post('/api/v1/planning/grants').set(as(COORD)).send(body)).status).toBe(403);
    expect((await http().post('/api/v1/planning/grants').set(as(CLAUDIA)).send({ ...body, role: 'reporta' })).status).toBe(400);
    expect((await http().post('/api/v1/planning/grants').set(as(CLAUDIA)).send({ ...body, resources: [] })).status).toBe(400);
    expect((await http().post('/api/v1/planning/grants').set(as(CLAUDIA)).send({ ...body, role: 'comision' })).status).toBe(400); // sin resolución
    const ok = await http().post('/api/v1/planning/grants').set(as(CLAUDIA)).send(body);
    expect(ok.status).toBe(200);
    expect((await http().get('/api/v1/planning/me').set(as(OTRO))).body.instruments.map((i: { code: string }) => i.code)).toEqual(['ADP_EE']);
    expect((await http().delete(`/api/v1/planning/grants/${ok.body.id}`).set(as(CLAUDIA))).status).toBe(200);
    expect((await http().get('/api/v1/planning/me').set(as(OTRO))).body.instruments).toEqual([]);
  });
  it('la administradora ve todos los instrumentos', async () => {
    const me = (await http().get('/api/v1/planning/me').set(as(CLAUDIA))).body;
    expect(me.admin).toBe(true);
    expect(me.instruments).toHaveLength(8);
  });
  it('el perfil de plataforma «Planificación y Control de Gestión» administra el módulo y asigna accesos', async () => {
    const pc = await prisma.user.create({ data: { run: run(62000020), fullName: 'Perfil Planificación' } });
    expect((await http().get('/api/v1/planning/me').set(as(run(62000020)))).body).toMatchObject({ admin: false, instruments: [] });
    await prisma.userRole.create({ data: { userId: pc.id, role: 'PLANIFICACION_CONTROL' } });
    const me = (await http().get('/api/v1/planning/me').set(as(run(62000020)))).body;
    expect(me.admin).toBe(true);
    expect(me.instruments).toHaveLength(8);
    const ok = await http().post('/api/v1/planning/grants').set(as(run(62000020))).send({ run: OTRO, instrument: 'FH', role: 'reporta', resources: ['*'] });
    expect(ok.status).toBe(200);
    expect((await http().get('/api/v1/planning/grants').set(as(run(62000020)))).status).toBe(200);
  });
});

describe('ADP EE', () => {
  it('carga convenios con vista previa, detecta ponderaciones y es idempotente', async () => {
    await importSchools(CLAUDIA, false);
    expect((await importAgreements(COORD, true)).status).toBe(403);
    const prev = await importAgreements(CLAUDIA, true);
    expect(prev.body.summary).toMatchObject({ agreements: 2, indicators: 3, verifiers: 4, closed: 1, crear: 2, errors: 0 });
    expect(prev.body.findings.map((f: { code: string }) => f.code)).toEqual(expect.arrayContaining(['PONDERACION_NO_SUMA_100', 'CONVENIO_CERRADO']));
    expect(await prisma.adpAgreement.count()).toBe(0);
    expect((await importAgreements(CLAUDIA, false)).body.applied).toBe(true);
    expect(await prisma.adpAgreement.count()).toBe(2);
    expect(await prisma.adpVerifier.count()).toBe(4);
    expect((await prisma.adpIndicator.findFirstOrThrow({ where: { name: 'Indicador dos' } })).weight?.toString()).toBe('0.3');
    expect((await importAgreements(CLAUDIA, false)).body.summary).toMatchObject({ crear: 0, existentes: 2 });
    expect(await prisma.adpAgreement.count()).toBe(2);
  });

  describe('con convenios cargados', () => {
    let a1: string;
    let verifier: string;
    beforeEach(async () => {
      await importSchools(CLAUDIA, false);
      await importAgreements(CLAUDIA, false);
      a1 = (await prisma.adpAgreement.findFirstOrThrow({ where: { sourceKey: '1511-2022' } })).id;
      verifier = (await prisma.adpVerifier.findFirstOrThrow({ where: { indicator: { agreementId: a1 }, number: 1, medium: 'Plan de trabajo' } })).id;
    });
    const post = (who: string, fields: Record<string, string>, file?: Buffer, name = 'respaldo.pdf') => {
      const r = http().post(`/api/v1/planning/adp-ee/agreements/${a1}/records`).set(as(who));
      for (const [k, v] of Object.entries(fields)) r.field(k, v);
      return file ? r.attach('file', file, name) : r;
    };

    it('cada persona ve solo los convenios de su alcance', async () => {
      expect((await http().get('/api/v1/planning/adp-ee/agreements').set(as(CLAUDIA))).body).toHaveLength(2);
      const mine = (await http().get('/api/v1/planning/adp-ee/agreements').set(as(COORD))).body;
      expect(mine.map((x: { rbd: string }) => x.rbd)).toEqual(['1511']);
      expect((await http().get('/api/v1/planning/adp-ee/agreements').set(as(OTRO))).status).toBe(403);
      const other = await prisma.adpAgreement.findFirstOrThrow({ where: { sourceKey: '1533-2023' } });
      expect((await http().get(`/api/v1/planning/adp-ee/agreements/${other.id}`).set(as(COORD))).status).toBe(404);
    });

    it('la ficha trae metas del año de gestión y permisos', async () => {
      const f = (await http().get(`/api/v1/planning/adp-ee/agreements/${a1}?year=2023`).set(as(COORD))).body;
      expect(f).toMatchObject({ year: 2023, managementYear: 2, abilities: { writeMedia: true, evaluate: false } });
      expect(f.indicators[0].goal).toBe('90%');
      expect(f.years).toEqual([2022, 2023, 2024, 2025, 2026, 2027]);
    });

    it('registra medios con respaldo, versiona y conserva el archivo', async () => {
      const r1 = await post(COORD, { year: '2026', type: 'MEDIO', verifierId: verifier, loaded: 'true' }, PDF);
      expect(r1.status).toBe(200);
      const r2 = await post(COORD, { year: '2026', type: 'MEDIO', verifierId: verifier, loaded: 'true', comment: 'Con timbre' });
      expect(r2.status).toBe(200);
      const recs = await prisma.adpRecord.findMany({ where: { agreementId: a1 }, orderBy: { createdAt: 'asc' } });
      expect(recs).toHaveLength(2);
      expect(recs[1].previousId).toBe(recs[0].id);
      expect(recs[1].evidenceId).toBe(recs[0].evidenceId);
      const f = (await http().get(`/api/v1/planning/adp-ee/agreements/${a1}?year=2026`).set(as(CLAUDIA))).body;
      const v = f.indicators[0].verifiers.find((x: { id: string }) => x.id === verifier);
      expect(v.current.data).toMatchObject({ loaded: true, comment: 'Con timbre' });
      expect(f.history).toHaveLength(2);
      const dl = await http().get(`/api/v1/planning/adp-ee/agreements/${a1}/evidence/${recs[0].evidenceId}`).set(as(COORD));
      expect(dl.status).toBe(200);
      expect(dl.headers['content-disposition']).toContain('attachment');
      expect(dl.headers['x-content-type-options']).toBe('nosniff');
      const other = await prisma.adpAgreement.findFirstOrThrow({ where: { sourceKey: '1533-2023' } });
      expect((await http().get(`/api/v1/planning/adp-ee/agreements/${other.id}/evidence/${recs[0].evidenceId}`).set(as(COORD))).status).toBe(404);
    });

    it('rechaza archivos de formato no permitido y medios ajenos', async () => {
      expect((await post(COORD, { year: '2026', type: 'MEDIO', verifierId: verifier, loaded: 'true' }, Buffer.from('MZ ejecutable'), 'x.exe')).status).toBe(400);
      const foreign = await prisma.adpVerifier.findFirstOrThrow({ where: { indicator: { agreement: { sourceKey: '1533-2023' } } } });
      expect((await post(COORD, { year: '2026', type: 'MEDIO', verifierId: foreign.id, loaded: 'true' })).status).toBe(400);
      expect((await post(COORD, { year: '2035', type: 'MEDIO', verifierId: verifier, loaded: 'true' })).status).toBe(400);
    });

    it('bitácora de acompañamiento: varias entradas, solo coordinación y administración', async () => {
      const f = { year: '2026', type: 'ACOMPANAMIENTO', date: '2026-08-10', comment: 'Visita de acompañamiento' };
      expect((await post(COORD, f)).status).toBe(200);
      expect((await post(COORD, { ...f, comment: 'Segunda visita', commitment: 'Enviar plan', dueDate: '2026-09-01' })).status).toBe(200);
      expect((await post(COMISION, f)).status).toBe(403);
      expect((await post(OTRO, f)).status).toBe(404);
      expect((await http().get(`/api/v1/planning/adp-ee/agreements/${a1}?year=2026`).set(as(COORD))).body.accompaniment).toHaveLength(2);
    });

    it('evaluación de comisión: solo la comisión habilitada para ese año', async () => {
      const f = { type: 'COMISION', result: 'Cumple parcialmente', observations: 'Falta el informe final' };
      expect((await post(COORD, { ...f, year: '2026' })).status).toBe(403);
      expect((await post(COMISION, { ...f, year: '2025' })).status).toBe(403);
      expect((await post(COMISION, { ...f, year: '2026' })).status).toBe(200);
      expect((await post(COMISION, { ...f, year: '2026', result: 'Cumple' })).status).toBe(200);
      const c = (await http().get(`/api/v1/planning/adp-ee/agreements/${a1}?year=2026`).set(as(COMISION))).body;
      expect(c.commission.data).toMatchObject({ result: 'Cumple', resolution: 'REX 100/2026' });
      expect(c.abilities).toMatchObject({ evaluate: true, writeMedia: false });
    });

    it('un convenio cerrado no admite registros nuevos', async () => {
      await prisma.adpAgreement.update({ where: { id: a1 }, data: { status: 'CERRADO' } });
      expect((await post(COORD, { year: '2026', type: 'MEDIO', verifierId: verifier, loaded: 'true' })).status).toBe(400);
    });
  });
});

describe('Mantenedor editable y accesos con buscador', () => {
  beforeEach(async () => { await importSchools(CLAUDIA, false); });
  const school = async (rbd: string) => prisma.school.findUniqueOrThrow({ where: { rbd }, include: { directors: { include: { user: true }, orderBy: { startedAt: 'asc' } } } });

  it('los directores del directorio quedan sin acceso a la plataforma', async () => {
    const d = await prisma.user.findUniqueOrThrow({ where: { run: DIR1 } });
    expect(d).toMatchObject({ active: false, source: 'directorio' });
  });
  it('corrige datos del establecimiento y queda en la auditoría', async () => {
    const s = await school('1533');
    expect((await http().post(`/api/v1/planning/schools/${s.id}`).set(as(COORD)).send({ address: 'Nueva 123' })).status).toBe(403);
    expect((await http().post(`/api/v1/planning/schools/${s.id}`).set(as(CLAUDIA)).send({ address: 'Nueva 123', name: 'Escuela Alemania' })).status).toBe(200);
    expect((await school('1533')).address).toBe('Nueva 123');
    expect(await prisma.auditEvent.count({ where: { action: 'planning.school.update' } })).toBe(1);
  });
  it('cambia el director (el anterior queda en el historial) y corrige el celular', async () => {
    const s = await school('1511');
    const post = (body: object) => http().post(`/api/v1/planning/schools/${s.id}/director`).set(as(CLAUDIA)).send(body);
    expect((await post({ phone: '12345' })).status).toBe(400);
    expect((await post({ phone: '987654321' })).status).toBe(200);
    expect((await school('1511')).directors[0].phone).toBe('987654321');
    expect((await post({ run: run(62000099) })).status).toBe(400); // no existe y falta el nombre
    expect((await post({ run: run(62000099), name: 'Nueva Directora Ejemplo', startedAt: '2026-12-01' })).status).toBe(200);
    const after = await school('1511');
    expect(after.directors).toHaveLength(2);
    expect(after.directors.filter((d) => !d.endedAt).map((d) => d.user.fullName)).toEqual(['Nueva Directora Ejemplo']);
  });
  it('buscador de personas y opciones de alcance por instrumento', async () => {
    expect((await http().get('/api/v1/planning/people?query=Coord').set(as(COORD))).status).toBe(403);
    const found = (await http().get('/api/v1/planning/people?query=coordinación uatp').set(as(CLAUDIA))).body;
    expect(found.map((p: { name: string }) => p.name)).toEqual(['Coordinación UATP']);
    expect(found[0].run).toMatch(/^\*\*\*/);
    await importAgreements(CLAUDIA, false);
    const opts = (await http().get('/api/v1/planning/grants/options?instrument=ADP_EE').set(as(CLAUDIA))).body;
    expect(opts.map((o: { id: string }) => o.id).sort()).toEqual(['1511', '1533']);
    const otro = await prisma.user.findUniqueOrThrow({ where: { run: OTRO } });
    expect((await http().post('/api/v1/planning/grants').set(as(CLAUDIA)).send({ userId: otro.id, instrument: 'ADP_EE', role: 'coordinacion', resources: ['1511'] })).status).toBe(200);
  });
});

describe('ADP EE: correcciones, ficha e historial', () => {
  let a1: string;
  beforeEach(async () => {
    await importSchools(CLAUDIA, false);
    await importAgreements(CLAUDIA, false);
    a1 = (await prisma.adpAgreement.findFirstOrThrow({ where: { sourceKey: '1511-2022' } })).id;
  });
  it('la ficha informa las observaciones de calidad a la administración', async () => {
    const f = (await http().get(`/api/v1/planning/adp-ee/agreements/${a1}?year=2023`).set(as(CLAUDIA))).body;
    expect(f.canEditIndicators).toBe(true);
    expect(f.quality.issues.join(' ')).toMatch(/suman 90 %/);
    expect((await http().get(`/api/v1/planning/adp-ee/agreements/${a1}?year=2023`).set(as(COORD))).body.canEditIndicators).toBe(false);
  });
  it('corrige ponderación y metas con respaldo, solo la administración', async () => {
    const ind = await prisma.adpIndicator.findFirstOrThrow({ where: { agreementId: a1, name: 'Indicador dos' } });
    const post = (who: string, body: object) => http().post(`/api/v1/planning/adp-ee/agreements/${a1}/indicators/${ind.id}`).set(as(who)).send(body);
    expect((await post(COORD, { weight: 40, reason: 'Convenio firmado, página 4' })).status).toBe(403);
    expect((await post(CLAUDIA, { weight: 40 })).status).toBe(400); // sin respaldo
    expect((await post(CLAUDIA, { weight: 40, goals: ['A', 'B'], reason: 'Convenio firmado, página 4' })).status).toBe(200);
    const after = await prisma.adpIndicator.findUniqueOrThrow({ where: { id: ind.id } });
    expect(Number(after.weight)).toBe(0.4);
    expect(after.goals).toEqual(['A', 'B', '', '', '']);
    expect((await http().get(`/api/v1/planning/adp-ee/agreements/${a1}`).set(as(CLAUDIA))).body.quality.issues.join(' ')).not.toMatch(/suman/);
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'planning.adp-ee.indicator.update' } });
    expect(audit.diff).toMatchObject({ reason: 'Convenio firmado, página 4', before: { weight: 0.3 } });
  });
  it('descarga la ficha en PDF y el historial en CSV', async () => {
    const pdf = await http().get(`/api/v1/planning/adp-ee/agreements/${a1}/ficha?year=2026`).set(as(COORD)).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(pdf.status).toBe(200);
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    const csv = await http().get(`/api/v1/planning/adp-ee/agreements/${a1}/export`).set(as(COORD));
    expect(csv.status).toBe(200);
    expect(csv.headers['content-disposition']).toContain('historial-adp-1511-2022.csv');
    expect((await http().get(`/api/v1/planning/adp-ee/agreements/${a1}/export`).set(as(OTRO))).status).toBe(404);
  });
});