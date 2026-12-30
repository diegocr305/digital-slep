import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, DataTable, EmptyState, FormField, LinkButton, PageTitle, SelectField, StatCard, TextAreaField } from '../../components/ui';
import { api, downloadFile, errorMessage, postForm } from '../../lib/api';
import { usePlanningMe } from './PlanningHome';

/** Ruta /planificacion/<código> -> instrumento. */
export const MONITORED_ROUTES: Record<string, string> = { fh: 'FH', pal: 'PAL', pel: 'PEL', cdc: 'CDC', adp_ii: 'ADP_II' };
export const INSTRUMENT_TITLE: Record<string, string> = {
  FH: 'FH · Indicadores estratégicos', PAL: 'Plan Anual Local · PAL', PEL: 'Plan Estratégico Local · PEL', CDC: 'Convenio de Desempeño Colectivo · CDC', ADP_II: 'ADP II nivel jerárquico',
};
interface PlanRow { id: string; code: string; instrument: string; title: string; owner: string | null; periodFrom: string; periodTo: string; indicators: number; status: string }
interface Report {
  id: string; periodKey: string; numerator: number | null; denominator: number | null; result: number | null; resultText: string | null; status: string; statusLabel: string;
  comment: string | null; source: string; sourceRef: string | null; evidenceId: string | null; author: string | null; reviewer: string | null; reviewNote: string | null; createdAt: string;
  evidence?: { id: string; filename: string } | null;
}
interface Item {
  id: string; code: string; group: string | null; name: string; shortName: string | null; objective: string | null; responsibleUnit: string | null; unit: string | null; kind: string;
  goal: string | null; weight: number | null; numeratorLabel: string | null; denominatorLabel: string | null; report: Report | null; canReport: boolean; canReview: boolean;
}
interface Plan {
  id: string; code: string; instrument: string; title: string; owner: string | null; status: string; periods: { key: string; label: string; due?: string }[]; period: string;
  summary: { indicators: number; reported: number; validated: number; observed: number; inReview: number; historic: number }; items: Item[];
}
interface Detail {
  indicator: Item & { formula: string | null; verification: string | null; notes: string | null; extra: Record<string, unknown> | null };
  canReport: boolean; canReview: boolean; history: Report[]; plan: { periods: { key: string; label: string }[] };
}
const TONE: Record<string, string> = { VALIDADO: 'text-[var(--color-success,#1b7f3b)]', OBSERVADO: 'text-[var(--color-danger)]', REPORTADO: 'text-[var(--color-ink)]', HISTORICO: 'text-[var(--color-muted)]' };
const fmtNum = (v: number | null, unit: string | null) => (v == null ? '—' : `${v.toLocaleString('es-CL', { maximumFractionDigits: 2 })}${unit === '%' ? ' %' : unit === 'M$' ? ' M$' : ''}`);
const resultOf = (r: Report | null, unit: string | null) => (!r ? '—' : r.result != null ? fmtNum(r.result, unit) : r.resultText ?? '—');
const EXTRA_LABEL: Record<string, string> = {
  accion: 'Acción', descripcion: 'Descripción', lineaPEL: 'Línea estratégica PEL', plazo: 'Plazo', avanceEsperado: 'Avance anual esperado', poblacion: 'Población objetivo',
  periodicidad: 'Periodicidad', hallazgo: 'Hallazgo o justificación', aclaracion: 'Aclaración pendiente', lineaBase: 'Línea base', notasAuditoria: 'Notas de revisión',
  proximaAccion: 'Próxima acción', aniosNoReportados: 'Años no reportados', retiroFormal: 'Retiro o modificación', estimado2026: 'Valor 2026 estimado', advertencia: 'Advertencia',
  dimension: 'Dimensión', ambito: 'Ámbito de control', codigoFuente: 'Código en el PEL',
};

function ReportForm({ planId, item, periods, period, onDone }: { planId: string; item: Item; periods: Plan['periods']; period: string; onDone: () => void }) {
  const [periodKey, setPeriodKey] = useState(period);
  const [numerator, setNumerator] = useState('');
  const [denominator, setDenominator] = useState('');
  const [resultText, setResultText] = useState('');
  const [comment, setComment] = useState('');
  const [file, setFile] = useState<File | undefined>();
  const [error, setError] = useState('');
  const send = useMutation({
    mutationFn: () => postForm(`/planning/monitoring/plans/${planId}/indicators/${item.id}/reports`, { periodKey, numerator, denominator, resultText, comment }, file),
    onSuccess: () => { setError(''); onDone(); },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); send.mutate(); }} aria-label={`Registrar monitoreo de ${item.code}`}>
      <SelectField label="Corte de monitoreo" value={periodKey} onChange={(e) => setPeriodKey(e.target.value)}>{periods.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</SelectField>
      <div />
      <FormField label={`Numerador${item.numeratorLabel ? ` (${item.numeratorLabel})` : ''}`} inputMode="decimal" value={numerator} onChange={(e) => setNumerator(e.target.value)} />
      <FormField label={`Denominador${item.denominatorLabel ? ` (${item.denominatorLabel})` : ''}`} inputMode="decimal" value={denominator} onChange={(e) => setDenominator(e.target.value)} />
      <FormField label="Resultado en texto (si no aplica numerador y denominador)" value={resultText} onChange={(e) => setResultText(e.target.value)} />
      <FormField label="Respaldo (PDF, Office, imagen; máx. 10 MB)" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0])} />
      <div className="md:col-span-2"><TextAreaField label="Avances, dificultades y medidas" value={comment} onChange={(e) => setComment(e.target.value)} /></div>
      <p className="text-sm text-[var(--color-muted)] md:col-span-2">
        {item.kind === 'variation' ? 'El resultado se calcula como ((numerador / denominador) − 1) × 100.' : item.kind === 'ratio' ? 'El resultado se calcula como numerador / denominador.' : 'El resultado se calcula como numerador / denominador × 100.'}
        {' '}Un nuevo registro del mismo corte reemplaza al anterior; el anterior queda en el historial.
      </p>
      {error && <div className="md:col-span-2"><Alert tone="danger">{error}</Alert></div>}
      <div className="md:col-span-2"><Button type="submit" disabled={send.isPending || comment.trim().length < 5}>Registrar monitoreo</Button></div>
    </form>
  );
}

function ReviewForm({ report, onDone }: { report: Report; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const act = useMutation({
    mutationFn: (decision: 'VALIDADO' | 'OBSERVADO') => api(`/planning/monitoring/reports/${report.id}/review`, { method: 'POST', json: { decision, note } }),
    onSuccess: () => { setError(''); onDone(); }, onError: (e) => setError(errorMessage(e)),
  });
  return (
    <div className="grid gap-2">
      <FormField label="Observación de la revisión (obligatoria para observar)" value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex gap-2">
        <Button type="button" disabled={act.isPending} onClick={() => act.mutate('VALIDADO')}>Validar</Button>
        <Button type="button" variant="secondary" disabled={act.isPending || note.trim().length < 5} onClick={() => act.mutate('OBSERVADO')}>Observar</Button>
      </div>
    </div>
  );
}

function IndicatorDetail({ planId, item, periods, period, onClose }: { planId: string; item: Item; periods: Plan['periods']; period: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['planning', 'monitoring', planId, 'ind', item.id], queryFn: () => api<Detail>(`/planning/monitoring/plans/${planId}/indicators/${item.id}`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['planning', 'monitoring', planId] });
  const label = (k: string) => periods.find((p) => p.key === k)?.label ?? k;
  const d = q.data;
  const current = item.report && item.report.status === 'REPORTADO' ? item.report : null;
  return (
    <Card title={<>{item.code} · {item.shortName ?? item.name}</>}>
      <div className="mb-3"><Button type="button" variant="secondary" onClick={onClose}>Volver a la lista</Button></div>
      {!d ? <p role="status">Cargando…</p> : (
        <>
          <dl className="grid gap-2 text-sm md:grid-cols-2">
            <div className="md:col-span-2"><dt className="font-semibold">Indicador</dt><dd>{d.indicator.name}</dd></div>
            {d.indicator.objective && <div className="md:col-span-2"><dt className="font-semibold">Objetivo</dt><dd>{d.indicator.objective}</dd></div>}
            {d.indicator.formula && <div className="md:col-span-2"><dt className="font-semibold">Fórmula</dt><dd>{d.indicator.formula}</dd></div>}
            <div><dt className="font-semibold">Meta</dt><dd>{d.indicator.goal ?? '—'}</dd></div>
            {d.indicator.weight != null && <div><dt className="font-semibold">Ponderación</dt><dd>{d.indicator.weight} %</dd></div>}
            {d.indicator.responsibleUnit && <div><dt className="font-semibold">Unidad responsable</dt><dd>{d.indicator.responsibleUnit}</dd></div>}
            {d.indicator.verification && <div className="md:col-span-2"><dt className="font-semibold">Medios de verificación</dt><dd className="whitespace-pre-line">{d.indicator.verification}</dd></div>}
            {d.indicator.notes && <div className="md:col-span-2"><dt className="font-semibold">Notas técnicas</dt><dd className="whitespace-pre-line">{d.indicator.notes}</dd></div>}
            {Object.entries(d.indicator.extra ?? {}).filter(([k, v]) => EXTRA_LABEL[k] && typeof v === 'string' && v).map(([k, v]) => (
              <div key={k} className="md:col-span-2"><dt className="font-semibold">{EXTRA_LABEL[k]}</dt><dd className="whitespace-pre-line">{String(v)}</dd></div>
            ))}
          </dl>
          {current && item.canReview && (
            <div className="mt-4 rounded border border-[var(--color-border)] p-3">
              <h3 className="mb-2 font-semibold">Revisar el reporte de {label(current.periodKey)}</h3>
              <p className="mb-2 text-sm">Resultado: <strong>{resultOf(current, item.unit)}</strong> · {current.author} · {current.comment}</p>
              <ReviewForm report={current} onDone={refresh} />
            </div>
          )}
          {d.canReport && (
            <div className="mt-4 rounded border border-[var(--color-border)] p-3">
              <h3 className="mb-2 font-semibold">Registrar monitoreo</h3>
              <ReportForm planId={planId} item={item} periods={periods} period={period} onDone={refresh} />
            </div>
          )}
          <h3 className="mb-2 mt-4 font-semibold">Historial</h3>
          {d.history.length ? (
            <DataTable<Report> caption={`Historial de ${item.code}`} rows={d.history} rowKey={(r) => r.id} columns={[
              { header: 'Corte', cell: (r) => label(r.periodKey) },
              { header: 'Estado', cell: (r) => <span className={TONE[r.status] ?? ''}>{r.statusLabel}</span> },
              { header: 'Resultado', cell: (r) => resultOf(r, item.unit) },
              { header: 'Detalle', cell: (r) => <>{r.comment}{r.reviewNote ? <span className="block text-[var(--color-danger)]">Revisión: {r.reviewNote}</span> : null}{r.sourceRef ? <span className="block text-sm text-[var(--color-muted)]">Fuente: {r.sourceRef}</span> : null}</> },
              { header: 'Registra', cell: (r) => r.author ?? (r.source === 'historico' ? 'Antecedente cargado' : '—') },
              { header: 'Respaldo', cell: (r) => (r.evidence ? <button type="button" className="underline" onClick={() => downloadFile(`/api/v1/planning/monitoring/reports/${r.id}/evidence`, r.evidence!.filename)}>{r.evidence.filename}</button> : '—') },
            ]} />
          ) : <EmptyState title="Aún no hay reportes de este indicador" />}
        </>
      )}
    </Card>
  );
}

export function MonitoringPage({ instrument }: { instrument: string }) {
  const [params, setParams] = useSearchParams();
  const plans = useQuery({ queryKey: ['planning', 'monitoring', 'plans', instrument], queryFn: () => api<PlanRow[]>(`/planning/monitoring/plans?instrument=${instrument}`), retry: false });
  const planId = params.get('plan') || plans.data?.[0]?.id || '';
  const period = params.get('corte') || '';
  const isAdmin = !!usePlanningMe().data?.admin;
  const [open, setOpen] = useState<string | null>(null);
  const [group, setGroup] = useState('');
  const [query, setQuery] = useState('');
  const plan = useQuery({
    queryKey: ['planning', 'monitoring', planId, period], enabled: !!planId,
    queryFn: () => api<Plan>(`/planning/monitoring/plans/${planId}${period ? `?period=${encodeURIComponent(period)}` : ''}`),
  });
  const set = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); if (k === 'plan') n.delete('corte'); setParams(n); setOpen(null); };
  const p = plan.data;
  const groups = [...new Set((p?.items ?? []).map((i) => i.group).filter((g): g is string => !!g))];
  const shown = (p?.items ?? []).filter((i) => (!group || i.group === group) && (!query || `${i.code} ${i.name} ${i.shortName ?? ''} ${i.responsibleUnit ?? ''}`.toLowerCase().includes(query.toLowerCase())));
  const selected = p?.items.find((i) => i.id === open) ?? null;
  return (
    <>
      <Breadcrumb items={[{ label: 'Planificación y Control de Gestión', to: '/planificacion' }, { label: INSTRUMENT_TITLE[instrument] ?? instrument }]} />
      <PageTitle actions={<LinkButton to="/planificacion" variant="secondary">Inicio de Planificación</LinkButton>}>{INSTRUMENT_TITLE[instrument] ?? instrument}</PageTitle>
      {plans.isError && <Alert tone="warning">No tienes acceso a este instrumento. Solicítalo a la administración de Planificación.</Alert>}
      {plans.data && !plans.data.length && <EmptyState title="Aún no hay datos cargados">La administración de Planificación debe cargar el catálogo del instrumento.</EmptyState>}
      {plans.data && plans.data.length > 0 && (
        <Card>
          <div className="grid gap-3 md:grid-cols-2">
            <SelectField label={instrument === 'ADP_II' ? 'Convenio' : instrument === 'PEL' ? 'Período del PEL' : 'Año'} value={planId} onChange={(e) => set('plan', e.target.value)}>
              {plans.data.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </SelectField>
            {p && (
              <SelectField label={instrument === 'PEL' ? 'Año de monitoreo' : instrument === 'ADP_II' ? 'Hito' : instrument === 'PAL' ? 'Monitoreo' : 'Mes de monitoreo'} value={p.period} onChange={(e) => set('corte', e.target.value)}>
                {p.periods.map((x) => <option key={x.key} value={x.key}>{x.label}{x.due ? ` · ${new Date(`${x.due}T00:00:00`).toLocaleDateString('es-CL')}` : ''}</option>)}
              </SelectField>
            )}
          </div>
          {p && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => downloadFile(`/api/v1/planning/monitoring/plans/${p.id}/export`, `matriz-${p.code}.csv`)}>Descargar matriz (Excel)</Button>
              {isAdmin && <Button type="button" variant="secondary" onClick={() => downloadFile(`/api/v1/planning/monitoring/plans/${p.id}/catalog`, `catalogo-${p.code}.xlsx`)}>Descargar catálogo para editar (Excel)</Button>}
              {isAdmin && <LinkButton to="/planificacion/cargar-catalogos" variant="secondary">Cargar catálogo</LinkButton>}
            </div>
          )}
        </Card>
      )}
      {plan.isError && <Alert tone="danger">{errorMessage(plan.error)}</Alert>}
      {p && !selected && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Indicadores" value={p.summary.indicators} />
            <StatCard label="Reportados en el corte" value={`${p.summary.reported} de ${p.summary.indicators}`} />
            <StatCard label="Validados" value={p.summary.validated} />
            <StatCard label={p.summary.historic ? 'Antecedentes históricos' : 'Observados'} value={p.summary.historic || p.summary.observed} />
          </div>
          <Card title={`${p.title} · ${p.periods.find((x) => x.key === p.period)?.label ?? ''}`}>
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label="Buscar indicador, objetivo o unidad" value={query} onChange={(e) => setQuery(e.target.value)} />
              {groups.length > 1 && (
                <SelectField label={instrument === 'PEL' ? 'Nivel' : instrument === 'CDC' ? 'Equipo' : 'Grupo'} value={group} onChange={(e) => setGroup(e.target.value)}>
                  <option value="">Todos</option>{groups.map((g) => <option key={g} value={g}>{g === 'OE' ? 'Objetivos estratégicos' : g === 'LE' ? 'Líneas estratégicas' : g}</option>)}
                </SelectField>
              )}
            </div>
            <DataTable<Item> caption={`Indicadores de ${p.code}`} rows={shown} rowKey={(i) => i.id} columns={[
              { header: 'Indicador', cell: (i) => <><strong>{i.code}</strong> · {i.shortName ?? i.name}{i.responsibleUnit && <span className="block text-sm text-[var(--color-muted)]">{i.responsibleUnit}</span>}</> },
              { header: 'Meta', cell: (i) => i.goal ?? '—' },
              { header: 'Numerador / denominador', cell: (i) => (i.report && i.report.numerator != null ? `${fmtNum(i.report.numerator, null)} / ${fmtNum(i.report.denominator, null)}` : '—') },
              { header: 'Resultado', cell: (i) => resultOf(i.report, i.unit) },
              { header: 'Estado', cell: (i) => (i.report ? <span className={TONE[i.report.status] ?? ''}>{i.report.statusLabel}</span> : 'Pendiente') },
              { header: '', cell: (i) => <Button type="button" variant={i.canReport || i.canReview ? 'primary' : 'secondary'} onClick={() => setOpen(i.id)} aria-label={`Abrir ${i.code}`}>{i.canReview ? 'Revisar' : i.canReport ? 'Revisar / registrar' : 'Ver ficha'}</Button> },
            ]} />
          </Card>
        </>
      )}
      {p && selected && <IndicatorDetail planId={p.id} item={selected} periods={p.periods} period={p.period} onClose={() => setOpen(null)} />}
    </>
  );
}
