import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, TextAreaField } from '../../../components/ui';
import { api, downloadFile, errorMessage } from '../../../lib/api';
import { Cover, CoverItem, EVENT_LABEL, Entry, FileRow, fmtDateTime, fmtNum } from './types';

const BASE = '/planning/adp-ii';

/** Antecedentes de un indicador tal como los entregó el directivo, con espacio para observar. */
function Row({ cover, item, canObserve, onChanged }: { cover: Cover; item: CoverItem; canObserve: boolean; onChanged: () => void }) {
  const q = useQuery({ queryKey: ['adp2', cover.id, 'entry', item.id, cover.year, cover.hito], queryFn: () => api<Entry>(`${BASE}/plans/${cover.id}/indicators/${item.id}/entry?year=${cover.year}&hito=${cover.hito}`) });
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const observe = useMutation({
    mutationFn: () => api(`${BASE}/plans/${cover.id}/review`, { method: 'POST', json: { year: cover.year, hito: cover.hito, action: 'OBSERVAR', indicatorId: item.id, note } }),
    onSuccess: () => { setNote(''); setMsg({ tone: 'success', text: 'Observación registrada.' }); onChanged(); }, onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const dl = (f: FileRow) => downloadFile(`/api/v1/planning/adp-ii/files/${f.id}`, f.filename).catch((e) => setMsg({ tone: 'danger', text: errorMessage(e) }));
  const e = q.data;
  const mine = cover.events.filter((x) => x.kind === 'OBSERVACION' && x.indicatorId === item.id);
  return (
    <Card title={<><span className="font-mono">{item.code}</span> {item.name}</>}>
      <p className="mb-2 text-sm"><strong>Meta del año:</strong> {item.goal ?? '—'}</p>
      {e && (
        <>
          <p className="mb-2 text-sm"><strong>Numerador:</strong> {fmtNum(e.numerator)} · <strong>Denominador:</strong> {fmtNum(e.denominator)} · <strong>Resultado:</strong> {e.result != null ? `${fmtNum(e.result)} %` : '—'}</p>
          <ul className="mb-2 grid gap-1 text-sm">
            {e.media.map((m) => {
              const f = m.files.find((x) => x.current);
              return <li key={m.id}>{m.name}: {f ? <><button type="button" className="underline" onClick={() => dl(f)}>{f.name}</button> (versión {f.version}{m.files.length > 1 ? `, ${m.files.length - 1} anterior(es)` : ''})</> : <em>sin archivo</em>}</li>;
            })}
            {e.assumptionApplies && <li>Supuesto «{e.assumptionName}»: {e.assumptionFiles.find((x) => x.current) ? <button type="button" className="underline" onClick={() => dl(e.assumptionFiles.find((x) => x.current)!)}>{e.assumptionFiles.find((x) => x.current)!.name}</button> : <em>sin informe</em>}</li>}
          </ul>
        </>
      )}
      {!!mine.length && <ul className="mb-2 list-disc pl-5 text-sm">{mine.map((o) => <li key={o.id}><strong>Observación</strong> ({o.actor}, {fmtDateTime(o.at)}): {o.note}</li>)}</ul>}
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      {canObserve && (
        <form onSubmit={(ev) => { ev.preventDefault(); setMsg(null); observe.mutate(); }} aria-label={`Observar ${item.code}`}>
          <TextAreaField label={`Observación sobre ${item.code}`} value={note} onChange={(ev) => setNote(ev.target.value)} rows={2} />
          <Button type="submit" variant="secondary" disabled={observe.isPending || note.trim().length < 5}>Registrar observación</Button>
        </form>
      )}
    </Card>
  );
}

/** Revisión de Planificación: ve lo entregado, observa por indicador, devuelve para corregir o finaliza la revisión. */
export function AdpReview({ cover, onChanged }: { cover: Cover; onChanged: () => void }) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const canAct = cover.can.review && cover.delivery.status === 'ENVIADA';
  const act = useMutation({
    mutationFn: (action: 'DEVOLVER' | 'FINALIZAR') => api(`${BASE}/plans/${cover.id}/review`, { method: 'POST', json: { year: cover.year, hito: cover.hito, action, note } }),
    onSuccess: (_r, action) => { setNote(''); setMsg({ tone: 'success', text: action === 'DEVOLVER' ? 'Entrega devuelta al directivo para corregir.' : 'Revisión finalizada.' }); qc.invalidateQueries({ queryKey: ['adp2'] }); onChanged(); },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['adp2', cover.id] }); onChanged(); };
  if (!cover.delivery.id) return <Alert tone="info">Todavía no hay una entrega para {cover.hitoLabel.toLowerCase()} del año {cover.year}.</Alert>;
  return (
    <div className="grid gap-4">
      <Alert tone={cover.delivery.status === 'ENVIADA' ? 'warning' : 'info'} title={cover.delivery.statusLabel}>
        {cover.delivery.submittedAt ? `Enviada el ${fmtDateTime(cover.delivery.submittedAt)} (envío ${cover.delivery.sentCount}). ` : ''}
        {cover.hito === '6M' ? 'En el hito de seis meses la revisión entrega retroalimentación y no asigna un porcentaje final.' : 'En el hito anual, la propuesta de calificación se prepara aparte, a partir de esta revisión.'}
      </Alert>
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      {cover.delivery.status === 'BORRADOR' ? <Alert tone="info">El directivo todavía no envía la entrega.</Alert> : cover.items.filter((i) => i.saved).map((i) => <Row key={i.id} cover={cover} item={i} canObserve={canAct} onChanged={refresh} />)}
      {canAct && (
        <Card title="Resultado de la revisión">
          <TextAreaField label="Comentario general (obligatorio al devolver sin observaciones por indicador)" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={act.isPending} onClick={() => { setMsg(null); act.mutate('DEVOLVER'); }}>Devolver para corregir</Button>
            <Button type="button" disabled={act.isPending} onClick={() => { if (window.confirm('¿Finalizar la revisión de esta entrega?')) { setMsg(null); act.mutate('FINALIZAR'); } }}>Finalizar la revisión</Button>
          </div>
        </Card>
      )}
      <Card title="Historial de la entrega">
        <ol className="grid gap-2" aria-label="Historial de la entrega">
          {cover.events.map((e) => <li key={e.id} className="text-sm"><strong>{EVENT_LABEL[e.kind] ?? e.kind}</strong> · {e.actor} · {fmtDateTime(e.at)}{e.note ? <span className="block whitespace-pre-line text-[var(--color-muted)]">{e.note}</span> : null}</li>)}
          {!cover.events.length && <li className="text-sm text-[var(--color-muted)]">Sin movimientos.</li>}
        </ol>
      </Card>
    </div>
  );
}
