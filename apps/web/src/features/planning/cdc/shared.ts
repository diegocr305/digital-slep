export interface CdcPlanRow { id: string; code: string; title: string; year: number; status: string; resolution: string | null; teams: string[]; indicators: number; profile: 'PLANIFICACION' | 'RESPONSABLE' }
export interface CdcItem {
  id: string; code: string; position: number; name: string; shortName: string | null; group: string | null; goal: string | null; weight: number | null; unit: string | null;
  monthsSent: number; monthsDue: number; monthsReturned: number; monthsLate?: number; locked?: boolean; lockNote?: string | null; media: { total: number; pending: number; observed: number; validated: number }; canReport: boolean; canReview: boolean;
}
export interface CdcCover {
  id: string; code: string; title: string; year: number; status: string; resolution: string | null; profile: 'PLANIFICACION' | 'RESPONSABLE'; today: string; currentPeriod: string;
  periods: { key: string; label: string }[]; items: CdcItem[]; teams: string[];
  settings?: CdcSettings; closed?: boolean; canAdmin?: boolean;
}
/** Parámetros del convenio que fija Planificación: día límite de cada mes (del mes siguiente), cierre de antecedentes y día del recordatorio mensual. */
export interface CdcSettings { reportDeadlineDay: number; closingDate: string; reminderDay: number }
export interface CdcResolution { id: string; name: string; kind: 'RESOLUCION' | 'MODIFICACION'; number: string | null; date: string | null; note: string | null; by: string; at: string }
export interface CdcResultIndicator {
  id: string; code: string; name: string; group: string | null; unit: string | null; goal: string | null; goalValue: number | null; weight: number | null; mode: string; monthsDue: number; monthsValidated: number;
  lastPeriod: string | null; numerator: number | null; denominator: number | null; result: number | null; compliance: number | null; weighted: number | null;
}
export interface CdcResultTeam { team: string; indicators: number; withResult: number; weightSum: number; score: number; complete: boolean; increment: string | null }
export interface CdcResults { plan: { id: string; code: string; title: string }; asOf: string; official: boolean; note: string; indicators: CdcResultIndicator[]; teams: CdcResultTeam[] }
export interface CdcMonth {
  key: string; label: string; state: string; version: number; editable: boolean; numerator: number | null; denominator: number | null; result: number | null; comment: string;
  submittedAt: string | null; reviewNote: string | null; cureDeadline: string | null; deadline?: string; late?: boolean;
}
export interface CdcReportView {
  plan: { id: string; code: string; title: string; status: string }; indicator: { id: string; code: string; name: string; goal: string | null; kind: string; unit: string | null; numeratorLabel: string | null; denominatorLabel: string | null };
  canReport: boolean; months: CdcMonth[]; today: string; settings?: CdcSettings; locked?: boolean; lockNote?: string | null; lockedBy?: string | null;
}
export interface CdcFile { id: string; slot: string; name: string; version: number; current: boolean; size: number; createdAt: string }
export interface CdcDelivery { due: string; state: string; status: string; files: CdcFile[]; reviewNote: string | null; cureDeadline: string | null; canUpload: boolean }
export interface CdcMediaView {
  plan: { id: string; code: string; title: string }; indicator: { id: string; code: string; name: string }; canReport: boolean; maxFiles: number; maxFileMb?: number; locked?: boolean; lockNote?: string | null; closingDate?: string;
  medios: { code: string; name: string; periodicity: string; notes: string | null; deliveries: CdcDelivery[] }[];
}

export const PERIODICITY: Record<string, string> = { MENSUAL: 'Mensual', TRIMESTRAL: 'Trimestral', SEMESTRAL: 'Semestral', ANUAL: 'Anual', PUNTUAL: 'Entrega única' };
export const MONTHS_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** 2027-06-30 -> 30-06-2027 */
export const fmtDate = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('-') : '—');
/** 2027-06-30 -> junio 2027 */
export const monthLabel = (iso: string) => `${MONTHS_ES[Number(iso.slice(5, 7)) - 1] ?? iso} ${iso.slice(0, 4)}`;
export const fmtResult = (v: number | null | undefined, unit: string | null | undefined, kind = 'percent') =>
  v == null ? '—' : `${v.toLocaleString('es-CL', { maximumFractionDigits: 2 })}${kind === 'percent' || unit === '%' ? ' %' : unit ? ` ${unit}` : ''}`;
/** Resultado en vivo mientras se digita, igual que el del servidor. */
export function liveResult(kind: string, n: string, d: string): number | null {
  const a = Number(n.replace(',', '.')); const b = Number(d.replace(',', '.'));
  if (!n.trim() || !d.trim() || !Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  const r = kind === 'variation' ? (a / b - 1) * 100 : kind === 'ratio' ? a / b : (a / b) * 100;
  return Math.round(r * 100) / 100;
}
export const EVENT_LABEL: Record<string, string> = {
  REPORTE_ENVIADO: 'Reporte enviado a revisión', REPORTE_DEVUELTO: 'Reporte devuelto con observaciones', REPORTE_VALIDADO: 'Reporte validado', REPORTE_REABIERTO: 'Reporte reabierto',
  MEDIO_CARGADO: 'Archivo cargado', MEDIO_REEMPLAZADO: 'Archivo reemplazado (versión nueva)', MEDIO_DEVUELTO: 'Medio devuelto con observaciones', MEDIO_VALIDADO: 'Medio validado', MEDIO_REABIERTO: 'Medio reabierto',
  MONITOREO_GUARDADO: 'Monitoreo de Planificación guardado', CARGA_EXCEL: 'Reportes cargados desde Excel', REPORTE_VALIDADO_POR_CARGA: 'Mes cargado ya validado (Excel)',
  PARAMETROS: 'Parámetros del convenio modificados', EDICION_BLOQUEADA: 'Edición bloqueada por Planificación', EDICION_HABILITADA: 'Edición habilitada nuevamente', RESOLUCION_RETIRADA: 'Resolución retirada', RESOLUCION_ADJUNTA: 'Resolución adjuntada',
  RECORDATORIO_MENSUAL: 'Recordatorio mensual enviado', REPORTE_DEP: 'Reporte consolidado para la DEP descargado',
};
export const fmtSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
