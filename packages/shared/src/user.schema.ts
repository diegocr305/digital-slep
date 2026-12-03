import { z } from 'zod';
import { ROLES } from './enums';
import { isValidRun, normalizeRun } from './run';

export const ROLE_LABEL: Record<(typeof ROLES)[number], string> = {
  ADMIN_PLATAFORMA: 'Administrador de Plataforma',
  ADMIN_TI: 'Administrador TI',
  OPERADOR_TI: 'Operador TI',
  FUNCIONARIO: 'Funcionario',
  JEFATURA: 'Jefatura',
  CONSULTA_SERVICIOS_GENERALES: 'Consulta Servicios Generales',
  AUDITOR: 'Auditor (solo lectura)',
};

const optionalText = z.string().trim().max(200).optional().transform((v) => (v ? v : undefined));

/** Alta o actualización de un usuario habilitado (formulario y carga CSV). */
export const userUpsertSchema = z.object({
  run: z.string().refine(isValidRun, 'RUN inválido').transform(normalizeRun),
  fullName: z.string().trim().min(3, 'Indique el nombre completo').max(200),
  email: z.string().trim().email('Correo inválido').max(200).optional().or(z.literal('').transform(() => undefined)),
  position: optionalText,
  unitName: optionalText,
  roles: z.array(z.enum(ROLES)).min(1, 'Asigne al menos un rol'),
  active: z.boolean().default(true),
});
export type UserUpsertInput = z.infer<typeof userUpsertSchema>;

export const userUpdateSchema = userUpsertSchema.omit({ run: true }).partial();
export type UserUpdateInput = z.infer<typeof userUpdateSchema>;

/** Columnas de la plantilla CSV (encabezado obligatorio). Roles separados por "|". */
export const USER_CSV_COLUMNS = ['run', 'nombre', 'correo', 'cargo', 'unidad', 'roles', 'activo'] as const;
