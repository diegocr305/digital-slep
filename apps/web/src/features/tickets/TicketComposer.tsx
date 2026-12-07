import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, FormField, SelectField, TextAreaField } from '../../components/ui';
import { api, errorMessage, postForm } from '../../lib/api';

interface ComposerData { replies: { id: string; title: string; folder: string | null; action: string; personal: boolean; secrets: number }[]; signature: string; separator: string }
interface Rendered { body: string; action: string; missing: string[]; secrets: number; secretHours: number }
const TOKEN = /\{\{\s*clave_provisoria\s*\}\}/gi;
const STATUS_OF: Record<string, string> = { ESPERA: 'EN_ESPERA', RESUELTO: 'RESUELTO' };

/**
 * Redactor de quien atiende: elige una respuesta frecuente, genera una clave distinta para cada marca,
 * ve cómo quedará su firma y, si quiere, cambia el estado al enviar.
 */
export function TicketComposer({ ticketId, canInternal, onError }: { ticketId: string; canInternal: boolean; onError: (m: string) => void }) {
  const qc = useQueryClient();
  const composer = useQuery({ queryKey: ['tickets', 'composer', ticketId], queryFn: () => api<ComposerData>(`/tickets/${ticketId}/composer`) });
  const [body, setBody] = useState('');
  const [replyId, setReplyId] = useState('');
  const [status, setStatus] = useState('');
  const [signature, setSignature] = useState(true);
  const [internal, setInternal] = useState(false);
  const [file, setFile] = useState<File | undefined>();
  const [generated, setGenerated] = useState<string[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const tokens = (body.match(TOKEN) ?? []).length;
  const reset = () => { setBody(''); setReplyId(''); setStatus(''); setFile(undefined); setGenerated([]); setMissing([]); setInternal(false); };

  const pick = useMutation({
    mutationFn: (id: string) => api<Rendered>(`/tickets/${ticketId}/render-reply`, { method: 'POST', json: { replyId: id } }),
    onSuccess: (r) => { onError(''); setBody(r.body); setStatus(STATUS_OF[r.action] ?? ''); setMissing(r.missing); setGenerated([]); },
    onError: (e) => onError(errorMessage(e)),
  });
  const generate = useMutation({
    mutationFn: () => api<{ passwords: string[] }>('/tickets/secrets', { method: 'POST', json: { count: tokens } }),
    onSuccess: (r) => { let i = 0; setBody((b) => b.replace(TOKEN, () => r.passwords[i++])); setGenerated(r.passwords); onError(''); },
    onError: (e) => onError(errorMessage(e)),
  });
  const send = useMutation({
    mutationFn: () => (internal
      ? postForm(`/tickets/${ticketId}/comments`, { body, internal: 'true' }, file)
      : postForm(`/tickets/${ticketId}/reply`, { body, replyId, status, signature: String(signature), secrets: JSON.stringify(generated.filter((p) => body.includes(p))) }, file)),
    onSuccess: () => { reset(); onError(''); qc.invalidateQueries({ queryKey: ['tickets'] }); },
    onError: (e) => onError(errorMessage(e)),
  });
  const folders = [...new Set((composer.data?.replies ?? []).map((r) => r.folder ?? 'General'))];
  const used = generated.filter((p) => body.includes(p));

  return (
    <form className="mt-4 grid gap-3" onSubmit={(e) => { e.preventDefault(); send.mutate(); }} aria-label="Responder">
      <SelectField label="Respuesta frecuente (opcional)" value={replyId} onChange={(e) => { setReplyId(e.target.value); if (e.target.value) pick.mutate(e.target.value); }}>
        <option value="">Escribir sin plantilla</option>
        {folders.map((f) => (
          <optgroup key={f} label={f}>
            {composer.data?.replies.filter((r) => (r.folder ?? 'General') === f).map((r) => <option key={r.id} value={r.id}>{r.title}{r.personal ? ' (mía)' : ''}</option>)}
          </optgroup>
        ))}
      </SelectField>
      <TextAreaField label={internal ? 'Nota interna (no la ve quien solicita)' : 'Respuesta a quien solicita'} value={body} onChange={(e) => setBody(e.target.value)} rows={10} required />
      {missing.length > 0 && <Alert tone="warning" title="Quedaron variables sin completar">Revise y reemplace: {missing.map((m) => `{{${m}}}`).join(', ')}</Alert>}
      {tokens > 0 && !internal && (
        <Alert tone="info" title={`Falta generar ${tokens} clave${tokens === 1 ? '' : 's'} provisoria${tokens === 1 ? '' : 's'}`}>
          Cada marca recibe una clave distinta. Primero genérelas, luego asígnelas en la cuenta correspondiente y envíe.
          <div className="mt-2"><Button type="button" disabled={generate.isPending} onClick={() => generate.mutate()}>Generar {tokens === 1 ? 'la clave' : `las ${tokens} claves`}</Button></div>
        </Alert>
      )}
      {used.length > 0 && !internal && (
        <Alert tone="success" title="Claves generadas">
          <ul className="font-mono">{used.map((p) => <li key={p}>{p}</li>)}</ul>
          <p className="mt-1 text-sm">Estas claves son nuevas y distintas para cada cuenta. La persona las ve en esta solicitud durante 24 horas y después se borran. No se envían por correo.</p>
        </Alert>
      )}
      {!internal && signature && composer.data && (
        <div className="rounded border border-dashed border-[var(--color-border)] p-2 text-sm">
          <p className="mb-1 font-semibold">Firma que se agrega al final</p>
          <p className="whitespace-pre-line text-[var(--color-muted)]">{composer.data.signature}</p>
          <p className="mt-1"><a className="underline" href="/mesa-ayuda/mi-configuracion">Cambiar mi firma</a></p>
        </div>
      )}
      {!internal && (
        <SelectField label="Estado al enviar" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Dejar como está</option><option value="EN_CURSO">En curso</option><option value="EN_ESPERA">Esperando respuesta de la persona</option><option value="RESUELTO">Resuelto</option>
        </SelectField>
      )}
      <FormField label="Adjunto (opcional)" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0])} />
      <div className="flex flex-wrap items-center gap-4">
        {!internal && <label className="flex items-center gap-2"><input type="checkbox" checked={signature} onChange={(e) => setSignature(e.target.checked)} /> Agregar mi firma</label>}
        {canInternal && <label className="flex items-center gap-2"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Nota interna</label>}
      </div>
      <div><Button type="submit" disabled={send.isPending || !body.trim() || (tokens > 0 && !internal)}>{internal ? 'Guardar nota interna' : 'Enviar respuesta'}</Button></div>
    </form>
  );
}

export function SignatureEditor() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['tickets', 'agent'], queryFn: () => api<{ queueId: string; queue: string; role: string; scope: string; signature: string; defaultSignature: string; preview: string }[]>('/tickets/me/agent') });
  const [text, setText] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const save = useMutation({
    mutationFn: (queueId: string) => api('/tickets/me/signature', { method: 'POST', json: { queueId, signature: text[queueId] ?? q.data!.find((x) => x.queueId === queueId)!.signature } }),
    onSuccess: () => { setMsg({ tone: 'success', text: 'Firma guardada.' }); qc.invalidateQueries({ queryKey: ['tickets'] }); },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  return (
    <>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {q.data?.map((a) => (
        <Card key={a.queueId} title={`Mi firma en ${a.queue}`}>
          <TextAreaField label="Texto de la firma" rows={5} value={text[a.queueId] ?? a.signature} onChange={(e) => setText({ ...text, [a.queueId]: e.target.value })} hint="Se agrega al final de cada respuesta pública. Puede usar {{agente}}, {{cargo}} y {{cola}}. Vacía: se usa la firma estándar." />
          <p className="mb-2 text-sm text-[var(--color-muted)]">Firma estándar: {a.defaultSignature.replace(/\n/g, ' · ')}</p>
          <Button type="button" disabled={save.isPending} onClick={() => save.mutate(a.queueId)}>Guardar firma</Button>
        </Card>
      ))}
    </>
  );
}
