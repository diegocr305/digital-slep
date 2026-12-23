import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Alert, Card, DataTable, EmptyState, StatCard } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { PRIORITY_LABEL, fmtDate } from '../TicketsPage';
interface Row { id: string; code: string; title: string; status: string; priority: string; queue: string; requester: string; assignee: string | null; slaDueAt: string; firstResponseOverdue: boolean }
interface Agent { id: string; name: string; open: number; overdue: number; soon: number; waiting: number; resolved30: number }
export interface Panel {
  generatedAt: string;
  totals: { open: number; new: number; overdue: number; soon: number; unassigned: number; waiting: number };
  overdue: Row[]; soon: Row[]; unassigned: Row[]; byAgent: Agent[];
}
const link = (r: Row) => <Link className="underline" to={`/mesa-ayuda/${r.id}`}>{r.code}</Link>;
function List({ caption, rows, empty, dueLabel }: { caption: string; rows: Row[]; empty: string; dueLabel: string }) {
  return rows.length ? (
    <DataTable<Row> caption={caption} rows={rows} rowKey={(r) => r.id} columns={[
      { header: 'Solicitud', cell: link }, { header: 'Asunto', cell: (r) => r.title }, { header: 'Prioridad', cell: (r) => PRIORITY_LABEL[r.priority] ?? r.priority },
      { header: 'Solicita', cell: (r) => r.requester }, { header: 'Atiende', cell: (r) => r.assignee ?? 'Sin asignar' },
      { header: dueLabel, cell: (r) => (r.firstResponseOverdue ? 'Primera respuesta atrasada' : fmtDate(r.slaDueAt)) },
    ]} />
  ) : <EmptyState title={empty} />;
}
/** Qué vence, qué está sin atender y cuánto trabajo tiene cada agente, ahora. */
export function PanelTab({ queueId }: { queueId: string }) {
  const q = useQuery({ queryKey: ['tickets', 'panel', queueId], queryFn: () => api<Panel>(`/tickets/panel${queueId ? `?queueId=${queueId}` : ''}`), retry: false, refetchInterval: 60_000 });
  const p = q.data;
  if (q.isError) return <Alert tone="warning">{errorMessage(q.error)}</Alert>;
  if (!p) return <p role="status">Cargando…</p>;
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Abiertas" value={p.totals.open} />
        <StatCard label="Vencidas" value={p.totals.overdue} />
        <StatCard label="Vencen en 2 horas" value={p.totals.soon} />
        <StatCard label="Sin asignar" value={p.totals.unassigned} />
        <StatCard label="Nuevas" value={p.totals.new} />
        <StatCard label="Esperando respuesta" value={p.totals.waiting} />
      </div>
      <Card title="Carga por agente">
        {p.byAgent.length ? (
          <DataTable<Agent> caption="Carga por agente" rows={p.byAgent} rowKey={(a) => a.id} columns={[
            { header: 'Agente', cell: (a) => a.name }, { header: 'Abiertas', cell: (a) => a.open }, { header: 'Vencidas', cell: (a) => a.overdue },
            { header: 'Vencen en 2 h', cell: (a) => a.soon }, { header: 'Esperando respuesta', cell: (a) => a.waiting }, { header: 'Resueltas en 30 días', cell: (a) => a.resolved30 },
          ]} />
        ) : <EmptyState title="Nadie tiene solicitudes asignadas" />}
      </Card>
      <Card title="Vencidas"><List caption="Solicitudes vencidas" rows={p.overdue} empty="No hay solicitudes vencidas" dueLabel="Venció" /></Card>
      <Card title="Vencen en las próximas 2 horas"><List caption="Solicitudes por vencer" rows={p.soon} empty="Nada por vencer en las próximas 2 horas" dueLabel="Vence" /></Card>
      <Card title="Sin asignar"><List caption="Solicitudes sin asignar" rows={p.unassigned} empty="Todo está asignado" dueLabel="Plazo" /></Card>
      <p className="text-sm text-[var(--color-muted)]">Se actualiza cada minuto. Muestra hasta 30 solicitudes por lista; los plazos pausados no se cuentan como vencidos.</p>
    </div>
  );
}