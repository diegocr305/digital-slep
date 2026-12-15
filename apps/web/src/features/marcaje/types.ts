export interface MarkView { kind: 'ENTRADA' | 'SALIDA'; at: string; time: string; channel: string; status: string }
export interface Today { day: string; serverNow: string; marks: MarkView[]; next: 'ENTRADA' | 'SALIDA' | null; hasPin: boolean; pinUpdatedAt: string | null }
export interface MonthDays { month: string; days: { day: string; entry?: MarkView; exit?: MarkView }[] }
export interface MarkResult { kind: 'ENTRADA' | 'SALIDA'; at: string; time: string; message: string; name?: string }
export interface KioskQr { url: string; image: string; rotateSeconds: number; serverNow: string; siteName: string; deviceName: string }
export interface Site { id: string; name: string; lat: number; lng: number; radiusM: number; accuracyTolM: number; maxAccuracyM: number; minIntervalMin: number; active: boolean }
export interface Device { id: string; name: string; site: string; siteId: string; active: boolean; lastSeenAt: string | null }
export interface SummaryRow { userId: string; name: string; run: string; entry?: MarkView; exit?: MarkView; minutes: number | null; flags: string[] }
export interface Summary { date: string; rows: SummaryRow[]; withoutEntry: { userId: string; name: string }[]; totals: { people: number; marks: number } }
export const KIND_LABEL: Record<string, string> = { ENTRADA: 'Entrada', SALIDA: 'Salida' };
export const CHANNEL_LABEL: Record<string, string> = { TABLETA: 'Tableta', QR: 'Celular (QR)', MANUAL: 'Contingencia' };
export const fmtDay = (iso: string) => iso.slice(0, 10).split('-').reverse().join('-');
export const fmtMinutes = (m: number | null) => (m == null ? '—' : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`);
