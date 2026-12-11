import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, PageTitle, TextAreaField, FormField } from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { useMe } from '../auth/auth';
import { DynamicField } from './FormFields';
import { Detail, EVENT_LABEL, fmtDate, fmtDateTime } from './types';

/** Expediente de una solicitud: datos, avance, historial y las acciones que le corresponden a quien lo mira. */
export function SolicitudDetailPage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const location = useLocation();
  const { me } = useMe();
  const d = useQuery({ queryKey: ['solicitudes', id], queryFn: () => api<Detail>(`/solicitudes/${id}`) });
  const schools = useQuery({ queryKey: ['tickets', 'schools'], queryFn: () => api<{ rbd: string; name: string }[]>('/tickets/schools'), retry: false });
  const [note, setNote] = useState('');
  const [ref, setRef] = useState('');
  const [answers, setAnswers] = useState<Record<string, string> | null>(null);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string; reauth?: boolean } | null>(null);
  const method = me?.authMethod ?? 'claveunica';
  const reauthUrl = `/auth/${method === 'google' ? 'google' : 'claveunica'}/login?returnTo=${encodeURIComponent(location.pathname)}`;
  const done = (text: string) => { setMsg({ tone: 'success', text }); setNote(''); setRef(''); setAnswers(null); qc.invalidateQueries({ queryKey: ['solicitudes'] }); };
  const fail = (e: unknown) => setMsg({ tone: 'danger', text: errorMessage(e), reauth: e instanceof ApiError && e.body.code === 'REAUTH_REQUIRED' });
  const act = (path: string, json: object, ok: string) => ({ mutationFn: () => api(`/solicitudes/${id}/${path}`, { method: 'POST', json }), onSuccess: () => done(ok), onError: fail });
  const review = useMutation({ mutationFn: (decision: string) => api(`/solicitudes/${id}/review`, { method: 'POST', json: { decision, note } }), onSuccess: (_r, decision) => done(decision === 'APROBAR' ? 'Aprobación registrada con su firma electrónica simple.' : decision === 'OBSERVAR' ? 'Observaciones enviadas.' : 'Solicitud rechazada.'), onError: fail });
  const respond = useMutation(act('respond', { data: answers ?? {}, note }, 'Respuesta enviada. La solicitud vuelve a revisión.'));
  const cancel = useMutation(act('cancel', {}, 'Solicitud anulada.'));
  const letter = useMutation(act('letter', {}, 'Carta emitida con su folio.'));
  const send = useMutation(act('docdigital', { ref }, 'Envío registrado. La solicitud quedó cerrada.'));
  if (d.isError) return <Alert tone="danger">{errorMessage(d.error)}</Alert>;
  if (!d.data) return null;
  const r = d.data;
  const editing = answers ?? Object.fromEntries(r.fields.map((f) => [f.key, f.value]));
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'Solicitudes', to: '/solicitudes' }, { label: r.code }]} />
      <PageTitle>{r.type} {r.code}</PageTitle>
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text} {msg.reauth && <a className="font-semibold underline" href={reauthUrl}>Volver a ingresar</a>}</Alert>}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="grid gap-4 lg:col-span-2">
          <Card title="Datos de la solicitud">
            <dl className="grid gap-2 sm:grid-cols-2">
              <div><dt className="font-semibold">Estado</dt><dd>{r.statusLabel}{r.step && r.status === 'EN_REVISION' ? ` · ${r.step}` : ''}</dd></div>
              <div><dt className="font-semibold">Solicita</dt><dd>{r.requester}{r.school ? ` · ${r.school}` : ''}</dd></div>
              <div><dt className="font-semibold">Fecha</dt><dd>{fmtDateTime(r.createdAt)}</dd></div>
              <div><dt className="font-semibold">Plazo de respuesta</dt><dd>{fmtDate(r.dueAt)}</dd></div>
              {r.status === 'EN_REVISION' && !!r.reviewers.length && <div><dt className="font-semibold">Revisa</dt><dd>{r.reviewers.join(', ')}</dd></div>}
              {r.letterNumber && <div><dt className="font-semibold">Carta</dt><dd>N° {r.letterNumber} · <a className="underline" href={`/api/v1/solicitudes/${r.id}/letter.pdf`} target="_blank" rel="noreferrer">Ver PDF</a></dd></div>}
              {r.docDigitalRef && <div><dt className="font-semibold">Envío en DocDigital</dt><dd>{r.docDigitalRef}</dd></div>}
            </dl>
            {r.canRespond ? (
              <form className="mt-3" aria-label="Responder las observaciones" onSubmit={(e) => { e.preventDefault(); respond.mutate(); }}>
                <p className="mb-2 font-semibold">Corrija los datos y envíe de nuevo</p>
                {r.fields.map((f) => <DynamicField key={f.key} f={f} value={editing[f.key] ?? ''} onChange={(v) => setAnswers({ ...editing, [f.key]: v })} schools={schools.data ?? []} />)}
                <TextAreaField label="Mensaje para quien revisa (opcional)" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
                <Button type="submit" disabled={respond.isPending}>Enviar respuesta</Button>
              </form>
            ) : (
              <table className="mt-3 w-full text-left text-sm"><caption className="sr-only">Datos ingresados</caption><tbody>
                {r.fields.filter((f) => f.value).map((f) => <tr key={f.key} className="border-t border-[var(--color-border)]"><th scope="row" className="w-1/3 p-1 font-semibold">{f.label}</th><td className="p-1 whitespace-pre-line">{f.value}</td></tr>)}
              </tbody></table>
            )}
          </Card>
          {r.canReview && (
            <Card title="Su revisión">
              <TextAreaField label="Motivo u observaciones (obligatorio al observar o rechazar)" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
              <p className="mb-2 text-sm text-[var(--color-muted)]">Aprobar y rechazar se firman con firma electrónica simple. Quedan con su método de ingreso y una huella de lo aprobado.</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={review.isPending} onClick={() => review.mutate('APROBAR')}>Aprobar</Button>
                <Button type="button" variant="secondary" disabled={review.isPending} onClick={() => review.mutate('OBSERVAR')}>Pedir correcciones</Button>
                <Button type="button" variant="secondary" disabled={review.isPending} onClick={() => review.mutate('RECHAZAR')}>Rechazar</Button>
              </div>
            </Card>
          )}
          {(r.canIssueLetter || r.canRegisterSend) && (
            <Card title="Carta de término">
              {r.canIssueLetter && <Button type="button" disabled={letter.isPending} onClick={() => letter.mutate()}>Emitir la carta (asigna el folio)</Button>}
              {r.canRegisterSend && (
                <form onSubmit={(e) => { e.preventDefault(); send.mutate(); }} aria-label="Registrar el envío por DocDigital">
                  <p className="mb-2 text-sm text-[var(--color-muted)]">Envíe la carta por DocDigital y anote aquí el número del envío para cerrar la solicitud.</p>
                  <FormField label="Número del envío en DocDigital" value={ref} onChange={(e) => setRef(e.target.value)} />
                  <Button type="submit" disabled={send.isPending || ref.trim().length < 3}>Registrar envío y cerrar</Button>
                </form>
              )}
            </Card>
          )}
          {r.canCancel && <div><Button type="button" variant="secondary" disabled={cancel.isPending} onClick={() => { if (window.confirm('¿Anular esta solicitud?')) cancel.mutate(); }}>Anular solicitud</Button></div>}
        </div>
        <Card title="Historial">
          <ol className="grid gap-3" aria-label="Historial de la solicitud">
            {r.events.map((e) => (
              <li key={e.id} className="border-l-2 border-[var(--color-border)] pl-3">
                <strong>{EVENT_LABEL[e.kind] ?? e.kind}</strong>
                <span className="block text-sm text-[var(--color-muted)]">{e.actor} · {fmtDateTime(e.at)}{e.stepLabel ? ` · ${e.stepLabel}` : ''}</span>
                {e.note && <span className="block whitespace-pre-line text-sm">{e.note}</span>}
                {e.digest && <span className="block text-xs text-[var(--color-muted)]">Firma electrónica simple · huella {e.digest.slice(0, 16)}…</span>}
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </>
  );
}
