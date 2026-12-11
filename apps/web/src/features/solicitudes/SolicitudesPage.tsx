import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { isSchoolOnly } from '@slep/shared';
import { Alert, Breadcrumb, Card, DataTable, LinkButton, PageTitle } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useMe } from '../auth/auth';
import { Summary, fmtDate } from './types';

type Tab = 'mine' | 'review' | 'all';

/** Mis solicitudes, las que esperan mi revisión y, para la administración, todas. */
export function SolicitudesPage() {
  const { me } = useMe();
  const schoolOnly = isSchoolOnly(me?.roles ?? []);
  const canReview = !!me && !schoolOnly;
  const admin = !!me?.roles.includes('ADMIN_PLATAFORMA');
  const [tab, setTab] = useState<Tab>('mine');
  const mine = useQuery({ queryKey: ['solicitudes', 'mine'], queryFn: () => api<Summary[]>('/solicitudes/mine') });
  const review = useQuery({ queryKey: ['solicitudes', 'review'], queryFn: () => api<Summary[]>('/solicitudes/to-review'), enabled: canReview });
  const all = useQuery({ queryKey: ['solicitudes', 'all'], queryFn: () => api<Summary[]>('/solicitudes/all'), enabled: admin && tab === 'all' });
  const current = tab === 'mine' ? mine : tab === 'review' ? review : all;
  const tabs: [Tab, string][] = [['mine', 'Mis solicitudes'], ...(canReview ? [['review', `Por revisar${review.data?.length ? ` (${review.data.length})` : ''}`] as [Tab, string]] : []), ...(admin ? [['all', 'Todas'] as [Tab, string]] : [])];
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'Solicitudes' }]} />
      <PageTitle actions={<LinkButton to="/solicitudes/nueva">Nueva solicitud</LinkButton>}>Solicitudes</PageTitle>
      <div role="tablist" aria-label="Listas de solicitudes" className="mb-3 flex flex-wrap gap-2">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} className={`btn ${tab === k ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {current.isError && <Alert tone="danger">{errorMessage(current.error)}</Alert>}
      <Card>
        {current.data && (
          <DataTable<Summary> caption="Solicitudes" rows={current.data} rowKey={(r) => r.id} columns={[
            { header: 'Código', cell: (r) => <Link className="font-semibold underline" to={`/solicitudes/${r.id}`}>{r.code}</Link> },
            { header: 'Trámite', cell: (r) => <>{r.type}{r.school && <span className="block text-sm text-[var(--color-muted)]">{r.school}</span>}</> },
            { header: 'Solicita', cell: (r) => r.requester },
            { header: 'Estado', cell: (r) => <>{r.statusLabel}{r.step && r.status === 'EN_REVISION' && <span className="block text-sm text-[var(--color-muted)]">{r.step}</span>}</> },
            { header: 'Plazo de respuesta', cell: (r) => <>{fmtDate(r.dueAt)}{r.overdue && <strong className="block text-sm text-[var(--color-danger)]">Vencido</strong>}</> },
          ]} />
        )}
      </Card>
    </>
  );
}
