import { z } from 'zod';
import { ITEM_CONDITIONS, MOVEMENT_TYPES } from './enums';
import { isValidRun } from './run';

export const movementItemSchema = z.object({
  assetId: z.string().uuid().optional(),
  description: z.string().trim().min(1, 'Indique equipo o accesorio'),
  brandModel: z.string().trim().default(''),
  serialOrInventory: z.string().trim().default(''),
  condition: z.enum(ITEM_CONDITIONS),
  conditionDetail: z.string().trim().optional(),
  /** Faltante en devolución (bien no restituido). */
  missing: z.boolean().optional(),
}).refine((i) => i.condition !== 'D' || !!i.conditionDetail, {
  message: 'Detalle el defecto cuando el estado es D (Defectuoso)', path: ['conditionDetail'],
});

export const createMovementSchema = z.object({
  type: z.enum(MOVEMENT_TYPES),
  recipientRun: z.string().refine(isValidRun, 'RUN inválido'),
  observations: z.string().trim().optional(),
  expectedReturnDate: z.coerce.date().optional(),
  items: z.array(movementItemSchema).min(1, 'Agregue al menos un ítem'),
}).refine((m) => m.type !== 'PRESTAMO_TEMPORAL' || !!m.expectedReturnDate, {
  message: 'El préstamo temporal requiere fecha esperada de devolución', path: ['expectedReturnDate'],
});

export type CreateMovementInput = z.infer<typeof createMovementSchema>;
