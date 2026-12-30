import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, FormField, PageTitle, SelectField, TextAreaField } from '../../components/ui';
import { EvidenceDrop } from './EvidenceDrop';
import { api, downloadTicketFile, errorMessage, postForm } from '../../lib/api';
import { FieldDef, SlaChip, TECH_LABEL } from './ticketTypes';
import { TicketComposer } from './TicketComposer';
import { PRIORITY_LABEL, STATUS_LABEL, fmtDate } from './TicketsPage';

interface Entry { id: string; kind: 'PUBLIC' | 'INTERNAL' | 'EVENT'; body: string; author: string; at: string; evidence: { id: string; filename: string; size: number } | null; secret?: boolean }
interface Detail {
  id: string; code: string; title: string; description: string; status: string; priority: string; queue: string; category: string; requester: string; assignee: string | null;
  createdAt: string; slaDueAt: string; firstResponseDueAt: string | null; firstResponseAt: string | null; overdue: boolean; firstResponseOverdue: boolean; paused: boolean; slaState: string; autoClosed: boolean;
  rating: number | null; requesterInfo: { name: string; email: string | null; position: string | null; contact?: { roleLabel: string; phone: string | null } | null } | null; school?: { rbd: string; name: string; techProfile: Record<string, unknown> | null; techUpdatedAt: string | null } | null; isRequester: boolean; isAgent: boolean; source?: string;
  mergedInto: { code: string; id: string | null } | null; mergedFrom: { id: string; code: string }[];
  data: Record<string, unknown> | null; fields: FieldDef[];
  abilities: { comment: boolean; internal: boolean; reply: boolean; take: boolean; assign: boolean; status: boolean; resolve: boolean; close: boolean; merge: boolean; transfer: boolean; priority: boolean; cancel: boolean; confirm: boolean; reopen: boolean };
  entries: Entry[]; agents: { id: string; name: string }[];
  updatedAt?: string; resolvedAt?: string | null; similar?: { id: string; code: string; title: string; status: string; createdAt: string; reason: string }[];
}
interface Queue { id: string; name: string; categories: { id: string; name: string }[] }

function useAct(id: string, onError: (m: string) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: object) => api<Detail | { transferred: true }>(`/tickets/${id}/actions`, { method: 'POST', json: body }),
    onSuccess: () => { onError(''); qc.invalidateQueries({ queryKey: ['tickets'] }); },
    onError: (e) => onError(errorMessage(e)),
  });
}

function AgentPanel({ d, onError }: { d: Detail; onError: (m: string) => void }) {
  const nav = useNavigate();
  const act = useAct(d.id, onError);
  const catalog = useQuery({ queryKey: ['tickets', 'catalog'], queryFn: () => api<Queue[]>('/tickets/catalog') });
  const [assignee, setAssignee] = useState('');
  const [status, setStatus] = useState('EN_CURSO');
  const [note, setNote] = useState('');
  const [priority, setPriority] = useState(d.priority);
  const [category, setCategory] = useState('');
  const [mergeCode, setMergeCode] = useState('');
  const [mergeNote, setMergeNote] = useState('');
  const run = (body: object, after?: () => void) => act.mutate(body, { onSuccess: after });
  if (!d.abilities.take && !d.abilities.assign && !d.abilities.priority && !d.abilities.status && !d.abilities.transfer && !d.abilities.merge && !d.abilities.close) return null;
  return (
    <Card title="Atención">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-wrap items-end gap-2">
          {d.abilities.take && <Button type="button" disabled={act.isPending} onClick={() => run({ action: 'take' })}>Tomar la solicitud</Button>}
          {d.abilities.assign && (
            <>
              <SelectField label="Asignar a" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                <option value="">Seleccione</option>{d.agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </SelectField>
              <Button type="button" variant="secondary" disabled={!assignee || act.isPending} onClick={() => run({ action: 'assign', userId: assignee })}>Asignar</Button>
            </>
          )}
        </div>
        {d.abilities.priority && (
          <div className="flex items-end gap-2">
            <SelectField label="Prioridad" value={priority} onChange={(e) => setPriority(e.target.value)}>{Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
            <Button type="button" variant="secondary" disabled={priority === d.priority || act.isPending} onClick={() => run({ action: 'priority', priority })}>Cambiar</Button>
          </div>
        )}
        {(d.abilities.status || d.abilities.close) && (
          <div className="md:col-span-2 grid gap-2 md:grid-cols-3">
            <SelectField label="Cambiar estado a" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="EN_CURSO">En curso</option>{d.abilities.status && <><option value="EN_ESPERA">Esperando respuesta</option><option value="RESUELTO">Resuelto</option></>}<option value="CERRADO">Cerrado</option>
            </SelectField>
            <div className="md:col-span-2"><FormField label="Mensaje para quien solicita (obligatorio al resolver, cerrar o esperar)" value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <div><Button type="button" disabled={act.isPending} onClick={() => run({ action: 'status', status, note }, () => setNote(''))}>Aplicar estado</Button></div>
          </div>
        )}
        {d.abilities.merge && (
          <div className="md:col-span-2 grid gap-2 md:grid-cols-3">
            <FormField label="Fusionar con la solicitud (código)" value={mergeCode} onChange={(e) => setMergeCode(e.target.value)} placeholder="MA-2026-0001" hint="Para un duplicado: esta solicitud se cierra y queda anotada en la otra, que sigue abierta." />
            <FormField label="Aviso para quien solicita (opcional)" value={mergeNote} onChange={(e) => setMergeNote(e.target.value)} />
            <div className="flex items-end"><Button type="button" variant="secondary" disabled={mergeCode.trim().length < 5 || act.isPending} onClick={() => window.confirm('Esta solicitud se cerrará como duplicada. ¿Continuar?') && run({ action: 'merge', targetCode: mergeCode.trim(), note: mergeNote.trim() || undefined }, () => { setMergeCode(''); setMergeNote(''); })}>Fusionar</Button></div>
          </div>
        )}
        {d.abilities.transfer && (
          <div className="md:col-span-2 flex flex-wrap items-end gap-2">
            <SelectField label="Derivar a otra área" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Seleccione</option>
              {catalog.data?.map((q) => <optgroup key={q.id} label={q.name}>{q.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
            </SelectField>
            <Button type="button" variant="secondary" disabled={!category || act.isPending} onClick={() => window.confirm('La solicitud pasará a otra categoría y puede dejar de aparecer en tu bandeja. ¿Continuar?') && run({ action: 'transfer', categoryId: category, note }, () => nav('/mesa-ayuda'))}>Derivar</Button>
          </div>
        )}
      </div>
    </Card>
  );
}

function RequesterPanel({ d, onError }: { d: Detail; onError: (m: string) => void }) {
  const act = useAct(d.id, onError);
  const [rating, setRating] = useState('5');
  const [text, setText] = useState('');
  if (!d.isRequester || !(d.abilities.cancel || d.abilities.confirm || d.abilities.reopen)) return null;
  return (
    <Card title="Tu solicitud">
      {d.abilities.confirm && (
        <div className="grid gap-2 md:grid-cols-3">
          <p className="md:col-span-3">La solicitud figura como resuelta. ¿Quedó solucionado?</p>
          <SelectField label="Calificación" value={rating} onChange={(e) => setRating(e.target.value)}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} de 5</option>)}</SelectField>
          <div className="md:col-span-2"><FormField label="Comentario o motivo (obligatorio para reabrir)" value={text} onChange={(e) => setText(e.target.value)} /></div>
          <div className="flex gap-2 md:col-span-3">
            <Button type="button" disabled={act.isPending} onClick={() => act.mutate({ action: 'confirm', rating: Number(rating), comment: text })}>Sí, está resuelto</Button>
            <Button type="button" variant="secondary" disabled={act.isPending || text.trim().length < 5} onClick={() => act.mutate({ action: 'reopen', note: text })}>No, reabrir</Button>
          </div>
        </div>
      )}
      {d.abilities.reopen && !d.abilities.confirm && (
        <div className="grid gap-2">
          <p>{d.mergedInto ? 'Esta solicitud se unió a otra que trata el mismo tema. Si no es lo mismo, reábrela y cuéntanos.' : 'Esta solicitud se cerró automáticamente con una respuesta. Si igual necesitas ayuda, reábrela y cuéntanos.'}</p>
          <FormField label="¿Qué necesitas? (obligatorio)" value={text} onChange={(e) => setText(e.target.value)} />
          <div><Button type="button" disabled={act.isPending || text.trim().length < 5} onClick={() => act.mutate({ action: 'reopen', note: text })}>Reabrir la solicitud</Button></div>
        </div>
      )}
      {d.abilities.cancel && <Button type="button" variant="secondary" disabled={act.isPending} onClick={() => window.confirm('¿Cancelar esta solicitud?') && act.mutate({ action: 'cancel' })}>Cancelar solicitud</Button>}
    </Card>
  );
}

/** "hace 3 d\u00edas" a partir de una fecha ISO. */
function ago(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'justo ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const days = Math.round(h / 24);
  if (days < 60) return `hace ${days} `;
  const months = Math.round(days / 30);
  return months < 24 ? `hace ${months} meses` : `hace ${Math.round(months / 12)} a\u00f1os`;
}
const shown = (v: unknown) => {
  const s = v as { name?: string; rbd?: string } | null;
  return s && typeof s === 'object' && s.name ? `${s.name}${s.rbd ? ` (RBD ${s.rbd})` : ''}` : String(v ?? '');
};

export function TicketDetailPage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const [error, setError] = useState('');
  const q = useQuery({ queryKey: ['tickets', 'detail', id], queryFn: () => api<Detail>(`/tickets/${id}`), retry: false });
  const [tab, setTab] = useState<'all' | 'comments' | 'history' | 'internal'>('all');
  const take = useAct(id, setError);
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const send = useMutation({
    mutationFn: () => postForm(`/tickets/${id}/comments`, { body }, files),
    onSuccess: () => { setBody(''); setFiles([]); setError(''); qc.invalidateQueries({ queryKey: ['tickets'] }); },
    onError: (e) => setError(errorMessage(e)),
  });
  const d = q.data;
  if (q.isError) return <Alert tone="warning">No se encontró la solicitud, o no tienes acceso a ella.</Alert>;
  if (!d) return <p role="status">Cargando…</p>;
  const tabs = [{ key: 'all' as const, label: 'Todo', count: d.entries.length }, { key: 'comments' as const, label: 'Comentarios', count: d.entries.filter((e) => e.kind === 'PUBLIC').length }, { key: 'history' as const, label: 'Historial', count: d.entries.filter((e) => e.kind === 'EVENT').length }, ...(d.isAgent ? [{ key: 'internal' as const, label: 'Notas internas', count: d.entries.filter((e) => e.kind === 'INTERNAL').length }] : [])];
  const answered = d.fields.filter((f) => d.data?.[f.key] !== undefined);
  return (
    <>
      <Breadcrumb items={[{ label: 'Mesa de ayuda', to: '/mesa-ayuda' }, { label: d.code }]} />
      <PageTitle>{d.code} · {d.title}</PageTitle>
      {d.mergedInto && <Alert tone="info" title="Solicitud duplicada">Esta solicitud se unió a {d.mergedInto.id ? <Link className="underline" to={`/mesa-ayuda/${d.mergedInto.id}`}>{d.mergedInto.code}</Link> : d.mergedInto.code}, que trata el mismo tema.</Alert>}
      {(d.mergedFrom ?? []).length > 0 && <Alert tone="info" title="Duplicadas fusionadas aquí">{(d.mergedFrom ?? []).map((m, i) => <span key={m.id}>{i > 0 && ', '}<Link className="underline" to={`/mesa-ayuda/${m.id}`}>{m.code}</Link></span>)}</Alert>}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0 space-y-4">
      <Card>
        {d.paused && <p className="mt-2 text-sm text-[var(--color-muted)]">El plazo está en pausa mientras se espera la respuesta de quien solicita.</p>}
        {answered.length > 0 ? (
          <dl className="mt-3 grid gap-2 border-t border-[var(--color-border)] pt-3 text-sm md:grid-cols-2" aria-label="Datos de la solicitud">
            {answered.map((f) => <div key={f.key}><dt className="font-semibold">{f.label}</dt><dd className="whitespace-pre-line [overflow-wrap:anywhere]">{shown(d.data![f.key])}</dd></div>)}
          </dl>
        ) : <p className="mt-3 whitespace-pre-line">{d.description}</p>}
        {answered.length > 0 && d.description && !answered.every((f) => d.description.includes(f.label)) && <p className="mt-3 whitespace-pre-line">{d.description}</p>}
      </Card>
      {error && <Alert tone="danger">{error}</Alert>}
      {d.isAgent && <AgentPanel d={d} onError={setError} />}
      <RequesterPanel d={d} onError={setError} />
      <Card title="Conversación">
        <div role="tablist" aria-label="Actividad" className="mb-3 flex flex-wrap gap-1 print:hidden">
          {tabs.map((t) => <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} className={`rounded px-3 py-1 text-sm ${tab === t.key ? 'bg-[var(--color-primary)] text-white' : 'border border-[var(--color-border)]'}`}>{t.label} ({t.count})</button>)}
        </div>
        <ol className="space-y-3">
          {d.entries.filter((e) => tab === 'all' || (tab === 'comments' && e.kind === 'PUBLIC') || (tab === 'history' && e.kind === 'EVENT') || (tab === 'internal' && e.kind === 'INTERNAL')).map((e) => (
            <li key={e.id} className={e.kind === 'EVENT' ? 'text-sm text-[var(--color-muted)]' : e.kind === 'INTERNAL' ? 'rounded bg-[var(--color-warning-bg)] p-2' : 'rounded border border-[var(--color-border)] p-2'}>
              <span className="text-sm font-semibold">{e.author}</span> <span className="text-sm text-[var(--color-muted)]">{fmtDate(e.at)}{e.kind === 'INTERNAL' ? ' · nota interna' : ''}</span>
              <p className="whitespace-pre-line [overflow-wrap:anywhere]">{e.body}</p>
              {e.evidence && <button type="button" className="text-sm underline" onClick={() => downloadTicketFile(d.id, e.evidence!.id, e.evidence!.filename).catch(() => setError('No fue posible descargar el archivo'))}>{e.evidence.filename}</button>}
            </li>
          ))}
        </ol>
        {d.abilities.reply ? (
          <TicketComposer ticketId={d.id} canInternal={d.abilities.internal} onError={setError} />
        ) : d.abilities.comment && (
          <form className="mt-4 grid gap-2" onSubmit={(e) => { e.preventDefault(); send.mutate(); }} aria-label="Escribir un mensaje">
            <TextAreaField label="Escribir un mensaje" value={body} onChange={(e) => setBody(e.target.value)} required />
            <EvidenceDrop files={files} onChange={setFiles} />
            <div><Button type="submit" disabled={send.isPending || !body.trim()}>Enviar</Button></div>
          </form>
        )}
      </Card>
      </div>
      <aside aria-label="Detalles de la solicitud" className="space-y-4">
        <Card title="Detalles">
        <dl className="grid gap-3 text-sm">
          <div><dt className="font-semibold">Estado</dt><dd>{STATUS_LABEL[d.status] ?? d.status}{d.autoClosed && ' (cerrada automáticamente)'}</dd></div>
          <div><dt className="font-semibold">Prioridad</dt><dd>{PRIORITY_LABEL[d.priority] ?? d.priority}</dd></div>
          <div><dt className="font-semibold">Área y categoría</dt><dd>{d.queue} · {d.category}</dd></div>
          <div><dt className="font-semibold">Solicita</dt><dd>{d.requester}{d.requesterInfo?.position ? ` · ${d.requesterInfo.position}` : ''}</dd></div>
          {d.school && (
            <div>
              <dt className="font-semibold">Establecimiento</dt>
              <dd>
                {d.school.name} (RBD {d.school.rbd})
                {d.requesterInfo?.contact ? ` · contacto: ${d.requesterInfo.contact.roleLabel}${d.requesterInfo.contact.phone ? `, tel. ${d.requesterInfo.contact.phone}` : ''}` : ''}
                {d.school.techProfile && Object.keys(d.school.techProfile).length > 0 && (
                  <details className="mt-1"><summary className="cursor-pointer text-[var(--color-link)]">Ficha informática del establecimiento</summary>
                    <ul className="mt-1 list-disc pl-5">{Object.entries(d.school.techProfile).map(([k, v]) => <li key={k}><strong>{TECH_LABEL[k] ?? k}:</strong> {String(v)}</li>)}</ul>
                  </details>
                )}
              </dd>
            </div>
          )}
          <div><dt className="font-semibold">Atiende</dt><dd>{d.assignee ?? 'Sin asignar'}{d.abilities.take && <Button type="button" variant="secondary" className="ml-2" disabled={take.isPending} onClick={() => take.mutate({ action: 'take' })}>Asignarme a mí</Button>}</dd></div>
          <div><dt className="font-semibold">Plazo</dt><dd><SlaChip state={d.slaState} /></dd></div>
          {d.firstResponseDueAt && <div><dt className="font-semibold">Primera respuesta {d.firstResponseAt ? 'dada el' : 'antes del'}</dt><dd>{fmtDate(d.firstResponseAt ?? d.firstResponseDueAt)}{d.firstResponseOverdue && <strong className="ml-1 text-[var(--color-danger)]">Vencida</strong>}</dd></div>}
          <div><dt className="font-semibold">Solución antes del</dt><dd>{fmtDate(d.slaDueAt)}{d.overdue && <strong className="ml-1 text-[var(--color-danger)]">Vencido</strong>}</dd></div>
          <div><dt className="font-semibold">Creada</dt><dd>{fmtDate(d.createdAt)} <span className="text-[var(--color-muted)]">({ago(d.createdAt)})</span></dd></div>
          {d.updatedAt && <div><dt className="font-semibold">Actualizada</dt><dd>{ago(d.updatedAt)}</dd></div>}
          {d.resolvedAt && <div><dt className="font-semibold">Resuelta</dt><dd>{fmtDate(d.resolvedAt)} <span className="text-[var(--color-muted)]">({ago(d.resolvedAt)})</span></dd></div>}
          {d.source && d.source !== 'PLATAFORMA' && <div><dt className="font-semibold">Origen</dt><dd>{d.source}</dd></div>}
        </dl>
        <p className="mt-3 print:hidden"><Button type="button" variant="secondary" onClick={() => window.print()}>Imprimir</Button></p>
        </Card>
        {(d.similar ?? []).length > 0 && (
          <Card title="Solicitudes similares">
            <ul className="space-y-2 text-sm">
              {d.similar!.map((s) => <li key={s.id}><Link className="underline" to={/mesa-ayuda/+s.id}>{s.code}</Link> &middot; {s.title}<br /><span className="text-[var(--color-muted)]">{s.reason} &middot; {STATUS_LABEL[s.status] ?? s.status} &middot; {ago(s.createdAt)}</span></li>)}
            </ul>
          </Card>
        )}
      </aside>
      </div>
    </>
  );
}