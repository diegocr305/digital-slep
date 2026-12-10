import type { PermitKind, PermitStatus } from '@slep/shared';

export interface PermitSigner { role: string; roleLabel: string; name: string; status: string; signedAt?: string | null; current: boolean; onBehalfOf?: string }
export interface Permit {
  id: string; kind: PermitKind; kindLabel: string; unit: 'días' | 'horas'; status: PermitStatus; statusLabel: string;
  requester: { id: string; name: string; runMasked: string; position?: string | null; unit?: string | null };
  startDate: string; endDate: string; amount: number; dayPart?: 'MANANA' | 'TARDE' | null; startTime?: string | null; endTime?: string | null;
  reason?: string | null; exceptionReason?: string | null; balanceAtRequest: number | null;
  rejection: { role: string; reason: string; at: string } | null;
  createdAt: string;
  document: { id: string; sha256: string; signedSha256?: string | null; verificationCode?: string | null; signatureStatus: string } | null;
  signers: PermitSigner[];
  canSign: boolean; canReject: boolean; canCancel: boolean;
}
export interface Balance { kind: PermitKind; year: number; unit: 'días' | 'horas'; base: number | null; used: number; available: number | null; asOf?: string | null }
export interface PreviewResult {
  computed: { amount: number; startDate: string; endDate: string; needsException: boolean; dayPart: string | null } | null;
  issues: { code: string; message: string }[];
  balance: Balance | null;
}
export interface Chain { manager: { fullName: string } | null; subdirector: { fullName: string } | null; responsible: { fullName: string } | null }

/** AAAA-MM-DD -> DD-MM-AAAA (sin pasar por Date: evita corrimientos de zona horaria). */
export const dmy = (iso: string) => iso.split('-').reverse().join('-');
export const num = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
export const period = (p: Permit) => (p.startDate === p.endDate ? dmy(p.startDate) : `${dmy(p.startDate)} al ${dmy(p.endDate)}`);
export const amountText = (p: Pick<Permit, 'amount' | 'unit'>) => `${num(p.amount)} ${p.unit}`;
