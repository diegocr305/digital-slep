import { useQuery } from '@tanstack/react-query';
import { MOVEMENT_TYPE_LABEL, MovementType } from '@slep/shared';
import { Link } from 'react-router-dom';
import { Alert, Card, DataTable, EmptyState, PageTitle, StatCard, StatusChip } from '../../components/ui';
import { api } from '../../lib/api';
import { useMe } from '../auth/auth';

interface Deadline { id: string; label: string; dueAt: string; movementId?: string; recipientName?: string }
interface Dashboard {
  scope: 'personal' | 'institucional';
  mine: {
    assets: { id: string; category: string; brand?: string; model?: string; serial?: string; inventoryNumber?: string }[];
    movements: { id: string; type: MovementType; status: string; createdAt: string }[];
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
  if (q.isLoading) return <p role="status">Cargando…</p>;
  if (q.isError || !q.data) return <Alert tone="danger">No fue posible cargar el inicio.</Alert>;
  const d = q.data;
  const s = d.assets?.byStatus ?? {};
  const total = Object.values(s).reduce((a, b) => a + b, 0);
  const pend = d.movements?.pendingByStatus ?? {};

  return (
    <>
      <PageTitle>Hola, {me?.fullName.split(' ')[0]}</PageTitle>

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
