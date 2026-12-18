import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Breadcrumb, Card, DataTable, PageTitle, SelectField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useMe } from '../auth/auth';
import { DemoNotice } from './OirsPublicPages';
import { ASSIGNMENT_LABEL, OirsRow, daysLeftText, dmy, useOirsInfo } from './oirs';

type Tab = 'mine' | 'oirs';
const STATUS_FILTER = [['', 'Abiertos'], ['INGRESADA', 'Por clasificar'], ['DERIVADA', 'Derivados'], ['EN_REVISION', 'En revisión de OIRS'], ['ERROR_ENVIO', 'Con error de envío'], ['CERRADA', 'Cerrados'], ['TODAS', 'Todos']];

/** Bandeja de OIRS (todos los casos) y casos derivados a la persona conectada. */
export function OirsInboxPage() {
  const { me } = useMe();
  const isOirs = !!me?.roles.some((r) => r === 'OIRS' || r === 'ADMIN_PLATAFORMA');
  const [tab, setTab] = useState<Tab>(isOirs ? 'oirs' : 'mine');
  const [status, setStatus] = useState('');
  const { data: info } = useOirsInfo();
  const rows = useQuery({ queryKey: ['oirs', 'list', tab, status], queryFn: () => api<OirsRow[]>(`/oirs/requests?scope=${tab}${tab === 'oirs' && status ? `&status=${status}` : ''}`) });
  const tabs: [Tab, string][] = [...(isOirs ? [['oirs', 'Bandeja OIRS'] as [Tab, string]] : []), ['mine', 'Derivados a mí']];
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'OIRS' }]} />
      <PageTitle>OIRS: solicitudes de la ciudadanía</PageTitle>
      {isOirs && <DemoNotice info={info} />}
      <div role="tablist" aria-label="Listas de casos" className="mb-3 flex flex-wrap items-end gap-2">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} className={`btn ${tab === k ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab(k)}>{label}</button>
        ))}
        {tab === 'oirs' && (
          <div className="ml-auto w-56"><SelectField label="Estado" value={status} onChange={(e) => setStatus(e.target.value)}>{STATUS_FILTER.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</SelectField></div>
        )}
      </div>
      {rows.isError && <Alert tone="danger">{errorMessage(rows.error)}</Alert>}
      <Card>
        {rows.data && (
          <DataTable<OirsRow> caption="Casos OIRS" rows={rows.data} rowKey={(r) => `${r.id}-${r.assignmentId ?? ''}`} columns={[
            { header: 'Número', cell: (r) => <Link className="font-semibold underline" to={`/oirs/casos/${r.id}`}>{r.code}</Link> },
            { header: 'Tipo y asunto', cell: (r) => <>{r.categoryLabel}<span className="block text-sm text-[var(--color-muted)]">{r.subject}</span></> },
            ...(tab === 'oirs' ? [{ header: 'Persona', cell: (r: OirsRow) => r.name ?? '' }] : []),
            { header: 'Estado', cell: (r) => <>{tab === 'mine' && r.assignmentStatus ? ASSIGNMENT_LABEL[r.assignmentStatus] : r.statusLabel}{r.deliveryMode === 'PRESENCIAL' && <span className="block text-sm text-[var(--color-muted)]">Entrega presencial</span>}</> },
            { header: tab === 'mine' ? 'Plazo interno' : 'Plazo de respuesta', cell: (r) => <>{dmy(tab === 'mine' ? r.assignmentDueAt : r.dueAt)}{r.daysLeft !== null && r.daysLeft < 0 && <strong className="block text-sm text-[var(--color-danger)]">{daysLeftText(r.daysLeft)}</strong>}{r.daysLeft !== null && r.daysLeft >= 0 && <span className="block text-sm text-[var(--color-muted)]">{daysLeftText(r.daysLeft)}</span>}</> },
          ]} />
        )}
      </Card>
    </>
  );
}
