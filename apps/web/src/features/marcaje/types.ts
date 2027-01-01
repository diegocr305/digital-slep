export type Kind = 'ENTRADA' | 'SALIDA';
export interface MarkView { kind: 'ENTRADA' | 'SALIDA'; at: string; time: string; channel: string; status: string; geo: string | null; distanceM: number | null; accuracyM: number | null }
export interface Today { day: string; serverNow: string; marks: MarkView[]; next: 'ENTRADA' | 'SALIDA' | null; hasPin: boolean; pinUpdatedAt: string | null }
export interface MonthDays { month: string; days: { day: string; entry?: MarkView; exit?: MarkView }[] }
export interface MarkResult { kind: 'ENTRADA' | 'SALIDA'; at: string; time: string; message: string; name?: string; observation?: string | null; phoneRegistered?: boolean; notice?: string | null; repeatNotice?: string | null }
export interface Phone { id: string; name: string; createdAt: string; lastUsedAt: string | null; current: boolean }
export interface MyPhones { phones: Phone[]; max: number; currentRegistered: boolean }
export interface KioskQr { url: string; image: string; rotateSeconds: number; serverNow: string; siteName: string; deviceName: string; pinEnabled: boolean }
export interface Site { id: string; name: string; lat: number; lng: number; radiusM: number; accuracyTolM: number; maxAccuracyM: number; minIntervalMin: number; kioskPinEnabled: boolean; receiptEmail: boolean; mailUser?: string | null; mailFromName?: string | null; mailConfigured?: boolean; active: boolean }
export interface Device { id: string; name: string; site: string; siteId: string; active: boolean; lastSeenAt: string | null }
/** Marca tal como la ve Gestión de Personas: con su celular y la revisión, si la tiene. */
export interface AdminMark extends MarkView { id: string; phone: string | null; review: { by: string; at: string; result: string; reason: string } | null }
export interface SharedPhone { code: string; marks: number; lastAt: string | null; people: { userId: string; name: string; active: boolean; marks: number; lastAt: string | null; phoneId: string | null }[] }
export interface SummaryRow { userId: string; name: string; run: string; entry?: AdminMark; exit?: AdminMark; all?: AdminMark[]; minutes: number | null; flags: string[] }
export interface Rejection { at: string; time: string; name: string; code: string; distanceM: number | null; accuracyM: number | null }
export interface Summary { date: string; rows: SummaryRow[]; withoutEntry: { userId: string; name: string }[]; rejections: Rejection[]; totals: { people: number; marks: number; rejected: number; pendingReview: number }; pinFailures: { userId: string; name: string; count: number }[]; pinStats: { withPin: number; initial: number } }
export const KIND_LABEL: Record<string, string> = { ENTRADA: 'Entrada', SALIDA: 'Salida' };
export const CHANNEL_LABEL: Record<string, string> = { TABLETA: 'Tableta', QR: 'Celular (QR)', MANUAL: 'Contingencia' };
export const fmtDay = (iso: string) => iso.slice(0, 10).split('-').reverse().join('-');
export const fmtMinutes = (m: number | null) => (m == null ? '—' : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`);
/** Cómo se validó la marca: el celular con la geocerca (distancia aproximada al punto central de la sede) o la tableta, que es un punto fijo. */
export function geoDetail(m: Pick<MarkView, 'channel' | 'geo' | 'distanceM' | 'accuracyM'>): string {
  if (m.channel === 'QR') {
    const d = m.distanceM != null ? `a unos ${m.distanceM} m de la sede` : 'distancia no informada';
    return `Dentro del área, ${d}${m.accuracyM != null ? ` (precisión ±${m.accuracyM} m)` : ''}`;
  }
  if (m.channel === 'TABLETA') return 'Tableta de la oficina (no usa la ubicación)';
  if (m.channel === 'MANUAL') return 'Registrada por Gestión de Personas';
  return '';
}
export const REJECTION_LABEL: Record<string, string> = {
  FUERA_DEL_AREA: 'Fuera del área', PRECISION_INSUFICIENTE: 'Ubicación imprecisa', QR_VENCIDO: 'QR vencido', QR_INVALIDO: 'QR no válido',
};
