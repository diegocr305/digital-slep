import { FieldDef } from '../tickets/ticketTypes';

export interface Summary { id: string; code: string; type: string; status: string; statusLabel: string; requester: string; school: string | null; createdAt: string; dueAt: string | null; overdue: boolean; step: string | null }
export interface CatalogItem { id: string; name: string; description: string | null; fields: FieldDef[]; responseDays: number; open: boolean; nextOpenFrom: string | null; windows: { from: string; to: string }[] }
export interface EventRow { id: string; at: string; actor: string; kind: string; note: string | null; stepLabel: string | null; authMethod: string | null; digest: string | null }
export interface Detail {
  id: string; code: string; type: string; status: string; statusLabel: string; requester: string; requesterId: string; school: string | null; createdAt: string; dueAt: string | null; closedAt: string | null;
  step: string | null; stepIndex: number; steps: string[]; reviewers: string[]; fields: (FieldDef & { value: string })[]; hasLetter: boolean; letterNumber: number | null; letterAt: string | null; docDigitalRef: string | null;
  events: EventRow[]; canReview: boolean; canRespond: boolean; canCancel: boolean; canIssueLetter: boolean; canRegisterSend: boolean;
}
export interface AdminStep { label: string; users: { id: string; name: string; active: boolean }[] }
export interface AdminType {
  id: string; code: string; prefix: string; name: string; description: string | null; procedureCode: string | null; audience: 'INTERNO' | 'ESTABLECIMIENTO' | 'AMBOS'; fields: FieldDef[];
  windows: { from: string; to: string }[]; responseDays: number; letterTo: string | null; letterBody: string | null; active: boolean; requests: number; steps: AdminStep[];
}
export const EVENT_LABEL: Record<string, string> = {
  CREADA: 'Solicitud creada', OBSERVADA: 'Observaciones', RESPONDIDA: 'Respuesta a las observaciones', APROBADA_PASO: 'Paso aprobado', APROBADA: 'Aprobada', RECHAZADA: 'Rechazada',
  ANULADA: 'Anulada', CARTA: 'Carta emitida', ENVIADA_DOCDIGITAL: 'Enviada por DocDigital', CERRADA: 'Cerrada',
};
export const fmtDate = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('-') : '—');
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' });
