import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Alert, Breadcrumb, Card, DataTable, EmptyState, PageTitle, StatusChip } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { Balance, Chain, Permit, amountText, num, period } from './types';

const linkButton = 'inline-flex min-h-[var(--target-min)] items-center rounded-[var(--radius)] bg-[var(--color-primary)] px-4 font-semibold text-white';

export function PermitLink({ p }: { p: Permit }) {
  return <Link className="underline" to={`/permisos/${p.id}`}>{p.kindLabel}</Link>;
}

function Balances({ year }: { year: number }) {
  const q = useQuery({ queryKey: ['permit-balances', year], queryFn: () => api<Balance[]>(`/permits/balances?year=${year}`) });
  const label: Record<string, string> = { FERIADO_LEGAL: 'Feriado legal', PERMISO_ADMINISTRATIVO: 'Días administrativos', PERMISO_COMPENSATORIO: 'Horas compensatorias' };
  if (!q.data) return null;
  return (
    <Card title={`Mi saldo ${year}`}>
      <dl className="grid gap-3 sm:grid-cols-3">
        {q.data.map((b) => (
          <div key={b.kind} className="rounded-[var(--radius)] border border-[var(--color-border)] p-3">
            <dt className="text-sm text-[var(--color-muted)]">{label[b.kind]}</dt>
            <dd className="text-2xl font-bold text-[var(--color-ink)]">
              {b.available == null ? 'No informado' : `${num(b.available)} ${b.unit}`}
            </dd>
            {b.available != null && <dd className="text-xs text-[var(--color-muted)]">Informado por Gestión de Personas: {num(b.base ?? 0)}. En trámite o aprobado desde entonces: {num(b.used)}.</dd>}
          </div>
        ))}
      </dl>
    </Card>
  );
}

export function PermitsPage() {
  const mine = useQuery({ queryKey: ['permits', 'mine'], queryFn: () => api<Permit[]>('/permits/mine') });
  const inbox = useQuery({ queryKey: ['permits', 'inbox'], queryFn: () => api<Permit[]>('/permits/inbox') });
  const chain = useQuery({ queryKey: ['approval-chain'], queryFn: () => api<Chain>('/me/approval-chain') });
  return (
    <>
      <Breadcrumb items={[{ label: 'Gestión de Personas' }, { label: 'Permisos' }]} />
      <PageTitle actions={<Link className={linkButton} to="/permisos/nueva">Nueva solicitud</Link>}>Permisos y feriados</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        Solicita feriado legal, permiso administrativo o permiso compensatorio. Se firma con firma electrónica simple.
        {chain.data && (
          <> Tu solicitud pasa por <strong>{chain.data.manager?.fullName ?? 'jefatura directa sin registrar'}</strong>
            {chain.data.responsible && chain.data.responsible.fullName !== chain.data.manager?.fullName && <>, luego por <strong>{chain.data.responsible.fullName}</strong></>} y finalmente por Gestión de Personas.</>
        )}
      </p>
      {chain.data && !chain.data.manager && <Alert tone="warning">No tienes una jefatura directa registrada. Pide a Gestión de Personas que la registre para poder solicitar.</Alert>}

      {!!inbox.data?.length && (
        <Card title={`Por firmar (${inbox.data.length})`}>
          <DataTable<Permit>
            caption="Solicitudes por firmar"
            rows={inbox.data}
            rowKey={(p) => p.id}
            columns={[
              { header: 'Funcionario/a', cell: (p) => p.requester.name },
              { header: 'Tipo', cell: (p) => <PermitLink p={p} /> },
              { header: 'Período', cell: (p) => period(p) },
              { header: 'Cantidad', cell: (p) => amountText(p) },
              { header: 'Excepción', cell: (p) => (p.exceptionReason ? 'Sí' : '—') },
              { header: '', cell: (p) => <Link className="font-semibold underline" to={`/permisos/${p.id}`}>Revisar y firmar</Link> },
            ]}
          />
        </Card>
      )}

      <Balances year={new Date().getFullYear()} />

      <Card title="Mis solicitudes">
        {mine.isError && <Alert tone="danger">{errorMessage(mine.error)}</Alert>}
        {mine.data && !mine.data.length && <EmptyState title="Aún no tienes solicitudes">Usa «Nueva solicitud» para crear la primera.</EmptyState>}
        {!!mine.data?.length && (
          <DataTable<Permit>
            caption="Mis solicitudes"
            rows={mine.data}
            rowKey={(p) => p.id}
            columns={[
              { header: 'Tipo', cell: (p) => <PermitLink p={p} /> },
              { header: 'Período', cell: (p) => period(p) },
              { header: 'Cantidad', cell: (p) => amountText(p) },
              { header: 'Estado', cell: (p) => <StatusChip status={p.status} /> },
              { header: 'Solicitada', cell: (p) => new Date(p.createdAt).toLocaleDateString('es-CL') },
            ]}
          />
        )}
      </Card>
    </>
  );
}
