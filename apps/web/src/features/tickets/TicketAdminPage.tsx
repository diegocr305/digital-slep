import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Button, Card, EmptyState, FormField, PageTitle, SelectField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { PRIORITY_LABEL } from './TicketsPage';

interface Category { id: string; name: string; priority: string; slaHours: number; active: boolean }
interface Agent { id: string; name: string; email: string | null }
interface Queue { id: string; code: string; name: string; description: string | null; active: boolean; tickets: number; categories: Category[]; agents: Agent[] }

function CategoryRow({ c, onSaved, onError }: { c: Category; onSaved: () => void; onError: (m: string) => void }) {
  const [sla, setSla] = useState(String(c.slaHours));
  const [priority, setPriority] = useState(c.priority);
  const save = useMutation({
    mutationFn: (body: object) => api(`/ticket-admin/categories/${c.id}`, { method: 'POST', json: body }),
    onSuccess: () => { onError(''); onSaved(); }, onError: (e) => onError(errorMessage(e)),
  });
  return (
    <li className="flex flex-wrap items-end gap-2 border-t border-[var(--color-border)] py-2">
      <span className="min-w-48 flex-1 font-medium">{c.name}{!c.active && <em className="ml-2 text-sm text-[var(--color-muted)]">(apagada)</em>}</span>
      <SelectField label="Prioridad" value={priority} onChange={(e) => setPriority(e.target.value)}>{Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
      <FormField label="Plazo (horas)" type="number" min={1} value={sla} onChange={(e) => setSla(e.target.value)} />
      <Button type="button" variant="secondary" disabled={save.isPending} onClick={() => save.mutate({ priority, slaHours: Number(sla) })} aria-label={`Guardar ${c.name}`}>Guardar</Button>
      <Button type="button" variant="secondary" disabled={save.isPending} onClick={() => save.mutate({ active: !c.active })} aria-label={`${c.active ? 'Apagar' : 'Encender'} ${c.name}`}>{c.active ? 'Apagar' : 'Encender'}</Button>
    </li>
  );
}

function QueueCard({ q, onSaved, onError }: { q: Queue; onSaved: () => void; onError: (m: string) => void }) {
  const [catName, setCatName] = useState('');
  const [run, setRun] = useState('');
  const call = (path: string, json: object) => api(path, { method: 'POST', json });
  const wrap = { onSuccess: () => { onError(''); onSaved(); }, onError: (e: unknown) => onError(errorMessage(e)) };
  const addCat = useMutation({ mutationFn: () => call('/ticket-admin/categories', { queueId: q.id, name: catName }), ...wrap, onSuccess: () => { setCatName(''); onError(''); onSaved(); } });
  const addAgent = useMutation({ mutationFn: () => call('/ticket-admin/agents', { queueId: q.id, run }), ...wrap, onSuccess: () => { setRun(''); onError(''); onSaved(); } });
  const rmAgent = useMutation({ mutationFn: (id: string) => call(`/ticket-admin/agents/${id}/remove`, {}), ...wrap });
  const toggle = useMutation({ mutationFn: () => call(`/ticket-admin/queues/${q.id}`, { active: !q.active }), ...wrap });
  return (
    <Card title={<>{q.name} <span className="ml-2 text-sm font-normal text-[var(--color-muted)]">{q.code} · {q.tickets} tickets · {q.active ? 'Activa' : 'Apagada'}</span></>}>
      {q.description && <p className="text-sm">{q.description}</p>}
      <h3 className="mt-3 font-semibold">Quienes atienden esta cola</h3>
      {q.agents.length ? (
        <ul className="my-1 space-y-1 text-sm">
          {q.agents.map((a) => (
            <li key={a.id} className="flex items-center gap-2">{a.name}{a.email ? ` · ${a.email}` : ''}
              <Button type="button" variant="secondary" disabled={rmAgent.isPending} onClick={() => rmAgent.mutate(a.id)} aria-label={`Quitar a ${a.name} de ${q.name}`}>Quitar</Button></li>
          ))}
        </ul>
      ) : <p className="text-sm text-[var(--color-muted)]">Nadie atiende esta cola todavía.</p>}
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); addAgent.mutate(); }} aria-label={`Agregar agente a ${q.name}`}>
        <FormField label="RUN de la persona" value={run} onChange={(e) => setRun(e.target.value)} />
        <Button type="submit" disabled={!run || addAgent.isPending}>Agregar agente</Button>
      </form>
      <h3 className="mt-4 font-semibold">Categorías y plazos</h3>
      <ul>{q.categories.map((c) => <CategoryRow key={c.id + c.slaHours + c.active} c={c} onSaved={onSaved} onError={onError} />)}</ul>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); addCat.mutate(); }} aria-label={`Nueva categoría de ${q.name}`}>
        <FormField label="Nueva categoría" value={catName} onChange={(e) => setCatName(e.target.value)} />
        <Button type="submit" variant="secondary" disabled={catName.trim().length < 3 || addCat.isPending}>Agregar categoría</Button>
      </form>
      <div className="mt-3"><Button type="button" variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate()}>{q.active ? 'Apagar cola' : 'Encender cola'}</Button></div>
    </Card>
  );
}

export function TicketAdminPage() {
  const qc = useQueryClient();
  const [error, setError] = useState('');
  const list = useQuery({ queryKey: ['ticket-admin', 'queues'], queryFn: () => api<Queue[]>('/ticket-admin/queues'), retry: false });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['ticket-admin'] }); qc.invalidateQueries({ queryKey: ['tickets', 'catalog'] }); };
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: () => api('/ticket-admin/queues', { method: 'POST', json: { code, name } }),
    onSuccess: () => { setCode(''); setName(''); setError(''); refresh(); }, onError: (e) => setError(errorMessage(e)),
  });
  const defaults = useMutation({
    mutationFn: () => api('/ticket-admin/defaults', { method: 'POST', json: {} }),
    onSuccess: () => { setError(''); refresh(); }, onError: (e) => setError(errorMessage(e)),
  });
  return (
    <>
      <Breadcrumb items={[{ label: 'Mesa de ayuda', to: '/mesa-ayuda' }, { label: 'Administrar' }]} />
      <PageTitle>Administrar la mesa de ayuda</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">Define las áreas que reciben solicitudes (colas), sus categorías con prioridad y plazo de atención, y las personas que las atienden.</p>
      {list.isError && <Alert tone="warning">No tienes acceso a esta sección.</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {list.data && (
        <>
          <Card title="Nueva cola">
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); create.mutate(); }} aria-label="Nueva cola">
              <FormField label="Código (ej. GDP)" value={code} onChange={(e) => setCode(e.target.value)} />
              <FormField label="Nombre del área" value={name} onChange={(e) => setName(e.target.value)} />
              <Button type="submit" disabled={code.length < 2 || name.length < 3 || create.isPending}>Crear cola</Button>
              <Button type="button" variant="secondary" disabled={defaults.isPending} onClick={() => defaults.mutate()}>Cargar colas sugeridas (TI, Infraestructura, Servicios Generales)</Button>
            </form>
          </Card>
          {list.data.length ? list.data.map((q) => <QueueCard key={q.id + q.active + q.agents.length + q.categories.length} q={q} onSaved={refresh} onError={setError} />) : <EmptyState title="Aún no hay colas">Crea una o carga las sugeridas.</EmptyState>}
        </>
      )}
    </>
  );
}
