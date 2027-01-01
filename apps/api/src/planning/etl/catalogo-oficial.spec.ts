import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { readWorkbook } from '../../assets/etl/xlsx-reader';
import { adaptarCdcOficial, splitMedios } from './catalogo-oficial';
import { planCatalogXlsx } from './catalogo-xlsx';

const HEAD = ['Año', 'N° indicador', 'Servicio', 'Equipo de trabajo', 'Centro de ejecución (unidad interna del CR)', 'Objetivo del indicador', 'Nombre del indicador', 'Fórmula de cálculo', 'Unidad de medida', 'Numerador 2027', 'Denominador 2027', 'Efectivo 2027 (%)', 'Fecha de cumplimiento', 'Ponderación 2027 (%)', 'Medios de verificación 2027', 'Nota técnica 2027'];
const ROWS = [
  ['2027', '1', 'Valparaíso', '2. Gestión Educativa', 'Apoyo Técnico Pedagógico', 'Ejecutar el plan', 'Porcentaje de cumplimiento del plan A', '(hitos / total) * 100', 'Porcentaje', '-', '-', '98', '46752', '30', '1. Plan aprobado para el año t.\n2. Informe de avance.\n3. Informe de cumplimiento.', 'Nota A'],
  ['2027', '2', 'Valparaíso', '2. Gestión Educativa', 'Apoyo Técnico Pedagógico', 'Ejecutar el plan', 'Porcentaje de directores evaluados', '(a / b) * 100', 'Porcentaje', '-', '-', '60', '46752', '70', '1. Listado de directores.', 'Nota B'],
];
const grid = () => [{ name: 'FH', rows: [['x']] }, { name: 'CDC', rows: [HEAD, ...ROWS] }];

describe('libro oficial del convenio', () => {
  it('separa los medios numerados', () => {
    expect(splitMedios('1. Plan aprobado.\n2. Informe de avance,\nsegunda línea.\n3. Informe final')).toEqual(['Plan aprobado', 'Informe de avance, segunda línea', 'Informe final']);
    expect(splitMedios('Un solo medio')).toEqual(['Un solo medio']);
  });
  it('no toca un libro que ya tiene la hoja Plan', () => {
    expect(adaptarCdcOficial([{ name: 'Plan', rows: [] }, ...grid()])).toBeNull();
    expect(adaptarCdcOficial([{ name: 'FH', rows: [['a', 'b']] }])).toBeNull();
  });
  it('convierte la hoja CDC en un plan con metas, ponderaciones y medios', () => {
    const r = planCatalogXlsx(grid());
    expect(r.summary.errors).toBe(0);
    const p = r.plans[0];
    expect(p.instrument).toBe('CDC');
    expect(p.code).toBe('CDC-2027');
    expect(p.periods).toHaveLength(12);
    expect(p.indicators.map((i) => [i.code, i.group, i.goalValue, i.weight, i.goal])).toEqual([
      ['CDC-2027-01', '2. Gestión Educativa', 98, 30, '98%'],
      ['CDC-2027-02', '2. Gestión Educativa', 60, 70, '60%'],
    ]);
    expect(p.indicators[0].medios!.map((m) => [m.code, m.due])).toEqual([['MV-01', ['2027-12-31']], ['MV-02', ['2027-06-30']], ['MV-03', ['2027-12-31']]]);
    expect(p.indicators[0].notes).toBe('Nota A');
    expect(r.findings.some((f) => f.code === 'LIBRO_OFICIAL')).toBe(true);
  });
  it('lee un libro con prefijo x: que exceljs no abre', async () => {
    const zip = new JSZip();
    const ns = 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    zip.file('xl/workbook.xml', `<x:workbook ${ns}><x:sheets><x:sheet name="CDC" sheetId="1" r:id="R1"/></x:sheets></x:workbook>`);
    zip.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="R1" Type="worksheet" Target="/xl/worksheets/sheet1.xml"/></Relationships>');
    zip.file('xl/worksheets/sheet1.xml', `<x:worksheet ${ns}><x:sheetData><x:row r="1"><x:c r="A1" t="inlineStr"><x:is><x:t>Año</x:t></x:is></x:c><x:c r="C1" t="inlineStr"><x:is><x:t>A &amp; B</x:t></x:is></x:c></x:row><x:row r="2"><x:c r="A2"><x:v>46752</x:v></x:c></x:row></x:sheetData></x:worksheet>`);
    const sheets = await readWorkbook(await zip.generateAsync({ type: 'nodebuffer' }));
    expect(sheets).toEqual([{ name: 'CDC', rows: [['Año', '', 'A & B'], ['46752']] }]);
  });
});