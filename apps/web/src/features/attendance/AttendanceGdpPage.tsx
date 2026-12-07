import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Button, Card, DataTable, EmptyState, LinkButton, PageTitle } from '../../components/ui';
import { api, downloadAttendanceCsv, errorMessage } from '../../lib/api';
import { EtlUpload } from '../planning/EtlUpload';
import { fmtDay, hhmm } from './AttendancePage';

interface PeriodRow { id: string; from: string; to: string; status: string; total: number; pending: number; awaiting: number; approved: number; rejected: number }
interface Consolidated {
  period: { id: string; from: string; to: string; status: string };
  totals: { total: number; pending: number; awaiting: number; approved: number; rejected: number };
  units: { name: string; total: number; pending: number; awaiting: number; approved: number; rejected: number; people: {
    name: string; position: string | null; manager: string | null; pending: number; awaiting: number; approved: number; rejected: number;
    items: { id: string; date: string; typeLabel: string; owedMinutes: number; statusLabel: string; reasonLabel: string | null; justification: string | null; reviewer?: string | null; reviewNote: string | null }[];
  }[] }[];
}
interface UploadRow { name: string; unit: string; incidences: number; minutes: number; state: string }
const STATE: Record<string, string> = { ok: 'Lista', sin_ficha: 'Sin ficha en la plataforma', sin_jefatura: 'Sin jefatura directa' };
const d = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('es-CL');

function ConsolidatedView({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['attendance', 'gdp', id], queryFn: () => api<Consolidated>(`/attendance/gdp/periods/${id}`) });
  const [error, setError] = useState('');
  const close = useMutation({
    mutationFn: () => api(`/attendance/gdp/periods/${id}/close`, { method: 'POST', json: {} }),
    onSuccess: () => { setError(''); qc.invalidateQueries({ queryKey: ['attendance'] }); }, onError: (e) => setError(errorMessage(e)),
  });
  if (!q.data) return <p role="status">Cargando…</p>;
  const c = q.data;
  return (
    <Card title={`Consolidado del ${d(c.period.from)} al ${d(c.period.to)}${c.period.status === 'CERRADO' ? ' (cerrado)' : ''}`}>
      <p className="mb-2 text-sm">
        {c.totals.total} día(s): <strong>{c.totals.approved} aprobados</strong>, {c.totals.awaiting} esperando a la jefatura, {c.totals.pending} sin justificar, {c.totals.rejected} rechazados.
      </p>
      <div className="mb-3 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => downloadAttendanceCsv(id, `consolidado-asistencia-${c.period.from}-${c.period.to}.csv`).catch(() => setError('No fue posible descargar el archivo'))}>Descargar consolidado (CSV)</Button>
        {c.period.status === 'ABIERTO' && (
          <Button type="button" variant="secondary" disabled={close.isPending} onClick={() => window.confirm(`Quedan ${c.totals.pending + c.totals.awaiting} día(s) sin resolver. Al cerrar el período nadie podrá justificar ni autorizar. ¿Cerrar?`) && close.mutate()}>Cerrar período</Button>
        )}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {c.units.map((u) => (
        <details key={u.name} className="mb-2 rounded border border-[var(--color-border)] p-2" open>
          <summary className="cursor-pointer font-semibold">{u.name} <span className="text-sm font-normal text-[var(--color-muted)]">· {u.approved} aprobados · {u.awaiting} con jefatura · {u.pending} pendientes · {u.rejected} rechazados</span></summary>
          {u.people.map((p) => (
            <div key={p.name} className="mt-2">
              <p className="font-medium">{p.name}{p.position ? ` · ${p.position}` : ''} <span className="text-sm font-normal text-[var(--color-muted)]">Jefatura: {p.manager ?? 'sin jefatura'}</span></p>
              <DataTable caption={`Justificaciones de ${p.name}`} rows={p.items} rowKey={(i) => i.id} columns={[
                { header: 'Día', cell: (i) => fmtDay(i.date) }, { header: 'Incidencia', cell: (i) => i.typeLabel }, { header: 'Horas', cell: (i) => hhmm(i.owedMinutes) },
                { header: 'Estado', cell: (i) => i.statusLabel }, { header: 'Motivo', cell: (i) => (i.reasonLabel ? `${i.reasonLabel}: ${i.justification ?? ''}` : '—') },
                { header: 'Autorizó', cell: (i) => i.reviewer ?? '—' },
              ]} />
            </div>
          ))}
        </details>
      ))}
    </Card>
  );
}

export function AttendanceGdpPage() {
  const periods = useQuery({ queryKey: ['attendance', 'gdp', 'periods'], queryFn: () => api<PeriodRow[]>('/attendance/gdp/periods'), retry: false });
  const [sel, setSel] = useState('');
  return (
    <>
      <Breadcrumb items={[{ label: 'Gestión de Personas' }, { label: 'Rectificación de asistencia' }]} />
      <PageTitle actions={<LinkButton to="/asistencia/memo" variant="secondary">Memorándum por unidad</LinkButton>}>Rectificación de asistencia</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        Carga el libro de asistencia del mes (archivo C-AUSEN). La plataforma detecta los días con diferencias, cada persona los justifica, su jefatura directa los autoriza
        y aquí queda el consolidado. Antes de cargar, revisa que el organigrama tenga a cada persona y su jefatura.
      </p>
      <EtlUpload<UploadRow>
        endpoint="/attendance/gdp/import" accept=".csv,.txt,text/csv" label="Libro de asistencia (C-AUSEN)" hint="Se puede cargar de nuevo: se agregan los días nuevos y se conserva lo ya justificado."
        confirmText="Se crearán los días a justificar de las personas que tienen ficha en la plataforma. ¿Continuar?" invalidate={[['attendance']]}
        summaryText={(s) => `Período ${d(String(s.periodFrom))} al ${d(String(s.periodTo))}: ${s.withIncidences} de ${s.employees} personas con días por justificar (${s.incidences} días). Se cargan ${s.loadableIncidences}; ${s.noUser} sin ficha y ${s.noManager} sin jefatura directa.`}
        rowKey={(r) => r.name + r.unit}
        columns={[
          { header: 'Funcionario/a', cell: (r) => r.name }, { header: 'Unidad', cell: (r) => r.unit }, { header: 'Días', cell: (r) => r.incidences },
          { header: 'Horas', cell: (r) => hhmm(r.minutes) }, { header: 'Estado', cell: (r) => STATE[r.state] ?? r.state },
        ]}
      />
      {periods.isError && <Alert tone="warning">Solo Gestión de Personas accede a esta sección.</Alert>}
      {periods.data && (
        <Card title="Períodos cargados">
          {periods.data.length ? (
            <DataTable<PeriodRow> caption="Períodos de asistencia" rows={periods.data} rowKey={(p) => p.id} columns={[
              { header: 'Período', cell: (p) => `${d(p.from)} al ${d(p.to)}${p.status === 'CERRADO' ? ' (cerrado)' : ''}` }, { header: 'Días', cell: (p) => p.total },
              { header: 'Sin justificar', cell: (p) => p.pending }, { header: 'Con jefatura', cell: (p) => p.awaiting }, { header: 'Aprobados', cell: (p) => p.approved }, { header: 'Rechazados', cell: (p) => p.rejected },
              { header: '', cell: (p) => <Button type="button" variant="secondary" onClick={() => setSel(p.id)} aria-label={`Ver consolidado ${d(p.from)}`}>Ver consolidado</Button> },
            ]} />
          ) : <EmptyState title="Aún no se ha cargado ningún libro" />}
        </Card>
      )}
      {sel && <ConsolidatedView id={sel} />}
    </>
  );
}
