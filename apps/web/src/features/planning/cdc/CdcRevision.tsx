import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, EmptyState, FormField, SelectField, StatCard, StatusChip, Tabs, TextAreaField } from '../../../components/ui';
import { api, downloadFile, errorMessage } from '../../../lib/api';
import type { Go } from './CdcPage';
import { type CdcCover, fmtDate, fmtResult, liveResult, monthLabel } from './shared';

interface Draft { decision: 'VALIDADO' | 'OBSERVADO' | null; note: string | null; cureDeadline: string | null }
interface Base { key: string; indicator: { id: string; code: string; name: string; group: string | null; position: number }; periodKey: string; status: string; reviewNote: string | null; cureDeadline: string | null; draft: Draft | null }
interface ReportItem extends Base { kind: 'REPORTE'; version: number; numerator: number | null; denominator: number | null; result: number | null; comment: string | null; ownReport: boolean }
interface MediaItem extends Base { kind: 'MEDIO'; mediumCode: string; mediumName: string; dueDate: string; files: { id: string; name: string; version: number }[]; report: { numerator: number | null; denominator: number | null; result: number | null; status: string } | null }
type Item = ReportItem | MediaItem;
interface ReviewView { counters: { mediaToReview: number; mediaObserved: number; mediaValidated: number; reportsToReview: number }; estado: string; items: Item[]; truncated: boolean; today: string }
type Sub = 'antecedentes' | 'monitoreo';

/** 4 y 3C. Revisión de Planificación: revisión por medio y por reporte, con observaciones y plazo de subsanación, y el monitoreo mensual de Planificación. */
export function CdcRevision({ cover, team, go, initialMonth, onFicha }: { cover: CdcCover; team: string; go: Go; initialMonth: string; onFicha: (id: string) => void }) {
  const [sub, setSub] = useState<Sub>('antecedentes');
  return (
    <>
      <Tabs label="Revisión de Planificación" tabs={[{ id: 'antecedentes', label: 'Revisión de antecedentes' }, { id: 'monitoreo', label: 'Monitoreo mensual' }]} value={sub} onChange={setSub} />
      {sub === 'antecedentes' ? <Antecedentes cover={cover} team={team} initialMonth={initialMonth} onFicha={onFicha} /> : <Monitoreo cover={cover} team={team} go={go} />}
    </>
  );
}

function Antecedentes({ cover, team, initialMonth, onFicha }: { cover: CdcCover; team: string; initialMonth: string; onFicha: (id: string) => void }) {
  const [estado, setEstado] = useState('por_revisar');
  const [mes, setMes] = useState(initialMonth);
  const qs = `?estado=${estado}${mes ? `&mes=${mes}` : ''}${team ? `&equipo=${encodeURIComponent(team)}` : ''}`;
  const q = useQuery({ queryKey: ['planning', 'cdc', cover.id, 'review', estado, mes, team], queryFn: () => api<ReviewView>(`/planning/cdc/plans/${cover.id}/review${qs}`) });
  const groups = new Map<string, { indicator: Base['indicator']; periodKey: string; items: Item[] }>();
  for (const it of q.data?.items ?? []) { const k = `${it.indicator.id}|${it.periodKey}`; if (!groups.has(k)) groups.set(k, { indicator: it.indicator, periodKey: it.periodKey, items: [] }); groups.get(k)!.items.push(it); }
  const c = q.data?.counters;
  return (
    <Card title="Revisión de antecedentes">
      <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Medios por revisar" value={c?.mediaToReview ?? '—'} />
        <StatCard label="Reportes por revisar" value={c?.reportsToReview ?? '—'} />
        <StatCard label="Con observaciones" value={c?.mediaObserved ?? '—'} />
        <StatCard label="Medios validados" value={c?.mediaValidated ?? '—'} />
      </div>
      <div className="mb-3 grid gap-3 md:grid-cols-2">
        <SelectField label="Mostrar" value={estado} onChange={(e) => setEstado(e.target.value)}>
          <option value="por_revisar">Por revisar</option><option value="observados">Con observaciones</option><option value="validados">Validados</option><option value="todos">Todos</option>
        </SelectField>
        <SelectField label="Mes" value={mes} onChange={(e) => setMes(e.target.value)}>
          <option value="">Todos los meses</option>
          {cover.periods.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </SelectField>
      </div>
      {q.isError && <Alert tone="danger">{errorMessage(q.error)}</Alert>}
      {q.data?.truncated && <Alert tone="info">Se muestran las primeras 300 entregas. Filtra por mes o equipo para ver el resto.</Alert>}
      {q.data && !groups.size && <EmptyState title="No hay antecedentes en esta vista">Cuando el equipo responsable envíe un reporte o cargue archivos, aparecerán aquí.</EmptyState>}
      {[...groups.values()].map((g) => {
        const rep = g.items.find((i): i is ReportItem => i.kind === 'REPORTE');
        const info = rep ?? (g.items.find((i): i is MediaItem => i.kind === 'MEDIO' && !!i.report) as MediaItem | undefined)?.report ?? null;
        return (
          <section key={`${g.indicator.id}|${g.periodKey}`} className="mb-4 rounded-[var(--radius-lg)] border border-[var(--color-card-border)] p-3" aria-label={`${g.indicator.code} ${monthLabel(`${g.periodKey}-01`)}`}>
            <p className="text-sm font-bold text-[var(--color-muted)]">{g.indicator.code} · <button type="button" className="font-bold text-[var(--color-primary)] underline" onClick={() => onFicha(g.indicator.id)}>Ficha del indicador</button></p>
            <h3 className="font-bold">{g.indicator.name}</h3>
            <p className="mb-2 text-sm text-[var(--color-muted)]">{monthLabel(`${g.periodKey}-01`)} · Datos del responsable en solo lectura{g.indicator.group ? ` · ${g.indicator.group}` : ''}</p>
            {info ? (
              <div className="mb-2 grid grid-cols-3 gap-2 bg-[var(--color-surface-alt,#f4f6fa)] p-2 text-sm">
                <div><span className="text-[var(--color-muted)]">Numerador informado</span><br /><strong>{info.numerator ?? '—'}</strong></div>
                <div><span className="text-[var(--color-muted)]">Denominador informado</span><br /><strong>{info.denominator ?? '—'}</strong></div>
                <div><span className="text-[var(--color-muted)]">Resultado informado</span><br /><strong>{fmtResult(info.result, null)}</strong></div>
              </div>
            ) : <p className="mb-2 text-sm text-[var(--color-muted)]">El equipo aún no envía el reporte de este mes.</p>}
            {rep?.comment && <p className="mb-2 text-sm">Comentario del responsable: {rep.comment}</p>}
            {g.items.map((it) => <ReviewBox key={it.key} cover={cover} item={it} today={q.data?.today ?? cover.today} />)}
          </section>
        );
      })}
    </Card>
  );
}

function ReviewBox({ cover, item, today }: { cover: CdcCover; item: Item; today: string }) {
  const qc = useQueryClient();
  const reviewable = item.status === 'CARGADO' || item.status === 'ENVIADO';
  const [decision, setDecision] = useState<'VALIDADO' | 'OBSERVADO' | ''>(item.draft?.decision ?? '');
  const [note, setNote] = useState(item.draft?.note ?? '');
  const [cure, setCure] = useState(item.draft?.cureDeadline ?? '');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const body = (action: string) => ({
    kind: item.kind, indicatorId: item.indicator.id, action, decision: decision || undefined, note: note || undefined, cureDeadline: cure || undefined,
    ...(item.kind === 'REPORTE' ? { periodKey: item.periodKey } : { mediumCode: item.mediumCode, dueDate: item.dueDate }),
  });
  const act = useMutation({
    mutationFn: (action: string) => api(`/planning/cdc/plans/${cover.id}/review`, { method: 'POST', json: body(action) }),
    onSuccess: (_r, action) => { setMsg({ tone: 'success', text: action === 'GUARDAR' ? 'Revisión guardada.' : action === 'DEVOLVER' ? 'Devuelto al responsable con las observaciones.' : action === 'REABRIR' ? 'Reabierto y devuelto al equipo con el motivo indicado.' : 'Revisión finalizada.' }); void qc.invalidateQueries({ queryKey: ['planning', 'cdc', cover.id] }); },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const title = item.kind === 'REPORTE' ? `Reporte mensual · versión ${item.version}` : `${item.mediumCode}. ${item.mediumName}`;
  const hasObservations = decision === 'OBSERVADO' || note.trim() !== '';
  const id = item.key.replace(/\W/g, '');
  return (
    <div className="mb-3 rounded border border-[var(--color-card-border)] p-3">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-bold">{title}</h4>
        <StatusChip status={`CDC_${item.status}`} />
      </div>
      {item.kind === 'MEDIO' && (
        <ul className="mb-2 text-sm">
          {item.files.map((f) => <li key={f.id}>{f.name} <span className="text-[var(--color-muted)]">· versión {f.version}</span> <button type="button" className="text-[var(--color-primary)] underline" onClick={() => downloadFile(`/api/v1/planning/cdc/files/${f.id}`, f.name)}>Abrir archivo</button></li>)}
          <li className="text-[var(--color-muted)]">Plazo de entrega: {fmtDate(item.dueDate)}</li>
        </ul>
      )}
      {item.kind === 'REPORTE' && item.ownReport && reviewable && <Alert tone="warning">Este reporte lo enviaste tú: otra persona de Planificación debe revisarlo.</Alert>}
      {(item.status === 'OBSERVADO' || item.status === 'DEVUELTO') && (
        <Alert tone="warning" title="Devuelto con observaciones">{item.reviewNote}{item.cureDeadline ? ` Plazo de subsanación: ${fmtDate(item.cureDeadline)}.` : ''}</Alert>
      )}
      {item.status === 'VALIDADO' && (
        <fieldset disabled={act.isPending} className="mt-2">
          <legend className="font-bold">Reabrir (solo Planificación)</legend>
          <p className="text-sm text-[var(--color-muted)]">Lo validado se reporta a la DEP. Al reabrirlo vuelve al equipo como devuelto, con el motivo y el plazo de subsanación que indiques.</p>
          <TextAreaField label="Motivo de la reapertura" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          <FormField label="Plazo de subsanación (opcional)" type="date" min={today} value={cure} onChange={(e) => setCure(e.target.value)} />
          <div className="mt-2"><Button type="button" variant="secondary" disabled={note.trim().length < 5} onClick={() => act.mutate('REABRIR')}>Reabrir</Button></div>
        </fieldset>
      )}
      {reviewable && (
        <fieldset disabled={act.isPending}>
          <legend className="font-bold">Resultado de la revisión</legend>
          <label className="mr-4"><input type="radio" name={`dec-${id}`} checked={decision === 'VALIDADO'} onChange={() => { setDecision('VALIDADO'); }} /> Validado</label>
          <label><input type="radio" name={`dec-${id}`} checked={decision === 'OBSERVADO'} onChange={() => setDecision('OBSERVADO')} /> Con observaciones</label>
          <TextAreaField label="Observaciones de Planificación" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          <FormField label="Plazo de subsanación" type="date" min={today} value={cure} onChange={(e) => setCure(e.target.value)} />
          {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => act.mutate('GUARDAR')}>Guardar revisión</Button>
            <Button type="button" disabled={!note.trim() || !cure} onClick={() => act.mutate('DEVOLVER')}>Devolver con observaciones</Button>
            <Button type="button" variant="secondary" disabled={decision !== 'VALIDADO' || hasObservations} onClick={() => act.mutate('FINALIZAR')}>Finalizar revisión</Button>
          </div>
          <p className="mt-1 text-xs text-[var(--color-muted)]">No se puede finalizar como validada una entrega con observaciones pendientes.</p>
        </fieldset>
      )}
      {!reviewable && msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
    </div>
  );
}

interface MonView {
  indicator: { id: string; code: string; name: string; kind: string; unit: string | null; goal: string | null };
  months: { key: string; label: string; future: boolean; reported: { status: string; version: number; numerator: number | null; denominator: number | null; result: number | null; comment: string | null } | null; monitoring: { version: number; numerator: number | null; denominator: number | null; result: number | null; comment: string } | null }[];
}
/** 3C. Monitoreo mensual: el reporte del equipo en solo lectura y, al lado, el numerador y denominador efectivos de Planificación. */
function Monitoreo({ cover, team, go }: { cover: CdcCover; team: string; go: Go }) {
  const qc = useQueryClient();
  const options = cover.items.filter((i) => i.canReview && (!team || i.group === team));
  const [ind, setInd] = useState(options[0]?.id ?? '');
  const [edits, setEdits] = useState<Record<string, { n: string; d: string; c: string }>>({});
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const q = useQuery({ queryKey: ['planning', 'cdc', cover.id, 'monitoring', ind], enabled: !!ind, queryFn: () => api<MonView>(`/planning/cdc/plans/${cover.id}/indicators/${ind}/monitoring`) });
  const save = useMutation({
    mutationFn: () => api<{ saved: number }>(`/planning/cdc/plans/${cover.id}/indicators/${ind}/monitoring`, { method: 'PUT', json: { rows: Object.entries(edits).map(([period, e]) => ({ period, numerator: e.n, denominator: e.d, comment: e.c })) } }),
    onSuccess: (r) => { setEdits({}); setMsg({ tone: 'success', text: r.saved ? 'Monitoreo guardado. El reporte original no se modificó.' : 'No había cambios por guardar.' }); void qc.invalidateQueries({ queryKey: ['planning', 'cdc', cover.id] }); },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const v = q.data;
  const cell = (key: string, m: NonNullable<MonView['months']>[number]) => edits[key] ?? { n: m.monitoring?.numerator == null ? '' : String(m.monitoring.numerator), d: m.monitoring?.denominator == null ? '' : String(m.monitoring.denominator), c: m.monitoring?.comment ?? '' };
  const set = (m: NonNullable<MonView['months']>[number], f: 'n' | 'd' | 'c', val: string) => setEdits((p) => ({ ...p, [m.key]: { ...cell(m.key, m), [f]: val } }));
  if (!options.length) return <Alert tone="info">No tienes indicadores asignados para monitorear.</Alert>;
  return (
    <Card title="Monitoreo mensual de Planificación">
      <SelectField label="Indicador" value={ind} onChange={(e) => { setInd(e.target.value); setEdits({}); setMsg(null); }}>
        {options.map((i) => <option key={i.id} value={i.id}>{i.code} · {i.name}</option>)}
      </SelectField>
      {q.isError && <Alert tone="danger">{errorMessage(q.error)}</Alert>}
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      {v && (
        <>
          <p className="mb-2 text-sm text-[var(--color-muted)]">Reportado por el equipo (solo lectura) y efectivo de Planificación (editable). Guardar el monitoreo no modifica el reporte original; ambos registros y sus versiones se conservan.</p>
          <div className="overflow-x-auto">
            <table className="tabla w-full text-left text-sm">
              <caption className="sr-only">Monitoreo mensual</caption>
              <thead>
                <tr><th rowSpan={2}>Mes</th><th colSpan={4}>Equipo responsable · solo lectura</th><th colSpan={4}>Planificación · editable</th></tr>
                <tr><th>Num.</th><th>Den.</th><th>Resultado</th><th>Estado</th><th>Num.</th><th>Den.</th><th>Resultado</th><th>Comentario</th></tr>
              </thead>
              <tbody>
                {v.months.map((m) => {
                  const e = cell(m.key, m);
                  return (
                    <tr key={m.key}>
                      <th scope="row" className="whitespace-nowrap font-normal">{m.label}</th>
                      <td>{m.reported?.numerator ?? '—'}</td><td>{m.reported?.denominator ?? '—'}</td><td>{fmtResult(m.reported?.result, v.indicator.unit, v.indicator.kind)}</td>
                      <td>{m.reported ? <StatusChip status={`CDC_${m.reported.status}`} /> : '—'}</td>
                      <td><input className="w-24 rounded border border-[var(--color-card-border)] px-2 py-1" aria-label={`Numerador efectivo ${m.label}`} inputMode="decimal" disabled={m.future} value={e.n} onChange={(ev) => set(m, 'n', ev.target.value)} /></td>
                      <td><input className="w-24 rounded border border-[var(--color-card-border)] px-2 py-1" aria-label={`Denominador efectivo ${m.label}`} inputMode="decimal" disabled={m.future} value={e.d} onChange={(ev) => set(m, 'd', ev.target.value)} /></td>
                      <td className="whitespace-nowrap">{fmtResult(liveResult(v.indicator.kind, e.n, e.d), v.indicator.unit, v.indicator.kind)}</td>
                      <td><input className="w-full min-w-[10rem] rounded border border-[var(--color-card-border)] px-2 py-1" aria-label={`Comentario de monitoreo ${m.label}`} disabled={m.future} value={e.c} onChange={(ev) => set(m, 'c', ev.target.value)} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" disabled={!Object.keys(edits).length || save.isPending} onClick={() => save.mutate()}>Guardar monitoreo</Button>
            <Button type="button" variant="secondary" onClick={() => go({ tab: null, vista: null, ind: null })}>Volver a indicadores</Button>
          </div>
          <p className="mt-2 text-sm text-[var(--color-muted)]">Para consultar los medios del indicador y sus archivos, usa «Revisión de antecedentes».</p>
        </>
      )}
    </Card>
  );
}
