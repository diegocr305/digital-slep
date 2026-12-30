import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, StatusChip } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import type { DraftStore, Go } from './CdcPage';
import { type CdcItem, type CdcMonth, type CdcReportView, fmtDate, fmtResult, liveResult } from './shared';

type Row = { numerator: string; denominator: string; comment: string };
const str = (v: number | null) => (v == null ? '' : String(v));
const serverRow = (m: CdcMonth): Row => ({ numerator: str(m.numerator), denominator: str(m.denominator), comment: m.comment ?? '' });

/**
 * 3A. Reporte mensual del indicador completo: un registro por mes con numerador y denominador obligatorios, resultado automático y comentario opcional.
 * Cada mes se guarda y se envía por separado; los meses enviados quedan en lectura salvo devolución y los futuros se habilitan según el calendario.
 */
export function CdcReporte({ planId, item, drafts, go, onFicha }: { planId: string; item: CdcItem; drafts: DraftStore; go: Go; onFicha: () => void }) {
  const qc = useQueryClient();
  const key = ['planning', 'cdc', planId, 'report', item.id];
  const q = useQuery({ queryKey: key, queryFn: () => api<CdcReportView>(`/planning/cdc/plans/${planId}/indicators/${item.id}/report`) });
  const store = (drafts.current[item.id] ??= {});
  const [, bump] = useState(0);
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['planning', 'cdc', planId] }); };
  const v = q.data;
  const value = (m: CdcMonth): Row => store[m.key] ?? serverRow(m);
  const dirty = (m: CdcMonth) => !!store[m.key] && (store[m.key].numerator !== str(m.numerator) || store[m.key].denominator !== str(m.denominator) || store[m.key].comment !== (m.comment ?? ''));
  const set = (m: CdcMonth, field: keyof Row, val: string) => { store[m.key] = { ...value(m), [field]: val }; bump((x) => x + 1); setNotice(null); };
  const changed = (v?.months ?? []).filter((m) => m.editable && dirty(m));
  const save = useMutation({
    mutationFn: (months: CdcMonth[]) => api<{ saved: number }>(`/planning/cdc/plans/${planId}/indicators/${item.id}/report`, { method: 'PUT', json: { rows: months.map((m) => ({ period: m.key, ...value(m) })) } }),
    onError: (e) => setNotice({ tone: 'danger', text: errorMessage(e) }),
  });
  const send = useMutation({
    mutationFn: async (m: CdcMonth) => {
      if (dirty(m)) await save.mutateAsync([m]);
      return api<{ sent: boolean; mediaMissing: string[] }>(`/planning/cdc/plans/${planId}/indicators/${item.id}/report/send`, { method: 'POST', json: { period: m.key } });
    },
    onSuccess: (r, m) => {
      delete store[m.key];
      setNotice(r.mediaMissing.length
        ? { tone: 'warning', text: `${m.label} quedó enviado a revisión. Aún hay medios exigibles sin archivo: ${r.mediaMissing.join('; ')}. No bloquean el envío, pero conviene cargarlos.` }
        : { tone: 'success', text: `${m.label} quedó enviado a revisión.` });
      refresh();
    },
    onError: (e) => setNotice({ tone: 'danger', text: errorMessage(e) }),
  });
  const saveAll = () => save.mutate(changed, { onSuccess: (r) => { for (const m of changed) delete store[m.key]; setNotice({ tone: 'success', text: r.saved ? 'Antecedentes guardados.' : 'No había cambios por guardar.' }); refresh(); } });
  if (q.isError) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  if (!v) return <p role="status">Cargando…</p>;
  const complete = (m: CdcMonth) => { const r = value(m); return r.numerator.trim() !== '' && r.denominator.trim() !== ''; };
  // Un mes devuelto se envía de nuevo solo después de corregirlo (la corrección crea una versión nueva).
  const sendable = (m: CdcMonth) => m.editable && complete(m) && (m.state === 'BORRADOR' || dirty(m));
  const next = v.months.find((m) => sendable(m));
  const busy = save.isPending || send.isPending;
  return (
    <Card title="Reporte mensual del indicador completo">
      <p className="text-sm font-bold text-[var(--color-muted)]">{v.indicator.code} · <button type="button" className="font-bold text-[var(--color-primary)] underline" onClick={onFicha}>Ficha del indicador</button></p>
      <h2 className="text-lg font-bold">{v.indicator.name}</h2>
      <p className="mb-3 text-sm text-[var(--color-muted)]">
        {v.indicator.goal ? `Meta anual: ${v.indicator.goal} · ` : ''}Numerador y denominador obligatorios cada mes
        {v.indicator.numeratorLabel ? ` · Numerador: ${v.indicator.numeratorLabel}` : ''}{v.indicator.denominatorLabel ? ` · Denominador: ${v.indicator.denominatorLabel}` : ''}
      </p>
      {!v.canReport && <Alert tone="info">Tienes acceso de consulta a este indicador. El reporte lo carga el equipo responsable.</Alert>}
      {v.locked && <Alert tone="warning" title="Edición bloqueada por Planificación">{v.lockNote ? `${v.lockNote}. ` : ''}Planificación está revisando este indicador; la edición se habilitará cuando haya observaciones por corregir.</Alert>}
      {notice && <Alert tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Alert>}
      <div className="overflow-x-auto">
        <table className="tabla w-full text-left text-sm">
          <caption className="sr-only">Reporte mensual por mes</caption>
          <thead><tr><th scope="col">Mes</th><th scope="col">Numerador *</th><th scope="col">Denominador *</th><th scope="col">Resultado</th><th scope="col">Comentario breve (opcional)</th><th scope="col">Estado</th><th scope="col"><span className="sr-only">Acciones</span></th></tr></thead>
          <tbody>
            {v.months.map((m) => {
              const r = value(m);
              const res = m.editable ? liveResult(v.indicator.kind, r.numerator, r.denominator) : m.result;
              return (
                <tr key={m.key}>
                  <th scope="row" className="whitespace-nowrap font-normal">{m.label}</th>
                  <td><input className="w-28 rounded border border-[var(--color-card-border)] px-2 py-1" inputMode="decimal" aria-label={`Numerador ${m.label}`} disabled={!m.editable || busy} value={m.editable ? r.numerator : str(m.numerator)} onChange={(e) => set(m, 'numerator', e.target.value)} /></td>
                  <td><input className="w-28 rounded border border-[var(--color-card-border)] px-2 py-1" inputMode="decimal" aria-label={`Denominador ${m.label}`} disabled={!m.editable || busy} value={m.editable ? r.denominator : str(m.denominator)} onChange={(e) => set(m, 'denominator', e.target.value)} /></td>
                  <td className="whitespace-nowrap">{m.state === 'FUTURO' ? '—' : fmtResult(res, v.indicator.unit, v.indicator.kind)}</td>
                  <td><input className="w-full min-w-[12rem] rounded border border-[var(--color-card-border)] px-2 py-1" aria-label={`Comentario ${m.label}`} maxLength={1000} disabled={!m.editable || busy} value={m.editable ? r.comment : m.comment} onChange={(e) => set(m, 'comment', e.target.value)} /></td>
                  <td>
                    <StatusChip status={`CDC_${dirty(m) && m.editable ? 'BORRADOR' : m.state}`} />
                    {m.state === 'FUTURO' && <p className="mt-1 text-xs text-[var(--color-muted)]">Se reporta a mes vencido: se habilita al terminar el mes.</p>}
                    {m.state !== 'FUTURO' && m.deadline && !m.submittedAt && <p className="mt-1 text-xs">Plazo: {fmtDate(m.deadline)}{m.late && <strong className="ml-1 text-[var(--color-danger,#c62828)]">Atrasado</strong>}</p>}
                    {m.state === 'DEVUELTO' && m.reviewNote && <p className="mt-1 max-w-[16rem] text-xs">Planificación: {m.reviewNote}{m.cureDeadline ? ` · Plazo de subsanación: ${fmtDate(m.cureDeadline)}` : ''}</p>}
                  </td>
                  <td>{sendable(m) && <Button type="button" variant="secondary" disabled={busy} onClick={() => send.mutate(m)} aria-label={`Enviar ${m.label} a revisión`}>Enviar</Button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {v.canReport && <Button type="button" disabled={!changed.length || busy} onClick={saveAll}>Guardar antecedentes</Button>}
        <Button type="button" variant="secondary" onClick={() => go({ vista: null, ind: null })}>Volver a indicadores</Button>
        <Button type="button" variant="secondary" onClick={() => go({ vista: 'medios' })}>Cargar medios de verificación</Button>
        {v.canReport && next && <Button type="button" disabled={busy} onClick={() => send.mutate(next)}>Enviar {next.label.split(' ')[0].toLowerCase()} a revisión</Button>}
      </div>
      <p className="mt-2 text-sm text-[var(--color-muted)]">
        Guarda cada mes por separado y envíalo a revisión desde aquí. Los meses se reportan a mes vencido: cada uno se habilita al terminar el mes{v.settings ? ` y su plazo es el día ${v.settings.reportDeadlineDay} del mes siguiente` : ''}. Pasado el plazo figura como atrasado, pero se puede seguir ingresando. Los meses enviados quedan en lectura salvo devolución. Los medios de verificación no bloquean el envío.
      </p>
    </Card>
  );
}
