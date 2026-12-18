export const MOVEMENT_TYPES = ['ENTREGA_INICIAL', 'REPOSICION', 'PRESTAMO_TEMPORAL', 'DEVOLUCION', 'OTRO'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** N = Nuevo, U = Usado, R = Reacondicionado, D = Defectuoso (formulario REX 5339/2026). */
export const ITEM_CONDITIONS = ['N', 'U', 'R', 'D'] as const;
export type ItemCondition = (typeof ITEM_CONDITIONS)[number];

export const MOVEMENT_STATUSES = [
  'BORRADOR', 'EN_REVISION', 'LISTO_PARA_FIRMA', 'FIRMA_EN_PROCESO', 'FIRMADO', 'CERRADO',
  'OBSERVADO', 'RECHAZADO', 'ANULADO', 'INCIDENCIA_FIRMA',
] as const;
export type MovementStatus = (typeof MOVEMENT_STATUSES)[number];

/** Clasificaciones de revisión técnica (REX 5339/2026, punto 5.4). */
export const TECH_CLASSIFICATIONS = ['OPERATIVO', 'OPERATIVO_CON_OBSERVACIONES', 'NO_OPERATIVO', 'NO_RECUPERABLE_BAJA'] as const;
export type TechClassification = (typeof TECH_CLASSIFICATIONS)[number];

export const ROLES = [
  'ADMIN_PLATAFORMA', 'ADMIN_TI', 'OPERADOR_TI', 'FUNCIONARIO', 'JEFATURA', 'CONSULTA_SERVICIOS_GENERALES', 'AUDITOR',
  'SUBDIRECTOR', 'DIRECTOR_EJECUTIVO', 'GESTION_PERSONAS', 'PLANIFICACION_CONTROL', 'PRESUPUESTO', 'ESTABLECIMIENTO', 'JURIDICA', 'JURIDICA_ADMIN', 'OIRS',
] as const;
export type RoleName = (typeof ROLES)[number];

export const MOVEMENT_TYPE_LABEL: Record<MovementType, string> = {
  ENTREGA_INICIAL: 'Entrega inicial', REPOSICION: 'Reposición', PRESTAMO_TEMPORAL: 'Préstamo temporal',
  DEVOLUCION: 'Devolución', OTRO: 'Otro',
};
export const TECH_CLASSIFICATION_LABEL: Record<TechClassification, string> = {
  OPERATIVO: 'Operativo', OPERATIVO_CON_OBSERVACIONES: 'Operativo con Observaciones',
  NO_OPERATIVO: 'No Operativo', NO_RECUPERABLE_BAJA: 'No recuperable / Gestión de Baja de Activo',
};
