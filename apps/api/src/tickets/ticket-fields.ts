import { isValidRun, normalizeRun } from '@slep/shared';
import { z } from 'zod';

/** Tipos de campo que puede pedir una categoría. «school» elige un establecimiento de la lista. */
export const FIELD_TYPES = ['text', 'longtext', 'select', 'date', 'rut', 'email', 'school'] as const;
export const fieldDef = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,30}$/, 'La clave del campo usa minúsculas, números y guion bajo (ej. correo_alternativo)'),
  label: z.string().trim().min(2).max(120),
  type: z.enum(FIELD_TYPES),
  required: z.boolean().default(true),
  options: z.array(z.string().trim().min(1).max(80)).min(1).max(30).optional(),
  help: z.string().trim().max(300).optional(),
  /** Datos de la persona que se sugieren al llenar el formulario. */
  prefill: z.enum(['nombre', 'rut', 'correo']).optional(),
}).refine((f) => f.type !== 'select' || !!f.options?.length, { message: 'Un campo de selección necesita sus opciones' });
export const fieldsSchema = z.array(fieldDef).max(20).superRefine((list, ctx) => {
  const seen = new Set<string>();
  list.forEach((f, i) => { if (seen.has(f.key)) ctx.addIssue({ code: 'custom', message: `La clave «${f.key}» está repetida`, path: [i, 'key'] }); seen.add(f.key); });
});
export type FieldDef = z.infer<typeof fieldDef>;
export interface Answers { data: Record<string, unknown>; errors: { field: string; message: string }[]; schoolRbd: string | null; text: string }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/**
 * Valida lo que respondió la persona contra los campos de la categoría y arma el texto legible para quien atiende.
 * `findSchool` busca el establecimiento por RBD.
 */
export async function validateAnswers(defs: FieldDef[], raw: Record<string, unknown>, findSchool: (rbd: string) => Promise<{ rbd: string; name: string } | null>): Promise<Answers> {
  const data: Record<string, unknown> = {};
  const errors: Answers['errors'] = [];
  const lines: string[] = [];
  let schoolRbd: string | null = null;
  for (const f of defs) {
    const v = typeof raw[f.key] === 'string' ? (raw[f.key] as string).trim() : '';
    if (!v) { if (f.required) errors.push({ field: f.key, message: `Falta: ${f.label}` }); continue; }
    const max = f.type === 'longtext' ? 5000 : 300;
    if (v.length > max) { errors.push({ field: f.key, message: `${f.label}: máximo ${max} caracteres` }); continue; }
    switch (f.type) {
      case 'email': if (!EMAIL.test(v)) { errors.push({ field: f.key, message: `${f.label}: correo inválido` }); continue; } data[f.key] = v.toLowerCase(); break;
      case 'rut': if (!isValidRun(v)) { errors.push({ field: f.key, message: `${f.label}: RUN inválido` }); continue; } data[f.key] = normalizeRun(v); break;
      case 'date': if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) { errors.push({ field: f.key, message: `${f.label}: fecha inválida` }); continue; } data[f.key] = v; break;
      case 'select': if (!f.options!.includes(v)) { errors.push({ field: f.key, message: `${f.label}: elija una de las opciones` }); continue; } data[f.key] = v; break;
      case 'school': {
        const s = await findSchool(v);
        if (!s) { errors.push({ field: f.key, message: `${f.label}: el establecimiento no existe` }); continue; }
        data[f.key] = { rbd: s.rbd, name: s.name };
        schoolRbd ??= s.rbd;
        break;
      }
      default: data[f.key] = v;
    }
    const shown = f.type === 'school' ? `${(data[f.key] as { name: string }).name} (RBD ${(data[f.key] as { rbd: string }).rbd})` : String(data[f.key]);
    lines.push(`${f.label}: ${shown}`);
  }
  return { data, errors, schoolRbd, text: lines.join('\n') };
}

/** Variables {{datos.clave}} y {{establecimiento}} para las respuestas, a partir de lo respondido. */
export function answerVars(data: Record<string, unknown> | null | undefined) {
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(data ?? {})) {
    if (v && typeof v === 'object' && 'name' in v) { vars[`datos.${k}`] = (v as { name: string }).name; vars.establecimiento ??= (v as { name: string }).name; }
    else if (typeof v === 'string') vars[`datos.${k}`] = v;
  }
  return vars;
}
