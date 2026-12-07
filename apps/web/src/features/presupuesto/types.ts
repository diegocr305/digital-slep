export interface CdpSummary {
  id: string; code: string; year: number; program: string; title: string; subsidy: string; status: string; statusLabel: string; requester: string; unit: string | null;
  total: number; assignee: string | null; updatedAt: string; cdpNumber: number | null; cdpStatus: string | null; signAs?: string | null; myTurn?: boolean; submittedAt?: string | null;
}
export interface CdpItem { cmCode?: string; quantity: number; detail: string; unitPrice: number }
export interface CdpFormData {
  program: 'P01' | 'P02'; title: string; subsidy: string; justification: string; uatpApproval: boolean; inPac: boolean; pacCode: string; projectId: string; imputationHint: string;
  taxExempt: boolean; dispatchAddress: string; contact: string; items: CdpItem[];
}
export interface CdpEvent { id: string; at: string; actor: string; capacity: string; action: string; reason: string | null; from: string | null; to: string | null; next: string | null; version: number }
export interface CdpCheck { code: string; label: string; ok: boolean; detail?: string; blocking: boolean }
export interface CdpLine { rbd: string; subsidy: string; name: string; amount: number }
export interface CdpCertificate {
  id: string; number: number | null; status: string; statusLabel: string; replacesId: string | null; voidReason: string | null; issuedAt: string | null;
  activity: string; financing: string; budgetFolio: string; projectCode: string; subtitle: string; item: string; assignment: string; glosa: string; exerciseYear: number;
  totalBudget: number; committed: number; actAmount: number; finalBalance: number; balanceSource: string | null; balanceDate: string | null; observations: string | null; lines: CdpLine[];
}
export interface CdpSigning {
  cdpId: string; documentSha256: string; status: string; verificationCode: string | null; myTurn: boolean; signAs: string | null; position: number | null; total: number;
  signers: { seq: number; name: string; capacity: string | null; status: string; signedAt: string | null; mine: boolean }[];
}
export interface CdpDetail {
  id: string; code: string; year: number; program: string; status: string; statusLabel: string; title: string; subsidy: string;
  requester: { id: string; name: string; unit: string | null }; form: CdpFormData; totals: { net: number; tax: number; total: number; lines: number[] };
  version: number; formNumber: string | null; assignee: { id: string; name: string | null } | null; submittedAt: string | null;
  returned: { by: string | null; reason: string | null; fields: { field: string; message: string }[] } | null;
  route: { stage: string; approverId: string; approverName: string; label: string; state: 'VISADO' | 'PENDIENTE' | 'ESPERA' }[];
  attachments: { id: string; kind: string; kindLabel: string; filename: string; at: string }[];
  events: CdpEvent[]; checks: CdpCheck[]; cdp: CdpCertificate | null; signing: CdpSigning | null;
  abilities: {
    edit: boolean; submit: boolean; desist: boolean; visar: boolean; pronounce: boolean; pronounceAs: string | null; presupuesto: boolean; own: boolean; prepareCdp: boolean; takeable: boolean;
    sign: boolean; decline: boolean; voidCdp: boolean; replaceCdp: boolean; downloadSigned: boolean; downloadOriginal: boolean; open: boolean;
  };
}
export interface CdpOptions { pac: { code: string; label: string }[]; rules: { sepRequiresPme: boolean; outOfPacRequiresJustification: boolean; basesRequired: boolean; taxRate: number } }

export const PROGRAMS = [{ value: 'P01', label: 'P01 · Gestión Institucional' }, { value: 'P02', label: 'P02 · Servicio Educativo' }];
export const SUBSIDIES = ['REGULAR', 'PIE', 'SEP', 'MANTENCIÓN', 'JUNJI', 'FAEP', 'PRO-RETENCIÓN', 'OTRA'];
export const ATTACHMENT_KINDS: Record<string, string> = {
  BASES: 'Bases técnicas o TDR', PME: 'Evidencia del PME (compras SEP)', PAC: 'Justificación de compra fuera del PAC', UATP: 'Aprobación de UATP', OTRO: 'Otro antecedente', SALDO: 'Respaldo del saldo (solo Presupuesto)',
};
export const EVENT_LABEL: Record<string, string> = {
  CREADA: 'Solicitud creada', ENVIADA: 'Enviada a visación', REENVIADA: 'Reenviada con correcciones', VISADA: 'Visada', DEVUELTA: 'Devuelta para corregir', RECHAZADA: 'Rechazada', DESISTIDA: 'El requirente desistió',
  ASIGNADA: 'Asignada a un analista', ADJUNTO_AGREGADO: 'Adjunto agregado', ADJUNTO_QUITADO: 'Adjunto quitado', CDP_BORRADOR: 'Borrador del CDP guardado', CDP_BLOQUEADO: 'Emisión bloqueada por validaciones',
  ENVIADA_A_FIRMA: 'CDP enviado a firma', FIRMA: 'Firma registrada', FIRMA_RECHAZADA: 'Firma devuelta a Presupuesto', CDP_EMITIDO: 'CDP emitido', CDP_ANULADO: 'CDP anulado', CDP_RECTIFICACION: 'Rectificación iniciada',
};

export const clp = (n: number) => `$ ${n.toLocaleString('es-CL')}`;
export const fmtDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleString('es-CL', { timeZone: 'America/Santiago' }) : '—');

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';
const TONE: Record<string, Tone> = {
  BORRADOR: 'neutral', JEFATURA: 'warning', SUBDIRECCION: 'warning', PRESUPUESTO: 'info', DEVUELTA: 'warning', EN_FIRMA: 'info', EMITIDA: 'success', EMITIDO: 'success',
  RECHAZADA: 'danger', DESISTIDA: 'neutral', ANULADA: 'danger', ANULADO: 'danger', REEMPLAZADO: 'neutral',
};
export const TONE_CLASS: Record<Tone, string> = {
  success: 'bg-[#e8f5e9] text-[#1b5e20]', warning: 'bg-[#fbe9e7] text-[#bf360c]', danger: 'bg-[#ffebef] text-[#be0a1f]', info: 'bg-[#e3f2fd] text-[#0d47a1]', neutral: 'bg-[#e0e0e0] text-[#373737]',
};
export const toneOf = (status: string): Tone => TONE[status] ?? 'neutral';
