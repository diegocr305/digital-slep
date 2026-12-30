import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Breadcrumb, Card, DataTable, EmptyState, FormField, LinkButton, PageTitle, Pager, SelectField, Tabs } from '../../components/ui';
import { api } from '../../lib/api';
import { SlaChip } from './ticketTypes';

export const STATUS_LABEL: Record<string, string> = {
  NUEVO: 'Nuevo', EN_CURSO: 'En curso', EN_ESPERA: 'Esperando respuesta', RESUELTO: 'Resuelto', CERRADO: 'Cerrado', CANCELADO: 'Cancelado',
};
export const PRIORITY_LABEL: Record<string, string> = { BAJA: 'Baja', MEDIA: 'Media', ALTA: 'Alta', URGENTE: 'Urgente' };
export interface TicketRow {
  id: string; code: string; title: string; status: string; priority: string; queue: string; category: string; requester: string; assignee: string | null;
  createdAt: string; updatedAt: string; slaDueAt: string; overdue: boolean; slaState?: string; paused?: boolean; firstResponseOverdue?: boolean;
}
interface Page { total: number; page: number; pageSize: number; data: TicketRow[] }
export interface TicketSummary { agent: boolean; supervisor?: boolean; mineOpen: number; waitingOnMe: number; queueNew: number; assignedToMe: number; overdue: number }
export const fmtDate = (d: string) => new Date(d).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });

const columns = (agent: boolean) => [
  { header: 'Código', cell: (t: TicketRow) => <Link className="underline" to={`/mesa-ayuda/${t.id}`}>{t.code}</Link> },
  { header: 'Asunto', cell: (t: TicketRow) => <>{t.title}<span className="block text-sm text-[var(--color-muted)]">{t.queue} · {t.category}</span></> },
  ...(agent ? [{ header: 'Solicita', cell: (t: TicketRow) => t.requester }] : []),
  { header: 'Estado', cell: (t: TicketRow) => STATUS_LABEL[t.status] ?? t.status },
  { header: 'Prioridad', cell: (t: TicketRow) => PRIORITY_LABEL[t.priority] ?? t.priority },
  ...(agent ? [{ header: 'Asignado a', cell: (t: TicketRow) => t.assignee ?? 'Sin asignar' }] : []),
  { header: 'Plazo', cell: (t: TicketRow) => <>{fmtDate(t.slaDueAt)}{t.slaState ? <span className="ml-1"><SlaChip state={t.slaState} /></span> : t.overdue && <strong className="ml-1 text-[var(--color-danger)]">Vencido</strong>}</> },
];

function MyTickets() {
  const [scope, setScope] = useState<'abiertas' | 'cerradas'>('abiertas');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['tickets', 'mine', scope, page], queryFn: () => api<Page>(`/tickets/mine?scope=${scope}&page=${page}`) });
  return (
    <Card>
      <Tabs label="Estado de mis solicitudes" tabs={[{ id: 'abiertas', label: 'Abiertas' }, { id: 'cerradas', label: 'Cerradas' }]} value={scope} onChange={(s) => { setScope(s); setPage(1); }} />
      {q.isError && <Alert tone="danger">No fue posible cargar tus solicitudes.</Alert>}
      {q.data && (q.data.data.length
        ? <DataTable<TicketRow> caption="Mis solicitudes" rows={q.data.data} rowKey={(t) => t.id} columns={columns(false)} />
        : <EmptyState title={scope === 'abiertas' ? 'No tienes solicitudes abiertas' : 'No tienes solicitudes cerradas'} />)}
      {q.data && <Pager page={page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />}
    </Card>
  );
}

function Inbox() {
  const [who, setWho] = useState('todas');
  const [status, setStatus] = useState('');
  const [sla, setSla] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page), ...(who !== 'todas' ? { who } : {}), ...(status ? { status } : {}), ...(sla ? { sla } : {}), ...(query ? { query } : {}) });
  const q = useQuery({ queryKey: ['tickets', 'queue', who, status, sla, query, page], queryFn: () => api<Page>(`/tickets/queue?${params}`), retry: false });
  return (
    <Card>
      <div className="grid gap-3 md:grid-cols-4">
        <SelectField label="Asignación" value={who} onChange={(e) => { setWho(e.target.value); setPage(1); }}>
          <option value="todas">Todas</option><option value="yo">Asignadas a mí</option><option value="sin_asignar">Sin asignar</option>
        </SelectField>
        <SelectField label="Estado" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Abiertas</option>{['NUEVO', 'EN_CURSO', 'EN_ESPERA', 'RESUELTO'].map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}<option value="cerradas">Cerradas y canceladas</option><option value="todas">Todas</option>
        </SelectField>
        <SelectField label="Plazo" value={sla} onChange={(e) => { setSla(e.target.value); setPage(1); }}>
          <option value="">Todos</option><option value="vencidos">Solo vencidos</option>
        </SelectField>
        <FormField label="Buscar por código, asunto o persona" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
      </div>
      {q.isError && <Alert tone="warning">No atiendes ninguna cola.</Alert>}
      {q.data && (q.data.data.length
        ? <DataTable<TicketRow> caption="Bandeja de la mesa" rows={q.data.data} rowKey={(t) => t.id} columns={columns(true)} />
        : <EmptyState title="No hay solicitudes con esos filtros" />)}
      {q.data && <Pager page={page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />}
    </Card>
  );
}

export function TicketsPage() {
  const summary = useQuery({ queryKey: ['tickets', 'summary'], queryFn: () => api<TicketSummary>('/tickets/summary'), retry: false });
  const [tab, setTab] = useState<'mias' | 'bandeja'>('mias');
  const s = summary.data;
  return (
    <>
      <Breadcrumb items={[{ label: 'Mesa de ayuda' }]} />
      <PageTitle actions={<div className="flex flex-wrap gap-2">{s?.agent && <LinkButton to="/mesa-ayuda/mi-configuracion" variant="secondary">Mi firma y respuestas</LinkButton>}{s?.supervisor && <LinkButton to="/mesa-ayuda/informe" variant="secondary">Informe</LinkButton>}<LinkButton to="/mesa-ayuda/nueva">Nueva solicitud</LinkButton></div>}>Mesa de ayuda</PageTitle>
      {s && s.waitingOnMe > 0 && <Alert tone="warning">Tienes {s.waitingOnMe} solicitud(es) que esperan tu respuesta o tu confirmación.</Alert>}
      {s?.agent ? (
        <>
          <Tabs label="Vistas de la mesa" tabs={[{ id: 'mias', label: 'Mis solicitudes' }, { id: 'bandeja', label: `Bandeja de la mesa (${s.queueNew} nuevas${s.overdue ? `, ${s.overdue} vencidas` : ''})` }]} value={tab} onChange={setTab} />
          {tab === 'mias' ? <MyTickets /> : <Inbox />}
        </>
      ) : <MyTickets />}
    </>
  );
}
