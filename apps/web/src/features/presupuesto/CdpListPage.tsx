import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Card, EmptyState, LinkButton, PageTitle, Tabs } from '../../components/ui';
import { api } from '../../lib/api';
import { hasAny } from '../../lib/api';
import { useMe } from '../auth/auth';
import { RequestsTable } from './Common';
import { CdpSummary } from './types';

type Tab = 'mias' | 'visar' | 'firmar';

export function CdpListPage() {
  const { me } = useMe();
  const [tab, setTab] = useState<Tab>('mias');
  const mine = useQuery({ queryKey: ['cdp', 'mine'], queryFn: () => api<CdpSummary[]>('/presupuesto/requests/mine') });
  const toApprove = useQuery({ queryKey: ['cdp', 'to-approve'], queryFn: () => api<CdpSummary[]>('/presupuesto/requests/to-approve') });
  const toSign = useQuery({ queryKey: ['cdp', 'to-sign'], queryFn: () => api<CdpSummary[]>('/presupuesto/requests/to-sign') });
  const nVisar = toApprove.data?.length ?? 0;
  const nFirmar = toSign.data?.filter((r) => r.myTurn).length ?? 0;
  const staff = hasAny(me, ['PRESUPUESTO', 'ADMIN_PLATAFORMA']);
  return (
    <>
      <Breadcrumb items={[{ label: 'Presupuesto' }, { label: 'Solicitudes de CDP' }]} />
      <PageTitle actions={<LinkButton to="/presupuesto/nueva" icon="assignment">Nueva solicitud</LinkButton>}>Solicitudes de CDP</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        El certificado de disponibilidad presupuestaria (CDP) se pide aquí: llena la solicitud, adjunta las bases técnicas y pasa por tu jefatura y tu subdirección. Después la revisa Presupuesto, que emite el CDP con firma electrónica.
        {staff && <> Si trabajas en Presupuesto, la revisión está en la <a className="underline" href="/presupuesto/bandeja">Bandeja de Presupuesto</a>.</>}
      </p>
      {(nVisar > 0 || nFirmar > 0) && (
        <Alert tone="info" title="Tienes pendientes">
          {nVisar > 0 && <span className="block">{nVisar} solicitud(es) esperan tu visación.</span>}
          {nFirmar > 0 && <span className="block">{nFirmar} certificado(s) esperan tu firma.</span>}
        </Alert>
      )}
      <Tabs<Tab> label="Mis solicitudes y pendientes" value={tab} onChange={setTab} tabs={[
        { id: 'mias', label: 'Mis solicitudes' }, { id: 'visar', label: `Por visar${nVisar ? ` (${nVisar})` : ''}` }, { id: 'firmar', label: `Por firmar${nFirmar ? ` (${nFirmar})` : ''}` },
      ]} />
      {tab === 'mias' && (
        <Card title="Mis solicitudes">
          {mine.data && mine.data.length > 0 ? <RequestsTable caption="Mis solicitudes de CDP" rows={mine.data} extra={{ header: 'CDP', cell: (r) => (r.cdpNumber && r.cdpStatus === 'EMITIDO' ? `N° ${r.cdpNumber}` : '—') }} />
            : mine.data ? <EmptyState title="Aún no has hecho solicitudes">Usa «Nueva solicitud» para pedir un CDP.</EmptyState> : null}
        </Card>
      )}
      {tab === 'visar' && (
        <Card title="Esperan tu visación">
          {toApprove.data && toApprove.data.length > 0 ? <RequestsTable caption="Solicitudes por visar" rows={toApprove.data} /> : toApprove.data ? <EmptyState title="No tienes solicitudes por visar" /> : null}
        </Card>
      )}
      {tab === 'firmar' && (
        <Card title="Certificados por firmar">
          {toSign.data && toSign.data.length > 0
            ? <RequestsTable caption="CDP por firmar" rows={toSign.data} extra={{ header: 'Firmas como', cell: (r) => <>{r.signAs}{!r.myTurn && <span className="block text-sm text-[var(--color-muted)]">Aún no es tu turno</span>}</> }} />
            : toSign.data ? <EmptyState title="No tienes certificados por firmar" /> : null}
        </Card>
      )}
    </>
  );
}
