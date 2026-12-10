/**
 * Cargos vacantes. Un cargo que existe en la estructura pero no tiene titular se representa con un registro de persona de origen «cargo»
 * (inactivo, sin RUN real, sin correo y sin acceso) que ocupa su lugar en la cadena de jefaturas:
 *   quien depende del cargo -> cargo vacante -> jefatura del cargo.
 * Quien lo ejerce se registra como subrogancia con motivo «Cargo vacante», así que ocupa su lugar con la misma regla de siempre
 * (firma en su nombre, aparece como «Nombre (S)» y los pendientes le llegan). Cuando haya un titular, la carga de Gestión de Personas
 * apunta a esa persona como jefatura y el cargo deja de intervenir; mientras tanto la carga no deshace esta configuración.
 */
import { PrismaClient } from '@prisma/client';
import { dateOnly, santiagoToday } from './subrogation';

type Db = Pick<PrismaClient, 'user' | 'subrogation' | 'orgMembership'>;
export interface VacantPostInput {
  /** Nombre del cargo, por ejemplo «Encargado/a de Calidad de Vida». */
  name: string;
  /** Jefatura a la que reporta el cargo. */
  reportsToId: string;
  /** Personas que dependen del cargo. */
  memberIds: string[];
  /** Quién lo ejerce mientras esté vacante. Sin valor, las solicitudes suben a la jefatura del cargo. */
  actingId: string | null;
  /** Documento que respalda la designación, solo como referencia. */
  document?: string | null;
  createdById: string;
}
export interface VacantPostResult { postId: string; created: boolean; moved: number; subrogation: 'creada' | 'igual' | 'reemplazada' }

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Crea o actualiza el cargo vacante. Repetirlo con los mismos datos no cambia nada. */
export async function ensureVacantPost(db: Db, input: VacantPostInput): Promise<VacantPostResult> {
  const name = input.name.trim();
  if (name.length < 3) throw new Error('El cargo necesita un nombre');
  if (input.actingId && input.actingId === input.reportsToId) throw new Error('Quien ejerce el cargo no puede ser la jefatura del cargo');
  if (input.memberIds.includes(input.reportsToId)) throw new Error('La jefatura del cargo no puede depender del mismo cargo');
  const run = `CARGO-${slug(name)}`;
  const boss = await db.user.findUnique({ where: { id: input.reportsToId }, select: { id: true, memberships: { select: { orgUnitId: true }, take: 1, orderBy: { id: 'asc' } } } });
  if (!boss) throw new Error('La jefatura del cargo no existe');
  let post = await db.user.findUnique({ where: { run } });
  const created = !post;
  if (!post) post = await db.user.create({ data: { run, fullName: name, position: 'Cargo vacante', active: false, source: 'cargo', managerId: boss.id } });
  else post = await db.user.update({ where: { id: post.id }, data: { fullName: name, managerId: boss.id } });
  const unitId = boss.memberships[0]?.orgUnitId;
  if (unitId) await db.orgMembership.upsert({ where: { userId_orgUnitId: { userId: post.id, orgUnitId: unitId } }, create: { userId: post.id, orgUnitId: unitId, isHead: false }, update: {} });
  const moved = (await db.user.updateMany({ where: { id: { in: input.memberIds }, NOT: { managerId: post.id } }, data: { managerId: post.id } })).count;
  const current = await db.subrogation.findFirst({ where: { absentId: post.id, revokedAt: null }, orderBy: { createdAt: 'desc' } });
  let subrogation: VacantPostResult['subrogation'] = 'igual';
  if (!current || current.substituteId !== input.actingId) {
    if (current) await db.subrogation.update({ where: { id: current.id }, data: { revokedAt: new Date(), revokedById: input.createdById } });
    await db.subrogation.create({ data: { absentId: post.id, substituteId: input.actingId, fromDate: dateOnly(santiagoToday()), toDate: null, reason: 'VACANTE', note: 'Cargo sin titular', document: input.document ?? null, createdById: input.createdById } });
    subrogation = current ? 'reemplazada' : 'creada';
  }
  return { postId: post.id, created, moved, subrogation };
}
