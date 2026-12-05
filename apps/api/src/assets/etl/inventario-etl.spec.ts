import { computeRunDv } from '@slep/shared';
import { SheetGrid, kindOf, parseDate, planInventario } from './inventario-etl';

export const run = (n: number) => `${n}-${computeRunDv(n)}`;
const R1 = run(70000001), R2 = run(70000002), R3 = run(70000003);

/** Hoja de lote como "Lenovo Negro": fila 1 con rótulo, fila 2 con encabezados. */
export const loteLenovo: SheetGrid = {
  name: 'Lenovo Negro',
  rows: [
    ['', '', '', '', '', 'FECHA ENTREGA', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['N°', 'Marca', 'Modelo', 'COLOR', 'ESTADO', 'Dia', 'Mes', 'Año', 'ESTABLECIMIENTO', 'Serie', 'NOMBRE EQUIPO', 'Ubicacion', 'Nombre', 'Rut', 'Mail', 'Observaciones', 'Usuario Anterior', 'Estado'],
    ['1', 'LENOVO', 'K14 Gen 1', 'NEGRO', 'NUEVO', '7', '3', '2024', 'OFICINA CENTRAL SLEP COCHRANE', 'pf4hxcdd', 'SLEP18-JPEREZ', 'UATP', 'Juana Pérez Soto', R1, 'juana@slepvalparaiso.cl', 'Con cargador', 'Pedro Antiguo', ''],
    ['2', 'LENOVO', 'K14 Gen 1', 'NEGRO', 'NUEVO', '7', '3', '2024', 'OFICINA CENTRAL SLEP BLANCO', 'PF4HR799', 'SLE18-MGOMEZ', 'DAF/Finanzas', 'María Gómez', R2, 'maria@slepvalparaiso.cl', 'Con cargador', 'María Gómez', 'Equipo Dañado'],
    ['3', 'LENOVO', 'K14 Gen 1', 'NEGRO', 'NUEVO', '8', '3', '2024', 'OFICINA CENTRAL SLEP BLANCO', 'PF4HT4ZP', 'SLEP18-LDIAZ', '', 'DISPONIBLE', '', '', 'Con cargador', '', ''],
    ['4', 'LENOVO', 'K14 Gen 1', 'NEGRO', 'NUEVO', '8', '3', '2024', 'OFICINA CENTRAL SLEP BLANCO', 'PF4HXCDD', 'SLEP18-JPEREZ', 'UATP', 'Juana Pérez Soto', R1, '', 'Con cargador', '', ''], // serie repetida
    ['5', 'LENOVO', 'K14 Gen 1', 'NEGRO', 'NUEVO', '8', '3', '2024', 'OFICINA CENTRAL SLEP BLANCO', '', 'SLEP18-XXXX', '', 'Alguien', '', '', '', '', ''], // sin serie
  ],
};
export const desvinculados: SheetGrid = {
  name: 'Desvinculado',
  rows: [
    ['Nombre', 'Rut', 'Mail', 'Equipo', 'Serie', 'Estado', 'Observación'],
    ['Juana Pérez Soto', R1, 'juana@slepvalparaiso.cl', 'Lenovo K14 Gen1', 'PF4HXCDD', 'No Devuelta', 'Computador y Cargador'],
    ['Luis Salido', R3, 'luis@slepvalparaiso.cl', 'HP Probook 445 G10', 'HPSERIE01', 'No entregado', ''],
    ['Sin Serie', run(70000009), '', 'HP Probook', '', 'No entregado', ''],
  ],
};
export const devoluciones: SheetGrid = {
  name: 'Devoluciones',
  rows: [
    ['Marca', 'Modelo', 'Serie', 'Activo Fijo', 'NOMBRE EQUIPO', 'ESTADO', 'AÑOS USO', 'Dia', 'Mes', 'Año', 'Nombre', 'Rut', 'Mail', 'Observaciones'],
    ['HP', '440 G7', '5CD0404', 'AF-100', '', 'USADO', '6', '23', '5', '2025', 'Fabiola Rojas', run(70000004), 'fabiola@slepvalparaiso.cl', 'Equipo en bodega'],
  ],
};
export const monitores: SheetGrid = {
  name: 'Monitores y otros',
  rows: [
    [',', 'NOMBRE PROVEEDOR', 'COMERCIALIZADORA SP DIGITAL'],
    ['', 'RUT', '76.799.430-3'],
    ['', 'ORDEN DE COMPRA', '1132470-103-SE23'],
    ['', 'FECHA OC', '13/1272023'],
    ['', 'N° GUIA DESPACHO', '26719'],
    ['', 'SUBVENCION', 'P01'],
    [],
    ['NUMERO', 'DESCRIPCION DEL BIEN', 'VIDA UTIL', 'CUENTA CONT', 'PROCEDENCIA', 'VALOR', 'MARCA', 'MODELO', 'SERIE', 'COLOR', 'ESTADO', 'CONTROL', 'GARANTIA', 'ESTABLECIMIENTO', 'UBICACION', 'RESPONSABLE', 'CARACTERISTICAS', 'CANTIDAD'],
    ['1', 'MONITOR', '6', '', 'COMPRA', '252583', 'DELL', 'P2722H', 'CN-030T0C-1', 'GRIS', 'NUEVO', 'FINANCIERO', '', 'OFICINA CENTRAL SLEP COCHRANE', 'DAF/Informatica', 'Mauricio Casanova', 'Se entrega con caja', '1'],
    ['2', 'MONITOR', '6', '', 'COMPRA', '252583', 'DELL', 'P2722H', '', 'GRIS', 'NUEVO', 'FINANCIERO', '', 'OFICINA CENTRAL SLEP COCHRANE', '', '', '', '1'],
    ['1', 'SMART TV', '6', '', 'COMPRA', '297337', 'XIAOMI', 'L43M6', '', 'NEGRO', 'NUEVO', 'FINANCIERO', '', 'OFICINA CENTRAL SLEP COCHRANE', 'DAF/INFORMATICA', 'Mauricio Casanova', '', '1'],
  ],
};
const tablets: SheetGrid = {
  name: 'Tablets',
  rows: [
    ['Tipo', 'Marca', 'Modelo', 'COLOR', 'ESTABLECIMIENTO', 'Serie', 'Nombre', 'Rut', 'Mail', 'Observaciones', 'Estado'],
    ['Tablet', 'Apple', 'Ipad 10"', 'PLATEADA', 'OFICINA CENTRAL SLEP COCHRANE', 'MM7J124X1J', 'Ana Tablet', run(70000005), 'ana@slepvalparaiso.cl', 'Con cargador', 'ENTREGADA'],
    ['Tablet', 'Samsung', 'S9+', 'GRIS', 'OFICINA CENTRAL SLEP COCHRANE', 'R5CX1', 'Bruno', '', '', '', 'EN TI'],
  ],
};
const aux: SheetGrid[] = [{ name: 'DATOS', rows: [['DAF/Finanzas']] }, { name: 'Faltantes', rows: [['N°', 'RUT', 'Nombre', 'UBICACIÓN'], ['1', R1, 'X', 'DEVUELTO']] }];

describe('ETL del inventario TI', () => {
  const plan = planInventario([loteLenovo, desvinculados, devoluciones, monitores, tablets, ...aux]);
  const by = (k: string) => plan.assets.find((a) => a.key === k)!;

  it('reconoce el tipo de cada pestaña', () => {
    expect(['Lenovo Negro', 'HP', 'Lenovo 2', 'Tablets'].map(kindOf)).toEqual(['vigentes', 'vigentes', 'vigentes', 'vigentes']);
    expect(['Equipos Antiguos', 'Devoluciones', 'Desvinculado', 'Faltantes', 'Monitores y otros', 'DATOS', 'Otra'].map(kindOf))
      .toEqual(['antiguos', 'devoluciones', 'desvinculados', 'faltantes', 'compras', 'ignorar', 'desconocida']);
  });

  it('un registro por serie (en mayúsculas), con sus datos y custodio', () => {
    const a = by('PF4HXCDD');
    expect(a).toMatchObject({ brand: 'LENOVO', model: 'K14 Gen 1', color: 'NEGRO', hostname: 'SLEP18-JPEREZ', category: 'NOTEBOOK', physicalStatus: 'N', deliveredAt: '2024-03-07', site: 'OFICINA CENTRAL SLEP COCHRANE', location: 'UATP', accessories: 'Con cargador' });
    expect(a.sources).toEqual(['Lenovo Negro', 'Desvinculado']);
    expect(plan.assets.filter((x) => x.serial === 'PF4HXCDD')).toHaveLength(1);
  });

  it('serie repetida en la hoja: usa la primera fila y avisa; fila sin serie no se importa', () => {
    const codes = plan.findings.map((f) => f.code);
    expect(codes).toEqual(expect.arrayContaining(['SERIE_REPETIDA_EN_HOJA', 'SIN_SERIE']));
    expect(plan.assets.some((a) => a.hostname === 'SLEP18-XXXX')).toBe(false);
  });

  it('nombre de equipo fuera de patrón se informa, el correcto no', () => {
    const f = plan.findings.filter((x) => x.code === 'NOMBRE_EQUIPO_FUERA_DE_PATRON');
    expect(f).toHaveLength(1);
    expect(f[0].message).toContain('SLE18-MGOMEZ');
  });

  it('estados: dañado = no operativo y defectuoso; "DISPONIBLE" en el nombre = libre, sin custodio', () => {
    expect(by('PF4HR799')).toMatchObject({ operationalStatus: 'NO_OPERATIVO', physicalStatus: 'D' });
    expect(by('PF4HT4ZP')).toMatchObject({ operationalStatus: 'DISPONIBLE', custodian: null });
  });

  it('usuario anterior queda como historial, salvo que sea la misma persona', () => {
    expect(by('PF4HXCDD').previous.map((p) => p.name)).toEqual(['Pedro Antiguo']);
    expect(by('PF4HR799').previous).toEqual([]);
  });

  it('desvinculados: abre recuperación, deja la custodia en la persona que se fue y crea el equipo si no existía', () => {
    expect(by('PF4HXCDD').recovery).toEqual({ reason: 'No Devuelta' });
    expect(by('PF4HXCDD').custodian?.run).toBe(R1);
    const hp = by('HPSERIE01');
    expect(hp).toMatchObject({ brand: 'HP', model: 'Probook 445 G10', operationalStatus: 'ASIGNADO' });
    expect(hp.recovery).toEqual({ reason: 'No entregado' });
    expect(plan.findings.some((f) => f.code === 'DESVINCULADO_SIN_SERIE')).toBe(true);
    expect(plan.summary.recoveries).toBe(2);
  });

  it('devoluciones: equipo disponible con la persona anterior y los años de uso', () => {
    expect(by('5CD0404')).toMatchObject({ operationalStatus: 'DISPONIBLE', custodian: null, yearsInUse: 6, inventoryNumber: 'AF-100', physicalStatus: 'U' });
    expect(by('5CD0404').previous[0]).toMatchObject({ name: 'Fabiola Rojas', until: '2025-05-23' });
  });

  it('compras: orden de compra, proveedor y bienes (con y sin serie), con custodio por nombre del responsable', () => {
    expect(plan.acquisitions).toEqual([expect.objectContaining({ purchaseOrder: '1132470-103-SE23', supplier: 'COMERCIALIZADORA SP DIGITAL', supplierRun: '76.799.430-3', dispatchGuide: '26719', subsidy: 'P01', orderDate: null })]);
    expect(plan.findings.some((f) => f.code === 'FECHA_OC_ILEGIBLE')).toBe(true);
    expect(by('CN-030T0C-1')).toMatchObject({ category: 'MONITOR', purchaseValue: 252583, usefulLifeYears: 6, purchaseOrder: '1132470-103-SE23', operationalStatus: 'ASIGNADO' });
    expect(by('CN-030T0C-1').custodian?.name).toBe('Mauricio Casanova');
    const sinSerie = plan.assets.filter((a) => a.externalKey);
    expect(sinSerie.map((a) => a.category).sort()).toEqual(['MONITOR', 'TV']);
    expect(sinSerie[0].externalKey).toMatch(/^1132470-103-SE23:\d+:/);
  });

  it('tablets: categoría por la hoja o la columna Tipo; "EN TI" queda disponible', () => {
    expect(by('MM7J124X1J')).toMatchObject({ category: 'TABLET', operationalStatus: 'ASIGNADO' });
    expect(by('R5CX1')).toMatchObject({ category: 'TABLET', operationalStatus: 'DISPONIBLE', custodian: null });
  });

  it('Faltantes es informativa y DATOS se ignora; una hoja desconocida avisa', () => {
    expect(plan.findings.some((f) => f.code === 'FALTANTES_INFORMATIVA')).toBe(true);
    const p2 = planInventario([{ name: 'Otra cosa', rows: [['a']] }]);
    expect(p2.findings.map((f) => f.code)).toEqual(['HOJA_NO_RECONOCIDA']);
  });

  it('fechas', () => {
    expect(parseDate('13/12/2023')).toBe('2023-12-13');
    expect(parseDate('2024-03-07T00:00:00Z')).toBe('2024-03-07');
    expect(parseDate('31/02/2024')).toBeNull();
    expect(parseDate('13/1272023')).toBeNull();
  });
});
