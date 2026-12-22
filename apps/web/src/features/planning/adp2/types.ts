export interface Convenio { id: string; code: string; title: string; owner: string | null; status: string; periodFrom: string; periodTo: string; rex: { number: string; date: string } | null; resolutionText: string | null }
export interface YearInfo { year: number; from: string; to: string; hitos: { hito: '6M' | 'ANUAL'; label: string; from: string; to: string; due: string }[] }
export interface CoverItem {
  id: string; code: string; name: string; objective: string | null; weight: number | null; goal: string | null; canReport: boolean; canReview: boolean;
  saved: boolean; hasResult: boolean; mediaTotal: number; mediaLoaded: number; assumption: boolean; observations: number;
}
export interface EventRow { id: string; at: string; actor: string; kind: string; note: string | null; indicatorId: string | null }
export interface Cover {
  id: string; code: string; title: string; owner: string | null; cargo: string | null; status: string; periodFrom: string; periodTo: string;
  rex: { number: string; date: string | null; hasFile: boolean } | null; years: YearInfo[]; year: number; hito: '6M' | 'ANUAL'; hitoLabel: string; period: YearInfo['hitos'][number];
  delivery: { id: string | null; status: string; statusLabel: string; sentCount: number; submittedAt: string | null; reviewedAt: string | null };
  items: CoverItem[]; events: EventRow[]; can: { report: boolean; review: boolean; admin: boolean; reopen: boolean }; simulation: boolean; editable: boolean;
}
export interface FileRow { id: string; name: string; filename: string; size: number; version: number; current: boolean; by: string | null; at: string }
export interface Entry {
  indicator: { id: string; code: string; name: string; formula: string | null; goal: string | null }; year: number; hito: string; status: string; editable: boolean;
  numerator: number | null; denominator: number | null; result: number | null; assumptionApplies: boolean; assumptionName: string;
  reportComment: string;
  observations: { id: string; at: string; actor: string; kind: string; note: string | null }[];
  media: { id: string; name: string; files: FileRow[] }[]; assumptionFiles: FileRow[];
  eval6M: { numerator: number | null; denominator: number | null; result: number | null; foundation: string; at: string | null } | null;
  evalA: { numerator: number | null; denominator: number | null; result: number | null; foundation: string; at: string | null } | null;
}
export interface DocVersion { id: string; number: string | null; docDate: string | null; docName: string | null; file: { id: string; filename: string; size: number }; at: string }
export interface DocSlot extends DocVersion { versions: DocVersion[] }
export interface DocsResult {
  planId: string; owner: string | null; title: string; totalYears: number;
  rows: { kind: string; label: string; needsYear: boolean; years: { convYear: number; label: string; doc: DocSlot | null }[] | null; doc: DocSlot | null }[];
}export interface Sheet {
  code: string; name: string; objective: string | null; formula: string | null; unit: string | null; weight: number | null; responsibleUnit: string | null; notes: string | null; warning: string | null; correction: { formula: string; status: string | null; sent: string | null } | null; selectedYear: number | null;
  goals: { year: number; goal: number | string | null; criterion: string | null; media: string[] }[];
}
export const EVENT_LABEL: Record<string, string> = { GUARDADA: 'Antecedentes guardados', ARCHIVO: 'Archivo cargado', ENVIADA: 'Entrega enviada', OBSERVACION: 'Observación', DEVUELTA: 'Devuelta para corregir', REVISADA: 'Revisión finalizada', REABIERTA: 'Reabierta para pruebas' };
export const fmtDate = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('-') : '—');
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' });
export const fmtSize = (n: number) => (n > 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
export const fmtNum = (n: number | null) => (n == null ? '—' : n.toLocaleString('es-CL', { maximumFractionDigits: 2 }));
export interface CalificacionRow {
  id: string; code: string; name: string; weight: number | null; goal: number | null; goalText: string | null; result: number | null;
  informed?: { numerator: number | null; denominator: number | null; result: number | null }; evaluated?: { numerator: number | null; denominator: number | null; result: number | null } | null; foundation?: string; comment?: string;
  achievement: number | null; compliance: number | null; assumptionInformed: boolean; note: string | null;
}
export interface Pendiente { id: string; titulo: string; detalle: string }
/** Propuesta de calificación provisoria (solo ambiente de pruebas). */
export interface Calificacion {
  year: number; hito: '6M' | 'ANUAL'; hitoLabel: string; annual: boolean; delivery: { status: string; statusLabel: string };
  provisional: boolean; ruleConfigured: boolean; rule: { method: 'PROPORCIONAL' | 'TODO_O_NADA' | 'TRAMOS'; cap: number; decimals: number }; partialAccess: boolean;
  rows: CalificacionRow[]; allEvaluated?: boolean; final: number | null; complete: boolean; missing: string[]; weightsOk: boolean; totalWeight: number; pendientes: Pendiente[];
}
