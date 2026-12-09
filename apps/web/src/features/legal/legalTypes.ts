import type { LegalType } from '@slep/shared';

export interface DeadlineView {
  id: string; code: string; label: string; startDate: string; days: number | null; dueDate: string; originalDueDate: string; extended: boolean;
  status: 'VIGENTE' | 'CUMPLIDO' | 'CANCELADO'; provisional: boolean; note: string | null; doneAt: string | null; canExtend: boolean;
  state: string; stateLabel?: string; daysLeft: number | null;
}
export interface Party { id: string; kind: string; fullName: string; run: string | null; position: string | null; email: string | null; phone: string | null; note: string | null }
export interface Hearing { id: string; partyId: string | null; partyName: string | null; kind: string; modality: string; scheduledAt: string; place: string | null; status: string; note: string | null }
export interface AccessRow { id: string; userId: string; name: string; position: string | null; role: string; roleLabel: string; fromAt: string; toAt: string | null; note: string | null }
export interface DocVersion { version: number; status: 'BORRADOR' | 'FINAL'; reason: string | null; createdAt: string; folioFrom: number | null; folioTo: number | null; hasPdf: boolean }
export interface DocSummary { id: string; title: string; templateCode: string | null; status: 'BORRADOR' | 'FINAL'; currentVersion: number; createdAt: string; versions: DocVersion[] }
export interface FileRow { id: string; title: string; kind: string; folioFrom: number | null; folioTo: number | null; createdAt: string; filename: string; size: number }
export interface EventRow { id: string; at: string; actor: string; kind: string; body: string }
export interface Milestone { code: string; label: string; help: string; toStage: string | null; closes: boolean }
export interface CaseDetail {
  id: string; code: string; type: LegalType; typeLabel: string; regime: string | null; title: string; subject: string | null; stage: string; stageLabel: string; stages: { code: string; label: string }[];
  rexNumber: string | null; rexDate: string | null; externalRef: string | null; reserved: boolean; openedAt: string; closedAt: string | null; closeNote: string | null; folioNext: number;
  me: { admin: boolean; roles: string[]; lead: boolean; write: boolean; manage: boolean };
  milestones: Milestone[]; deadlines: DeadlineView[]; nextDeadline: { label: string; dueDate: string; state: string; stateLabel: string; daysLeft: number } | null;
  parties: Party[]; hearings: Hearing[]; access: AccessRow[]; documents: DocSummary[]; files: FileRow[]; index: { kind: string; title: string; folioFrom: number; folioTo: number; at: string }[];
  templates: { code: string; name: string; folder: string | null }[]; failedNotices: Record<string, number>; events: EventRow[];
}
export interface ListItem {
  id: string; code: string; type: string; typeLabel: string; regime: string | null; title: string; stage: string; stageLabel: string; rexNumber: string | null; openedAt: string; closedAt: string | null; reserved: boolean;
  team: { role: string; roleLabel: string; name: string }[]; next: { label: string; dueDate: string; state: string; stateLabel: string; daysLeft: number } | null;
}
export interface Listing { canCreate: boolean; types?: string[]; items: ListItem[] }
export interface PersonLite { id: string; run: string; fullName: string; position: string | null }

export const STATE_TONE: Record<string, string> = {
  VENCIDO: 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]', HOY: 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]',
  PROXIMO: 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]', EN_PLAZO: 'bg-[var(--color-info-bg,#e8f1fb)] text-[var(--color-ink)]',
};
export const fmtDate = (iso: string) => iso.split('-').reverse().join('-');
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' });
/** Fecha y hora en Santiago como AAAA-MM-DD y HH:MM, para rellenar los campos al reprogramar. */
export function santiagoParts(iso: string) {
  const d = new Date(iso);
  const date = d.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
  const time = d.toLocaleTimeString('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false });
  return { date, time };
}
