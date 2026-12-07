/**
 * Reglas del módulo de Presupuesto (CDP), sin acceso a la base: cálculo de montos, huella de lo sustantivo, revisión de la solicitud
 * y validación del certificado. Los montos son pesos enteros: nunca se usan decimales para dinero.
 */
import { CDP_ITEM_TAX_RATE, CDP_PROGRAMS, CDP_SUBSIDIES, CdpAttachmentKind } from '@slep/shared';
import { createHash } from 'node:crypto';
import { z } from 'zod';

const money = z.number().int().min(0).max(99_999_999_999_999);
export const itemSchema = z.object({
  cmCode: z.string().trim().max(40).optional().default(''),
  quantity: z.number().positive().max(1_000_000).refine((n) => Math.abs(Math.round(n * 100) / 100 - n) < 1e-9, 'La cantidad admite hasta 2 decimales'),
  detail: z.string().trim().min(3, 'Describa el producto o servicio').max(300),
  /** Precio unitario SIN impuestos, en pesos. */
  unitPrice: money,
});
const baseForm = z.object({
  program: z.enum(CDP_PROGRAMS),
  title: z.string().trim().min(5, 'Indique el nombre de la compra o actividad (mínimo 5 letras)').max(200),
  subsidy: z.enum(CDP_SUBSIDIES),
  justification: z.string().trim().max(2000).optional().default(''),
  uatpApproval: z.boolean().default(false),
  inPac: z.boolean().default(true),
  pacCode: z.string().trim().max(60).optional().default(''),
  projectId: z.string().trim().max(60).optional().default(''),
  imputationHint: z.string().trim().max(60).optional().default(''),
  taxExempt: z.boolean().default(false),
  dispatchAddress: z.string().trim().max(250).optional().default(''),
  contact: z.string().trim().max(200).optional().default(''),
});
/** Borrador: puede estar incompleto (sin ítems). */
export const draftSchema = baseForm.extend({ items: z.array(itemSchema).max(40) });
/** Envío: con al menos un ítem. */
export const submitSchema = baseForm.extend({ items: z.array(itemSchema).min(1, 'Agregue al menos un producto o servicio').max(40) });
export type CdpForm = z.infer<typeof draftSchema>;

export interface Totals { lines: number[]; net: number; tax: number; total: number }
/** Neto, impuesto (19 % salvo compra exenta) y total, redondeados a pesos. Siempre se calcula en el servidor. */
export function computeTotals(items: Pick<CdpForm['items'][number], 'quantity' | 'unitPrice'>[], taxExempt: boolean): Totals {
  const lines = items.map((i) => Math.round(i.quantity * i.unitPrice));
  const net = lines.reduce((a, b) => a + b, 0);
  const tax = taxExempt ? 0 : Math.round(net * CDP_ITEM_TAX_RATE);
  return { lines, net, tax, total: net + tax };
}

const stable = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v);
};
/**
 * Huella de lo que cambia el sentido de la compra: programa, subvención, nombre, ítems, impuesto, PAC y las bases técnicas.
 * Si no cambia entre versiones (por ejemplo, solo se agrega la evidencia PME que faltaba), las visaciones ya dadas siguen vigentes.
 */
export function substantiveHash(f: CdpForm, basesSha256: string[]): string {
  return createHash('sha256').update(stable({
    program: f.program, subsidy: f.subsidy, title: f.title, taxExempt: f.taxExempt, inPac: f.inPac, pacCode: f.inPac ? f.pacCode : '',
    items: f.items.map((i) => ({ c: i.cmCode, q: i.quantity, d: i.detail, p: i.unitPrice })), bases: [...basesSha256].sort(),
  })).digest('hex');
}

export interface CheckItem { code: string; label: string; ok: boolean; detail?: string; blocking: boolean }
export interface CheckInput {
  form: CdpForm;
  attached: Set<CdpAttachmentKind>;
  /** Códigos PAC vigentes; si está vacío, el catálogo aún no se cargó y no se valida el código. */
  pacCodes: Set<string>;
}
/** Revisión de la solicitud: lo que Presupuesto verifica a mano hoy. Los bloqueantes impiden enviarla. */
export function checkRequest({ form, attached, pacCodes }: CheckInput): CheckItem[] {
  const totals = computeTotals(form.items, form.taxExempt);
  const prefix = form.title.match(/^\s*(P0[12])\b/i)?.[1]?.toUpperCase();
  const out: CheckItem[] = [
    { code: 'ITEMS', label: 'Productos o servicios con su precio', ok: form.items.length > 0 && totals.total > 0, blocking: true, detail: form.items.length ? undefined : 'No hay ítems' },
    { code: 'BASES', label: 'Bases técnicas o TDR adjuntos', ok: attached.has('BASES'), blocking: true },
  ];
  if (form.subsidy === 'SEP') out.push({ code: 'PME', label: 'Evidencia del PME (compra SEP)', ok: attached.has('PME'), blocking: true });
  if (!form.inPac) out.push({ code: 'PAC_JUSTIFICACION', label: 'Justificación de compra fuera del PAC', ok: attached.has('PAC'), blocking: true });
  else {
    out.push({ code: 'PAC_CODIGO', label: 'Código del Plan Anual de Compras', ok: !!form.pacCode, blocking: true });
    if (form.pacCode && pacCodes.size && !pacCodes.has(form.pacCode)) out.push({ code: 'PAC_CATALOGO', label: 'El código PAC existe en el catálogo vigente', ok: false, blocking: true, detail: form.pacCode });
  }
  out.push({
    code: 'PROGRAMA', label: 'El programa coincide con el nombre de la compra', ok: !prefix || prefix === form.program, blocking: false,
    detail: prefix && prefix !== form.program ? `El nombre empieza con ${prefix} pero eligió ${form.program}` : undefined,
  });
  if (form.subsidy === 'OTRA') out.push({ code: 'SUBVENCION', label: 'Subvención específica informada', ok: false, blocking: false, detail: 'Eligió «OTRA»: detalle la subvención en la justificación' });
  return out;
}

export const cdpBody = z.object({
  activity: z.string().trim().min(5).max(250),
  financing: z.string().trim().min(2).max(120),
  budgetFolio: z.string().trim().min(1).max(30),
  projectCode: z.string().trim().max(30).optional().default('0'),
  subtitle: z.string().regex(/^\d{2}$/, 'El subtítulo tiene 2 dígitos'),
  item: z.string().regex(/^\d{2}$/, 'El ítem tiene 2 dígitos'),
  assignment: z.string().regex(/^\d{3}$/, 'La asignación tiene 3 dígitos'),
  exerciseYear: z.number().int().min(2000).max(2100),
  totalBudget: money,
  committed: money,
  actAmount: money.refine((n) => n > 0, 'El monto del acto debe ser mayor que 0'),
  balanceSource: z.string().trim().min(3, 'Indique de dónde proviene el saldo acreditado').max(200),
  balanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha AAAA-MM-DD'),
  observations: z.string().trim().max(1000).optional().default(''),
  lines: z.array(z.object({
    rbd: z.string().trim().min(1).max(12),
    subsidy: z.string().trim().min(1).max(60),
    name: z.string().trim().min(2).max(200),
    amount: money.refine((n) => n > 0, 'Cada línea debe tener monto'),
  })).min(1, 'Distribuya el monto al menos en una línea').max(80),
});
export type CdpBody = z.infer<typeof cdpBody>;

/** Saldo final del certificado: total presupuestado − comprometido a la fecha − monto de este acto. */
export const finalBalance = (b: Pick<CdpBody, 'totalBudget' | 'committed' | 'actAmount'>) => b.totalBudget - b.committed - b.actAmount;
export const imputationCode = (b: Pick<CdpBody, 'subtitle' | 'item' | 'assignment'>) => `${b.subtitle}-${b.item}-${b.assignment}`;

export interface CdpProblem { code: string; message: string; blocking: boolean }
/** Problemas del certificado antes de enviarlo a firma. Los bloqueantes impiden la emisión. */
export function cdpProblems(b: CdpBody, ctx: { requestTotal: number; imputations: Map<string, string>; lawName: string | null; hasBalanceEvidence: boolean }): CdpProblem[] {
  const out: CdpProblem[] = [];
  const saldo = finalBalance(b);
  if (saldo < 0) out.push({ code: 'SALDO_INSUFICIENTE', blocking: true, message: `No hay disponibilidad: el saldo final sería negativo (${saldo.toLocaleString('es-CL')}).` });
  const distributed = b.lines.reduce((n, l) => n + l.amount, 0);
  if (distributed !== b.actAmount) out.push({ code: 'DISTRIBUCION_NO_CUADRA', blocking: true, message: `La distribución suma ${distributed.toLocaleString('es-CL')} y el monto del acto es ${b.actAmount.toLocaleString('es-CL')}.` });
  if (ctx.imputations.size && !ctx.imputations.has(imputationCode(b))) {
    out.push({ code: 'IMPUTACION_INCONSISTENTE', blocking: true, message: `La imputación ${b.subtitle} ${b.item} ${b.assignment} no está en el catálogo vigente.` });
  }
  if (!ctx.lawName) out.push({ code: 'LEY_FALTANTE', blocking: true, message: `Falta registrar la ley de presupuestos ${b.exerciseYear} en Administrar Presupuesto > Catálogos.` });
  if (!ctx.hasBalanceEvidence) out.push({ code: 'RESPALDO_SALDO', blocking: true, message: 'Adjunte el respaldo del saldo acreditado (pantallazo o planilla de la consulta).' });
  if (b.committed > b.totalBudget) out.push({ code: 'COMPROMETIDO_MAYOR', blocking: false, message: 'Lo comprometido a la fecha supera el total presupuestado.' });
  if (b.actAmount !== ctx.requestTotal) out.push({ code: 'MONTO_DISTINTO', blocking: false, message: `El monto del acto (${b.actAmount.toLocaleString('es-CL')}) difiere del total de la solicitud (${ctx.requestTotal.toLocaleString('es-CL')}).` });
  return out;
}

/** Carga de catálogos desde texto: una línea por registro, «código;nombre» (o «22 04 002;glosa» en imputaciones). */
export function parseCatalog(kind: 'PAC' | 'IMPUTACION' | 'LEY', text: string) {
  const entries: { code: string; label: string }[] = [];
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const at = line.search(/[;\t]/);
    if (at < 1) { errors.push(`Línea ${i + 1}: use «código;nombre»`); return; }
    let code = line.slice(0, at).trim();
    const label = line.slice(at + 1).trim();
    if (!label) { errors.push(`Línea ${i + 1}: falta el nombre`); return; }
    if (kind === 'IMPUTACION') {
      const m = code.match(/^(\d{2})[\s.\-]*(\d{2})[\s.\-]*(\d{3})$/);
      if (!m) { errors.push(`Línea ${i + 1}: la imputación debe ser subtítulo (2), ítem (2) y asignación (3), por ejemplo 22 04 002`); return; }
      code = `${m[1]}-${m[2]}-${m[3]}`;
    } else if (kind === 'LEY') {
      if (!/^\d{4}$/.test(code)) { errors.push(`Línea ${i + 1}: el código de la ley es el año (4 dígitos)`); return; }
    }
    if (code.length > 60 || label.length > 250) { errors.push(`Línea ${i + 1}: demasiado largo`); return; }
    if (entries.some((e) => e.code === code)) { errors.push(`Línea ${i + 1}: el código ${code} está repetido`); return; }
    entries.push({ code, label });
  });
  return { entries, errors };
}

/** Celda de CSV segura frente a fórmulas de Excel. */
export const csvCell = (v: unknown) => {
  const s = String(v ?? '').replace(/\r?\n/g, ' ');
  return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};
