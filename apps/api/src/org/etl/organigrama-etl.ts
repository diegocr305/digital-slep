/**
 * ETL del organigrama y la ficha laboral de los funcionarios (carga de Gestión de Personas).
 * Fuente: tres CSV exportados del sistema anterior; ver docs/organigrama.md.
 *   - funcionarios_rows*.csv  (manda: ficha laboral, unidad y jefatura)
 *   - area_usuarios_rows.csv  (solo para contrastar jefaturas; opcional)
 *   - rutas_aprobacion_rows.csv (aprobador de nivel 2 por unidad: define quién es responsable del centro de responsabilidad; opcional)
 * Función pura: no toca la base. El servicio aplica el plan con vista previa y todo o nada.
 */
import { RoleName, isValidRun, normalizeRun } from '@slep/shared';
import { maskRun } from '../../documents/signature-common';
import { parseCsv } from '../../users/csv';
import { ChainNode, findCycle, resolveChain } from '../hierarchy';

export interface PlannedUnit { code: string; name: string; kind: string; parentCode: string | null; /** RUN del responsable (ruta de aprobación de nivel 2) */ responsibleRun: string | null }
export interface PlannedPerson {
  line: number;
  run: string;
  fullName: string;
  email: string | null;
  position: string | null;
  extraPositions: string[];
  unitCode: string | null;
  managerRun: string | null;
  active: boolean;
  /** Roles que el ETL agrega (nunca quita roles existentes). */
  roles: RoleName[];
  isHead: boolean;
  gender: string | null;
  initials: string | null;
  employeeType: string | null;
  escalafon: string | null;
  legalStatus: string | null;
  grade: number | null;
  workdayHours: number | null;
  contractStart: string | null;
  contractEnd: string | null;
  bienniums: number | null;
  bienniumsDate: string | null;
  hrNotes: string | null;
  externalRrhhId: number | null;
  externalSimpleId: number | null;
}
export type Severity = 'error' | 'warning' | 'info';
export interface Finding { severity: Severity; code: string; message: string; run?: string }
export interface Plan {
  units: PlannedUnit[];
  people: PlannedPerson[];
  findings: Finding[];
  summary: { people: number; active: number; inactive: number; units: number; roots: number; errors: number; warnings: number };
}

/** Nombres oficiales de las unidades conocidas; el resto se deriva del código. */
const UNIT_NAMES: Record<string, { name: string; kind: string }> = {
  direccion: { name: 'Dirección Ejecutiva', kind: 'DIRECCION' },
  subdireccion_gestion_desarrollo_personas: { name: 'Subdirección de Gestión y Desarrollo de Personas', kind: 'SUBDIRECCION' },
  subdireccion_administracion_finanzas: { name: 'Subdirección de Administración y Finanzas', kind: 'SUBDIRECCION' },
  subdireccion_planificacion_control_gestion: { name: 'Subdirección de Planificación y Control de Gestión', kind: 'SUBDIRECCION' },
  subdireccion_apoyo_tecnico_pedagogico: { name: 'Subdirección de Apoyo Técnico Pedagógico', kind: 'SUBDIRECCION' },
  // Sin subdirección: área aislada cuya responsable es la aprobadora de su ruta (decisión de GDP).
  subdireccion_infraestructura_mantenimiento: { name: 'Infraestructura y Mantenimiento', kind: 'AREA' },
  area_juridica: { name: 'Área Jurídica', kind: 'AREA' },
  area_auditoria: { name: 'Área de Auditoría', kind: 'AREA' },
  area_comunicaciones: { name: 'Área de Comunicaciones', kind: 'AREA' },
  unidad_participacion_vinculacion_territorial: { name: 'Unidad de Participación y Vinculación Territorial', kind: 'UNIDAD' },
};
const ROOT_UNIT = 'direccion';

const small = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e']);
export function unitFromCode(code: string): { name: string; kind: string } {
  const known = UNIT_NAMES[code];
  if (known) return known;
  const words = code.split('_').map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)));
  const kind = code.startsWith('subdireccion') ? 'SUBDIRECCION' : code.startsWith('area') ? 'AREA' : code.startsWith('unidad') ? 'UNIDAD' : 'UNIDAD';
  return { name: words.join(' '), kind };
}

const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const orNull = (s: string | undefined) => clean(s) || null;
const upper = (s: string | undefined) => (clean(s) ? clean(s).toUpperCase() : null);
const int = (s: string | undefined) => (/^-?\d+$/.test(clean(s)) ? Number(clean(s)) : null);
const isoDate = (s: string | undefined) => (/^\d{4}-\d{2}-\d{2}/.test(clean(s)) ? clean(s).slice(0, 10) : null);
const bool = (s: string | undefined, fallback = true) => (clean(s) === '' ? fallback : ['true', 't', '1', 'si', 'sí'].includes(clean(s).toLowerCase()));

type Table = { header: string[]; rows: { line: number; cells: string[] }[] };
const cellOf = (t: Table) => (row: { cells: string[] }, name: string) => { const i = t.header.indexOf(name); return i >= 0 ? (row.cells[i] ?? '') : undefined; };

export function planOrganigrama(files: { funcionarios: string; areaUsuarios?: string; rutas?: string }): Plan {
  const findings: Finding[] = [];
  const add = (severity: Severity, code: string, message: string, run?: string) => findings.push({ severity, code, message, run: run ? maskRun(run) : undefined });

  const fun = parseCsv(files.funcionarios);
  const missing = ['rut', 'unidad_codigo'].filter((c) => !fun.header.includes(c));
  if (missing.length) throw new Error(`El archivo de funcionarios no tiene las columnas: ${missing.join(', ')}`);
  if (!fun.header.includes('nombre_completo') && !fun.header.includes('nombres')) throw new Error('El archivo de funcionarios no tiene nombre_completo ni nombres');
  const get = cellOf(fun);

  // ---------- personas ----------
  const byRun = new Map<string, PlannedPerson>();
  /** Jefatura tal como viene en el archivo (antes de reparar raíces o ciclos), para contrastar con area_usuarios. */
  const fileManager = new Map<string, string | null>();
  for (const row of fun.rows) {
    const rawRun = clean(get(row, 'rut'));
    if (!rawRun || !isValidRun(rawRun)) { add('error', 'RUN_INVALIDO', `Línea ${row.line}: RUN inválido o ausente`, rawRun); continue; }
    const run = normalizeRun(rawRun);
    if (byRun.has(run)) { add('error', 'RUN_DUPLICADO', `Línea ${row.line}: RUN repetido en el archivo`, run); continue; }
    const fullName = clean(get(row, 'nombre_completo')) || clean(`${get(row, 'nombres') ?? ''} ${get(row, 'apellido_paterno') ?? ''} ${get(row, 'apellido_materno') ?? ''}`);
    if (fullName.length < 3) { add('error', 'SIN_NOMBRE', `Línea ${row.line}: falta el nombre`, run); continue; }
    let email = clean(get(row, 'correo_electronico')).toLowerCase() || null;
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { add('warning', 'CORREO_INVALIDO', `Línea ${row.line}: correo inválido, se omite`, run); email = null; }
    let extra: string[] = [];
    const rawExtra = clean(get(row, 'cargos_adicionales'));
    if (rawExtra && rawExtra !== '[]') {
      try { const v = JSON.parse(rawExtra); extra = Array.isArray(v) ? v.map((x) => clean(String(x))).filter(Boolean) : []; } catch { add('warning', 'CARGOS_ADICIONALES', `Línea ${row.line}: cargos_adicionales no es una lista válida`, run); }
    }
    const unitCode = orNull(get(row, 'unidad_codigo'));
    if (!unitCode) add('warning', 'SIN_UNIDAD', `Línea ${row.line}: sin unidad`, run);
    const mgrRaw = clean(get(row, 'rut_jefatura'));
    let managerRun: string | null = null;
    if (mgrRaw) { if (isValidRun(mgrRaw)) managerRun = normalizeRun(mgrRaw); else add('error', 'JEFATURA_RUN_INVALIDO', `Línea ${row.line}: RUN de jefatura inválido`, run); }
    fileManager.set(run, managerRun);
    byRun.set(run, {
      line: row.line, run, fullName, email, position: orNull(get(row, 'cargo')), extraPositions: extra, unitCode, managerRun,
      active: bool(get(row, 'activo')), roles: ['FUNCIONARIO'], isHead: false,
      gender: orNull(get(row, 'genero')), initials: orNull(get(row, 'iniciales')), employeeType: upper(get(row, 'tipo_funcionario')),
      escalafon: upper(get(row, 'escalafon')), legalStatus: upper(get(row, 'calidad_juridica')), grade: int(get(row, 'grado')),
      workdayHours: int(get(row, 'jornada_horas')), contractStart: isoDate(get(row, 'inicio_contrato')), contractEnd: isoDate(get(row, 'termino_contrato')),
      bienniums: int(get(row, 'numero_bienios')), bienniumsDate: isoDate(get(row, 'fecha_bienios')), hrNotes: orNull(get(row, 'observaciones')),
      externalRrhhId: int(get(row, 'id_funcionario_rrhh')), externalSimpleId: int(get(row, 'simple_usuario_id')),
    });
  }
  const people = [...byRun.values()];

  // ---------- jefaturas ----------
  for (const p of people) {
    if (!p.managerRun) continue;
    if (p.managerRun === p.run) { add('error', 'JEFATURA_PROPIA', 'Es su propia jefatura; se quita', p.run); p.managerRun = null; continue; }
    const m = byRun.get(p.managerRun);
    if (!m) { add('warning', 'JEFATURA_FUERA_DEL_ARCHIVO', `Su jefatura (${maskRun(p.managerRun)}) no está en el archivo; debe existir ya en la plataforma`, p.run); continue; }
    if (p.active && !m.active) add('warning', 'JEFATURA_INACTIVA', `Su jefatura (${maskRun(m.run)}) figura inactiva`, p.run);
  }
  const managerOf = new Map(people.map((p) => [p.run, p.managerRun] as [string, string | null]));
  for (let guard = 0; guard < people.length; guard++) {
    const start = findCycle(managerOf);
    if (!start) break;
    add('error', 'CICLO_DE_JEFATURAS', 'Participa en un ciclo de jefaturas; se quita su jefatura', start);
    byRun.get(start)!.managerRun = null;
    managerOf.set(start, null);
  }

  // Una sola raíz: si hay varias entre los activos y exactamente una es el Director Ejecutivo, las demás dependen de él (decisión de GDP).
  const activeRoots = people.filter((p) => p.active && !p.managerRun);
  const directors = activeRoots.filter((p) => /DIRECTOR(A)? EJECUTIV/i.test(p.position ?? ''));
  if (activeRoots.length > 1) {
    if (directors.length === 1) {
      for (const r of activeRoots.filter((x) => x !== directors[0])) {
        r.managerRun = directors[0].run;
        add('info', 'RAIZ_ASIGNADA_A_DIRECTOR', `Sin jefatura en el archivo: se asigna al Director(a) Ejecutivo(a) (${maskRun(directors[0].run)})`, r.run);
      }
    } else add('warning', 'VARIAS_RAICES', `Hay ${activeRoots.length} personas activas sin jefatura y no se pudo identificar al Director Ejecutivo`);
  }

  // ---------- rutas de aprobación (responsable del centro de responsabilidad) ----------
  const routeApprover = new Map<string, string>();
  if (files.rutas) {
    const t = parseCsv(files.rutas); const g = cellOf(t);
    for (const row of t.rows) {
      const unit = clean(g(row, 'unidad_codigo')); const raw = clean(g(row, 'rut_aprobador_nivel_2'));
      if (!unit || !raw) continue;
      if (!isValidRun(raw) || !byRun.has(normalizeRun(raw))) { add('error', 'RUTA_APROBADOR', `La ruta de ${unit} nombra un aprobador que no está en el archivo de funcionarios`); continue; }
      routeApprover.set(unit, normalizeRun(raw));
    }
    for (const [unit, run] of routeApprover) {
      const a = byRun.get(run)!;
      const isDirector = a.unitCode === ROOT_UNIT || /DIRECTOR(A)? EJECUTIV/i.test(a.position ?? '');
      const role: RoleName = isDirector ? 'DIRECTOR_EJECUTIVO' : 'SUBDIRECTOR';
      if (!a.roles.includes(role)) a.roles.push(role);
      if (a.unitCode === unit) a.isHead = true;
      if (!a.active) add('warning', 'APROBADOR_INACTIVO', `El aprobador de ${unit} figura inactivo`, run);
    }
    // Responsable resultante de la jerarquía vs. ruta declarada
    const nodes = new Map<string, ChainNode>(people.map((p) => [p.run, { id: p.run, run: p.run, fullName: p.fullName, email: p.email, active: p.active, managerId: p.managerRun, roles: p.roles }]));
    const diff = new Map<string, number>();
    for (const p of people.filter((x) => x.active && x.unitCode && routeApprover.has(x.unitCode))) {
      if (routeApprover.get(p.unitCode!) === p.run) continue;
      const resp = resolveChain(p.run, nodes).responsible;
      if (resp?.run !== routeApprover.get(p.unitCode!)) diff.set(p.unitCode!, (diff.get(p.unitCode!) ?? 0) + 1);
    }
    for (const [unit, n] of diff) add('info', 'RUTA_DISTINTA_A_JERARQUIA', `${n} persona(s) de ${unitFromCode(unit).name} tendrían otro responsable si se dedujera solo de las jefaturas; manda el aprobador de la ruta`);
  } else add('info', 'SIN_RUTAS', 'No se cargó el archivo de rutas: no se asignan roles de subdirección ni Dirección Ejecutiva');

  // JEFATURA para quien tiene personas activas a cargo
  const bosses = new Set(people.filter((p) => p.active && p.managerRun).map((p) => p.managerRun!));
  for (const p of people) if (bosses.has(p.run) && !p.roles.includes('JEFATURA')) p.roles.push('JEFATURA');
  add('info', 'ROL_GDP_PENDIENTE', 'El rol de Gestión de Personas no viene en los archivos: asígnelo en Administración → Usuarios');

  // ---------- contraste con area_usuarios ----------
  if (files.areaUsuarios) {
    const t = parseCsv(files.areaUsuarios); const g = cellOf(t);
    const seen = new Set<string>(); let different = 0; let outside = 0;
    for (const row of t.rows) {
      const raw = clean(g(row, 'rut')); if (!raw || !isValidRun(raw)) continue;
      const run = normalizeRun(raw); seen.add(run);
      const p = byRun.get(run);
      if (!p) { outside++; continue; }
      const mgr = clean(g(row, 'rut_jefatura'));
      if ((mgr && isValidRun(mgr) ? normalizeRun(mgr) : null) !== (fileManager.get(run) ?? null)) different++;
    }
    if (different) add('warning', 'JEFATURA_DISTINTA_ENTRE_ARCHIVOS', `${different} persona(s) tienen una jefatura distinta en area_usuarios; se usa la de funcionarios`);
    if (outside) add('warning', 'EN_AREA_USUARIOS_SIN_FICHA', `${outside} persona(s) están en area_usuarios y no en funcionarios; no se cargan`);
    const without = people.filter((p) => p.active && !seen.has(p.run)).length;
    if (without) add('info', 'SIN_FILA_EN_AREA_USUARIOS', `${without} persona(s) activas no aparecen en area_usuarios`);
  }

  // ---------- unidades ----------
  const codes = new Set<string>([...people.map((p) => p.unitCode).filter((c): c is string => !!c), ...routeApprover.keys()]);
  const units: PlannedUnit[] = [...codes].sort().map((code) => {
    const u = unitFromCode(code);
    if (!UNIT_NAMES[code]) add('info', 'UNIDAD_NUEVA', `Unidad desconocida "${code}": se crea como "${u.name}"`);
    return { code, name: u.name, kind: u.kind, parentCode: code === ROOT_UNIT || !codes.has(ROOT_UNIT) ? null : ROOT_UNIT, responsibleRun: routeApprover.get(code) ?? null };
  });

  const active = people.filter((p) => p.active).length;
  return {
    units, people, findings,
    summary: {
      people: people.length, active, inactive: people.length - active, units: units.length,
      roots: people.filter((p) => p.active && !p.managerRun).length,
      errors: findings.filter((f) => f.severity === 'error').length, warnings: findings.filter((f) => f.severity === 'warning').length,
    },
  };
}
