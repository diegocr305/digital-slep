import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Alert, Button, Card, FormField, SelectField, TextAreaField } from '../../../components/ui';
import { api, downloadFile, errorMessage, postForm } from '../../../lib/api';
import { Entry, FileRow, fmtDateTime, fmtNum, fmtSize } from './types';

const BASE = '/planning/adp-ii';
const toNum = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')));

/** Un medio de verificación: nombre literal, archivo vigente y versiones anteriores. */
function MediumRow({ planId, indicatorId, year, hito, mediumId, kind, label, files, editable, onDone }: {
  planId: string; indicatorId: string; year: number; hito: string; mediumId?: string; kind: 'MEDIO' | 'SUPUESTO'; label: string; files: FileRow[]; editable: boolean; onDone: (e: Entry) => void;
}) {
  const current = files.find((f) => f.current);
  const old = files.filter((f) => !f.current);
  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [showOld, setShowOld] = useState(false);
  const [error, setError] = useState('');
  const send = useMutation({
    mutationFn: () => postForm<Entry>(`${BASE}/plans/${planId}/indicators/${indicatorId}/files`, { year: String(year), hito, kind, mediumId, name }, file ?? undefined),
    onSuccess: (e) => { setError(''); setName(''); setFile(null); onDone(e); }, onError: (e) => setError(errorMessage(e)),
  });
  const dl = (f: FileRow) => downloadFile(`/api/v1/planning/adp-ii/files/${f.id}`, f.filename).catch((e) => setError(errorMessage(e)));
  return (
    <fieldset className="mb-3 rounded border border-[var(--color-border)] p-3">
      <legend className="px-1 font-semibold">{label}</legend>
      {current ? (
        <p className="mb-2 text-sm">
          Vigente: <button type="button" className="underline" onClick={() => dl(current)}>{current.name}</button> · versión {current.version} · {current.filename} ({fmtSize(current.size)}) · {current.by} · {fmtDateTime(current.at)}
        </p>
      ) : <p className="mb-2 text-sm text-[var(--color-muted)]">Sin archivo cargado.</p>}
      {!!old.length && (
        <div className="mb-2 text-sm">
          <button type="button" className="underline" aria-expanded={showOld} onClick={() => setShowOld(!showOld)}>{showOld ? 'Ocultar' : 'Ver'} versiones anteriores ({old.length})</button>
          {showOld && <ul className="mt-1 list-disc pl-5">{old.map((f) => <li key={f.id}>Versión {f.version}: <button type="button" className="underline" onClick={() => dl(f)}>{f.name}</button> · {fmtDateTime(f.at)}</li>)}</ul>}
        </div>
      )}
      {editable && (
        <form className="grid gap-2 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); setError(''); send.mutate(); }} aria-label={`Cargar ${label}`}>
          <FormField label="Nombre del medio de verificación cargado" value={name} onChange={(e) => setName(e.target.value)} />
          <FormField label="Archivo (PDF, Word, Excel, imagen; máx. 10 MB)" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <div className="self-end pb-4"><Button type="submit" disabled={send.isPending || name.trim().length < 3 || !file}>{current ? 'Reemplazar' : 'Cargar archivo'}</Button></div>
        </form>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
    </fieldset>
  );
}

/** Cargar antecedentes de un indicador: numerador y denominador, un archivo por medio comprometido y, si corresponde, el supuesto. */
export function AdpEntryForm({ planId, indicatorId, year, hito, rexLink, onSheet, onBack, onChanged }: {
  planId: string; indicatorId: string; year: number; hito: string; rexLink: React.ReactNode; onSheet: () => void; onBack: () => void; onChanged: () => void;
}) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['adp2', planId, 'entry', indicatorId, year, hito], queryFn: () => api<Entry>(`${BASE}/plans/${planId}/indicators/${indicatorId}/entry?year=${year}&hito=${hito}`) });
  const [num, setNum] = useState('');
  const [den, setDen] = useState('');
  const [applies, setApplies] = useState(false);
  const [aName, setAName] = useState('');
  const [comment, setComment] = useState('');
  const [evN, setEvN] = useState('');
  const [evD, setEvD] = useState('');
  const [evF, setEvF] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const e = q.data;
  useEffect(() => { if (e) { setNum(e.numerator == null ? '' : String(e.numerator)); setDen(e.denominator == null ? '' : String(e.denominator)); setApplies(e.assumptionApplies); setAName(e.assumptionName); setComment(e.reportComment ?? ''); const ev = hito === '6M' ? e.eval6M : e.evalA; if (ev) { setEvN(ev.numerator == null ? '' : String(ev.numerator)); setEvD(ev.denominator == null ? '' : String(ev.denominator)); setEvF(ev.foundation ?? ''); } } }, [e?.numerator, e?.denominator, e?.assumptionApplies, e?.assumptionName, e?.reportComment, e?.eval6M?.at, e?.evalA?.at, hito]); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = (next?: Entry) => { if (next) qc.setQueryData(['adp2', planId, 'entry', indicatorId, year, hito], next); else qc.invalidateQueries({ queryKey: ['adp2', planId] }); onChanged(); };
  const save = useMutation({
    mutationFn: () => api<Entry>(`${BASE}/plans/${planId}/indicators/${indicatorId}/entry`, { method: 'POST', json: { year, hito, numerator: num, denominator: den, assumptionApplies: applies, assumptionName: aName, reportComment: comment } }),
    onSuccess: (r) => { setMsg({ tone: 'success', text: 'Antecedentes guardados.' }); refresh(r); }, onError: (er) => setMsg({ tone: 'danger', text: errorMessage(er) }),
  });
  const saveEval = useMutation({
    mutationFn: () => api<Entry>(`${BASE}/plans/${planId}/indicators/${indicatorId}/eval`, { method: 'POST', json: { year, hito, numerator: evN, denominator: evD, foundation: evF } }),
    onSuccess: (r) => { setMsg({ tone: 'success', text: hito === '6M' ? 'Evaluación semestral guardada.' : 'Evaluación anual guardada.' }); refresh(r); }, onError: (er) => setMsg({ tone: 'danger', text: errorMessage(er) }),
  });
  if (q.isError) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  if (!e) return null;
  const n = toNum(num);
  const dnm = toNum(den);
  const live = n != null && dnm != null && dnm !== 0 ? Math.round((n / dnm) * 10000) / 100 : null;
  const editable = e.editable;
  return (
    <Card title={<><span className="font-mono">{e.indicator.code}</span> {e.indicator.name}</>}>
      <p className="mb-1 text-sm"><strong>Meta del año {year}:</strong> {e.indicator.goal ?? '—'} · <button type="button" className="text-[var(--color-link,#0b57d0)] underline" onClick={onSheet}>Ficha del indicador</button> · {rexLink}</p>
      {e.indicator.formula && <p className="mb-3 text-sm text-[var(--color-muted)]">Fórmula: {e.indicator.formula}</p>}
      {!editable && <Alert tone="info">Esta entrega no se puede modificar ahora ({e.status === 'ENVIADA' ? 'está en revisión de Planificación' : 'la revisión finalizó'}).</Alert>}
      {e.observations.length > 0 && (() => { const main = e.observations.find((o) => o.kind === 'OBSERVACION' && o.note) ?? e.observations[0]; return (
        <section aria-label="Comentario de Planificación" className="mb-3 rounded border-2 border-[var(--color-primary,#0b57d0)] bg-white p-3">
          <h3 className="font-semibold text-[var(--color-primary,#0b57d0)]">Comentario de Planificación (solo lectura)</h3>
          <p className="text-sm">{main.actor} — {fmtDateTime(main.at)}</p>
          <p className="mt-1 whitespace-pre-line rounded bg-[var(--color-surface-2,#f1f3f5)] p-2 text-sm">{main.note ?? 'Devuelto para corregir.'}</p>
          {e.observations.length > 1 && <details className="mt-1 text-sm"><summary className="cursor-pointer underline">Ver historial de observaciones ({e.observations.length})</summary><ul className="mt-1 list-disc pl-5">{e.observations.map((o) => <li key={o.id}>{fmtDateTime(o.at)} · {o.actor}: {o.note ?? 'Devuelto para corregir.'}</li>)}</ul></details>}
        </section>
      ); })()}
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <div className="grid gap-3 md:grid-cols-3">
        <FormField label="Numerador" inputMode="decimal" value={num} onChange={(ev) => setNum(ev.target.value)} disabled={!editable} />
        <FormField label="Denominador" inputMode="decimal" value={den} onChange={(ev) => setDen(ev.target.value)} disabled={!editable} />
        <div><span className="field-label block">Resultado (automático)</span><p className="mt-2 text-lg font-semibold" aria-live="polite">{live != null ? `${fmtNum(live)} %` : e.result != null ? `${fmtNum(e.result)} %` : '—'}</p></div>
      </div>
      <h3 className="mb-2 mt-2 font-semibold">Medios de verificación comprometidos para el año {year}</h3>
      {e.media.length === 0 && <p className="mb-2 text-sm text-[var(--color-muted)]">El convenio no tiene medios definidos para este año. Pida a Planificación que los registre.</p>}
      {e.media.map((m) => <MediumRow key={m.id} planId={planId} indicatorId={indicatorId} year={year} hito={hito} mediumId={m.id} kind="MEDIO" label={m.name} files={m.files} editable={editable} onDone={refresh} />)}
      <fieldset className="mt-3 rounded border border-[var(--color-border)] p-3">
        <legend className="px-1 font-semibold">Supuesto</legend>
        <SelectField label="¿Aplica supuesto?" value={applies ? 'si' : 'no'} onChange={(ev) => setApplies(ev.target.value === 'si')} disabled={!editable}>
          <option value="no">No</option><option value="si">Sí</option>
        </SelectField>
        {applies && <FormField label="Nombre del medio del supuesto" value={aName} onChange={(ev) => setAName(ev.target.value)} disabled={!editable} />}
        {applies && (e.assumptionApplies
          ? <MediumRow planId={planId} indicatorId={indicatorId} year={year} hito={hito} kind="SUPUESTO" label="Informe con los antecedentes del supuesto" files={e.assumptionFiles} editable={editable} onDone={refresh} />
          : <p className="text-sm text-[var(--color-muted)]">Guarde los antecedentes para habilitar la carga del informe.</p>)}
      </fieldset>
      <TextAreaField label="Comentario del informante sobre el avance del indicador" rows={3} value={comment} onChange={(ev) => setComment(ev.target.value)} disabled={!editable} description="Estado, avances, desafíos y brechas. Se guarda con los antecedentes, tanto si aplica supuesto como si no." />
      {(e.eval6M !== null || e.evalA !== null) && (
        <section aria-label="Evaluación de Planificación" className="mt-3 rounded border-2 border-[var(--color-primary,#0b57d0)] bg-white p-3">
          <div className="mb-2 grid gap-3 rounded bg-[var(--color-surface-2,#f1f3f5)] p-2 text-sm md:grid-cols-3"><span>Numerador informado: <strong>{fmtNum(e.numerator)}</strong></span><span>Denominador informado: <strong>{fmtNum(e.denominator)}</strong></span><span>Resultado informado: <strong>{e.result != null ? `${fmtNum(e.result)} %` : '—'}</strong></span></div>
          <h3 className="font-semibold">Evaluación de Planificación · {hito === '6M' ? 'semestral (interna)' : 'anual'}</h3>
          {hito === '6M' && <p className="text-sm text-[var(--color-muted)]">Esta evaluación se conserva internamente y no se remite al Director Ejecutivo.</p>}
          <div className="grid gap-3 md:grid-cols-3">
            <FormField label="Numerador obtenido" inputMode="decimal" value={evN} onChange={(ev) => setEvN(ev.target.value)} />
            <FormField label="Denominador obtenido" inputMode="decimal" value={evD} onChange={(ev) => setEvD(ev.target.value)} />
            <div><span className="field-label block">Resultado evaluado (%)</span><p className="mt-2 text-lg font-semibold">{(() => { const a = toNum(evN); const b = toNum(evD); return a != null && b != null && b !== 0 ? `${fmtNum(Math.round((a / b) * 10000) / 100)} %` : '—'; })()}</p></div>
          </div>
          <TextAreaField label="Fundamento de la evaluación" rows={3} value={evF} onChange={(ev) => setEvF(ev.target.value)} />
          <Button type="button" disabled={saveEval.isPending || !e.numerator} onClick={() => { setMsg(null); saveEval.mutate(); }}>{hito === '6M' ? 'Guardar evaluación semestral' : 'Guardar evaluación'}</Button>
        </section>
      )}
      <p className="mt-3 text-sm text-[var(--color-muted)]">Las justificaciones de las desviaciones van dentro de los informes adjuntos; no hace falta transcribirlas aquí.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {editable && <Button type="button" disabled={save.isPending} onClick={() => { setMsg(null); save.mutate(); }}>Guardar antecedentes</Button>}
        <Button type="button" variant="secondary" onClick={onBack}>Volver a indicadores</Button>
      </div>
    </Card>
  );
}
