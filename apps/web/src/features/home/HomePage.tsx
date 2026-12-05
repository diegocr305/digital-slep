import { useQuery } from '@tanstack/react-query';
import { MOVEMENT_TYPE_LABEL, MovementType } from '@slep/shared';
import { Link } from 'react-router-dom';
import { Alert, Card, DataTable, EmptyState, GreetingCard, LinkButton, QuickAccess, StatCard, StatusChip } from '../../components/ui';
import { profileOf, useNavItems } from '../../app/nav';
import { TI_STAFF, api, hasAny } from '../../lib/api';
import { useMe } from '../auth/auth';
import { usePlanningMe } from '../planning/PlanningHome';

interface Deadline { id: string; label: string; dueAt: string; movementId?: string; recipientName?: string }
interface Dashboard {
  scope: 'personal' | 'institucional';
  mine: {
    assets: { id: string; category: string; brand?: string; model?: string; serial?: string; inventoryNumber?: string }[];
    movements: { id: string; type: MovementType; status: string; createdAt: string }[];
    pendingSignatures: { id: string; role: string; since: string; movement: { id: string; type: MovementType; recipientName: string } | null }[];
  };
  assets?: { byStatus: Record<string, number>; byReconciliation: Record<string, number> };
  movements?: { pendingByStatus: Record<string, number> };
  loans?: { dueSoon: Deadline[]; overdue: Deadline[] };
  tasks?: { id: string; title: string; createdAt: string; movementId?: string; recipientName?: string }[];
}

const fmt = (d: string) => new Date(d).toLocaleDateString('es-CL');

export function HomePage() {
  const { me } = useMe();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dashboard>('/dashboard') });
  const permits = useQuery({ queryKey: ['permits', 'inbox'], queryFn: () => api<{ id: string; kindLabel: string; requester: { name: string } }[]>('/permits/inbox'), retry: false });
  const planning = usePlanningMe();
  const nav = useNavItems(me, !!planning.data && (planning.data.admin || planning.data.instruments.length > 0));
  const tickets = useQuery({ queryKey: ['tickets', 'summary'], queryFn: () => api<{ agent: boolean; waitingOnMe: number; queueNew: number; overdue: number }>('/tickets/summary'), retry: false });
  const canRecover = hasAny(me, [...TI_STAFF, 'GESTION_PERSONAS']);
  const recov = useQuery({ queryKey: ['recoveries-summary'], queryFn: () => api<{ open: number; overdue: number }>('/recoveries/summary'), enabled: canRecover, retry: false });
  if (q.isLoading) return <p role="status">Cargando…</p>;
  if (q.isError || !q.data) return <Alert tone="danger">No fue posible cargar el inicio.</Alert>;
  const d = q.data;
  const s = d.assets?.byStatus ?? {};
  const total = Object.values(s).reduce((a, b) => a + b, 0);
  const pend = d.movements?.pendingByStatus ?? {};

  return (
    <>
      <GreetingCard title={`Hola, ${me?.fullName}`}>SLEP Valparaíso{profileOf(me) ? ` · ${profileOf(me)}` : ''}</GreetingCard>
      <QuickAccess items={nav.quick} />
      {!!tickets.data && (tickets.data.waitingOnMe > 0 || (tickets.data.agent && (tickets.data.queueNew > 0 || tickets.data.overdue > 0))) && (
        <Alert tone={tickets.data.overdue ? 'danger' : 'info'}>
          Mesa de ayuda: {tickets.data.waitingOnMe > 0 ? ` solicitud(es) tuyas esperan tu respuesta o confirmación. ` : ''}{tickets.data.agent && tickets.data.queueNew > 0 ? ` nueva(s) en tu cola. ` : ''}{tickets.data.agent && tickets.data.overdue > 0 ? ` con plazo vencido. ` : ''}<Link className="underline" to="/mesa-ayuda">Abrir la mesa de ayuda</Link>
        </Alert>
      )}
      {!!recov.data?.open && (
        <Alert tone={recov.data.overdue ? 'danger' : 'warning'}>
          Hay {recov.data.open} equipo(s) por recuperar de personas desvinculadas{recov.data.overdue ? `, ${recov.data.overdue} con plazo vencido` : ''}. <Link className="underline" to="/equipamiento/recuperacion">Ver casos</Link>
        </Alert>
      )}

      {!!permits.data?.length && (
        <Card title="Solicitudes de permisos por firmar">
          <ul className="divide-y divide-[var(--color-border)]">
            {permits.data.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{p.kindLabel} · {p.requester.name}</span>
                <LinkButton to={`/permisos/${p.id}`}>Revisar y firmar</LinkButton>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {d.mine.pendingSignatures.length > 0 && (
        <Card title="Actas pendientes de tu firma">
          <ul className="divide-y divide-[var(--color-border)]">
            {d.mine.pendingSignatures.map((s) => s.movement && (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{MOVEMENT_TYPE_LABEL[s.movement.type]} · {s.movement.recipientName} <span className="text-sm text-[var(--color-muted)]">desde {fmt(s.since)}</span></span>
                <LinkButton to={`/equipamiento/movimientos/${s.movement.id}`}>Revisar y firmar</LinkButton>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {d.scope === 'institucional' && (
        <>
          <h2 className="mb-2 text-lg font-semibold text-[var(--color-ink)]">Equipamiento tecnológico</h2>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatCard label="Activos registrados" value={total} to="/equipamiento/activos" />
            <StatCard label="Asignados" value={s.ASIGNADO ?? 0} to="/equipamiento/activos?status=ASIGNADO" />
            <StatCard label="Disponibles" value={s.DISPONIBLE ?? 0} to="/equipamiento/activos?status=DISPONIBLE" />
            <StatCard label="En revisión técnica" value={s.EN_REVISION ?? 0} to="/equipamiento/devoluciones" />
            <StatCard label="Actas por firmar" value={(pend.LISTO_PARA_FIRMA ?? 0) + (pend.FIRMA_EN_PROCESO ?? 0)} to="/equipamiento/movimientos" />
            <StatCard label="Por conciliar con Servicios Generales" value={d.assets?.byReconciliation.PENDIENTE_CONCILIACION ?? 0} />
          </div>

          {!!d.loans?.overdue.length && (
            <Alert tone="danger">
              {d.loans.overdue.length === 1 ? 'Hay 1 préstamo temporal vencido.' : `Hay ${d.loans.overdue.length} préstamos temporales vencidos.`}
            </Alert>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Préstamos temporales vencidos o por vencer (7 días)">
              <DataTable<Deadline>
                caption="Préstamos por vencer"
                rows={[...(d.loans?.overdue ?? []), ...(d.loans?.dueSoon ?? [])]}
                rowKey={(r) => r.id}
                columns={[
                  { header: 'Funcionario', cell: (r) => (r.movementId ? <Link className="underline" to={`/equipamiento/movimientos/${r.movementId}`}>{r.recipientName}</Link> : '—') },
                  { header: 'Devolución', cell: (r) => fmt(r.dueAt) },
                  { header: 'Estado', cell: (r) => <StatusChip status={new Date(r.dueAt) < new Date() ? 'VENCIDO' : 'VIGENTE'} /> },
                ]}
              />
            </Card>
            <Card title="Tareas pendientes">
              <DataTable
                caption="Tareas pendientes"
                rows={d.tasks ?? []}
                rowKey={(t) => t.id}
                columns={[
                  { header: 'Tarea', cell: (t) => t.title },
                  { header: 'Movimiento', cell: (t) => (t.movementId ? <Link className="underline" to={`/equipamiento/movimientos/${t.movementId}`}>{t.recipientName}</Link> : '—') },
                ]}
              />
            </Card>
          </div>
        </>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Equipos bajo mi custodia">
          {d.mine.assets.length ? (
            <ul className="divide-y divide-[var(--color-border)]">
              {d.mine.assets.map((a) => (
                <li key={a.id} className="py-2">
                  <span className="font-medium">{a.category} {a.brand} {a.model}</span>
                  <span className="block text-sm text-[var(--color-muted)]">Serie {a.serial ?? '—'} · Inventario {a.inventoryNumber ?? '—'}</span>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No tienes equipos asignados" />}
        </Card>
        <Card title="Mis actas">
          <DataTable
            caption="Mis actas"
            rows={d.mine.movements}
            rowKey={(m) => m.id}
            columns={[
              { header: 'Tipo', cell: (m) => <Link className="underline" to={`/equipamiento/movimientos/${m.id}`}>{MOVEMENT_TYPE_LABEL[m.type]}</Link> },
              { header: 'Fecha', cell: (m) => fmt(m.createdAt) },
              { header: 'Estado', cell: (m) => <StatusChip status={m.status} /> },
            ]}
          />
        </Card>
      </div>
    </>
  );
}
