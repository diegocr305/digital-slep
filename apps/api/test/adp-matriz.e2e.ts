import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'node:fs';
import { applyMatriz, matrizSchema, mediaForYear, pct } from '../src/planning/adp-matriz';

const prisma = new PrismaClient();
const REAL = 'C:/Users/Dev01/Documents/PROYECTOS/digital/sources/plani/adp-matriz.json';
const matriz = (over: (m: ReturnType<typeof base>) => void = () => undefined) => { const m = base(); over(m); return m; };
const base = () => ({
  convenios: [{
    clave: 'TEST-2026', directivo: 'Directivo de prueba', cargo: 'Subdirección de prueba', inicio: '2026-07-01', termino: '2029-07-01', resolucion: 'REX 1/2026', convenioFirmado: 'firmado',
    correccion: { estado: 'Corrección remitida; pendiente de formalización', remitida: 'Corrección del 01-12-2026', inicioPropuesto: '2026-06-03', terminoPropuesto: '2029-06-03' }, observaciones: 'Nota',
    indicadores: [
      { id: 'T-2026-I1', objetivo: 'Objetivo uno', nombre: 'Indicador uno', formula: '(A/B)*100', formulaCorregida: '', metas: [1, 0.9, 0.5], ponderacion: 0.6, supuestos: 'Supuesto X', notaTecnica: 'Nota técnica uno', condiciones: ['Cond 1', 'Cond 2', 'Cond 3'],
        medios: [{ n: 1, nombre: 'Plan', anios: [1, 2, 3] }, { n: 2, nombre: 'Informe año 1', anios: [1] }, { n: 3, nombre: 'Informe año 2', anios: [2] }] },
      { id: 'T-2026-I2', objetivo: '', nombre: 'Indicador dos', formula: '(C/D)*100', formulaCorregida: '(C corregido/D)*100', metas: [1, 1, 1], ponderacion: 0.4, supuestos: '', notaTecnica: '', condiciones: ['', '', ''], medios: [{ n: 1, nombre: 'Informe', anios: [1, 2, 3] }] },
    ],
  }],
});
let planId = '';
let actorId = '';
beforeAll(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE "AuditEvent","AdpFile","EvidenceFile","AdpDelivery","AdpEntry","AdpMedium","MonitoringIndicator","MonitoringPlan","UserRole","User" CASCADE');
  actorId = (await prisma.user.create({ data: { run: '59000001-4', fullName: 'Admin', email: 'a@ejemplo.invalid' } })).id;
  const plan = await prisma.monitoringPlan.create({ data: { instrument: 'ADP_II', code: 'ADP2-TEST-2026-2029', title: 'ADP II prueba', periodFrom: new Date('2026-07-01'), periodTo: new Date('2029-07-01'), cadence: 'HITOS', periods: [], owner: 'Directivo de prueba', meta: { cargo: 'x' } } });
  planId = plan.id;
  await prisma.monitoringIndicator.create({ data: { planId, code: 'T-2026-I1', position: 1, name: 'Indicador viejo', formula: 'x', weight: 50, goal: 'viejo', extra: { metasPorAnio: [100, 100, 100], advertencia: 'Conservar esta advertencia' } } });
  await prisma.monitoringIndicator.create({ data: { planId, code: 'T-2026-I2', position: 2, name: 'Indicador dos', weight: 50 } });
});
afterAll(async () => { await prisma.$disconnect(); });

describe('equivalencias', () => {
  it('las fracciones de la matriz pasan a porcentaje y los medios se separan por año en el orden del verificador', () => {
    expect([pct(1), pct(0.15), pct(0.8), pct(30), pct(0.3)]).toEqual([100, 15, 80, 30, 30]);
    const medios = [{ n: 2, nombre: 'B', anios: [1, 2] }, { n: 1, nombre: 'A', anios: [1, 2, 3] }, { n: 3, nombre: 'C', anios: [3] }];
    expect(mediaForYear(medios, 1)).toEqual(['A', 'B']);
    expect(mediaForYear(medios, 3)).toEqual(['A', 'C']);
  });
});
describe('carga de la matriz', () => {
  it('simula sin guardar y avisa de lo que cambia', async () => {
    const lines = await applyMatriz(prisma, matriz(), { apply: false, actorId });
    expect(lines.map((l) => l.text).join('\n')).toMatch(/T-2026-I1: cambiaría: .*ponderación \(50 → 60 %\)/);
    expect(lines.some((l) => l.level === 'error')).toBe(false);
    expect((await prisma.monitoringIndicator.findFirstOrThrow({ where: { code: 'T-2026-I1' } })).name).toBe('Indicador viejo');
    expect(await prisma.adpMedium.count()).toBe(0);
  });
  it('aplica metas, ponderaciones, condiciones, medios por año y la corrección como antecedente', async () => {
    await applyMatriz(prisma, matriz(), { apply: true, actorId });
    const i1 = await prisma.monitoringIndicator.findFirstOrThrow({ where: { code: 'T-2026-I1' } });
    expect(i1).toMatchObject({ name: 'Indicador uno', formula: '(A/B)*100', objective: 'Objetivo uno' });
    expect(Number(i1.weight)).toBe(60);
    expect(Number(i1.goalValue)).toBe(100);
    expect(i1.goal).toBe('Año 1: 100 % (Cond 1) · Año 2: 90 % (Cond 2) · Año 3: 50 % (Cond 3)');
    expect(i1.extra).toMatchObject({ metasPorAnio: [100, 90, 50], criteriosPorAnio: ['Cond 1', 'Cond 2', 'Cond 3'], mediosPorAnio: [['Plan', 'Informe año 1'], ['Plan', 'Informe año 2'], ['Plan']], advertencia: 'Conservar esta advertencia' });
    expect(i1.notes).toBe('Nota técnica uno\nSupuestos: Supuesto X');
    const i2 = await prisma.monitoringIndicator.findFirstOrThrow({ where: { code: 'T-2026-I2' } });
    expect(i2.formula).toBe('(C/D)*100'); // rige la fórmula firmada
    expect(i2.extra).toMatchObject({ correccion: { formula: '(C corregido/D)*100' } });
    const plan = await prisma.monitoringPlan.findUniqueOrThrow({ where: { id: planId } });
    expect(plan.meta).toMatchObject({ cargo: 'x', resolucion: 'REX 1/2026', correccion: { inicioPropuesto: '2026-06-03' } });
    expect(plan.periodFrom.toISOString().slice(0, 10)).toBe('2026-07-01'); // las fechas no se tocan
    const media = await prisma.adpMedium.findMany({ where: { indicatorId: i1.id }, orderBy: [{ year: 'asc' }, { position: 'asc' }] });
    expect(media.map((m) => `${m.year}:${m.position}:${m.name}`)).toEqual(['1:0:Plan', '1:1:Informe año 1', '2:0:Plan', '2:1:Informe año 2', '3:0:Plan']);
    expect(await prisma.auditEvent.count({ where: { action: 'adp2.matriz.import' } })).toBe(1);
  });
  it('repetirla no cambia nada', async () => {
    const lines = await applyMatriz(prisma, matriz(), { apply: true, actorId });
    expect(lines.filter((l) => l.level === 'ok')).toEqual([]);
    expect(lines.map((l) => l.text).join('\n')).toMatch(/T-2026-I1: sin cambios/);
  });
  it('un medio que sale de la lista se borra si no tiene archivos y se desactiva si ya tiene', async () => {
    const i1 = await prisma.monitoringIndicator.findFirstOrThrow({ where: { code: 'T-2026-I1' } });
    const informe1 = await prisma.adpMedium.findFirstOrThrow({ where: { indicatorId: i1.id, year: 1, position: 1 } });
    const delivery = await prisma.adpDelivery.create({ data: { planId, year: 1, hito: 'ANUAL' } });
    const entry = await prisma.adpEntry.create({ data: { deliveryId: delivery.id, indicatorId: i1.id } });
    const ev = await prisma.evidenceFile.create({ data: { key: 'k-adp-matriz', filename: 'a.pdf', contentType: 'application/pdf', size: 10, sha256: 'a'.repeat(64), uploadedById: actorId } });
    await prisma.adpFile.create({ data: { entryId: entry.id, mediumId: informe1.id, name: 'Informe', evidenceId: ev.id, version: 1, uploadedById: actorId } });
    await applyMatriz(prisma, matriz((m) => { m.convenios[0].indicadores[0].medios = [{ n: 1, nombre: 'Plan', anios: [1, 2, 3] }]; }), { apply: true, actorId });
    const rows = await prisma.adpMedium.findMany({ where: { indicatorId: i1.id }, orderBy: [{ year: 'asc' }, { position: 'asc' }] });
    expect(rows.map((m) => `${m.year}:${m.position}:${m.active}`)).toEqual(['1:0:true', '1:1:false', '2:0:true', '3:0:true']);
  });
  it('avisa si el convenio no existe o si un indicador no está', async () => {
    const lines = await applyMatriz(prisma, matriz((m) => { m.convenios[0].indicadores.push({ ...m.convenios[0].indicadores[1], id: 'T-2026-I9' }); }), { apply: false, actorId });
    expect(lines.find((l) => l.level === 'error')?.text).toMatch(/T-2026-I9: no existe/);
    const none = await applyMatriz(prisma, matriz((m) => { m.convenios[0].indicadores = [{ ...m.convenios[0].indicadores[0], id: 'OTRO-I1' }]; }), { apply: false, actorId });
    expect(none[0].level).toBe('error');
  });
  it('acepta el archivo real de Planificación (5 indicadores, ponderaciones que suman 100)', () => {
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(REAL, 'utf8')); } catch { return; } // el archivo vive fuera del repositorio
    const m = matrizSchema.parse(raw);
    const inds = m.convenios[0].indicadores;
    expect(inds).toHaveLength(5);
    expect(inds.reduce((n, i) => n + pct(i.ponderacion ?? 0), 0)).toBeCloseTo(100, 6);
    expect(inds.reduce((n, i) => n + i.medios.length, 0)).toBe(21);
  });
});