import { isValidRun, normalizeRun } from '@slep/shared';
import { parseCsv } from '../../users/csv';
import type { Finding } from '../../assets/etl/inventario-etl';

export interface PlannedSchool { rbd: string; name: string; address: string | null }
export interface PlannedDirector { rbd: string; run: string; name: string; email: string | null; phone: string | null }
export interface DirectorioPlan {
  schools: PlannedSchool[]; directors: PlannedDirector[]; findings: Finding[];
  summary: { schools: number; directors: number; errors: number; warnings: number };
}

const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const INSTITUTIONAL = /@slepvalparaiso\.cl$/i;
const slugName = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Planifica la carga del directorio de establecimientos y directores (CSV con RBD, Establecimiento, Director, RUT,
 * Email Institucional, Celular, Dirección). Detecta duplicados, RUN inválidos, correos no institucionales y teléfonos raros.
 * No toca la base: el servicio compara con lo existente.
 */
export function planDirectorio(csv: string): DirectorioPlan {
  const findings: Finding[] = [];
  const add = (severity: Finding['severity'], code: string, message: string, ref?: string) => findings.push({ severity, code, message, ref });
  const { header, rows } = parseCsv(csv);
  const idx = (re: RegExp) => header.findIndex((h) => re.test(h));
  const c = { rbd: idx(/^rbd$/), name: idx(/^establecimiento/), dir: idx(/^director/), run: idx(/^(rut|run)$/), mail: idx(/^(email|correo)/), phone: idx(/^(celular|telefono)/), addr: idx(/^direccion/) };
  const missing = (['rbd', 'name', 'dir', 'run'] as const).filter((k) => c[k] < 0);
  if (missing.length) {
    add('error', 'COLUMNAS_FALTANTES', `Faltan columnas obligatorias: ${missing.map((m) => ({ rbd: 'RBD', name: 'Establecimiento', dir: 'Director', run: 'RUT' })[m]).join(', ')}.`);
    return { schools: [], directors: [], findings, summary: { schools: 0, directors: 0, errors: 1, warnings: 0 } };
  }
  const get = (cells: string[], i: number) => (i >= 0 ? clean(cells[i]) : '');
  const schools = new Map<string, PlannedSchool>();
  const directors = new Map<string, PlannedDirector>();
  const byRun = new Map<string, string[]>();
  for (const r of rows) {
    const rbd = get(r.cells, c.rbd);
    const name = get(r.cells, c.name);
    const ref = `línea ${r.line}${rbd ? `, RBD ${rbd}` : ''}`;
    if (!/^\d{1,7}$/.test(rbd)) { add('warning', 'RBD_INVALIDO', `RBD vacío o no numérico en "${name || 'sin nombre'}": fila omitida.`, ref); continue; }
    if (!name) { add('warning', 'ESTABLECIMIENTO_SIN_NOMBRE', 'Fila sin nombre de establecimiento: omitida.', ref); continue; }
    const run = get(r.cells, c.run);
    const dirName = get(r.cells, c.dir);
    if (/^subrogante/i.test(get(r.cells, c.addr))) {
      add('info', 'DIRECTOR_SUBROGANTE', `${name}: ${dirName || 'sin nombre'} figura como director/a subrogante. El directorio guarda un titular por establecimiento: habilite a la persona subrogante con esta misma planilla en Mesa de ayuda, Administrar, Establecimientos.`, ref);
      continue;
    }
    if (schools.has(rbd)) {
      const first = schools.get(rbd)!;
      const same = slugName(first.name) === slugName(name) && slugName(directors.get(rbd)?.name ?? '') === slugName(dirName);
      add('warning', 'RBD_REPETIDO', `El RBD ${rbd} aparece más de una vez${same ? ' con los mismos datos' : ' con datos distintos'}. Se usa la primera fila.`, ref);
      continue;
    }
    schools.set(rbd, { rbd, name, address: get(r.cells, c.addr) || null });
    if (!dirName && !run) { add('warning', 'SIN_DIRECTOR', `${name}: sin director en el directorio.`, ref); continue; }
    if (!run || !isValidRun(run)) { add('warning', 'RUN_INVALIDO', `${name}: el RUT del director no es válido; se carga el establecimiento sin director.`, ref); continue; }
    const email = get(r.cells, c.mail).toLowerCase() || null;
    if (!email) add('warning', 'SIN_CORREO', `${name}: el director no tiene correo.`, ref);
    else if (!INSTITUTIONAL.test(email)) add('warning', 'CORREO_NO_INSTITUCIONAL', `${name}: el correo del director no es @slepvalparaiso.cl.`, ref);
    const phoneRaw = get(r.cells, c.phone).replace(/[\s()+-]/g, '');
    const one = /^(?:56)?(9\d{8})$/.exec(phoneRaw);
    const two = /^(9\d{8})(9\d{8})$/.exec(phoneRaw);
    const phone = one?.[1] ?? two?.[1] ?? null;
    if (two) add('info', 'DOS_CELULARES', `${name}: trae dos celulares; se carga el primero.`, ref);
    else if (phoneRaw && !phone) add('info', 'CELULAR_NO_ESTANDAR', `${name}: el celular "${get(r.cells, c.phone)}" no tiene 9 dígitos; no se carga.`, ref);
    const nrun = normalizeRun(run);
    directors.set(rbd, { rbd, run: nrun, name: dirName, email, phone });
    byRun.set(nrun, [...(byRun.get(nrun) ?? []), name]);
  }
  for (const names of byRun.values()) if (names.length > 1) add('warning', 'DIRECTOR_EN_VARIOS', `Un mismo director figura en ${names.length} establecimientos: ${names.join('; ')}.`);
  const summary = {
    schools: schools.size, directors: directors.size,
    errors: findings.filter((f) => f.severity === 'error').length, warnings: findings.filter((f) => f.severity === 'warning').length,
  };
  return { schools: [...schools.values()], directors: [...directors.values()], findings, summary };
}
