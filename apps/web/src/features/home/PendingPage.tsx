import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Alert, Breadcrumb, Card, EmptyState, LinkButton, PageTitle } from '../../components/ui';
import { api } from '../../lib/api';

export interface PendingItem { code: string; label: string; count: number; to: string; entries?: { label: string; to: string }[] }
export interface Pending { total: number; items: PendingItem[] }
/** Mismo cálculo que el correo diario: la campana del encabezado y esta página. */
export const usePending = (enabled = true) =>
  useQuery({ queryKey: ['me', 'pending'], queryFn: () => api<Pending>('/me/pending'), retry: false, refetchInterval: 120_000, enabled });

export function PendingPage() {
  const q = usePending();
  return (
    <>
      <Breadcrumb items={[{ label: 'Pendientes' }]} />
      <PageTitle>Tus pendientes</PageTitle>
      {q.isLoading && <p role="status">Cargando…</p>}
      {q.isError && <Alert tone="danger">No fue posible cargar tus pendientes.</Alert>}
      {q.data && !q.data.items.length && <EmptyState title="No tienes pendientes">Cuando tengas algo por firmar, justificar o autorizar, aparecerá aquí y en la campana.</EmptyState>}
      {q.data?.items.map((i) => (
        <Card key={i.code} title={<>{i.label} <span className="ml-1 rounded-full bg-[var(--color-danger)] px-2 text-sm text-white">{i.count}</span></>}>
          {i.entries?.length ? (
            <ul className="divide-y divide-[var(--color-border)]">
              {i.entries.map((e) => <li key={e.to} className="py-2"><Link className="underline" to={e.to}>{e.label}</Link></li>)}
            </ul>
          ) : <LinkButton to={i.to} variant="secondary">Revisar</LinkButton>}
        </Card>
      ))}
    </>
  );
}
