import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Card, DataTable, EmptyState, SelectField, StatCard, Tabs } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { humanMinutes } from '../ticketTypes';
import { CasesTab } from './CasesTab';
import { MonthlyTab } from './MonthlyTab';
import { PanelTab } from './PanelTab';
import { Report } from './adminTypes';

const pct = (n: number | null) => (n === null ? 'sin datos' : `${n} %`);

/** Cumplimiento de plazos y volumen de solicitudes del período. */
export function ReportTab({ queues }: { queues: { id: string; name: string }[] }) {
  const [days, setDays] = useState('30');
  const [queueId, setQueueId] = useState('');
  const [tab, setTab] = useState<'panel' | 'cumplimiento' | 'mensual' | 'casos'>('panel');
  const q = useQuery({ queryKey: ['tickets', 'report', days, queueId], queryFn: () => api<Report>(`/tickets/report?days=${days}${queueId ? `&queueId=${queueId}` : ''}`), retry: false });
  const r = q.data;
  const filter = queues.length > 1 && <div className="mb-3 max-w-xs"><SelectField label="Cola" value={queueId} onChange={(e) => setQueueId(e.target.value)}><option value="">Todas</option>{queues.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectField></div>;
  return (
    <>
    <Tabs label="Informe de la mesa" value={tab} onChange={setTab} tabs={[{ id: 'panel', label: 'Panel de vencimientos' }, { id: 'cumplimiento', label: 'Cumplimiento' }, { id: 'mensual', label: 'Reporte mensual' }, { id: 'casos', label: 'Consulta de casos' }]} />
    {tab !== 'cumplimiento' && <div className="mt-3">{filter}</div>}
    {tab === 'panel' && <PanelTab queueId={queueId} />}
    {tab === 'mensual' && <MonthlyTab queueId={queueId} />}
    {tab === 'casos' && <CasesTab queueId={queueId} />}
    {tab === 'cumplimiento' && (
    <Card title="Informe de la mesa">
      <div className="mb-3 grid gap-3 md:grid-cols-3">
        <SelectField label="Período" value={days} onChange={(e) => setDays(e.target.value)}>{[7, 30, 90, 180, 365].map((d) => <option key={d} value={d}>Últimos {d} días</option>)}</SelectField>
        {queues.length > 1 && <SelectField label="Cola" value={queueId} onChange={(e) => setQueueId(e.target.value)}><option value="">Todas</option>{queues.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectField>}
      </div>
      {q.isError && <Alert tone="warning">{errorMessage(q.error)}</Alert>}
      {r && (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Solicitudes del período" value={r.total} />
            <StatCard label="Abiertas ahora" value={r.open} />
            <StatCard label="Vencidas ahora" value={r.overdueOpen} />
            <StatCard label="Cerradas automáticamente" value={r.autoClosed} />
          </div>
          <dl className="mb-4 grid gap-2 text-sm md:grid-cols-3">
            <div><dt className="font-semibold">Primera respuesta a tiempo</dt><dd>{pct(r.firstResponse.pct)} ({r.firstResponse.within} de {r.firstResponse.measured})</dd></div>
            <div><dt className="font-semibold">Tiempo promedio de primera respuesta</dt><dd>{r.firstResponse.avgMinutes === null ? 'sin datos' : `${humanMinutes(r.firstResponse.avgMinutes)} hábiles`}</dd></div>
            <div><dt className="font-semibold">Solución a tiempo</dt><dd>{pct(r.resolution.pct)} ({r.resolution.within} de {r.resolution.measured})</dd></div>
            <div><dt className="font-semibold">Calificación promedio</dt><dd>{r.rating.avg === null ? 'sin calificaciones' : `${r.rating.avg} de 5 (${r.rating.count})`}</dd></div>
          </dl>
          {r.byCategory.length ? <DataTable<{ name: string; count: number }> caption="Solicitudes por tipo" rows={r.byCategory} rowKey={(x) => x.name} columns={[{ header: 'Tipo de solicitud', cell: (x) => x.name }, { header: 'Cantidad', cell: (x) => x.count }]} /> : <EmptyState title="No hay solicitudes en el período" />}
          {r.bySchool.length > 0 && <div className="mt-4"><DataTable<{ rbd: string; count: number }> caption="Establecimientos que más solicitan" rows={r.bySchool} rowKey={(x) => x.rbd} columns={[{ header: 'RBD', cell: (x) => x.rbd }, { header: 'Solicitudes', cell: (x) => x.count }]} /></div>}
        </>
      )}
    </Card>
    )}
    </>
  );
}
