import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Button, Card, FormField, PageTitle, SelectField, TextAreaField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { ACTION_LABEL, VARIABLES } from './ticketTypes';
import { SignatureEditor } from './TicketComposer';
import { ReportTab } from './admin/ReportTab';

interface Reply { id: string; queueId: string; title: string; folder: string | null; body: string; action: string; secretHours: number; active: boolean; personal: boolean; uses: number }
interface Draft { id?: string; queueId: string; title: string; folder: string; body: string; action: string }

/** Respuestas propias de quien atiende: solo él o ella las ve. */
function MyReplies() {
  const qc = useQueryClient();
  const agent = useQuery({ queryKey: ['tickets', 'agent'], queryFn: () => api<{ queueId: string; queue: string }[]>('/tickets/me/agent') });
  const list = useQuery({ queryKey: ['tickets', 'replies'], queryFn: () => api<Reply[]>('/tickets/replies') });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: (d: Draft) => api(d.id ? `/tickets/replies/${d.id}` : '/tickets/replies', { method: 'POST', json: { queueId: d.queueId, title: d.title, folder: d.folder, body: d.body, action: d.action } }),
    onSuccess: () => { setError(''); setDraft(null); qc.invalidateQueries({ queryKey: ['tickets'] }); }, onError: (e) => setError(errorMessage(e)),
  });
  const mine = (list.data ?? []).filter((r) => r.personal);
  return (
    <Card title="Mis respuestas frecuentes">
      <p className="mb-2 text-sm text-[var(--color-muted)]">Textos que solo tú ves al responder. Variables: {VARIABLES.filter((v) => !v.includes('clave')).map((v) => <code key={v} className="mr-1 text-xs">{v}</code>)}</p>
      {error && <Alert tone="danger">{error}</Alert>}
      {mine.length === 0 && !draft && <p className="mb-2 text-sm text-[var(--color-muted)]">Aún no tienes respuestas propias.</p>}
      <ul>
        {mine.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] py-2">
            <span className="min-w-48 flex-1">{r.title}<span className="block text-sm text-[var(--color-muted)]">{ACTION_LABEL[r.action]}</span></span>
            <Button type="button" variant="secondary" aria-label={`Editar ${r.title}`} onClick={() => setDraft({ id: r.id, queueId: r.queueId, title: r.title, folder: r.folder ?? '', body: r.body, action: r.action })}>Editar</Button>
          </li>
        ))}
      </ul>
      {draft ? (
        <form className="mt-3 grid gap-3" aria-label="Mi respuesta" onSubmit={(e) => { e.preventDefault(); save.mutate(draft); }}>
          {(agent.data?.length ?? 0) > 1 && !draft.id && (
            <SelectField label="Cola" value={draft.queueId} onChange={(e) => setDraft({ ...draft, queueId: e.target.value })}>{agent.data!.map((a) => <option key={a.queueId} value={a.queueId}>{a.queue}</option>)}</SelectField>
          )}
          <div className="grid gap-3 md:grid-cols-3">
            <FormField label="Título" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required />
            <FormField label="Carpeta (opcional)" value={draft.folder} onChange={(e) => setDraft({ ...draft, folder: e.target.value })} />
            <SelectField label="Al enviarla" value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value })}>{Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
          </div>
          <TextAreaField label="Texto" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={8} required />
          <div className="flex gap-2"><Button type="submit" disabled={save.isPending || draft.title.trim().length < 3 || !draft.body.trim()}>Guardar</Button><Button type="button" variant="secondary" onClick={() => setDraft(null)}>Cancelar</Button></div>
        </form>
      ) : <Button type="button" disabled={!agent.data?.length} onClick={() => setDraft({ queueId: agent.data![0].queueId, title: '', folder: '', body: '', action: 'NINGUNA' })}>Nueva respuesta mía</Button>}
    </Card>
  );
}

export function AgentSettingsPage() {
  return (
    <>
      <Breadcrumb items={[{ label: 'Mesa de ayuda', to: '/mesa-ayuda' }, { label: 'Mi firma y respuestas' }]} />
      <PageTitle>Mi firma y respuestas</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">Tu firma se agrega sola al final de cada respuesta pública que envías. También puedes guardar tus propias respuestas frecuentes.</p>
      <SignatureEditor />
      <MyReplies />
    </>
  );
}

/** Informe para quienes supervisan una cola (la administración lo tiene además en «Administrar»). */
export function TicketReportPage() {
  const queues = useQuery({ queryKey: ['tickets', 'agent'], queryFn: () => api<{ queueId: string; queue: string; role: string }[]>('/tickets/me/agent') });
  return (
    <>
      <Breadcrumb items={[{ label: 'Mesa de ayuda', to: '/mesa-ayuda' }, { label: 'Informe' }]} />
      <PageTitle>Informe de la mesa</PageTitle>
      <ReportTab queues={(queues.data ?? []).map((a) => ({ id: a.queueId, name: a.queue }))} />
    </>
  );
}
