import { FieldDef } from '../ticketTypes';

export interface AdminCategory {
  id: string; name: string; priority: string; slaHours: number; useOwnSla: boolean; active: boolean; description: string | null; fields: FieldDef[];
  autoReply: string | null; autoClose: boolean; groupId: string | null; audience: 'INTERNO' | 'ESTABLECIMIENTO' | 'AMBOS';
}
export interface AdminAgent { id: string; userId: string; name: string; email: string | null; role: string; scope: string; hasSignature: boolean; groupIds: string[] }
export interface AdminGroup { id: string; name: string; active: boolean; members: { id: string; name: string }[] }
export interface AdminQueue {
  id: string; code: string; name: string; description: string | null; active: boolean; copyTeam: boolean; tickets: number;
  hoursIsDefault: boolean; hours: { weekday: number; startMin: number; endMin: number }[];
  sla: { priority: string; firstResponseMin: number; resolutionMin: number; isDefault: boolean }[];
  groups: AdminGroup[]; categories: AdminCategory[]; agents: AdminAgent[];
}
export interface AdminReply { id: string; title: string; folder: string | null; body: string; action: string; secretHours: number; active: boolean; uses: number }
export interface Report {
  days: number; total: number; open: number; autoClosed: number; overdueOpen: number; byCategory: { name: string; count: number }[]; bySchool: { rbd: string; count: number }[];
  firstResponse: { measured: number; within: number; pct: number | null; avgMinutes: number | null }; resolution: { measured: number; within: number; pct: number | null }; rating: { count: number; avg: number | null };
}
