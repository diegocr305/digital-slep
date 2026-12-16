/**
 * Reglas de cumplimiento del ADP II, sin acceso a la base. Planificación pidió que sean parametrizables (método de cálculo por
 * indicador y cálculo del resultado final ponderado); la configuración vive en `MonitoringPlan.meta.reglaCumplimiento` y, si no hay,
 * rige DEFAULT_RULE. DEFAULT_RULE es PROVISORIA: proporcional a la meta con tope de 100 %, hasta que Planificación confirme la regla.
 * Los montos son porcentajes de 0 a 100; el redondeo se aplica solo al presentar y al fijar el resultado final.
 */
import { z } from 'zod';

export const ruleSchema = z.object({
  /** PROPORCIONAL: resultado / meta. TODO_O_NADA: 100 si alcanza la meta, 0 si no. TRAMOS: tabla «logro desde X % → cumplimiento Y %». */
  method: z.enum(['PROPORCIONAL', 'TODO_O_NADA', 'TRAMOS']).default('PROPORCIONAL'),
  /** Cumplimiento máximo de un indicador, en %. */
  cap: z.number().min(1).max(200).default(100),
  tramos: z.array(z.object({ desde: z.number().min(0).max(1000), cumplimiento: z.number().min(0).max(200) })).max(20).default([]),
  /** Decimales del resultado final. */
  decimals: z.number().int().min(0).max(4).default(2),
  /** Si el supuesto aceptado por la jefatura da el indicador por cumplido (convenio: «se aceptará como cumplida»). */
  assumptionCountsAsMet: z.boolean().default(true),
}).refine((r) => r.method !== 'TRAMOS' || r.tramos.length > 0, { message: 'El método por tramos necesita al menos un tramo' });
export type ComplianceRule = z.infer<typeof ruleSchema>;
export const DEFAULT_RULE: ComplianceRule = ruleSchema.parse({});

/** Regla del convenio: la configurada o, si falta o no es válida, la provisoria. */
export function ruleOf(meta: unknown): { rule: ComplianceRule; configured: boolean } {
  const raw = (meta as { reglaCumplimiento?: unknown } | null)?.reglaCumplimiento;
  const parsed = raw === undefined ? null : ruleSchema.safeParse(raw);
  return parsed?.success ? { rule: parsed.data, configured: true } : { rule: DEFAULT_RULE, configured: false };
}

/** Logro: resultado respecto de la meta del año, en %. Sin meta válida o sin resultado no hay logro. */
export function achievement(result: number | null | undefined, goal: number | null | undefined): number | null {
  if (result === null || result === undefined || !Number.isFinite(result)) return null;
  if (goal === null || goal === undefined || !Number.isFinite(goal) || goal <= 0) return null;
  return (result / goal) * 100;
}

/** Cumplimiento de un indicador (0 a `cap`), o null si todavía no se puede calcular. */
export function complianceOf(result: number | null | undefined, goal: number | null | undefined, rule: ComplianceRule = DEFAULT_RULE, opts: { assumptionAccepted?: boolean } = {}): number | null {
  if (opts.assumptionAccepted && rule.assumptionCountsAsMet) return Math.min(100, rule.cap);
  const a = achievement(result, goal);
  if (a === null) return null;
  const eps = 1e-9;
  switch (rule.method) {
    case 'TODO_O_NADA': return a + eps >= 100 ? Math.min(100, rule.cap) : 0;
    case 'TRAMOS': {
      const hit = [...rule.tramos].sort((x, y) => y.desde - x.desde).find((t) => a + eps >= t.desde);
      return hit ? Math.min(hit.cumplimiento, rule.cap) : 0;
    }
    default: return Math.min(a, rule.cap);
  }
}

export interface WeightedItem { code: string; weight: number | null; compliance: number | null }
/**
 * Resultado final ponderado: Σ (ponderación × cumplimiento) / Σ ponderaciones del convenio. Un indicador sin cumplimiento todavía
 * no suma (el resultado queda parcial y se informa cuáles faltan). Las ponderaciones deben sumar 100: si no, `weightsOk` es falso.
 */
export function weightedFinal(items: WeightedItem[], decimals = DEFAULT_RULE.decimals) {
  const totalWeight = items.reduce((n, i) => n + (i.weight ?? 0), 0);
  const weightsOk = Math.abs(totalWeight - 100) < 0.01;
  const missing = items.filter((i) => i.weight !== null && i.compliance === null).map((i) => i.code);
  const sum = items.reduce((n, i) => n + (i.weight !== null && i.compliance !== null ? i.weight * i.compliance : 0), 0);
  const factor = 10 ** decimals;
  const final = totalWeight > 0 ? Math.round((sum / totalWeight) * factor) / factor : null;
  return { final, complete: missing.length === 0 && weightsOk, missing, weightsOk, totalWeight };
}
/** Meta numérica del año: acepta 80, «80», «80 %» o «80,5». Cualquier otro texto no es una meta calculable. */
export function parseGoal(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(/^(-?\d+(?:[.,]\d+)?)\s*%?$/);
  return m ? Number(m[1].replace(',', '.')) : null;
}

export interface CalificacionInput {
  id: string; code: string; name: string; weight: number | null;
  /** Meta del año tal como está en el convenio (número o texto) y su criterio («Igual o mayor»). */
  goalRaw: unknown; criterion: string | null;
  saved: boolean; result: number | null; assumptionInformed: boolean;
}
export interface CalificacionRow {
  id: string; code: string; name: string; weight: number | null; goal: number | null; goalText: string | null; result: number | null;
  achievement: number | null; compliance: number | null; assumptionInformed: boolean; note: string | null;
}
/**
 * Propuesta de calificación PROVISORIA (solo ambiente de pruebas): aplica la regla de cumplimiento a lo informado en la entrega.
 * El supuesto informado por el directivo NO se da por cumplido: falta el acto en que la jefatura lo acepta, que todavía no existe.
 */
export function calificacionDe(items: CalificacionInput[], rule: ComplianceRule = DEFAULT_RULE) {
  const rows: CalificacionRow[] = items.map((i) => {
    const goal = parseGoal(i.goalRaw);
    const compliance = complianceOf(i.result, goal, rule);
    const notes: string[] = [];
    if (!i.saved) notes.push('Sin antecedentes cargados');
    else if (i.result == null) notes.push('Sin resultado: falta el numerador y el denominador');
    else if (goal == null) notes.push('La meta no es un número: no se puede calcular');
    if (i.assumptionInformed) notes.push('Supuesto informado: falta que la jefatura lo acepte, por ahora no se da por cumplido');
    return {
      id: i.id, code: i.code, name: i.name, weight: i.weight, goal,
      goalText: i.goalRaw != null && i.goalRaw !== '' ? `${i.goalRaw} %${i.criterion ? ` (${i.criterion})` : ''}` : null,
      result: i.result, achievement: achievement(i.result, goal), compliance, assumptionInformed: i.assumptionInformed, note: notes.length ? notes.join('. ') : null,
    };
  });
  return { rows, ...weightedFinal(rows.map((r) => ({ code: r.code, weight: r.weight, compliance: r.compliance })), rule.decimals) };
}

/** Lo que falta que defina Planificación para pasar de la versión de prueba a la calificación definitiva (docs/adp-ii-matriz.md, sección 5). */
export const PENDIENTES_PLANIFICACION = [
  { id: 'regla', titulo: 'Confirmar la regla de cumplimiento', detalle: 'Hoy se usa una regla provisoria: cumplimiento proporcional a la meta, con tope de 100 %, y resultado final ponderado. Planificación debe confirmarla o indicar la correcta, incluidos los tramos si los hay.' },
  { id: 'jefatura', titulo: 'Indicar quién es la jefatura evaluadora de cada convenio', detalle: '¿Es el Director Ejecutivo, que además firma la calificación? Eso define quién ve la propuesta y qué hace cada actor.' },
  { id: 'condiciones', titulo: 'Definir cómo se evalúan las condiciones adicionales y los supuestos', detalle: 'La razón numerador/denominador no acredita por sí sola condiciones como «80 % de indicadores operativos». Falta saber cómo las evalúa la jefatura y cómo acepta un supuesto informado, que hoy no se da por cumplido.' },
  { id: 'fechas-hitos', titulo: 'Informar las fechas oficiales de cada hito', detalle: 'Corte a seis meses y evaluación anual. Sin ellas las fechas de esta pantalla son calculadas, no oficiales.' },
  { id: 'matrices', titulo: 'Entregar las matrices de los demás convenios ADP II', detalle: 'La matriz cargada trae un solo convenio; los otros no pueden calcularse con ponderaciones y metas oficiales hasta recibirlas.' },
  { id: 'convenio', titulo: 'Formalizar la corrección del convenio', detalle: 'Rige el convenio firmado (REX 04510/2026). La corrección del 01-12-2026, con otras fechas y la fórmula de I5, sigue pendiente de formalizar.' },
] as const;
