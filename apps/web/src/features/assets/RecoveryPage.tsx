import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Button, Card, DataTable, EmptyState, PageTitle, Pager, StatusChip, Tabs } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';

type Status = 'ABIERTO' | 'RECUPERADO' | 'NO_RECUPERABLE';
interface Recovery {
  id: string; status: Status; source: string; reason: string | null; openedAt: string; dueAt: string | null; overdue: boolean; notes: string | null;
  asset: { id: string; category: string; brand: string | null; model: string | null; serial: string | null; hostname: string | null; site: string | null };
  user: { id: string; fullName: string; email: string | null; position: string | null };
}
interface Page { total: number; page: number; pageSize: number; data: Recovery[] }
const TABS: { id: Status; label: string }[] = [{ id: 'ABIERTO', label: 'Por recuperar' }, { id: 'RECUPERADO', label: 'Recuperados' }, { id: 'NO_RECUPERABLE', label: 'No recuperables' }];
const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString('es-CL') : '—');

export function RecoveryPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status>('ABIERTO');
  const [page, setPage] = useState(1);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['recoveries', status, page], queryFn: () => api<Page>(`/recoveries?status=${status}&page=${page}`) });
  const done = () => { qc.invalidateQueries({ queryKey: ['recoveries'] }); qc.invalidateQueries({ queryKey: ['recoveries-summary'] }); };
  const sweep = useMutation({
    mutationFn: () => api<{ usuariosRevisados: number; casosAbiertos: number }>('/recoveries/sweep', { method: 'POST' }),
    onSuccess: (r) => { setError(null); setMsg(`Revisión lista: ${r.usuariosRevisados} persona(s) desvinculadas con equipos, ${r.casosAbiertos} caso(s) nuevos.`); done(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const resolve = useMutation({
    mutationFn: (v: { id: string; status: 'RECUPERADO' | 'NO_RECUPERABLE'; notes?: string }) => api(`/recoveries/${v.id}/resolve`, { method: 'POST', json: { status: v.status, notes: v.notes } }),
    onSuccess: () => { setError(null); setMsg('Caso cerrado.'); done(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const markLost = (r: Recovery) => {
    const notes = window.prompt('Motivo por el que no se puede recuperar (mínimo 10 caracteres):');
    if (notes) resolve.mutate({ id: r.id, status: 'NO_RECUPERABLE', notes });
  };
  const markBack = (r: Recovery) => { if (window.confirm('¿Confirma que el equipo fue devuelto? Quedará disponible.')) resolve.mutate({ id: r.id, status: 'RECUPERADO' }); };
  const rows = list.data?.data ?? [];
  return (
    <>
      <Breadcrumb items={[{ label: 'Equipamiento TI' }, { label: 'Equipos por recuperar' }]} />
      <PageTitle actions={<Button type="button" variant="secondary" disabled={sweep.isPending} onClick={() => sweep.mutate()}>Revisar desvinculados</Button>}>Equipos por recuperar</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        Equipos que siguen a nombre de personas desvinculadas. Los casos se abren solos al desactivar a una persona o al cargar el inventario, con plazo de 30 días.
        «Revisar desvinculados» cruza de nuevo los usuarios inactivos con los equipos asignados.
      </p>
      {msg && <Alert tone="success">{msg}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      <Tabs label="Estado del caso" tabs={TABS} value={status} onChange={(s) => { setStatus(s); setPage(1); setMsg(null); }} />
      {list.isLoading && <p role="status">Cargando…</p>}
      {list.isError && <Alert tone="danger">No fue posible cargar los casos.</Alert>}
      {list.data && (
        <Card>
          {rows.length === 0 ? <EmptyState title="No hay casos en este estado" /> : (
            <DataTable<Recovery>
              caption="Equipos por recuperar"
              rows={rows}
              rowKey={(r) => r.id}
              columns={[
                { header: 'Persona', cell: (r) => <>{r.user.fullName}<span className="block text-sm text-[var(--color-muted)]">{r.user.position ?? ''}</span></> },
                { header: 'Equipo', cell: (r) => <>{r.asset.category} {r.asset.brand ?? ''} {r.asset.model ?? ''}<span className="block text-sm text-[var(--color-muted)]">Serie {r.asset.serial ?? '—'}</span></> },
                { header: 'Motivo', cell: (r) => r.reason ?? '—' },
                { header: 'Plazo', cell: (r) => <>{fmt(r.dueAt)} {r.overdue && <StatusChip status="VENCIDO" />}</> },
                {
                  header: 'Acciones',
                  cell: (r) => (r.status === 'ABIERTO' ? (
                    <span className="flex flex-wrap gap-2">
                      <Button type="button" disabled={resolve.isPending} onClick={() => markBack(r)}>Recuperado</Button>
                      <Button type="button" variant="secondary" disabled={resolve.isPending} onClick={() => markLost(r)}>No recuperable</Button>
                    </span>
                  ) : <>{fmt(r.openedAt)}{r.notes ? ` · ${r.notes}` : ''}</>),
                },
              ]}
            />
          )}
          <Pager page={page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
        </Card>
      )}
    </>
  );
}
