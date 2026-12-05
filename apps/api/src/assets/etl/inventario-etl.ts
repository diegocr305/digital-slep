/**
 * ETL del inventario TI: lee la planilla "INVENTARIO EQUIPOS" (una pestaña por lote, devoluciones, desvinculados, compras...)
 * y arma un plan con UN registro por equipo (clave: número de serie), que el servicio aplica con vista previa y todo o nada.
 * Función pura: recibe las pestañas ya leídas (nombre + filas de texto), no toca la base ni el archivo.
 * Descripción de la planilla y reglas: docs/inventario-ti.md.
 */
import { isValidRun, normalizeRun } from '@slep/shared';

export interface SheetGrid { name: string; rows: string[][] }
export type Severity = 'error' | 'warning' | 'info';
export interface Finding { severity: Severity; code: string; message: string; ref?: string }

export interface PlannedPerson { run: string | null; name: string; email: string | null }
export interface PlannedAsset {
  key: string; // serie en mayúsculas, o clave de compra si no tiene serie
  serial: string | null;
  externalKey: string | null;
  category: 'NOTEBOOK' | 'TABLET' | 'MONITOR' | 'TV' | 'SERVIDOR' | 'OTRO';
  brand: string | null; model: string | null; color: string | null; hostname: string | null;
  physicalStatus: 'N' | 'U' | 'R' | 'D';
  operationalStatus: 'DISPONIBLE' | 'ASIGNADO' | 'NO_OPERATIVO';
  site: string | null; location: string | null; accessories: string | null; notes: string | null;
  inventoryNumber: string | null; deliveredAt: string | null; yearsInUse: number | null;
  purchaseOrder: string | null; purchaseValue: number | null; usefulLifeYears: number | null; accountCode: string | null; warranty: string | null;
  custodian: PlannedPerson | null;
  /** Personas que lo tuvieron antes (de más reciente a más antigua) con la fecha en que lo dejaron, si se conoce. */
  previous: (PlannedPerson & { until: string | null })[];
  /** Sigue en poder de una persona desvinculada. */
  recovery: { reason: string } | null;
  sources: string[];
}
export interface PlannedAcquisition {
  purchaseOrder: string; orderDate: string | null; supplier: string | null; supplierRun: string | null;
  dispatchGuide: string | null; dispatchDate: string | null; subsidy: string | null;
}
export interface InventarioPlan {
  assets: PlannedAsset[]; acquisitions: PlannedAcquisition[]; findings: Finding[];
  summary: { assets: number; withCustodian: number; available: number; recoveries: number; acquisitions: number; sheets: Record<string, number>; errors: number; warnings: number };
}

// ---------- utilidades ----------
export const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const orNull = (s: string | undefined) => clean(s) || null;
const HOSTNAME = /^SLEP\d{2}-[A-Z0-9]+$/;

/** "13/12/2023", "13-12-2023" o "2023-12-13" -> AAAA-MM-DD; null si no es una fecha válida. */
export function parseDate(raw: string | undefined): string | null {
  const s = clean(raw);
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (r) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s))) [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && y < 2100 && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
}
const dmy = (day: string | undefined, month: string | undefined, year: string | undefined) => parseDate(`${clean(day)}/${clean(month)}/${clean(year)}`);
const money = (s: string | undefined) => { const v = clean(s).replace(/[$.\s]/g, '').replace(',', '.'); return /^\d+(\.\d+)?$/.test(v) ? Number(v) : null; };
const int = (s: string | undefined) => (/^\d+$/.test(clean(s)) ? Number(clean(s)) : null);

type Table = { head: string[]; rows: { line: number; cells: string[] }[] };
/** Encuentra la fila de encabezados entre las 3 primeras (la primera puede ser un rótulo, como "FECHA ENTREGA"). */
function table(sheet: SheetGrid, needle: RegExp): Table | null {
  for (let i = 0; i < Math.min(3, sheet.rows.length); i++) {
    const cells = sheet.rows[i];
    if (cells.filter((c) => clean(c)).length >= 4 && cells.some((c) => needle.test(slug(c)))) {
      return { head: cells.map(slug), rows: sheet.rows.slice(i + 1).map((c, k) => ({ line: i + k + 2, cells: c })).filter((r) => r.cells.some((c) => clean(c))) };
    }
  }
  return null;
}
const col = (t: Table, r: { cells: string[] }, re: RegExp) => { const i = t.head.findIndex((h) => re.test(h)); return i >= 0 ? clean(r.cells[i]) : ''; };
const colLast = (t: Table, r: { cells: string[] }, re: RegExp) => { const i = t.head.map((h, k) => (re.test(h) ? k : -1)).filter((k) => k >= 0).pop(); return i !== undefined ? clean(r.cells[i]) : ''; };

const physical = (v: string): PlannedAsset['physicalStatus'] | null => {
  const s = slug(v);
  if (s === 'nuevo') return 'N'; if (s === 'usado') return 'U'; if (s === 'reacondicionado' || s === 'potenciado') return 'R'; if (s === 'defectuoso' || s === 'danado') return 'D';
  return null;
};
const categoryOf = (s: string): PlannedAsset['category'] => {
  const v = slug(s);
  if (/tablet|ipad/.test(v)) return 'TABLET'; if (/monitor/.test(v)) return 'MONITOR'; if (/tv|televis/.test(v)) return 'TV'; if (/server|servidor/.test(v)) return 'SERVIDOR';
  if (/notebook|laptop|portatil|computador/.test(v) || v === '') return 'NOTEBOOK'; return 'OTRO';
};
/** Nombres de la columna "Nombre" que no son personas: equipos libres o de un área. */
const NOT_A_PERSON = /^(disponible|practica ti|uatp|robot.*|ti|bodega)$/;
const person = (name: string, run: string, email: string): PlannedPerson | null => {
  const n = clean(name);
  if (!n || NOT_A_PERSON.test(slug(n))) return null;
  return { run: run && isValidRun(run) ? normalizeRun(run) : null, name: n, email: clean(email).toLowerCase() || null };
};

const blank = (): PlannedAsset => ({
  // category y physicalStatus quedan sin definir hasta el final: así la primera pestaña que los informa los fija (ver finalize).
  key: '', serial: null, externalKey: null, category: undefined as unknown as PlannedAsset['category'], brand: null, model: null, color: null, hostname: null, physicalStatus: undefined as unknown as PlannedAsset['physicalStatus'], operationalStatus: 'DISPONIBLE',
  site: null, location: null, accessories: null, notes: null, inventoryNumber: null, deliveredAt: null, yearsInUse: null,
  purchaseOrder: null, purchaseValue: null, usefulLifeYears: null, accountCode: null, warranty: null, custodian: null, previous: [], recovery: null, sources: [],
});
/** Rellena solo lo que falta: la primera pestaña que informa un dato lo fija. */
function fill(a: PlannedAsset, b: Partial<PlannedAsset>) {
  for (const [k, v] of Object.entries(b) as [keyof PlannedAsset, unknown][]) {
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
    if (k === 'previous' || k === 'sources') continue;
    if ((a[k] == null || a[k] === '') ) (a as unknown as Record<string, unknown>)[k] = v;
  }
}

export function planInventario(sheets: SheetGrid[]): InventarioPlan {
  const findings: Finding[] = [];
  const add = (severity: Severity, code: string, message: string, ref?: string) => findings.push({ severity, code, message, ref });
  const byKey = new Map<string, PlannedAsset>();
  const acquisitions = new Map<string, PlannedAcquisition>();
  const sheetCount: Record<string, number> = {};
  const get = (key: string, sheet: string) => { let a = byKey.get(key); if (!a) { a = blank(); a.key = key; byKey.set(key, a); } if (!a.sources.includes(sheet)) a.sources.push(sheet); return a; };
  const later: (() => void)[] = []; // desvinculados se aplican al final: mandan sobre la custodia

  const ordered = [...sheets].sort((x, y) => rank(x.name) - rank(y.name));
  for (const sheet of ordered) {
    const kind = kindOf(sheet.name);
    if (kind === 'ignorar') continue;
    if (kind === 'faltantes') { add('info', 'FALTANTES_INFORMATIVA', `La pestaña "${sheet.name}" es un seguimiento manual (${Math.max(0, sheet.rows.length - 1)} filas): no se importa; el estado de cada equipo se deduce de sus asignaciones.`); continue; }
    if (kind === 'desconocida') { add('warning', 'HOJA_NO_RECONOCIDA', `La pestaña "${sheet.name}" no se reconoce y no se importa.`); continue; }

    if (kind === 'compras') { compras(sheet); continue; }
    const t = table(sheet, /^(serie|marca|nombre|tipo)$/);
    if (!t) { add('warning', 'SIN_ENCABEZADO', `La pestaña "${sheet.name}" no tiene encabezados reconocibles.`); continue; }
    sheetCount[sheet.name] = 0;
    const seen = new Set<string>();

    for (const r of t.rows) {
      const ref = `${sheet.name}, fila ${r.line}`;
      if (kind === 'desvinculados') {
        const serial = col(t, r, /^serie$/).toUpperCase().replace(/\s+/g, '');
        const p = person(col(t, r, /^nombre$/), col(t, r, /^rut$/), col(t, r, /^mail$/));
        if (!serial) { add('warning', 'DESVINCULADO_SIN_SERIE', `Sin número de serie (${col(t, r, /^equipo$/) || 'equipo sin descripción'}); no se puede abrir el caso.`, ref); continue; }
        if (!p) continue;
        const equipo = col(t, r, /^equipo$/); const reason = colLast(t, r, /^estado$/) || 'No devuelto';
        later.push(() => {
          const a = get(serial, sheet.name); sheetCount[sheet.name]++;
          if (!a.serial) { a.serial = serial; const [brand, ...model] = equipo.split(' '); fill(a, { brand: brand || null, model: model.join(' ') || null, category: categoryOf(equipo) }); }
          if (a.custodian && a.custodian.run && p.run && a.custodian.run !== p.run) a.previous.unshift({ ...a.custodian, until: null });
          a.custodian = p; a.operationalStatus = 'ASIGNADO'; a.recovery = { reason };
          fill(a, { notes: orNull(col(t, r, /^observacion/)) });
        });
        continue;
      }

      const serial = col(t, r, /^serie$/).toUpperCase().replace(/\s+/g, '');
      if (!serial) { add('warning', 'SIN_SERIE', 'Fila sin número de serie: no se importa.', ref); continue; }
      if (seen.has(serial)) { add('warning', 'SERIE_REPETIDA_EN_HOJA', `El número de serie ${serial} está repetido en la misma pestaña; se usa la primera fila.`, ref); continue; }
      seen.add(serial);
      const a = get(serial, sheet.name); a.serial = serial; sheetCount[sheet.name]++;

      const hostname = col(t, r, /^nombre equipo$/).toUpperCase();
      if (hostname && !HOSTNAME.test(hostname)) add('warning', 'NOMBRE_EQUIPO_FUERA_DE_PATRON', `El nombre de equipo "${hostname}" no sigue el patrón SLEP##-INICIALAPELLIDO.`, ref);
      const states = t.head.map((h, i) => (h === 'estado' ? clean(r.cells[i]) : '')).filter(Boolean);
      const phys = states.map(physical).find((x) => x) ?? null;
      const oper = states.find((s) => !physical(s)) ?? '';
      const tipo = col(t, r, /^tipo$/) || (slug(sheet.name) === 'tablets' ? 'tablet' : 'notebook'); // las hojas por lote (Lenovo, HP...) son de notebooks salvo que traigan la columna Tipo
      const nameCell = col(t, r, /^nombre$/);
      const custodian = kind === 'vigentes' ? person(nameCell, col(t, r, /^rut$/), col(t, r, /^mail$/)) : null;
      const prev = person(col(t, r, /^usuario anterior$/), '', '');
      const date = dmy(col(t, r, /^dia$/), col(t, r, /^mes$/), col(t, r, /^ano$/));
      const damaged = /danado/.test(slug(oper));
      const inTI = /^en ti$/.test(slug(oper)) || slug(nameCell) === 'disponible';

      const partial: Partial<PlannedAsset> = {
        category: categoryOf(tipo), brand: orNull(col(t, r, /^marca$/)), model: orNull(col(t, r, /^modelo$/)), color: orNull(col(t, r, /^color$/)), hostname: hostname || null,
        physicalStatus: damaged ? 'D' : phys ?? undefined, site: orNull(col(t, r, /^establecimiento$/)),
        location: orNull(col(t, r, /^ubicacion$/)) ?? (nameCell && !custodian && !/^disponible$/.test(slug(nameCell)) ? clean(nameCell) : null),
        accessories: orNull(col(t, r, /^observaciones$/)), inventoryNumber: orNull(col(t, r, /^activo fijo$/)), yearsInUse: int(col(t, r, /^anos uso$/)),
      };
      fill(a, partial);

      if (kind === 'vigentes') {
        if (custodian) { a.custodian = custodian; a.operationalStatus = damaged ? 'NO_OPERATIVO' : inTI ? 'DISPONIBLE' : 'ASIGNADO'; a.deliveredAt = a.deliveredAt ?? date; }
        else { a.operationalStatus = damaged ? 'NO_OPERATIVO' : 'DISPONIBLE'; if (nameCell && !inTI) a.notes = a.notes ?? `Sin custodio individual: ${clean(nameCell)}`; }
        if (inTI && custodian) a.custodian = null;
        if (!custodian && !nameCell) add('info', 'SIN_CUSTODIO', 'Sin persona asignada: queda disponible.', ref);
        if (prev && (!custodian || prev.name.toLowerCase() !== custodian.name.toLowerCase())) a.previous.push({ ...prev, until: date });
        if (nameCell && !custodian && !NOT_A_PERSON.test(slug(nameCell))) add('warning', 'CUSTODIO_INVALIDO', `"${nameCell}" no parece una persona.`, ref);
      } else {
        // devoluciones y equipos antiguos: el equipo ya no está con esa persona
        const who = person(nameCell, col(t, r, /^rut$/), col(t, r, /^mail$/));
        if (!a.custodian) a.operationalStatus = a.operationalStatus === 'NO_OPERATIVO' ? 'NO_OPERATIVO' : 'DISPONIBLE';
        if (who) a.previous.push({ ...who, until: date });
        fill(a, { notes: orNull(col(t, r, /^observaciones$/)), location: orNull(col(t, r, /^observaciones$/)) });
      }
    }
  }
  for (const f of later) f();

  // ---------- compras: hoja con bloque de datos de la OC y tabla de bienes ----------
  function compras(sheet: SheetGrid) {
    const headerRow = sheet.rows.findIndex((c) => c.some((x) => slug(x) === 'descripcion del bien'));
    if (headerRow < 0) { add('warning', 'SIN_ENCABEZADO', `La pestaña "${sheet.name}" no tiene la tabla de bienes.`); return; }
    const meta = (label: RegExp) => { for (const c of sheet.rows.slice(0, headerRow)) { const i = c.findIndex((x) => label.test(slug(x))); if (i >= 0) return clean(c.slice(i + 1).find((x) => clean(x)) ?? ''); } return ''; };
    const po = meta(/^orden de compra$/);
    if (po) {
      acquisitions.set(po, {
        purchaseOrder: po, orderDate: parseDate(meta(/^fecha oc$/)), supplier: orNull(meta(/^nombre proveedor$/)), supplierRun: orNull(meta(/^rut$/)),
        dispatchGuide: orNull(meta(/guia despacho$/)), dispatchDate: parseDate(meta(/^fecha guia/)), subsidy: orNull(meta(/^subvencion$/)),
      });
      if (!parseDate(meta(/^fecha oc$/)) && meta(/^fecha oc$/)) add('info', 'FECHA_OC_ILEGIBLE', `La fecha de la orden de compra "${meta(/^fecha oc$/)}" no se puede leer; se deja vacía.`);
    } else add('warning', 'COMPRA_SIN_OC', 'La pestaña de bienes no indica la orden de compra.');
    const head = sheet.rows[headerRow].map(slug); sheetCount[sheet.name] = 0;
    for (const [k, cells] of sheet.rows.slice(headerRow + 1).entries()) {
      if (!cells.some((x) => clean(x))) continue;
      const g = (re: RegExp) => { const i = head.findIndex((h) => re.test(h)); return i >= 0 ? clean(cells[i]) : ''; };
      const descr = g(/^descripcion del bien$/); if (!descr) continue;
      const ref = `${sheet.name}, fila ${headerRow + k + 2}`;
      const serial = g(/^serie$/).toUpperCase().replace(/\s+/g, '');
      const key = serial || `${po || 'SIN-OC'}:${g(/^numero$/) || k + 1}:${slug(descr).replace(/ /g, '-')}`;
      const a = get(key, sheet.name); sheetCount[sheet.name]++;
      if (serial) a.serial = serial; else { a.externalKey = key; add('info', 'SIN_SERIE_EN_COMPRA', `Bien sin número de serie (${descr}); se identifica por la orden de compra.`, ref); }
      const who = person(g(/^responsable$/), '', '');
      fill(a, {
        category: categoryOf(descr), brand: orNull(g(/^marca$/)), model: orNull(g(/^modelo$/)), color: orNull(g(/^color$/)), physicalStatus: physical(g(/^estado$/)) ?? undefined,
        site: orNull(g(/^establecimiento$/)), location: orNull(g(/^ubicacion$/)), accessories: orNull(g(/^caracteristicas$/)),
        purchaseOrder: po || null, purchaseValue: money(g(/^valor$/)), usefulLifeYears: int(g(/^vida util$/)), accountCode: orNull(g(/^cuenta cont/)), warranty: orNull(g(/^garantia$/)),
      });
      if (who && !a.custodian) { a.custodian = who; a.operationalStatus = 'ASIGNADO'; }
    }
  }

  const assets = [...byKey.values()];
  // un equipo asignado debe tener persona; sin ella queda disponible
  for (const a of assets) {
    if (a.operationalStatus === 'ASIGNADO' && !a.custodian) a.operationalStatus = 'DISPONIBLE';
    a.category ??= 'NOTEBOOK';
    a.physicalStatus ??= 'U';
  }
  return {
    assets, acquisitions: [...acquisitions.values()], findings,
    summary: {
      assets: assets.length, withCustodian: assets.filter((a) => a.custodian).length, available: assets.filter((a) => !a.custodian).length,
      recoveries: assets.filter((a) => a.recovery).length, acquisitions: acquisitions.size, sheets: sheetCount,
      errors: findings.filter((f) => f.severity === 'error').length, warnings: findings.filter((f) => f.severity === 'warning').length,
    },
  };
}

type Kind = 'vigentes' | 'antiguos' | 'devoluciones' | 'desvinculados' | 'faltantes' | 'compras' | 'ignorar' | 'desconocida';
export function kindOf(name: string): Kind {
  const s = slug(name);
  if (/^(lenovo|hp|dell|acer|asus|apple)/.test(s) || s === 'tablets' || s === 'notebooks' || s === 'computadores') return 'vigentes';
  if (s === 'equipos antiguos') return 'antiguos';
  if (s === 'devoluciones') return 'devoluciones';
  if (s === 'desvinculado' || s === 'desvinculados') return 'desvinculados';
  if (s === 'faltantes') return 'faltantes';
  if (s === 'monitores y otros' || s === 'compras') return 'compras';
  if (s === 'datos') return 'ignorar';
  return 'desconocida';
}
/** Orden de lectura: primero lo vigente, luego devoluciones y antiguos, luego compras (completan datos), al final desvinculados. */
const rank = (name: string) => ({ vigentes: 0, devoluciones: 1, antiguos: 2, compras: 3, desvinculados: 4, faltantes: 5, ignorar: 6, desconocida: 7 }[kindOf(name)]);
