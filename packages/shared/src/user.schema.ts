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
  SUBDIRECTOR: 'Subdirector(a)',
  DIRECTOR_EJECUTIVO: 'Director(a) Ejecutivo(a)',
  GESTION_PERSONAS: 'Gestión de Personas',
  PLANIFICACION_CONTROL: 'Planificación y Control de Gestión',
  PRESUPUESTO: 'Presupuesto',
  ESTABLECIMIENTO: 'Personal de establecimiento',
  JURIDICA: 'Jurídica (equipo)',
  JURIDICA_ADMIN: 'Jurídica (administración)',
  OIRS: 'OIRS (atención ciudadana)',
};

/**
 * RUN de la jefatura directa. undefined = sin cambios; null = sin jefatura (vacío en formulario o CSV).
 * La cadena de jefaturas define a quién se derivan solicitudes y justificaciones (ver apps/api/src/org/hierarchy.ts).
 */
const managerRun = z
  .union([z.literal('').transform(() => null), z.null(), z.string().trim().refine(isValidRun, 'RUN de jefatura inválido').transform(normalizeRun)])
  .optional();

const optionalText = z.string().trim().max(200).optional().transform((v) => (v ? v : undefined));

/** Alta o actualización de un usuario habilitado (formulario y carga CSV). */
export const userUpsertSchema = z.object({
  run: z.string().refine(isValidRun, 'RUN inválido').transform(normalizeRun),
  fullName: z.string().trim().min(3, 'Indique el nombre completo').max(200),
  email: z.string().trim().email('Correo inválido').max(200).optional().or(z.literal('').transform(() => undefined)),
  position: optionalText,
  unitName: optionalText,
  managerRun,
  roles: z.array(z.enum(ROLES)).min(1, 'Asigne al menos un rol'),
  active: z.boolean().default(true),
});
export type UserUpsertInput = z.infer<typeof userUpsertSchema>;

export const userUpdateSchema = userUpsertSchema.omit({ run: true }).partial();
export type UserUpdateInput = z.infer<typeof userUpdateSchema>;

/**
 * Columnas de la plantilla CSV (encabezado obligatorio: run, nombre, roles). Roles separados por "|".
 * jefatura_run: RUN de la jefatura directa (puede ser otra fila del mismo archivo). Si la columna no viene, no se modifica.
 */
export const USER_CSV_COLUMNS = ['run', 'nombre', 'correo', 'cargo', 'unidad', 'roles', 'activo', 'jefatura_run'] as const;
