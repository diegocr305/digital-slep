import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, EmptyState, FormField, SelectField, TextAreaField } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { ACTION_LABEL, VARIABLES } from '../ticketTypes';
import { AdminReply } from './adminTypes';

interface Draft { id?: string; title: string; folder: string; body: string; action: string; secretHours: number; active: boolean }
const blank = (): Draft => ({ title: '', folder: '', body: '', action: 'NINGUNA', secretHours: 24, active: true });

/** Respuestas frecuentes de la cola. Las personas que atienden además pueden tener las suyas (en «Mi firma y respuestas»). */
export function RepliesTab({ queueId, onChange }: { queueId: string; onChange?: () => void }) {
  const list = useQuery({ queryKey: ['ticket-admin', 'replies', queueId], queryFn: () => api<AdminReply[]>(`/ticket-admin/replies?queueId=${queueId}`) });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: (d: Draft) => (d.id ? api(`/ticket-admin/replies/${d.id}`, { method: 'POST', json: { title: d.title, folder: d.folder, body: d.body, action: d.action, secretHours: d.secretHours, active: d.active } }) : api('/ticket-admin/replies', { method: 'POST', json: { queueId, title: d.title, folder: d.folder, body: d.body, action: d.action, secretHours: d.secretHours, active: d.active } })),
    onSuccess: () => { setError(''); setDraft(null); list.refetch(); onChange?.(); }, onError: (e) => setError(errorMessage(e)),
  });
  const toggle = useMutation({
    mutationFn: (r: AdminReply) => api(`/ticket-admin/replies/${r.id}`, { method: 'POST', json: { active: !r.active } }),
    onSuccess: () => { setError(''); list.refetch(); }, onError: (e) => setError(errorMessage(e)),
  });
  const folders = [...new Set((list.data ?? []).map((r) => r.folder ?? 'General'))];
  return (
    <Card title="Respuestas frecuentes">
      <p className="mb-3 text-sm text-[var(--color-muted)]">
        Textos guardados que el equipo inserta al responder y puede ajustar antes de enviar. Variables: {VARIABLES.map((v) => <code key={v} className="mr-1 text-xs">{v}</code>)}.
        Donde pone <code className="text-xs">{'{{clave_provisoria}}'}</code> el sistema genera una clave distinta para cada marca: <strong>no escriba claves reales en las plantillas</strong>.
      </p>
      {error && <Alert tone="danger">{error}</Alert>}
      {list.data && list.data.length === 0 && <EmptyState title="Aún no hay respuestas frecuentes">Cree una o cargue el catálogo sugerido de TI.</EmptyState>}
      {folders.map((f) => (
        <section key={f} className="mb-3">
          <h3 className="font-semibold">{f}</h3>
          <ul>
            {list.data!.filter((r) => (r.folder ?? 'General') === f).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] py-2">
                <span className="min-w-48 flex-1">{r.title}{!r.active && <em className="ml-2 text-sm text-[var(--color-muted)]">(apagada)</em>}<span className="block text-sm text-[var(--color-muted)]">{ACTION_LABEL[r.action]} · usada {r.uses} vez/veces</span></span>
                <Button type="button" variant="secondary" onClick={() => setDraft({ id: r.id, title: r.title, folder: r.folder ?? '', body: r.body, action: r.action, secretHours: r.secretHours, active: r.active })} aria-label={`Editar ${r.title}`}>Editar</Button>
                <Button type="button" variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(r)} aria-label={`${r.active ? 'Apagar' : 'Encender'} ${r.title}`}>{r.active ? 'Apagar' : 'Encender'}</Button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {draft ? (
        <form className="mt-3 grid gap-3 rounded border border-[var(--color-border)] p-3" aria-label="Respuesta frecuente" onSubmit={(e) => { e.preventDefault(); setError(''); save.mutate(draft); }}>
          <div className="grid gap-3 md:grid-cols-3">
            <FormField label="Título" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required />
            <FormField label="Carpeta (opcional)" value={draft.folder} onChange={(e) => setDraft({ ...draft, folder: e.target.value })} />
            <SelectField label="Al enviarla" value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value })}>{Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
          </div>
          <TextAreaField label="Texto" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={10} required />
          <FormField label="Horas que se muestra una clave generada" type="number" min={1} max={168} value={String(draft.secretHours)} onChange={(e) => setDraft({ ...draft, secretHours: Number(e.target.value) || 24 })} />
          <div className="flex gap-2"><Button type="submit" disabled={save.isPending || draft.title.trim().length < 3 || !draft.body.trim()}>Guardar respuesta</Button><Button type="button" variant="secondary" onClick={() => setDraft(null)}>Cancelar</Button></div>
        </form>
      ) : <div className="mt-2"><Button type="button" onClick={() => setDraft(blank())}>Nueva respuesta frecuente</Button></div>}
    </Card>
  );
}
