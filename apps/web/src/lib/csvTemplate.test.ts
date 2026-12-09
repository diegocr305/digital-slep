import { describe, expect, it } from 'vitest';
import { csvText } from './csvTemplate';
import { DIRECTORIO_TEMPLATE, ORG_FUNCIONARIOS_TEMPLATE, ORG_RUTAS_TEMPLATE } from './templates';

describe('planillas de ejemplo', () => {
  it('usa «;», BOM y entrecomilla lo que trae separador, comillas o saltos de línea', () => {
    const text = csvText({ filename: 'x.csv', header: ['a', 'b'], rows: [['uno; dos', 'dice "hola"'], ['línea\nnueva', 'ok']] });
    expect(text.startsWith('\uFEFFa;b\r\n')).toBe(true);
    expect(text).toContain('"uno; dos";"dice ""hola"""');
    expect(text).toContain('"línea\nnueva";ok');
  });
  it('el directorio trae las columnas del directorio de establecimientos y un subrogante de ejemplo', () => {
    expect(DIRECTORIO_TEMPLATE.header).toEqual(['N°', 'RBD', 'Establecimiento', 'Director', 'RUT', 'Email Institucional', 'Celular', 'Dirección']);
    expect(DIRECTORIO_TEMPLATE.rows.some((r) => r[7] === 'SUBROGANTE')).toBe(true);
    for (const r of DIRECTORIO_TEMPLATE.rows) expect(r).toHaveLength(DIRECTORIO_TEMPLATE.header.length);
  });
  it('cada fila de ejemplo tiene tantas celdas como columnas y los datos son ficticios', () => {
    for (const t of [DIRECTORIO_TEMPLATE, ORG_FUNCIONARIOS_TEMPLATE, ORG_RUTAS_TEMPLATE]) for (const r of t.rows) expect(r).toHaveLength(t.header.length);
    expect(JSON.stringify([DIRECTORIO_TEMPLATE, ORG_FUNCIONARIOS_TEMPLATE])).not.toMatch(/@(?!slepvalparaiso\.cl)/);
    expect(DIRECTORIO_TEMPLATE.rows.every((r) => /ejemplo/i.test(r.join(' ')))).toBe(true);
  });
});