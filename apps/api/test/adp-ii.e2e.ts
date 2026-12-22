import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CSRF_HEADER, CSRF_VALUE, configureApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { NotifyService } from '../src/notifications/notify.service';
import JSZip from 'jszip';
import { existsSync, readFileSync } from 'node:fs';
import { addMonthsIso, parseMediaText, yearsOf } from '../src/planning/adp-ii.module';
import { parseMatrizXlsx } from '../src/planning/adp-matriz-xlsx';

const run = (n: number) => `${n}-${computeRunDv(n)}`;
const [ADMIN, INFORMA, REVISA, OTRO] = [90, 91, 92, 93].map((i) => run(56000000 + i));
const prisma = new PrismaClient();
let app: INestApplication;
let closeSetup: () => Promise<void>;
const ID: Record<string, string> = {};
let planId = '';
let ind1 = '';
let ind2 = '';
const as = (r: string) => ({ 'x-dev-run': r, [CSRF_HEADER]: CSRF_VALUE });
const http = () => request(app.getHttpServer());
const get = (who: string, url: string) => http().get(`/api/v1/planning/adp-ii${url}`).set(as(who));
const post = (who: string, url: string, body: object = {}) => http().post(`/api/v1/planning/adp-ii${url}`).set(as(who)).send(body);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const upload = (who: string, ind: string, fields: Record<string, string>, buf: Buffer = PDF) => {
  let r = http().post(`/api/v1/planning/adp-ii/plans/${planId}/indicators/${ind}/files`).set(as(who));
  for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
  return r.attach('file', buf, { filename: 'informe.pdf', contentType: 'application/pdf' });
};
const entry = async (who: string, ind: string, year = 1, hito = '6M') => (await get(who, `/plans/${planId}/indicators/${ind}/entry?year=${year}&hito=${hito}`)).body;

async function mk(r: string, name: string, roles: string[]) {
  const u = await prisma.user.create({ data: { run: r, fullName: name, email: `${name.split(' ')[0].toLowerCase()}@ejemplo.invalid`, position: 'Cargo' } });
  await prisma.userRole.createMany({ data: roles.map((role) => ({ userId: u.id, role })) });
  ID[r] = u.id;
}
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
  await prisma.$executeRawUnsafe('TRUNCATE "user_sessions","AuditEvent","AdpFile","AdpEntry","AdpEvent","AdpDelivery","AdpDocument","AdpMedium","MonitoringReport","MonitoringIndicator","MonitoringPlan","InstrumentGrant","EvidenceFile","UserRole","User" CASCADE');
  await mk(ADMIN, 'Admin Plataforma', ['ADMIN_PLATAFORMA']);
  await mk(INFORMA, 'Directivo Informante', ['FUNCIONARIO']);
  await mk(REVISA, 'Revisora Planificacion', ['FUNCIONARIO']);
  await mk(OTRO, 'Otra Persona', ['FUNCIONARIO']);
  await prisma.instrumentGrant.createMany({ data: [{ userId: ID[INFORMA], instrument: 'ADP_II', role: 'reporta', resources: ['*'] }, { userId: ID[REVISA], instrument: 'ADP_II', role: 'revisa', resources: ['*'] }] });
  const plan = await prisma.monitoringPlan.create({
    data: {
      instrument: 'ADP_II', code: 'ADP2-TEST-2026', title: 'ADP II · Directivo Informante · Subdirector', periodFrom: new Date('2026-03-01T00:00:00Z'), periodTo: new Date('2029-02-28T00:00:00Z'), cadence: 'HITOS', periods: [],
      owner: 'Directivo Informante', meta: { resolucion: 'REX 123', fechaResolucion: '2026-02-20', cargo: 'Subdirector' },
      indicators: {
        create: [
          { code: 'I-1', position: 1, name: 'Porcentaje de cumplimiento del plan de trabajo', formula: '(A/B)*100', unit: '%', kind: 'percent', weight: 60, verification: 'Año 1: Informe de avance; Acta de reunión\nAño 2: Informe anual', extra: { metasPorAnio: [80, 90, 95], criteriosPorAnio: ['Igual o mayor', 'Igual o mayor', 'Igual o mayor'] } },
          { code: 'I-2', position: 2, name: 'Satisfacción de las unidades', formula: '(A/B)*100', unit: '%', kind: 'percent', weight: 40, verification: null, extra: { mediosPorAnio: [['Encuesta aplicada'], ['Encuesta aplicada', 'Informe de resultados']], metasPorAnio: [70, 80, 85] } },
        ],
      },
    },
    include: { indicators: true },
  });
  planId = plan.id;
  ind1 = plan.indicators.find((i) => i.code === 'I-1')!.id;
  ind2 = plan.indicators.find((i) => i.code === 'I-2')!.id;
});

describe('Fechas y medios (funciones puras)', () => {
  it('calcula los años de gestión y los hitos, y separa los medios por año', () => {
    expect(addMonthsIso('2026-01-31', 1)).toBe('2026-02-28');
    const y = yearsOf('2026-03-01', '2029-02-28');
    expect(y).toHaveLength(3);
    expect(y[0]).toMatchObject({ year: 1, from: '2026-03-01', to: '2027-02-28' });
    expect(y[0].hitos[0]).toMatchObject({ hito: '6M', to: '2026-08-31', due: '2026-09-01' });
    expect(y[2].hitos[1]).toMatchObject({ hito: 'ANUAL', due: '2029-03-01' });
    expect([...parseMediaText('Año 1: A; B\nAño 2: C')]).toEqual([[1, ['A', 'B']], [2, ['C']]]);
  });
});

describe('Carátula', () => {
  it('cada persona ve los convenios que le corresponden, con años, hitos y medios de verificación del año', async () => {
    expect((await get(INFORMA, '/plans')).body).toHaveLength(1);
    expect((await get(OTRO, '/plans')).body).toHaveLength(0);
    expect((await get(OTRO, `/plans/${planId}`)).status).toBe(404);
    const c = (await get(INFORMA, `/plans/${planId}?year=1&hito=ANUAL`)).body;
    expect(c).toMatchObject({ year: 1, hito: 'ANUAL', hitoLabel: 'Evaluación anual', can: { report: true, review: false, admin: false }, editable: true });
    expect(c.years).toHaveLength(3);
    expect(c.rex).toEqual({ number: 'REX 123', date: '2026-02-20', hasFile: false });
    const i1 = c.items.find((i: { code: string }) => i.code === 'I-1');
    expect(i1).toMatchObject({ goal: '80 % (Igual o mayor)', mediaTotal: 2, mediaLoaded: 0, saved: false });
    expect(c.items.find((i: { code: string }) => i.code === 'I-2').mediaTotal).toBe(1);
    expect((await get(INFORMA, `/plans/${planId}?year=2&hito=6M`)).body.items.find((i: { code: string }) => i.code === 'I-2').mediaTotal).toBe(2);
  });

  it('la ficha del indicador trae todas las metas y medios por año', async () => {
    const s = (await get(INFORMA, `/plans/${planId}/indicators/${ind1}/sheet?year=2`)).body;
    expect(s).toMatchObject({ code: 'I-1', formula: '(A/B)*100', weight: 60, selectedYear: 2 });
    expect(s.goals[0]).toMatchObject({ year: 1, goal: 80, media: ['Informe de avance', 'Acta de reunión'] });
    expect(s.goals[1].media).toEqual(['Informe anual']);
  });
});

describe('Cargar antecedentes', () => {
  it('guarda numerador y denominador, calcula el resultado y valida', async () => {
    const ok = await post(INFORMA, `/plans/${planId}/indicators/${ind1}/entry`, { year: 1, hito: '6M', numerator: '40', denominator: '50' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ numerator: 40, denominator: 50, result: 80, status: 'BORRADOR', editable: true });
    expect((await post(INFORMA, `/plans/${planId}/indicators/${ind1}/entry`, { year: 1, hito: '6M', numerator: '4', denominator: '0' })).status).toBe(400);
    expect((await post(INFORMA, `/plans/${planId}/indicators/${ind1}/entry`, { year: 1, hito: '6M', numerator: '4' })).status).toBe(400);
    expect((await post(INFORMA, `/plans/${planId}/indicators/${ind1}/entry`, { year: 1, hito: '6M', assumptionApplies: true })).status).toBe(400); // falta el nombre del medio del supuesto
    expect((await post(OTRO, `/plans/${planId}/indicators/${ind1}/entry`, { year: 1, hito: '6M', numerator: '1', denominator: '2' })).status).toBe(404);
    expect((await post(REVISA, `/plans/${planId}/indicators/${ind1}/entry`, { year: 1, hito: '6M', numerator: '1', denominator: '2' })).status).toBe(403);
    // Solo el directivo titular reporta: la administración revisa y configura, pero no carga antecedentes en su nombre.
    expect((await post(ADMIN, `/plans/${planId}/indicators/${ind1}/entry`, { year: 1, hito: '6M', numerator: '1', denominator: '2' })).status).toBe(403);
    expect((await get(INFORMA, `/plans/${planId}?year=1&hito=6M`)).body.items.find((i: { code: string }) => i.code === 'I-1')).toMatchObject({ saved: true, hasResult: true });
  });

  it('un archivo vigente por medio: reemplazar conserva las versiones anteriores', async () => {
    const e0 = await entry(INFORMA, ind1);
    const medium = e0.media[0].id;
    expect((await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'MEDIO', mediumId: medium, name: 'ab' })).status).toBe(400); // nombre muy corto
    expect((await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'MEDIO', name: 'Informe de avance' })).status).toBe(400); // falta el medio
    expect((await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'MEDIO', mediumId: medium, name: 'Informe de avance' }, Buffer.from('no es un archivo permitido'))).status).toBe(400);
    const first = await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'MEDIO', mediumId: medium, name: 'Informe de avance marzo' });
    expect(first.status).toBe(200);
    const second = await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'MEDIO', mediumId: medium, name: 'Informe de avance corregido' });
    const files = second.body.media[0].files;
    expect(files.map((f: { version: number; current: boolean; name: string }) => [f.version, f.current, f.name])).toEqual([[2, true, 'Informe de avance corregido'], [1, false, 'Informe de avance marzo']]);
    expect(await prisma.adpFile.count({ where: { current: true } })).toBe(1);
    const dl = await get(INFORMA, `/files/${files[1].id}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(dl.status).toBe(200);
    expect((dl.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    expect((await get(OTRO, `/files/${files[1].id}`)).status).toBe(404);
    // el medio de otro año no corresponde
    const other = (await entry(INFORMA, ind1, 2)).media[0].id;
    expect((await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'MEDIO', mediumId: other, name: 'Informe anual' })).status).toBe(400);
  });

  it('el supuesto pide el nombre del medio y su informe, y solo después de guardarlo', async () => {
    expect((await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'SUPUESTO', name: 'Informe de supuesto' })).status).toBe(400);
    await post(INFORMA, `/plans/${planId}/indicators/${ind1}/entry`, { year: '1', hito: '6M', numerator: '1', denominator: '2', assumptionApplies: true, assumptionName: 'Informe de caso fortuito' });
    const r = await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'SUPUESTO', name: 'Informe de caso fortuito' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ assumptionApplies: true, assumptionName: 'Informe de caso fortuito' });
    expect(r.body.assumptionFiles).toHaveLength(1);
  });
});

describe('Enviar y revisar', () => {
  const fill = async () => {
    await post(INFORMA, `/plans/${planId}/indicators/${ind1}/entry`, { year: 1, hito: '6M', numerator: '45', denominator: '50' });
    await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'MEDIO', mediumId: (await entry(INFORMA, ind1)).media[0].id, name: 'Informe de avance' });
  };
  it('no se envía sin antecedentes; al enviar queda bloqueada para quien informa y pasa a revisión', async () => {
    expect((await post(INFORMA, `/plans/${planId}/send`, { year: 1, hito: '6M' })).status).toBe(409);
    await fill();
    const sent = await post(INFORMA, `/plans/${planId}/send`, { year: 1, hito: '6M' });
    expect(sent.status).toBe(200);
    expect(sent.body.status).toBe('ENVIADA');
    expect(sent.body.incomplete.map((x: { code: string }) => x.code).sort()).toEqual(['I-1', 'I-2']); // I-1 sin el segundo medio, I-2 sin nada
    expect((await post(INFORMA, `/plans/${planId}/indicators/${ind1}/entry`, { year: 1, hito: '6M', numerator: '1', denominator: '2' })).status).toBe(409);
    expect((await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'MEDIO', mediumId: (await entry(INFORMA, ind1)).media[1].id, name: 'Acta de reunión' })).status).toBe(409);
    expect((await post(INFORMA, `/plans/${planId}/send`, { year: 1, hito: '6M' })).status).toBe(409);
    expect((await get(INFORMA, `/plans/${planId}?year=1&hito=6M`)).body).toMatchObject({ editable: false, delivery: { status: 'ENVIADA', sentCount: 1 } });
  });

  it('Planificación observa y devuelve; el directivo corrige y reenvía sin perder la entrega original; luego se finaliza', async () => {
    await fill();
    await post(INFORMA, `/plans/${planId}/send`, { year: 1, hito: '6M' });
    expect((await post(INFORMA, `/plans/${planId}/review`, { year: 1, hito: '6M', action: 'FINALIZAR' })).status).toBe(403);
    expect((await post(OTRO, `/plans/${planId}/review`, { year: 1, hito: '6M', action: 'FINALIZAR' })).status).toBe(404);
    expect((await post(REVISA, `/plans/${planId}/review`, { year: 1, hito: '6M', action: 'DEVOLVER' })).status).toBe(400); // sin observaciones ni motivo
    expect((await post(REVISA, `/plans/${planId}/review`, { year: 1, hito: '6M', action: 'OBSERVAR', indicatorId: ind1, note: 'Falta el acta de reunión' })).status).toBe(200);
    expect((await post(REVISA, `/plans/${planId}/review`, { year: 1, hito: '6M', action: 'DEVOLVER' })).body.status).toBe('DEVUELTA');
    const back = (await get(INFORMA, `/plans/${planId}?year=1&hito=6M`)).body;
    expect(back).toMatchObject({ editable: true, delivery: { status: 'DEVUELTA' } });
    expect(back.items.find((i: { code: string }) => i.code === 'I-1').observations).toBe(1);
    expect(back.events.map((e: { kind: string }) => e.kind)).toEqual(expect.arrayContaining(['ENVIADA', 'OBSERVACION', 'DEVUELTA']));
    // corrige: sube la segunda versión del medio y el acta, y reenvía
    const e = await entry(INFORMA, ind1);
    await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'MEDIO', mediumId: e.media[1].id, name: 'Acta de reunión' });
    await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'MEDIO', mediumId: e.media[0].id, name: 'Informe de avance v2' });
    expect(await prisma.adpFile.count({ where: { mediumId: e.media[0].id } })).toBe(2); // la original se conserva
    expect((await post(INFORMA, `/plans/${planId}/send`, { year: 1, hito: '6M' })).body.status).toBe('ENVIADA');
    expect((await get(REVISA, `/plans/${planId}?year=1&hito=6M`)).body.delivery.sentCount).toBe(2);
    expect((await post(REVISA, `/plans/${planId}/review`, { year: 1, hito: '6M', action: 'FINALIZAR', note: 'Conforme' })).body.status).toBe('REVISADA');
    expect((await post(REVISA, `/plans/${planId}/review`, { year: 1, hito: '6M', action: 'FINALIZAR' })).status).toBe(409);
    expect((await post(INFORMA, `/plans/${planId}/indicators/${ind1}/entry`, { year: 1, hito: '6M', numerator: '1', denominator: '2' })).status).toBe(409);
    // el hito anual del mismo año es una entrega aparte
    expect((await post(INFORMA, `/plans/${planId}/indicators/${ind1}/entry`, { year: 1, hito: 'ANUAL', numerator: '1', denominator: '2' })).status).toBe(200);
  });
});

describe('Administración', () => {
  it('la resolución (REX) la sube solo la administración y la ven quienes tienen acceso al convenio', async () => {
    const send = (who: string, buf: Buffer) => http().post(`/api/v1/planning/adp-ii/plans/${planId}/rex`).set(as(who)).field('number', 'REX N° 456').field('date', '2026-02-25').attach('file', buf, { filename: 'rex.pdf', contentType: 'application/pdf' });
    expect((await send(INFORMA, PDF)).status).toBe(403);
    expect((await send(ADMIN, Buffer.from('texto'))).status).toBe(400);
    expect((await send(ADMIN, PDF)).status).toBe(200);
    const c = (await get(INFORMA, `/plans/${planId}`)).body;
    expect(c.rex).toEqual({ number: 'REX N° 456', date: '2026-02-25', hasFile: true });
    expect((await get(INFORMA, `/plans/${planId}/rex`)).status).toBe(200);
    expect((await get(OTRO, `/plans/${planId}/rex`)).status).toBe(404);
  });

  it('la administración ajusta la lista de medios; lo que ya tiene archivos se conserva desactivado', async () => {
    expect((await get(INFORMA, `/plans/${planId}/media`)).status).toBe(403);
    const m = (await get(ADMIN, `/plans/${planId}/media`)).body;
    expect(m.find((x: { code: string }) => x.code === 'I-1').years[0]).toEqual({ year: 1, names: ['Informe de avance', 'Acta de reunión'] });
    const e0 = await entry(INFORMA, ind1);
    await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'MEDIO', mediumId: e0.media[0].id, name: 'Informe de avance' });
    expect((await post(ADMIN, `/plans/${planId}/media`, { indicatorId: ind1, year: 1, names: ['Acta de reunión', 'Informe de avance', 'Registro de asistencia'] })).status).toBe(200);
    expect((await entry(INFORMA, ind1)).media.map((x: { name: string }) => x.name)).toEqual(['Acta de reunión', 'Informe de avance', 'Registro de asistencia']);
    expect((await entry(INFORMA, ind1)).media[1].files).toHaveLength(1); // el medio con archivo sigue siendo el mismo
    await post(ADMIN, `/plans/${planId}/media`, { indicatorId: ind1, year: 1, names: ['Acta de reunión'] });
    expect((await entry(INFORMA, ind1)).media.map((x: { name: string }) => x.name)).toEqual(['Acta de reunión']);
    expect(await prisma.adpMedium.count({ where: { indicatorId: ind1, year: 1, active: false } })).toBe(2); // desactivados, no borrados
    expect(await prisma.adpFile.count()).toBe(1);
  });
});

/** Excel mínimo como el que exporta Google Sheets: una hoja «CONVENIO» con textos en línea. */
async function xlsx(rows: string[][], sheetName = 'CONVENIO') {
  const col = (i: number) => String.fromCharCode(65 + i);
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const sheet = `<?xml version="1.0"?><x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData>${rows.map((r, i) => `<x:row r="${i + 1}">${r.map((v, j) => `<x:c r="${col(j)}${i + 1}" t="inlineStr"><x:is><x:t>${esc(v)}</x:t></x:is></x:c>`).join('')}</x:row>`).join('')}</x:sheetData></x:worksheet>`;
  const z = new JSZip();
  z.file('xl/workbook.xml', `<?xml version="1.0"?><x:workbook xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheets><x:sheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" name="${sheetName}" sheetId="1" r:id="R1"/></x:sheets></x:workbook>`);
  z.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships><Relationship Id="R1" Target="worksheets/sheet1.xml"/></Relationships>');
  z.file('xl/worksheets/sheet1.xml', sheet);
  return z.generateAsync({ type: 'nodebuffer' });
}
const HEAD = ['Directivo/a', 'Cargo', 'Fecha de inicio', 'Fecha de término', 'Resolución vigente', 'ID indicador', 'Objetivo', 'Indicador', 'Fórmula del convenio firmado', 'Meta año 1', 'Meta año 2', 'Meta año 3', 'Ponderación indicador (una vez)', 'Supuestos', 'N° verificador', 'Medio de verificación', 'Años de gestión en que aplica', 'Nota técnica del indicador', 'Condición meta año 1', 'Condición meta año 2', 'Condición meta año 3', 'Estado de la corrección', 'Fórmula corregida comunicada'];
const matrizRows = () => [HEAD,
  ['Directivo Informante', 'Subdirector', '2026-03-01', '2029-02-28', 'REX 123', 'I-1', 'Objetivo', 'Plan de trabajo', '(A/B)*100', '0.8', '0.9', '1', '0.6', 'Supuesto', '1', 'Plan aprobado', '1, 2, 3', 'Nota uno', 'Cond 1', 'Cond 2', 'Cond 3', 'Corrección remitida', '(A corregida/B)*100'],
  ['Directivo Informante', 'Subdirector', '2026-03-01', '2029-02-28', 'REX 123', 'I-1', 'Objetivo', 'Plan de trabajo', '(A/B)*100', '0.8', '0.9', '1', '', 'Supuesto', '2', 'Informe de cumplimiento', '1', '', '', '', '', 'Corrección remitida', ''],
  ['Directivo Informante', 'Subdirector', '2026-03-01', '2029-02-28', 'REX 123', 'I-2', 'Objetivo 2', 'Satisfacción', '(C/D)*100', '1', '1', '1', '0.4', '', '1', 'Encuesta aplicada', '1, 2, 3', '', '', '', '', 'Corrección remitida', ''],
];
const matriz = (who: string, buf: Buffer | string, apply: boolean, name = 'matriz.xlsx') => http().post('/api/v1/planning/adp-ii/matriz').set(as(who)).field('apply', String(apply)).attach('file', buf as Buffer, { filename: name, contentType: 'application/octet-stream' });
describe('Matriz de monitoreo (Excel de Planificación)', () => {
  it('la administración la revisa sin guardar y luego la aplica; nadie más puede', async () => {
    const file = await xlsx(matrizRows());
    expect((await matriz(INFORMA, file, false)).status).toBe(403);
    expect((await matriz(REVISA, file, false)).status).toBe(403);
    const review = await matriz(ADMIN, file, false);
    expect(review.status).toBe(200);
    expect(review.body).toMatchObject({ applied: false, hasErrors: false, convenios: [{ key: 'I-1', indicators: 1 }, { key: 'I-2', indicators: 1 }] });
    expect(review.body.lines.map((l: { text: string }) => l.text).join('\n')).toMatch(/I-1: cambiaría: .*ponderación \(60 → 60 %\)|I-1: cambiaría/);
    expect((await prisma.monitoringIndicator.findFirstOrThrow({ where: { code: 'I-1' } })).name).toBe('Porcentaje de cumplimiento del plan de trabajo');
    const done = await matriz(ADMIN, file, true);
    expect(done.body).toMatchObject({ applied: true, hasErrors: false });
    const i1 = await prisma.monitoringIndicator.findFirstOrThrow({ where: { code: 'I-1' } });
    expect(i1).toMatchObject({ name: 'Plan de trabajo' });
    expect(i1.extra).toMatchObject({ metasPorAnio: [80, 90, 100], mediosPorAnio: [['Plan aprobado', 'Informe de cumplimiento'], ['Plan aprobado'], ['Plan aprobado']], correccion: { formula: '(A corregida/B)*100' } });
    const sheet = (await get(ADMIN, `/plans/${planId}/indicators/${ind1}/sheet`)).body;
    expect(sheet.correction).toMatchObject({ formula: '(A corregida/B)*100' });
    expect(sheet.goals[0]).toMatchObject({ goal: 80, criterion: 'Cond 1', media: ['Plan aprobado', 'Informe de cumplimiento'] });
  });
  it('rechaza lo que no es un Excel o no trae las columnas de la matriz', async () => {
    expect((await matriz(ADMIN, Buffer.from('no soy un excel'), false)).status).toBe(400);
    expect((await matriz(ADMIN, await xlsx([['Otra', 'cosa'], ['a', 'b']]), false)).body.message).toMatch(/Faltan columnas obligatorias/);
    expect((await http().post('/api/v1/planning/adp-ii/matriz').set(as(ADMIN)).field('apply', 'false')).status).toBe(400);
  });
  it('avisa si el convenio no está cargado en la plataforma', async () => {
    const rows = matrizRows().map((r, i) => (i ? r.map((v) => (v === 'I-1' ? 'X-1' : v === 'I-2' ? 'X-2' : v)) : r));
    const r = await matriz(ADMIN, await xlsx(rows), true);
    expect(r.body).toMatchObject({ applied: false, hasErrors: true });
    expect(r.body.lines[0].text).toMatch(/no hay un convenio ADP II con estos indicadores/);
  });
  it('lee el Excel real de Planificación: 5 indicadores, 21 medios y ponderaciones que suman 100', async () => {
    const real = 'C:/Users/Dev01/Documents/PROYECTOS/digital/sources/plani/ADP Matriz de monitoreo/ADP_II_Matriz_Monitoreo.xlsx';
    if (!existsSync(real)) return; // vive fuera del repositorio
    const { matriz: m, problems } = await parseMatrizXlsx(readFileSync(real));
    const inds = m.convenios[0].indicadores;
    expect(problems).toEqual([]);
    expect(inds.map((i) => i.id)).toEqual(['SGDP-2026-I1', 'SGDP-2026-I2', 'SGDP-2026-I3', 'SGDP-2026-I4', 'SGDP-2026-I5']);
    expect(inds.reduce((n, i) => n + Math.round((i.ponderacion ?? 0) * 100), 0)).toBe(100);
    expect(inds.reduce((n, i) => n + i.medios.length, 0)).toBe(21);
    expect(inds[4].formulaCorregida).toMatch(/Plan de Transformación digital/);
    expect(inds[2].metas).toEqual([0.8, 0.9, 1]);
  });
});

describe('Simulación de pruebas (solo en QA)', () => {
  const asQa = async (fn: () => Promise<void>) => {
    const prev = process.env.DEPLOYMENT_ENV;
    process.env.DEPLOYMENT_ENV = 'qa';
    try { await fn(); } finally { if (prev === undefined) delete process.env.DEPLOYMENT_ENV; else process.env.DEPLOYMENT_ENV = prev; }
  };
  const save = (who: string) => post(who, `/plans/${planId}/indicators/${ind1}/entry`, { year: 1, hito: '6M', numerator: '4', denominator: '5' });
  it('fuera de QA la administración no carga como directivo ni reabre entregas', async () => {
    expect((await save(ADMIN)).status).toBe(403);
    expect((await post(ADMIN, `/plans/${planId}/reopen`, { year: 1, hito: '6M' })).status).toBe(403);
    expect((await get(ADMIN, `/plans/${planId}?year=1&hito=6M`)).body).toMatchObject({ simulation: false, can: { report: false, reopen: false } });
  });
  it('en QA la administración carga como directivo, envía, finaliza y reabre para volver a probar', async () => {
    await asQa(async () => {
      expect((await get(ADMIN, `/plans/${planId}?year=1&hito=6M`)).body).toMatchObject({ simulation: true, can: { report: true, reopen: false } });
      expect((await save(ADMIN)).status).toBe(200);
      expect((await post(ADMIN, `/plans/${planId}/send`, { year: 1, hito: '6M' })).status).toBe(200);
      expect((await save(ADMIN)).status).toBe(409); // enviada: bloqueada, como en producción
      expect((await post(ADMIN, `/plans/${planId}/review`, { year: 1, hito: '6M', action: 'FINALIZAR' })).status).toBe(200);
      const done = (await get(ADMIN, `/plans/${planId}?year=1&hito=6M`)).body;
      expect(done).toMatchObject({ delivery: { status: 'REVISADA' }, can: { reopen: true } });
      expect((await post(INFORMA, `/plans/${planId}/reopen`, { year: 1, hito: '6M' })).status).toBe(403); // solo la administración
      expect((await post(ADMIN, `/plans/${planId}/reopen`, { year: 1, hito: '6M' })).body).toMatchObject({ status: 'BORRADOR' });
      const open = (await get(ADMIN, `/plans/${planId}?year=1&hito=6M`)).body;
      expect(open.delivery.status).toBe('BORRADOR');
      expect(open.events.map((e: { kind: string }) => e.kind)).toContain('REABIERTA');
      expect((await post(ADMIN, `/plans/${planId}/reopen`, { year: 1, hito: '6M' })).status).toBe(409); // ya está en preparación
      expect((await save(ADMIN)).status).toBe(200); // lo cargado se conservó y se puede volver a cargar
      expect((await entry(ADMIN, ind1)).numerator).toBe(4);
    });
  });
});
describe('Propuesta de calificación provisoria (solo en QA)', () => {
  const asQa = async (fn: () => Promise<void>) => {
    const prev = process.env.DEPLOYMENT_ENV;
    process.env.DEPLOYMENT_ENV = 'qa';
    try { await fn(); } finally { if (prev === undefined) delete process.env.DEPLOYMENT_ENV; else process.env.DEPLOYMENT_ENV = prev; }
  };
  const q = (hito = '6M', year = 1) => `/plans/${planId}/calificacion?year=${year}&hito=${hito}`;
  it('fuera de QA no existe: ni la administración la ve', async () => {
    expect((await get(ADMIN, q())).status).toBe(404);
  });
  it('en QA la administración y quien revisa la ven; quien solo informa o no tiene acceso, no', async () => {
    await asQa(async () => {
      expect((await get(ADMIN, q())).status).toBe(200);
      expect((await get(REVISA, q())).status).toBe(200);
      expect((await get(INFORMA, q())).status).toBe(403);
      expect((await get(OTRO, q())).status).toBe(404);
      expect((await get(ADMIN, q('6M', 9))).status).toBe(400);
    });
  });
  it('calcula con la regla provisoria lo que se informó, deja el resultado parcial y lista lo que falta de Planificación', async () => {
    await asQa(async () => {
      expect((await post(ADMIN, `/plans/${planId}/indicators/${ind1}/entry`, { year: 1, hito: '6M', numerator: '4', denominator: '5' })).status).toBe(200);
      const r = (await get(ADMIN, q())).body;
      expect(r).toMatchObject({ provisional: true, ruleConfigured: false, annual: false, hitoLabel: 'Revisión a 6 meses', final: 60, complete: false, missing: ['I-2'], weightsOk: true, rule: { method: 'PROPORCIONAL', cap: 100 } });
      expect(r.rows.find((x: { code: string }) => x.code === 'I-1')).toMatchObject({ goal: 80, goalText: '80 % (Igual o mayor)', result: 80, achievement: 100, compliance: 100, note: null });
      expect(r.rows.find((x: { code: string }) => x.code === 'I-2')).toMatchObject({ compliance: null, note: 'Sin antecedentes cargados' });
      expect(r.pendientes.map((p: { id: string }) => p.id)).toEqual(expect.arrayContaining(['regla', 'jefatura', 'condiciones', 'fechas-hitos']));
    });
  });
});

describe('Ajustes de Planificación (diciembre)', () => {
  const asQa = async (fn: () => Promise<void>) => {
    const prev = process.env.DEPLOYMENT_ENV;
    process.env.DEPLOYMENT_ENV = 'qa';
    try { await fn(); } finally { if (prev === undefined) delete process.env.DEPLOYMENT_ENV; else process.env.DEPLOYMENT_ENV = prev; }
  };
  const save = (who: string, ind: string, hito: string, n: string, d: string, extra: object = {}) => post(who, `/plans/${planId}/indicators/${ind}/entry`, { year: 1, hito, numerator: n, denominator: d, ...extra });
  const evalOf = (who: string, ind: string, hito: string, n: string, d: string, foundation = 'Se verifican las etapas revisadas.') => post(who, `/plans/${planId}/indicators/${ind}/eval`, { year: 1, hito, numerator: n, denominator: d, foundation });

  it('el comentario del informante se conserva al guardar y reabrir, con o sin supuesto', async () => {
    expect((await save(INFORMA, ind1, '6M', '5', '10', { reportComment: 'Estado: diseño en ejecución. Avance 5 de 10. Brecha: validación pendiente.' })).status).toBe(200);
    expect((await entry(INFORMA, ind1)).reportComment).toBe('Estado: diseño en ejecución. Avance 5 de 10. Brecha: validación pendiente.');
    const con = await save(INFORMA, ind1, '6M', '5', '10', { assumptionApplies: true, assumptionName: 'Informe de aplicación', reportComment: 'Comentario con supuesto' });
    expect(con.body).toMatchObject({ assumptionApplies: true, reportComment: 'Comentario con supuesto' });
    const sin = await save(INFORMA, ind1, '6M', '5', '10', { assumptionApplies: false, reportComment: 'Comentario sin supuesto' });
    expect(sin.body).toMatchObject({ assumptionApplies: false, reportComment: 'Comentario sin supuesto' });
    expect((await save(INFORMA, ind1, '6M', '5', '10', { reportComment: 'x'.repeat(2001) })).status).toBe(400);
  });

  it('la observación de Planificación al devolver llega completa al directivo y sigue visible después de reenviar', async () => {
    await save(INFORMA, ind1, '6M', '40', '50');
    await upload(INFORMA, ind1, { year: '1', hito: '6M', kind: 'MEDIO', mediumId: (await entry(INFORMA, ind1)).media[0].id, name: 'Informe de avance' });
    expect((await post(INFORMA, `/plans/${planId}/send`, { year: 1, hito: '6M' })).status).toBe(200);
    expect((await entry(INFORMA, ind1)).observations).toEqual([]);
    const texto = 'Complemente el informe con las etapas realizadas y el respaldo de su aprobación.';
    expect((await post(REVISA, `/plans/${planId}/review`, { year: 1, hito: '6M', action: 'OBSERVAR', indicatorId: ind1, note: texto })).status).toBe(200);
    expect((await post(REVISA, `/plans/${planId}/review`, { year: 1, hito: '6M', action: 'DEVOLVER' })).status).toBe(200);
    const visto = (await entry(INFORMA, ind1)).observations;
    expect(visto.find((o: { kind: string }) => o.kind === 'OBSERVACION')).toMatchObject({ note: texto, actor: 'Revisora Planificacion' });
    expect(visto.map((o: { kind: string }) => o.kind)).toContain('DEVUELTA');
    expect((await post(INFORMA, `/plans/${planId}/send`, { year: 1, hito: '6M' })).status).toBe(200);
    expect((await entry(INFORMA, ind1)).observations.some((o: { note: string | null }) => o.note === texto)).toBe(true);
  });

  it('el evaluador guarda su numerador y denominador por hito, sin pisar lo informado ni al otro hito', async () => {
    await save(INFORMA, ind1, '6M', '5', '10');
    await save(INFORMA, ind1, 'ANUAL', '8', '10');
    const s = await evalOf(REVISA, ind1, '6M', '6', '8', 'Se verifican 6 de 8 etapas revisadas.');
    expect(s.status).toBe(200);
    expect(s.body.eval6M).toMatchObject({ numerator: 6, denominator: 8, result: 75, foundation: 'Se verifican 6 de 8 etapas revisadas.' });
    expect(s.body).toMatchObject({ numerator: 5, denominator: 10, result: 50, evalA: { numerator: null, result: null } }); // lo informado y el otro hito quedan intactos
    const a = await evalOf(REVISA, ind1, 'ANUAL', '7', '8');
    expect(a.body.evalA).toMatchObject({ numerator: 7, denominator: 8, result: 87.5 });
    // Cada hito tiene su propia entrega: evaluar el anual no toca la evaluación semestral ni lo informado.
    expect((await entry(REVISA, ind1, 1, '6M')).eval6M).toMatchObject({ numerator: 6, denominator: 8, result: 75, foundation: 'Se verifican 6 de 8 etapas revisadas.' });
    expect((await entry(REVISA, ind1, 1, '6M')).numerator).toBe(5);
    expect((await entry(REVISA, ind1, 1, 'ANUAL')).numerator).toBe(8);
  });

  it('la evaluación no se ve ni se guarda sin permiso de revisar; el denominador no puede ser 0', async () => {
    await save(INFORMA, ind1, '6M', '5', '10');
    await evalOf(REVISA, ind1, '6M', '6', '8');
    expect((await entry(INFORMA, ind1)).eval6M).toBeNull(); // quien informa no ve la evaluación
    expect((await entry(REVISA, ind1)).eval6M).toMatchObject({ result: 75 });
    expect((await evalOf(INFORMA, ind1, '6M', '1', '2')).status).toBe(403);
    expect((await evalOf(REVISA, ind1, '6M', '1', '0')).status).toBe(400);
    expect((await evalOf(REVISA, ind2, '6M', '1', '2')).status).toBe(404); // el directivo no cargó antecedentes de I-2
  });

  it('el expediente reúne los documentos por tipo y año de convenio, conserva versiones y se descarga', async () => {
    const send = (who: string, fields: Record<string, string>, name = 'rex.pdf') => {
      let r = http().post(`/api/v1/planning/adp-ii/plans/${planId}/documents`).set(as(who));
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      return r.attach('file', PDF, { filename: name, contentType: 'application/pdf' });
    };
    const antes = (await get(ADMIN, `/plans/${planId}/documents`)).body;
    expect(antes).toMatchObject({ owner: 'Directivo Informante', totalYears: 3 });
    expect(antes.rows.find((r: { kind: string }) => r.kind === 'REX_CALIFICACION').years.map((y: { label: string; doc: unknown }) => [y.label, y.doc])).toEqual([['Año 1', null], ['Año 2', null], ['Año 3', null]]);
    expect((await send(ADMIN, { kind: 'REX_NOMBRAMIENTO', number: '45', docDate: '2026-02-10', docName: 'Nombramiento' })).status).toBe(201);
    expect((await send(ADMIN, { kind: 'REX_CALIFICACION', convYear: '2', number: '88', docDate: '2028-04-01', docName: 'Calificación año 2' })).status).toBe(201);
    const r2 = await send(ADMIN, { kind: 'REX_CALIFICACION', convYear: '2', number: '89', docDate: '2028-04-15', docName: 'Calificación año 2 (corregida)' });
    const rows = r2.body.rows;
    const nom = rows.find((r: { kind: string }) => r.kind === 'REX_NOMBRAMIENTO').doc;
    expect(nom).toMatchObject({ number: '45', docDate: '2026-02-10', docName: 'Nombramiento', versions: [] });
    const cal = rows.find((r: { kind: string }) => r.kind === 'REX_CALIFICACION').years[1].doc;
    expect(cal).toMatchObject({ number: '89', docName: 'Calificación año 2 (corregida)' });
    expect(cal.versions).toHaveLength(1);
    expect(cal.versions[0]).toMatchObject({ number: '88' });
    expect((await http().get(`/api/v1/planning/adp-ii/plans/${planId}/documents/${cal.id}/file`).set(as(REVISA))).status).toBe(200);
    expect((await send(ADMIN, { kind: 'INVENTADO' })).status).toBe(400);
    expect((await send(ADMIN, { kind: 'REX_CALIFICACION', convYear: '9' })).status).toBe(400);
    expect((await send(INFORMA, { kind: 'OTRO' })).status).toBe(403);
    expect((await get(INFORMA, `/plans/${planId}/documents`)).status).toBe(403);
  });

  it('la evaluación de Planificación manda en el cálculo y el informe distingue lo informado de lo evaluado', async () => {
    await asQa(async () => {
      await save(ADMIN, ind1, '6M', '5', '10', { reportComment: 'Avance 5 de 10.' });
      await evalOf(ADMIN, ind1, '6M', '6', '8', 'Se verifican 6 de 8 etapas.');
      const r = (await get(ADMIN, `/plans/${planId}/calificacion?year=1&hito=6M`)).body;
      const row = r.rows.find((x: { code: string }) => x.code === 'I-1');
      expect(row).toMatchObject({ result: 75, informed: { numerator: 5, denominator: 10, result: 50 }, evaluated: { numerator: 6, denominator: 8, result: 75 }, comment: 'Avance 5 de 10.', foundation: 'Se verifican 6 de 8 etapas.' });
      expect(row.compliance).toBeCloseTo(93.75, 2); // 75 % sobre la meta de 80 %
      const pdf = await get(ADMIN, `/plans/${planId}/calificacion/pdf?year=1&hito=6M`);
      expect(pdf.status).toBe(200);
      expect(pdf.headers['content-type']).toMatch(/pdf/);
      expect(pdf.headers['content-disposition']).toMatch(/evaluacion-semestral/);
      expect(Buffer.from(pdf.body).subarray(0, 4).toString()).toBe('%PDF');
    });
  });

  it('la evaluación semestral nunca se envía al Director Ejecutivo; la propuesta anual sí, con todos los indicadores evaluados', async () => {
    await asQa(async () => {
      expect((await post(ADMIN, `/plans/${planId}/calificacion/send`, { year: 1, hito: '6M' })).status).toBe(400);
      await save(ADMIN, ind1, 'ANUAL', '8', '10');
      await save(ADMIN, ind2, 'ANUAL', '7', '10');
      await evalOf(ADMIN, ind1, 'ANUAL', '8', '10');
      const falta = await post(ADMIN, `/plans/${planId}/calificacion/send`, { year: 1, hito: 'ANUAL' });
      expect(falta.status).toBe(409);
      expect(falta.body.message).toMatch(/I-2/);
      expect((await get(ADMIN, `/plans/${planId}/calificacion?year=1&hito=ANUAL`)).body).toMatchObject({ allEvaluated: false, proposalSent: null });
      await evalOf(ADMIN, ind2, 'ANUAL', '7', '10');
      const ok = await post(ADMIN, `/plans/${planId}/calificacion/send`, { year: 1, hito: 'ANUAL' });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ allEvaluated: true, annual: true, proposalSent: { by: 'Admin Plataforma' } });
      // El documento remitido queda en el expediente, en el año 1 del convenio, y el envío en el historial.
      const docs = (await get(ADMIN, `/plans/${planId}/documents`)).body;
      expect(docs.rows.find((r: { kind: string }) => r.kind === 'ACTA_INFORME').years[0].doc).toMatchObject({ docName: expect.stringContaining('Propuesta de calificación año 1') });
      expect((await get(ADMIN, `/plans/${planId}?year=1&hito=ANUAL`)).body.events.some((e: { kind: string }) => e.kind === 'PROPUESTA_ENVIADA')).toBe(true);
      const pdf = await get(ADMIN, `/plans/${planId}/calificacion/pdf?year=1&hito=ANUAL`);
      expect(pdf.headers['content-disposition']).toMatch(/propuesta-anual/);
    });
  });
});