/**
 * Solicitudes de Certificado de Disponibilidad Presupuestaria (CDP): vocabulario común de la API y la web.
 * Los números oficiales (formulario, CDP, folio presupuestario) NO se inventan aquí: los registra Presupuesto.
 */
export const CDP_PROGRAMS = ['P01', 'P02'] as const;
export type CdpProgram = (typeof CDP_PROGRAMS)[number];
export const CDP_PROGRAM_LABEL: Record<CdpProgram, string> = {
  P01: 'Programa 01 (Gestión Institucional)',
  P02: 'Programa 02 (Servicio Educativo)',
};

/** Subvenciones del formulario de compras 2026 (hoja DATOS). */
export const CDP_SUBSIDIES = ['REGULAR', 'PIE', 'SEP', 'MANTENCIÓN', 'JUNJI', 'FAEP', 'PRO-RETENCIÓN', 'OTRA'] as const;

/** Estados de la solicitud. */
export const CDP_STATUSES = ['BORRADOR', 'JEFATURA', 'SUBDIRECCION', 'PRESUPUESTO', 'DEVUELTA', 'EN_FIRMA', 'EMITIDA', 'RECHAZADA', 'DESISTIDA', 'ANULADA'] as const;
export type CdpStatus = (typeof CDP_STATUSES)[number];
export const CDP_STATUS_LABEL: Record<CdpStatus, string> = {
  BORRADOR: 'Borrador',
  JEFATURA: 'Esperando a la jefatura directa',
  SUBDIRECCION: 'Esperando a la subdirección o responsable',
  PRESUPUESTO: 'En Presupuesto',
  DEVUELTA: 'Devuelta para corregir',
  EN_FIRMA: 'CDP en firma',
  EMITIDA: 'CDP emitido',
  RECHAZADA: 'Rechazada',
  DESISTIDA: 'Desistida por el requirente',
  ANULADA: 'CDP anulado',
};
/** Estados en que el requirente todavía puede modificar la solicitud. */
export const CDP_EDITABLE: readonly CdpStatus[] = ['BORRADOR', 'DEVUELTA'];
/** Estados en que la solicitud sigue en trámite. */
export const CDP_OPEN: readonly CdpStatus[] = ['JEFATURA', 'SUBDIRECCION', 'PRESUPUESTO', 'DEVUELTA', 'EN_FIRMA'];

export const CDP_CERT_STATUS_LABEL: Record<string, string> = {
  BORRADOR: 'En preparación', EN_FIRMA: 'En firma', EMITIDO: 'Emitido', ANULADO: 'Anulado', REEMPLAZADO: 'Reemplazado por otro CDP',
};

/** Tipos de adjunto. BASES es obligatorio; PME lo exige la subvención SEP; PAC, una compra fuera del Plan Anual de Compras. SALDO lo sube Presupuesto y no lo ve el requirente. */
export const CDP_ATTACHMENT_KINDS = ['BASES', 'PME', 'PAC', 'UATP', 'OTRO', 'SALDO'] as const;
export type CdpAttachmentKind = (typeof CDP_ATTACHMENT_KINDS)[number];
export const CDP_ATTACHMENT_LABEL: Record<CdpAttachmentKind, string> = {
  BASES: 'Bases técnicas o TDR',
  PME: 'Evidencia del PME (compras SEP)',
  PAC: 'Justificación de compra fuera del PAC',
  UATP: 'Aprobación de UATP',
  OTRO: 'Otro antecedente',
  SALDO: 'Respaldo del saldo (solo Presupuesto)',
};

/** Firmas del certificado, en el orden en que se firman. */
export const CDP_SLOTS = ['PRESUPUESTO', 'SUBDIRECCION'] as const;
export type CdpSlot = (typeof CDP_SLOTS)[number];
export const CDP_SLOT_LABEL: Record<CdpSlot, string> = {
  PRESUPUESTO: 'Presupuesto',
  SUBDIRECCION: 'Subdirección de Planificación y Control de Gestión',
};

export const CDP_ITEM_TAX_RATE = 0.19;

export const CDP_CATALOG_KINDS = ['PAC', 'IMPUTACION', 'LEY'] as const;
export type CdpCatalogKind = (typeof CDP_CATALOG_KINDS)[number];
export const CDP_CATALOG_LABEL: Record<CdpCatalogKind, string> = {
  PAC: 'Plan Anual de Compras (código y nombre)',
  IMPUTACION: 'Imputaciones presupuestarias (subtítulo ítem asignación y glosa)',
  LEY: 'Ley de presupuestos de cada año (año y nombre de la ley)',
};
