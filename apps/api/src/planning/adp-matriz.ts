/**
 * Carga de la matriz de monitoreo del ADP II (la entrega Planificación en Excel; tools/planificacion/adp-matriz.cjs la deja normalizada)
 * sobre los convenios que ya están en la plataforma. La matriz es la fuente de metas por año, ponderaciones, condiciones, notas técnicas,
 * supuestos y medios de verificación por año. Rige el convenio firmado y formalizado: la corrección remitida queda como antecedente
 * (fórmula corregida, fechas propuestas), sin cambiar lo que se evalúa. Repetirlo no duplica nada.
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';

const num = z.number().finite().nullable();
const indicator = z.object({
  id: z.string().min(1), objetivo: z.string().default(''), nombre: z.string().default(''), formula: z.string().default(''), formulaCorregida: z.string().default(''),
  metas: z.array(num).default([]), ponderacion: num.default(null), supuestos: z.string().default(''), notaTecnica: z.string().default(''), condiciones: z.array(z.string()).default([]),
  medios: z.array(z.object({ n: z.number().int().optional(), nombre: z.string().min(1), anios: z.array(z.number().int().min(1)).min(1) })).default([]),
});
export const matrizSchema = z.object({
  convenios: z.array(z.object({
    clave: z.string(), directivo: z.string().default(''), cargo: z.string().default(''), inicio: z.string().default(''), termino: z.string().default(''), resolucion: z.string().default(''),
    convenioFirmado: z.string().default(''), observaciones: z.string().default(''),
    correccion: z.object({ estado: z.string().default(''), remitida: z.string().default(''), inicioPropuesto: z.string().default(''), terminoPropuesto: z.string().default('') }).default({ estado: '', remitida: '', inicioPropuesto: '', terminoPropuesto: '' }),
    indicadores: z.array(indicator),
  })),
});
export type Matriz = z.infer<typeof matrizSchema>;
export type MatrizLine = { level: 'ok' | 'info' | 'warn' | 'error'; text: string };

/** 0,3 -> 30; 30 -> 30. Los porcentajes de la matriz vienen como fracción. */
export const pct = (v: number) => Math.round((v <= 1 ? v * 100 : v) * 100) / 100;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const stable = (v: unknown): string => (Array.isArray(v) ? `[${v.map(stable).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `:${stable((v as Record<string, unknown>)[k])}`).join(',')}}` : JSON.stringify(v) ?? 'null');
/** JSONB no conserva el orden de las claves: se compara sin depender de él. */
const same = (a: unknown, b: unknown) => stable(a) === stable(b);

/** Medios que corresponden a un año, en el orden del N.º de verificador. */
export function mediaForYear(medios: { n?: number; nombre: string; anios: number[] }[], year: number) {
  return medios.map((m, i) => ({ ...m, order: m.n ?? i + 1 })).filter((m) => m.anios.includes(year)).sort((a, b) => a.order - b.order).map((m) => m.nombre.trim());
}

export async function applyMatriz(prisma: PrismaClient, raw: unknown, opts: { apply: boolean; actorId: string }): Promise<MatrizLine[]> {
  const data = matrizSchema.parse(raw);
  const out: MatrizLine[] = [];
  const say = (level: MatrizLine['level'], text: string) => out.push({ level, text });
  for (const cv of data.convenios) {
    const ids = cv.indicadores.map((i) => i.id);
    const plan = await prisma.monitoringPlan.findFirst({ where: { instrument: 'ADP_II', indicators: { some: { code: { in: ids } } } }, include: { indicators: true } });
    if (!plan) { say('error', `${cv.clave}: no hay un convenio ADP II con estos indicadores en la plataforma (${ids.join(', ')}). Cárguelo primero desde el catálogo.`); continue; }
    say('info', `${cv.clave} (${cv.cargo || 'sin cargo'}) → convenio ${plan.code}`);
    if (cv.inicio && cv.termino && (iso(plan.periodFrom) !== cv.inicio || iso(plan.periodTo) !== cv.termino)) say('warn', `Las fechas del convenio en la plataforma (${iso(plan.periodFrom)} a ${iso(plan.periodTo)}) no coinciden con la matriz (${cv.inicio} a ${cv.termino}). No se cambian: rige el convenio firmado.`);
    const weightSum = cv.indicadores.reduce((n, i) => n + (i.ponderacion === null ? 0 : pct(i.ponderacion)), 0);
    if (Math.abs(weightSum - 100) > 0.01) say('warn', `Las ponderaciones de la matriz suman ${weightSum} %, no 100 %.`);
    const planMeta = (plan.meta ?? {}) as Record<string, unknown>;
    const newMeta = { ...planMeta, ...(cv.resolucion && !planMeta.resolucion ? { resolucion: cv.resolucion } : {}), correccion: { ...(planMeta.correccion as object | undefined), estado: cv.correccion.estado, remitida: cv.correccion.remitida, inicioPropuesto: cv.correccion.inicioPropuesto, terminoPropuesto: cv.correccion.terminoPropuesto, observaciones: cv.observaciones || undefined } };
    if (!same(planMeta.correccion, newMeta.correccion)) say(opts.apply ? 'ok' : 'info', `Corrección remitida: «${cv.correccion.estado || 'sin estado'}» (propone ${cv.correccion.inicioPropuesto || '—'} a ${cv.correccion.terminoPropuesto || '—'}). Queda como antecedente; se evalúa el convenio firmado.`);
    const changes: ((tx: Prisma.TransactionClient) => Promise<unknown>)[] = [];
    if (!same(planMeta.correccion, newMeta.correccion) || (cv.resolucion && !planMeta.resolucion)) changes.push((tx) => tx.monitoringPlan.update({ where: { id: plan.id }, data: { meta: newMeta as Prisma.InputJsonValue } }));
    for (const ind of cv.indicadores) {
      const db = plan.indicators.find((x) => x.code === ind.id);
      if (!db) { say('error', `${ind.id}: no existe en el convenio ${plan.code}.`); continue; }
      const years = Math.max(ind.metas.length, ...ind.medios.flatMap((m) => m.anios), 1);
      const metas = Array.from({ length: years }, (_, k) => (ind.metas[k] === null || ind.metas[k] === undefined ? null : pct(ind.metas[k]!)));
      const criterios = Array.from({ length: years }, (_, k) => ind.condiciones[k] ?? '');
      const mediosPorAnio = Array.from({ length: years }, (_, k) => mediaForYear(ind.medios, k + 1));
      const weight = ind.ponderacion === null ? null : pct(ind.ponderacion);
      const goal = metas.map((m, k) => `Año ${k + 1}: ${m ?? '—'} %${criterios[k] ? ` (${criterios[k]})` : ''}`).join(' · ');
      const verification = mediosPorAnio.map((names, k) => `Año ${k + 1}: ${names.join('; ')}`).join('\n');
      const notes = [ind.notaTecnica, ind.supuestos ? `Supuestos: ${ind.supuestos}` : ''].filter(Boolean).join('\n') || null;
      const extra = {
        ...((db.extra ?? {}) as Record<string, unknown>), metasPorAnio: metas, criteriosPorAnio: criterios, mediosPorAnio, notaTecnica: ind.notaTecnica || undefined, supuestos: ind.supuestos || undefined,
        correccion: ind.formulaCorregida ? { formula: ind.formulaCorregida, estado: cv.correccion.estado, remitida: cv.correccion.remitida } : undefined,
      };
      const data: Prisma.MonitoringIndicatorUpdateInput = {
        ...(ind.nombre ? { name: ind.nombre } : {}), objective: ind.objetivo || null, ...(ind.formula ? { formula: ind.formula } : {}), goal, goalValue: metas[0], weight, verification, notes, extra: extra as Prisma.InputJsonValue,
      };
      const diff: string[] = [];
      if (ind.nombre && ind.nombre !== db.name) diff.push('nombre');
      if ((ind.objetivo || null) !== db.objective) diff.push('objetivo');
      if (ind.formula && ind.formula !== db.formula) diff.push('fórmula');
      if (weight !== null && Number(db.weight ?? -1) !== weight) diff.push(`ponderación (${db.weight ?? '—'} → ${weight} %)`);
      const dbExtra = (db.extra ?? {}) as { metasPorAnio?: unknown; criteriosPorAnio?: unknown; mediosPorAnio?: unknown; notaTecnica?: unknown; correccion?: unknown };
      if (!same(dbExtra.metasPorAnio, metas)) diff.push(`metas (${(dbExtra.metasPorAnio as unknown[] | undefined)?.join('/') ?? '—'} → ${metas.join('/')} %)`);
      if (!same(dbExtra.criteriosPorAnio, criterios)) diff.push('condiciones por año');
      if (!same(dbExtra.mediosPorAnio, mediosPorAnio)) diff.push('medios de verificación');
      if ((dbExtra.notaTecnica ?? undefined) !== (ind.notaTecnica || undefined)) diff.push('nota técnica');
      if (!same(dbExtra.correccion, extra.correccion)) diff.push('fórmula corregida (antecedente)');
      if (db.notes !== notes) diff.push('notas y supuestos');
      say(diff.length ? (opts.apply ? 'ok' : 'info') : 'info', `${ind.id}: ${diff.length ? `${opts.apply ? 'actualizado' : 'cambiaría'}: ${diff.join(', ')}` : 'sin cambios'}`);
      if (diff.length) changes.push((tx) => tx.monitoringIndicator.update({ where: { id: db.id }, data }));
      // Medios de verificación por año: se editan en su lugar; sobran → se borran si no tienen archivos, si no se desactivan.
      const existing = await prisma.adpMedium.findMany({ where: { indicatorId: db.id }, include: { _count: { select: { files: true } } } });
      let mediaChanges = 0;
      for (let y = 1; y <= years; y++) {
        const names = mediosPorAnio[y - 1];
        names.forEach((name, position) => {
          const cur = existing.find((m) => m.year === y && m.position === position);
          if (cur && cur.name === name && cur.active) return;
          mediaChanges++;
          changes.push((tx) => tx.adpMedium.upsert({ where: { indicatorId_year_position: { indicatorId: db.id, year: y, position } }, update: { name, active: true }, create: { indicatorId: db.id, year: y, position, name } }));
        });
        for (const m of existing.filter((x) => x.year === y && x.position >= names.length && x.active)) {
          mediaChanges++;
          changes.push((tx) => (m._count.files > 0 ? tx.adpMedium.update({ where: { id: m.id }, data: { active: false } }) : tx.adpMedium.delete({ where: { id: m.id } })));
        }
      }
      if (mediaChanges) say(opts.apply ? 'ok' : 'info', `${ind.id}: ${mediaChanges} medio(s) de verificación por ${opts.apply ? 'actualizados' : 'actualizar'}`);
      const withFiles = existing.filter((m) => m._count.files > 0 && m.active && !mediosPorAnio[m.year - 1]?.includes(m.name));
      if (withFiles.length) say('warn', `${ind.id}: ${withFiles.length} medio(s) con archivos ya cargados cambian de nombre o salen de la lista (los archivos se conservan).`);
    }
    if (opts.apply && changes.length) {
      await prisma.$transaction(async (tx) => { for (const run of changes) await run(tx); }, { timeout: 60_000 });
      await prisma.auditEvent.create({ data: { actorId: opts.actorId, action: 'adp2.matriz.import', entity: 'MonitoringPlan', entityId: plan.id, diff: { changes: changes.length, origen: cv.clave } } });
    }
  }
  return out;
}
