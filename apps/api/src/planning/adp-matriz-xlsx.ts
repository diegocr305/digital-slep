/**
 * Lee la matriz de monitoreo del ADP II (Excel que entrega Planificación, hoja «CONVENIO») y la deja en el formato de adp-matriz.ts.
 * No usa ExcelJS: el Excel exportado desde Google Sheets no lo abre, así que se lee el XML del .xlsx directamente.
 * Cada fila de la hoja es un medio de verificación de un indicador; los datos del indicador se repiten en sus filas y el ID
 * (por ejemplo SGDP-2026-I1) es la clave. Los medios que aplican a varios años («1, 2, 3») se separan por año.
 */
import JSZip from 'jszip';
import { Matriz } from './adp-matriz';

const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#10;/g, '\n').replace(/&#13;/g, '').replace(/&amp;/g, '&');
const colIndex = (ref: string) => ref.replace(/\d+/g, '').split('').reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const T = (name: string) => `(?:x:|)${name}`;
const MAX_ROWS = 2000;

export class MatrizFormatError extends Error {}

export async function parseMatrizXlsx(buffer: Buffer): Promise<{ matriz: Matriz; problems: string[] }> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(buffer); } catch { throw new MatrizFormatError('El archivo no es un Excel (.xlsx) válido.'); }
  const text = async (p: string) => (zip.file(p) ? zip.file(p)!.async('string') : null);
  const wb = await text('xl/workbook.xml');
  const rels = await text('xl/_rels/workbook.xml.rels');
  if (!wb || !rels) throw new MatrizFormatError('El archivo no es un Excel (.xlsx) válido.');
  const sheets = [...wb.matchAll(new RegExp(`<${T('sheet')}\\s[^>]*?name="([^"]+)"[^>]*?r:id="([^"]+)"`, 'g'))].map((m) => ({ name: unesc(m[1]), rid: m[2] }));
  const sheet = sheets.find((s) => /^convenio$/i.test(s.name)) ?? sheets[0];
  if (!sheet) throw new MatrizFormatError('El Excel no tiene hojas.');
  const rel = rels.match(new RegExp(`<Relationship [^>]*Id="${sheet.rid}"[^>]*>`));
  const target = rel?.[0].match(/Target="([^"]+)"/)?.[1];
  if (!target) throw new MatrizFormatError('No se encontró la hoja del convenio.');
  const xml = await text('xl/' + target.replace(/^\/?(xl\/)?/, ''));
  if (!xml) throw new MatrizFormatError('No se pudo leer la hoja del convenio.');
  const shared: string[] = [];
  const ss = await text('xl/sharedStrings.xml');
  if (ss) for (const m of ss.matchAll(new RegExp(`<${T('si')}>([\\s\\S]*?)</${T('si')}>`, 'g'))) shared.push(unesc([...m[1].matchAll(new RegExp(`<${T('t')}[^>]*>([\\s\\S]*?)</${T('t')}>`, 'g'))].map((x) => x[1]).join('')));

  const rows: string[][] = [];
  for (const rm of xml.matchAll(new RegExp(`<${T('row')}\\b[^>]*>([\\s\\S]*?)</${T('row')}>`, 'g'))) {
    if (rows.length > MAX_ROWS) throw new MatrizFormatError('La hoja tiene demasiadas filas.');
    const r: string[] = [];
    for (const c of rm[1].matchAll(new RegExp(`<${T('c')}\\s+r="([A-Z]+\\d+)"([^>]*?)(?:/>|>([\\s\\S]*?)</${T('c')}>)`, 'g'))) {
      const body = c[3] ?? '';
      const type = c[2].match(/\bt="([^"]+)"/)?.[1];
      const v = body.match(new RegExp(`<${T('v')}>([\\s\\S]*?)</${T('v')}>`))?.[1];
      const inline = [...body.matchAll(new RegExp(`<${T('t')}[^>]*>([\\s\\S]*?)</${T('t')}>`, 'g'))].map((x) => x[1]).join('');
      r[colIndex(c[1])] = String(type === 's' && v !== undefined ? shared[Number(v)] : type === 'inlineStr' ? unesc(inline) : v !== undefined ? unesc(v) : '').trim();
    }
    rows.push(r);
  }
  if (rows.length < 2) throw new MatrizFormatError('La hoja no tiene filas de datos.');
  const head = rows[0].map(norm);
  const idx = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const C = {
    directivo: idx('directivo a', 'directivo'), cargo: idx('cargo'), inicio: idx('fecha de inicio'), termino: idx('fecha de termino'), resolucion: idx('resolucion vigente'),
    id: idx('id indicador'), objetivo: idx('objetivo'), indicador: idx('indicador'), formula: idx('formula del convenio firmado'), m1: idx('meta ano 1'), m2: idx('meta ano 2'), m3: idx('meta ano 3'),
    pond: idx('ponderacion indicador una vez'), supuestos: idx('supuestos'), nverif: idx('n verificador'), medio: idx('medio de verificacion'), anios: idx('anos de gestion en que aplica'),
    nota: idx('nota tecnica del indicador'), c1: idx('condicion meta ano 1'), c2: idx('condicion meta ano 2'), c3: idx('condicion meta ano 3'), estado: idx('estado de la correccion'),
    formulaCorr: idx('formula corregida comunicada'), inicioCorr: idx('inicio propuesto en correccion'), terminoCorr: idx('termino propuesto en correccion'), obs: idx('observaciones del convenio'),
    firmado: idx('convenio firmado'), remitida: idx('correccion remitida'),
  };
  const required = ['id', 'indicador', 'm1', 'medio', 'anios'] as const;
  const missing = required.filter((k) => C[k] < 0);
  if (missing.length) throw new MatrizFormatError(`Faltan columnas obligatorias en la hoja «${sheet.name}»: ${missing.join(', ')}.`);
  const get = (r: string[], k: keyof typeof C) => (C[k] < 0 ? '' : r[C[k]] ?? '');
  const dateOf = (s: string) => {
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    const n = Number(s);
    return Number.isFinite(n) && n > 20000 ? new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10) : '';
  };
  const numOf = (s: string) => { const n = Number(s.replace(',', '.')); return s.trim() === '' || !Number.isFinite(n) ? null : n; };
  const yearsOf = (s: string) => s.split(/[,;y]/).map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);

  type Cv = Matriz['convenios'][number];
  const convenios = new Map<string, Cv>();
  const problems: string[] = [];
  for (const r of rows.slice(1)) {
    const id = get(r, 'id');
    if (!id) continue;
    const prefix = id.replace(/-I\d+$/i, '');
    if (!convenios.has(prefix)) {
      convenios.set(prefix, {
        clave: prefix, directivo: get(r, 'directivo'), cargo: get(r, 'cargo'), inicio: dateOf(get(r, 'inicio')), termino: dateOf(get(r, 'termino')), resolucion: get(r, 'resolucion'),
        convenioFirmado: get(r, 'firmado'), observaciones: get(r, 'obs'),
        correccion: { estado: get(r, 'estado'), remitida: get(r, 'remitida'), inicioPropuesto: dateOf(get(r, 'inicioCorr')), terminoPropuesto: dateOf(get(r, 'terminoCorr')) }, indicadores: [],
      });
    }
    const cv = convenios.get(prefix)!;
    let ind = cv.indicadores.find((i) => i.id === id);
    if (!ind) {
      ind = { id, objetivo: get(r, 'objetivo'), nombre: get(r, 'indicador'), formula: get(r, 'formula'), formulaCorregida: '', metas: [get(r, 'm1'), get(r, 'm2'), get(r, 'm3')].map(numOf), ponderacion: null, supuestos: get(r, 'supuestos'), notaTecnica: '', condiciones: [get(r, 'c1'), get(r, 'c2'), get(r, 'c3')], medios: [] };
      cv.indicadores.push(ind);
    }
    const w = numOf(get(r, 'pond')); if (w !== null && ind.ponderacion === null) ind.ponderacion = w;
    if (!ind.notaTecnica && get(r, 'nota')) ind.notaTecnica = get(r, 'nota');
    if (!ind.formulaCorregida && get(r, 'formulaCorr')) ind.formulaCorregida = get(r, 'formulaCorr');
    const years = yearsOf(get(r, 'anios'));
    if (!get(r, 'medio')) problems.push(`${id}: una fila no tiene medio de verificación.`);
    else if (!years.length) problems.push(`${id}: el medio «${get(r, 'medio').slice(0, 50)}» no indica los años de gestión.`);
    else ind.medios.push({ n: Number(get(r, 'nverif')) || ind.medios.length + 1, nombre: get(r, 'medio'), anios: years });
  }
  for (const cv of convenios.values()) {
    for (const i of cv.indicadores) {
      if (i.ponderacion === null) problems.push(`${i.id}: sin ponderación.`);
      if (i.metas.some((m) => m === null)) problems.push(`${i.id}: falta alguna meta anual.`);
      const years = Math.max(i.metas.length, ...i.medios.flatMap((m) => m.anios), 1);
      for (let y = 1; y <= years; y++) if (!i.medios.some((m) => m.anios.includes(y))) problems.push(`${i.id}: el año ${y} no tiene medios de verificación.`);
    }
  }
  if (!convenios.size) throw new MatrizFormatError('La hoja no trae indicadores (columna «ID indicador» vacía).');
  return { matriz: { convenios: [...convenios.values()] }, problems };
}
