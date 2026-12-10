/**
 * Subrogancias: quién reemplaza a una jefatura (o a quien aprueba) mientras está ausente.
 *
 * Regla: una subrogancia vigente (revokedAt nulo, hoy entre fromDate y toDate) saca a la persona ausente de la ruta de aprobación.
 *  - Con subrogante activo: este ocupa su lugar y actúa con su calidad (jefatura, subdirección o responsable).
 *  - Sin subrogante («suspender»): ocupa su lugar la primera persona activa, y no ausente, que esté sobre ella en la cadena.
 * Lo que ya estaba en curso a nombre de la persona ausente también lo puede resolver quien la reemplaza (`AuthUser.acting`).
 */
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const MAX_UP = 20;
export const SUBROGATION_REASONS = ['VACACIONES', 'LICENCIA', 'PERMISO', 'COMISION', 'DESVINCULACION', 'VACANTE', 'OTRO'] as const;
export type SubrogationReason = (typeof SUBROGATION_REASONS)[number];
export const SUBROGATION_REASON_LABEL: Record<SubrogationReason, string> = {
  VACACIONES: 'Feriado legal', LICENCIA: 'Licencia médica', PERMISO: 'Permiso', COMISION: 'Comisión de servicio', DESVINCULACION: 'Desvinculación o cese', VACANTE: 'Cargo vacante', OTRO: 'Otro motivo',
};

export const santiagoToday = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
/** Fecha «YYYY-MM-DD» como columna DATE (medianoche UTC). */
export const dateOnly = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

export interface AbsenceRow { absentId: string; substituteId: string | null; createdAt: Date }
export interface PersonLite { id: string; active: boolean; managerId: string | null }
export interface ActingFor { userId: string; fullName: string }

/**
 * Para cada persona ausente, quién la reemplaza hoy (o null si nadie puede). Si hay varias filas para la misma persona manda la más reciente.
 * `people` debe incluir a las personas ausentes, a sus subrogantes y a su cadena de jefaturas.
 */
export function resolveSubstitutes(rows: AbsenceRow[], people: Map<string, PersonLite>): Map<string, string | null> {
  const latest = new Map<string, AbsenceRow>();
  for (const r of [...rows].sort((a, b) => +a.createdAt - +b.createdAt)) latest.set(r.absentId, r);
  const absent = new Set(latest.keys());
  const pick = (x: string, seen: Set<string>): string | null => {
    const cand = latest.get(x)?.substituteId ?? null;
    if (cand && cand !== x) {
      const p = people.get(cand);
      if (p?.active) {
        if (!absent.has(cand)) return cand;
        // El subrogante también está ausente: actúa quien lo reemplaza a él.
        if (!seen.has(cand)) { const r = pick(cand, new Set([...seen, x])); if (r && r !== x) return r; }
      }
    }
    // Sin subrogante utilizable: el siguiente nivel de la cadena.
    let cur = people.get(x)?.managerId ?? null;
    for (let i = 0; cur && i < MAX_UP; i++) {
      const p = people.get(cur);
      if (!p) break;
      if (p.active && !absent.has(cur)) return cur;
      cur = p.managerId;
    }
    return null;
  };
  return new Map([...absent].map((x) => [x, pick(x, new Set([x]))]));
}

/** Sube por las jefaturas de las personas dadas hasta tener a todas las que hacen falta (acotado por MAX_UP). */
async function loadPeople(prisma: PrismaService, ids: string[]): Promise<Map<string, PersonLite>> {
  const people = new Map<string, PersonLite>();
  let frontier = [...new Set(ids)];
  for (let i = 0; frontier.length && i <= MAX_UP; i++) {
    const rows = await prisma.user.findMany({ where: { id: { in: frontier } }, select: { id: true, active: true, managerId: true } });
    for (const r of rows) people.set(r.id, r);
    frontier = [...new Set(rows.map((r) => r.managerId).filter((m): m is string => !!m && !people.has(m)))];
  }
  return people;
}

/** Subrogancias que rigen hoy. */
export async function activeAbsences(prisma: PrismaService, today = santiagoToday()): Promise<AbsenceRow[]> {
  const d = dateOnly(today);
  return prisma.subrogation.findMany({
    where: { revokedAt: null, fromDate: { lte: d }, OR: [{ toDate: null }, { toDate: { gte: d } }] },
    select: { absentId: true, substituteId: true, createdAt: true },
  });
}

export interface SubrogationState { acting: ActingFor[]; replacedBy: ActingFor | null }
/** Personas a las que reemplaza `userId` hoy y, si él mismo está ausente, quién lo reemplaza. Sin subrogancias vigentes cuesta una sola consulta. */
export async function subrogationState(prisma: PrismaService, userId: string): Promise<SubrogationState> {
  const rows = await activeAbsences(prisma);
  if (!rows.length) return { acting: [], replacedBy: null };
  const people = await loadPeople(prisma, rows.flatMap((r) => [r.absentId, ...(r.substituteId ? [r.substituteId] : [])]));
  const eff = resolveSubstitutes(rows, people);
  const covered = [...eff].filter(([, s]) => s === userId).map(([x]) => x);
  const mine = eff.get(userId);
  const holder = mine && mine !== userId ? mine : null;
  const need = [...covered, ...(holder ? [holder] : [])];
  if (!need.length) return { acting: [], replacedBy: null };
  const names = new Map((await prisma.user.findMany({ where: { id: { in: need } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  return { acting: covered.map((id) => ({ userId: id, fullName: names.get(id) ?? '' })), replacedBy: holder ? { userId: holder, fullName: names.get(holder) ?? '' } : null };
}
/** Personas a las que `userId` reemplaza hoy. */
export async function actingFor(prisma: PrismaService, userId: string): Promise<ActingFor[]> { return (await subrogationState(prisma, userId)).acting; }

/** Personas por las que alguien puede ver lo que está a su nombre: ella misma y a quienes reemplaza. */
export const mineIds = (u: { id: string; acting?: ActingFor[] }) => [u.id, ...(u.acting ?? []).map((a) => a.userId)];
/**
 * Personas por las que alguien puede resolver (firmar, visar, autorizar) hoy. Quien está ausente con subrogante no resuelve lo suyo:
 * lo resuelve su subrogante hasta que termine la subrogancia.
 */
export const actIds = (u: { id: string; acting?: ActingFor[]; replacedBy?: ActingFor | null }) => [...(u.replacedBy ? [] : [u.id]), ...(u.acting ?? []).map((a) => a.userId)];
@Injectable()
export class SubrogationLookup {
  constructor(private readonly prisma: PrismaService) {}
  /** Persona ausente -> quien la reemplaza hoy (null: nadie). Vacío si no hay subrogancias vigentes. */
  async effective(): Promise<Map<string, string | null>> {
    const rows = await activeAbsences(this.prisma);
    if (!rows.length) return new Map();
    return resolveSubstitutes(rows, await loadPeople(this.prisma, rows.flatMap((r) => [r.absentId, ...(r.substituteId ? [r.substituteId] : [])])));
  }
  acting(userId: string) { return actingFor(this.prisma, userId); }
  /** Quién resuelve hoy lo que está a nombre de cada persona ausente de la lista (null: nadie). Solo trae a las que están ausentes. */
  async holders(ids: string[]): Promise<Map<string, { id: string; fullName: string; run: string } | null>> {
    const eff = await this.effective();
    const out = new Map<string, { id: string; fullName: string; run: string } | null>();
    const absent = [...new Set(ids)].filter((id) => eff.has(id));
    if (!absent.length) return out;
    const subs = [...new Set(absent.map((id) => eff.get(id)).filter((s): s is string => !!s))];
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: subs } }, select: { id: true, fullName: true, run: true } })).map((x) => [x.id, x]));
    for (const id of absent) { const s = eff.get(id); const p = s ? people.get(s) : undefined; out.set(id, s && s !== id && p ? { id: s, fullName: p.fullName, run: p.run } : null); }
    return out;
  }
}
