import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, DataTable, EmptyState, FormField, PageTitle, Pager, SelectField, Tabs } from '../../components/ui';
import { api, downloadFile } from '../../lib/api';
import { CdpChip, RequestsTable } from './Common';
import { CdpSummary, clp, fmtDate } from './types';

interface Page<T> { total: number; page: number; pageSize: number; rows: T[] }
interface BookRow { id: string; requestId: string; requestCode: string; number: number; year: number; program: string; status: string; statusLabel: string; issuedAt: string | null; activity: string; financing: string; budgetFolio: string; imputation: string; actAmount: number; finalBalance: number; requester: string; unit: string | null }
type Tab = 'revisar' | 'todas' | 'libro';

function Queue({ all }: { all: boolean }) {
  const [assignee, setAssignee] = useState('');
  const [program, setProgram] = useState('');
  const [status, setStatus] = useState('TODAS');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams({ ...(all ? { status } : {}), ...(assignee ? { assignee } : {}), ...(program ? { program } : {}), ...(query ? { query } : {}), page: String(page) }).toString();
  const list = useQuery({ queryKey: ['cdp', 'tray', qs], queryFn: () => api<Page<CdpSummary>>(`/presupuesto/tray?${qs}`) });
  return (
    <Card title={all ? 'Todas las solicitudes' : 'Esperan revisión de Presupuesto'}>
      <div className="mb-3 grid gap-3 md:grid-cols-4">
        <FormField label="Buscar por compra, solicitante o unidad" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        {all && (
          <SelectField label="Estado" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="TODAS">Todos</option><option value="JEFATURA">En jefatura</option><option value="SUBDIRECCION">En subdirección</option><option value="PRESUPUESTO">En Presupuesto</option>
            <option value="DEVUELTA">Devueltas</option><option value="EN_FIRMA">En firma</option><option value="EMITIDA">Emitidas</option><option value="RECHAZADA">Rechazadas</option><option value="DESISTIDA">Desistidas</option><option value="ANULADA">Anuladas</option>
          </SelectField>
        )}
        <SelectField label="Analista" value={assignee} onChange={(e) => { setAssignee(e.target.value); setPage(1); }}>
          <option value="">Todos</option><option value="me">Asignadas a mí</option><option value="none">Sin asignar</option>
        </SelectField>
        <SelectField label="Programa" value={program} onChange={(e) => { setProgram(e.target.value); setPage(1); }}>
          <option value="">Todos</option><option value="P01">P01</option><option value="P02">P02</option>
        </SelectField>
      </div>
      {list.data && list.data.rows.length > 0 ? (
        <>
          <RequestsTable caption="Solicitudes en la bandeja" rows={list.data.rows} extra={{ header: 'Analista · enviada', cell: (r) => <>{r.assignee ?? <em>Sin asignar</em>}<span className="block text-sm text-[var(--color-muted)]">{fmtDate(r.submittedAt)}</span></> }} />
          <Pager page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
        </>
      ) : list.data ? <EmptyState title="No hay solicitudes con esos filtros" /> : null}
    </Card>
  );
}

function Book() {
  const [f, setF] = useState({ year: String(new Date().getFullYear()), program: '', status: '', query: '' });
  const [page, setPage] = useState(1);
  const [err, setErr] = useState<string | null>(null);
  const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), page: String(page) }).toString();
  const list = useQuery({ queryKey: ['cdp', 'book', qs], queryFn: () => api<Page<BookRow>>(`/presupuesto/tray/book?${qs}`) });
  const set = (patch: Partial<typeof f>) => { setF({ ...f, ...patch }); setPage(1); };
  return (
    <Card title="Libro de CDP">
      <div className="mb-3 grid gap-3 md:grid-cols-4">
        <FormField label="Año" inputMode="numeric" value={f.year} onChange={(e) => set({ year: e.target.value })} />
        <SelectField label="Programa" value={f.program} onChange={(e) => set({ program: e.target.value })}><option value="">Todos</option><option value="P01">P01</option><option value="P02">P02</option></SelectField>
        <SelectField label="Estado del CDP" value={f.status} onChange={(e) => set({ status: e.target.value })}>
          <option value="">Todos</option><option value="EN_FIRMA">En firma</option><option value="EMITIDO">Emitido</option><option value="ANULADO">Anulado</option><option value="REEMPLAZADO">Reemplazado</option><option value="BORRADOR">En preparación</option>
        </SelectField>
        <FormField label="Buscar (N°, actividad o folio)" value={f.query} onChange={(e) => set({ query: e.target.value })} />
      </div>
      <div className="mb-3"><Button type="button" variant="secondary" onClick={() => downloadFile(`/api/v1/presupuesto/tray/book/export?${new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v))).toString()}`, 'libro-cdp.csv').catch(() => setErr('No se pudo exportar el libro'))}>Exportar a Excel (CSV)</Button></div>
      {err && <Alert tone="danger">{err}</Alert>}
      {list.data && list.data.rows.length > 0 ? (
        <>
          <DataTable<BookRow> caption="Libro de certificados de disponibilidad" rows={list.data.rows} rowKey={(r) => r.id} columns={[
            { header: 'CDP', cell: (r) => <Link className="font-semibold underline" to={`/presupuesto/solicitudes/${r.requestId}`}>{r.program} N° {r.number}</Link> },
            { header: 'Emisión', cell: (r) => (r.issuedAt ? new Date(r.issuedAt).toLocaleDateString('es-CL', { timeZone: 'America/Santiago' }) : '—') },
            { header: 'Actividad', cell: (r) => <>{r.activity}<span className="block text-sm text-[var(--color-muted)]">{r.requestCode} · {r.unit ?? r.requester}</span></> },
            { header: 'Folio · imputación', cell: (r) => `${r.budgetFolio} · ${r.imputation}` },
            { header: 'Monto del acto', cell: (r) => clp(r.actAmount) }, { header: 'Saldo final', cell: (r) => clp(r.finalBalance) },
            { header: 'Estado', cell: (r) => <CdpChip status={r.status} label={r.statusLabel} /> },
          ]} />
          <Pager page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
        </>
      ) : list.data ? <EmptyState title="No hay certificados con esos filtros" /> : null}
    </Card>
  );
}

export function TrayPage() {
  const [tab, setTab] = useState<Tab>('revisar');
  return (
    <>
      <Breadcrumb items={[{ label: 'Presupuesto' }, { label: 'Bandeja de Presupuesto' }]} />
      <PageTitle>Bandeja de Presupuesto</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">Revisa las solicitudes que ya tienen todas sus visaciones, prepara y emite el CDP, y consulta el libro de certificados. No puedes revisar tus propias solicitudes.</p>
      <Tabs<Tab> label="Bandeja de Presupuesto" value={tab} onChange={setTab} tabs={[{ id: 'revisar', label: 'Por revisar' }, { id: 'todas', label: 'Todas las solicitudes' }, { id: 'libro', label: 'Libro de CDP' }]} />
      {tab === 'revisar' && <Queue all={false} />}
      {tab === 'todas' && <Queue all />}
      {tab === 'libro' && <Book />}
    </>
  );
}
