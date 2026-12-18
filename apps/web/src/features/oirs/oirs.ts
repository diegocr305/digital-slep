import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';

export interface OirsContact { email: string; phone: string; hours: string; address: string; note: string; validated: boolean }
export interface OirsInfo {
  demo: boolean;
  environment: string;
  /** Qué valores siguen siendo de ejemplo (solo fuera de producción). */
  pendingValidation: string[];
  policy: { validated: boolean; categories: { code: string; label: string; days: number | null }[] };
  contact: OirsContact | null;
}
export const useOirsInfo = () => useQuery({ queryKey: ['oirs', 'info'], queryFn: () => api<OirsInfo>('/oirs/public/info'), staleTime: 60_000 });

export const CATEGORY_HELP: Record<string, string> = {
  SOLICITUD: 'Pedir información, un certificado o un trámite al Servicio.',
  SUGERENCIA: 'Proponer una mejora en la atención o en los servicios.',
  FELICITACION: 'Reconocer el trabajo de una persona o de un equipo.',
  RECLAMO: 'Informar un problema o una situación que considera irregular.',
};
export const dmy = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('-') : '');
export const dmyTime = (iso: string) => new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

export interface OirsRow {
  id: string; code: string; category: string; categoryLabel: string; status: string; statusLabel: string; subject: string; name: string | null;
  dueAt: string; internalDueAt: string; daysLeft: number | null; createdAt: string; deliveryMode: string;
  assignmentId?: string; assignmentStatus?: string; assignmentDueAt?: string;
}
export interface OirsAssignment {
  id: string; seq: number; assignee: { id: string; fullName: string; position: string | null }; groupKind: string; groupLabel: string; instruction: string; authorizationReason: string | null;
  status: string; dueAt: string; returnReason: string | null; contribution: string | null; contributedAt: string | null; observation: string | null; mine: boolean;
}
export interface OirsResponseRow { id: string; kind: string; templateCode: string | null; body: string; signature: string; status: string; sendError: string | null; sentAt: string | null; createdAt: string }
export interface OirsDetail {
  id: string; code: string; category: string; categoryLabel: string; status: string; statusLabel: string; channel: string; identityValidated: boolean; subject: string; description: string;
  sensitive: boolean; deliveryMode: string; deliveryStatus: string; citizen: { name: string; run: string | null; email: string; phone: string | null } | null;
  dueAt: string; internalDueAt: string; daysLeft: number | null; createdAt: string; closedAt: string | null;
  assignments: OirsAssignment[]; responses: OirsResponseRow[]; events: { at: string; actor: string; action: string; detail: string | null }[];
  can: { oirs: boolean; assignable: boolean };
}
export const ASSIGNMENT_LABEL: Record<string, string> = { PENDIENTE: 'Pendiente de aceptar', ACEPTADA: 'En trabajo', RESPONDIDA: 'Aporte entregado', OBSERVADA: 'Observada por OIRS', DEVUELTA: 'Devuelta a OIRS', ANULADA: 'Anulada' };
export const EVENT_LABEL: Record<string, string> = {
  INGRESO: 'Ingreso', DERIVACION: 'Derivación', ACEPTACION: 'Aceptación', DEVOLUCION: 'Devolución a OIRS', APORTE: 'Aporte entregado', ANULACION: 'Derivación anulada', OBSERVACION: 'Observación de OIRS',
  RESPUESTA_DIRECTA: 'Respuesta directa', APROBACION: 'Respuesta aprobada', ENVIO: 'Respuesta enviada', ERROR_ENVIO: 'Error de envío', ENTREGA_PRESENCIAL: 'Entrega presencial',
};
export const daysLeftText = (n: number | null) => (n === null ? '' : n < 0 ? `Vencido hace ${-n} día(s) hábil(es)` : n === 0 ? 'Vence hoy' : `${n} día(s) hábil(es)`);
