import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, DataTable, EmptyState, SelectField, StatusChip } from '../../../components/ui';
import { api, downloadFile, errorMessage } from '../../../lib/api';
import type { Go } from './CdcPage';
import { type CdcCover, EVENT_LABEL, fmtDate, fmtResult, monthLabel } from './shared';

interface Hist {
  plan: { id: string; code: string; title: string }; indicator: { id: string; code: string; name: string; unit: string | null };
  reports: { id: string; periodKey: string; version: number; status: string; result: number | null; numerator: number | null; denominator: number | null; comment: string | null; submittedAt: string | null; reviewNote: string | null; cureDeadline: string | null }[];
  monitoring: { id: string; periodKey: string; version: number; numerator: number | null; denominator: number | null; result: number | null; comment: string | null; createdAt: string }[];
  media: { id: string; mediumCode: string; mediumName: string; dueDate: string; status: string; reviewNote: string | null; files: { id: string; slot: string; name: string; version: number; current: boolean; createdAt: string }[] }[];
  events: { id: string; type: string; periodKey: string | null; mediumCode: string | null; note: string | null; actor: string | null; createdAt: string }[];
}
const STATE: Record<string, string> = { ENVIADO: 'En revisión', DEVUELTO: 'Devuelto', VALIDADO: 'Revisión finalizada' };

/** 5. Historial del indicador: meses, versiones, devoluciones y monitoreos, con los documentos y actuaciones exactos de la versión elegida. */
export function CdcHistorial({ cover, team, indId, go }: { cover: CdcCover; team: string; indId: string; go: Go }) {
  const options = cover.items.filter((i) => !team || i.group === team);
  const ind = options.some((i) => i.id === indId) ? indId : options[0]?.id ?? '';
  const [sel, setSel] = useState<{ period: string; version: number } | null>(null);
  const q = useQuery({ queryKey: ['planning', 'cdc', cover.id, 'history', ind], enabled: !!ind, queryFn: () => api<Hist>(`/planning/cdc/plans/${cover.id}/indicators/${ind}/history`) });
  if (!options.length) return <EmptyState title="Sin indicadores">No hay indicadores para el equipo elegido.</EmptyState>;
  const h = q.data;
  const picked = h && sel ? h.reports.find((r) => r.periodKey === sel.period && r.version === sel.version) : undefined;
  return (
    <Card title="Historial del indicador">
      <SelectField label="Indicador" value={ind} onChange={(e) => { setSel(null); go({ ind: e.target.value }); }}>
        {options.map((i) => <option key={i.id} value={i.id}>{i.code} · {i.name}</option>)}
      </SelectField>
      {q.isError && <Alert tone="danger">{errorMessage(q.error)}</Alert>}
      {h && (
        <>
          <p className="mb-2 text-sm text-[var(--color-muted)]">La corrección crea una versión nueva; el monitoreo no reemplaza los registros mensuales ni modifica la entrega original.</p>
          <DataTable
            caption="Versiones del reporte mensual" rowKey={(r) => r.id} rows={h.reports}
            columns={[
              { header: 'Mes / corte', cell: (r) => monthLabel(`${r.periodKey}-01`) }, { header: 'Versión', cell: (r) => r.version },
              { header: 'Estado', cell: (r) => STATE[r.status] ?? r.status }, { header: 'Resultado informado', cell: (r) => fmtResult(r.result, h.indicator.unit) },
              { header: 'Revisión', cell: (r) => <StatusChip status={`CDC_${r.status}`} /> },
              { header: 'Acción', cell: (r) => <Button type="button" variant="secondary" onClick={() => setSel({ period: r.periodKey, version: r.version })} aria-label={`Abrir versión ${r.version} de ${monthLabel(`${r.periodKey}-01`)}`}>Abrir versión</Button> },
            ]}
          />
          {picked && (
            <section className="mt-4 rounded-[var(--radius-lg)] border border-[var(--color-card-border)] p-3" aria-label="Versión seleccionada">
              <h3 className="font-bold">Archivos y actuaciones de la versión seleccionada</h3>
              <p className="text-sm">{monthLabel(`${picked.periodKey}-01`)} · versión {picked.version} · {STATE[picked.status] ?? picked.status}{picked.submittedAt ? ` · enviado el ${fmtDate(picked.submittedAt)}` : ''}</p>
              <p className="text-sm">Numerador: <strong>{picked.numerator ?? '—'}</strong> · Denominador: <strong>{picked.denominator ?? '—'}</strong> · Resultado: <strong>{fmtResult(picked.result, h.indicator.unit)}</strong></p>
              {picked.comment && <p className="text-sm">Comentario del responsable: {picked.comment}</p>}
              {picked.reviewNote && <p className="text-sm">Observación de Planificación: {picked.reviewNote}{picked.cureDeadline ? ` (plazo ${fmtDate(picked.cureDeadline)})` : ''}</p>}
              <h4 className="mt-2 font-bold">Actuaciones del mes</h4>
              <ul className="text-sm">
                {h.events.filter((e) => e.periodKey === picked.periodKey).map((e) => <li key={e.id}>{fmtDate(e.createdAt)} · {EVENT_LABEL[e.type] ?? e.type}{e.mediumCode ? ` (${e.mediumCode})` : ''}{e.actor ? ` · ${e.actor}` : ''}{e.note ? ` · «${e.note}»` : ''}</li>)}
                {!h.events.some((e) => e.periodKey === picked.periodKey) && <li>Sin actuaciones registradas.</li>}
              </ul>
              <h4 className="mt-2 font-bold">Documentos de los medios del mes</h4>
              <ul className="text-sm">
                {h.media.filter((m) => m.dueDate.startsWith(picked.periodKey)).flatMap((m) => m.files.map((f) => (
                  <li key={f.id}>{m.mediumCode} · {f.name} · versión {f.version}{f.current ? '' : ' (anterior)'} <button type="button" className="text-[var(--color-primary)] underline" onClick={() => downloadFile(`/api/v1/planning/cdc/files/${f.id}`, f.name)}>Descargar</button></li>
                )))}
                {!h.media.some((m) => m.dueDate.startsWith(picked.periodKey) && m.files.length) && <li>No hay documentos de medios con plazo en este mes.</li>}
              </ul>
            </section>
          )}
          {h.monitoring.length > 0 && (
            <>
              <h3 className="mb-2 mt-4 font-bold">Monitoreos de Planificación</h3>
              <DataTable caption="Versiones del monitoreo" rowKey={(r) => r.id} rows={h.monitoring} columns={[
                { header: 'Mes', cell: (r) => monthLabel(`${r.periodKey}-01`) }, { header: 'Versión', cell: (r) => r.version }, { header: 'Numerador', cell: (r) => r.numerator ?? '—' },
                { header: 'Denominador', cell: (r) => r.denominator ?? '—' }, { header: 'Resultado efectivo', cell: (r) => fmtResult(r.result, h.indicator.unit) }, { header: 'Fecha', cell: (r) => fmtDate(r.createdAt) },
              ]} />
            </>
          )}
          <h3 className="mb-2 mt-4 font-bold">Medios de verificación</h3>
          <DataTable caption="Medios de verificación con archivos" rowKey={(m) => m.id} rows={h.media} columns={[
            { header: 'Medio', cell: (m) => `${m.mediumCode}. ${m.mediumName}` }, { header: 'Plazo', cell: (m) => fmtDate(m.dueDate) }, { header: 'Estado', cell: (m) => <StatusChip status={`CDC_${m.status}`} /> },
            { header: 'Archivos y versiones', cell: (m) => m.files.map((f) => `${f.name} v${f.version}${f.current ? '' : ' (anterior)'}`).join(' · ') || '—' },
          ]} />
        </>
      )}
    </Card>
  );
}
