import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, FormField, SelectField } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { ROLE_LABEL, SCOPE_LABEL } from '../ticketTypes';
import { AdminAgent, AdminQueue } from './adminTypes';

function AgentRow({ a, q, onSaved, onError }: { a: AdminAgent; q: AdminQueue; onSaved: () => void; onError: (m: string) => void }) {
  const [role, setRole] = useState(a.role);
  const [scope, setScope] = useState(a.scope);
  const [groupIds, setGroupIds] = useState(a.groupIds);
  const save = useMutation({
    mutationFn: () => api(`/ticket-admin/agents/${a.id}`, { method: 'POST', json: { role, scope, groupIds } }),
    onSuccess: () => { onError(''); onSaved(); }, onError: (e) => onError(errorMessage(e)),
  });
  const remove = useMutation({ mutationFn: () => api(`/ticket-admin/agents/${a.id}/remove`, { method: 'POST', json: {} }), onSuccess: () => { onError(''); onSaved(); }, onError: (e) => onError(errorMessage(e)) });
  return (
    <li className="grid gap-2 border-t border-[var(--color-border)] py-3 md:grid-cols-[1fr_12rem_18rem_auto]">
      <span className="font-medium">{a.name}<span className="block text-sm font-normal text-[var(--color-muted)]">{a.email}{a.hasSignature ? ' · tiene firma propia' : ''}</span></span>
      <SelectField label={`Rol de ${a.name}`} value={role} onChange={(e) => setRole(e.target.value)}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
      <SelectField label={`Qué tickets ve ${a.name}`} value={role === 'SUPERVISOR' ? 'TODOS' : scope} onChange={(e) => setScope(e.target.value)} disabled={role === 'SUPERVISOR'}>
        {Object.entries(SCOPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </SelectField>
      <div className="flex flex-wrap items-end gap-2">
        <Button type="button" disabled={save.isPending} onClick={() => save.mutate()} aria-label={`Guardar a ${a.name}`}>Guardar</Button>
        <Button type="button" variant="secondary" disabled={remove.isPending} onClick={() => remove.mutate()} aria-label={`Quitar a ${a.name} de ${q.name}`}>Quitar</Button>
      </div>
      {q.groups.length > 0 && (
        <fieldset className="md:col-span-4">
          <legend className="text-sm font-semibold">Grupos de {a.name}</legend>
          <div className="flex flex-wrap gap-4">
            {q.groups.filter((g) => g.active).map((g) => (
              <label key={g.id} className="flex items-center gap-2"><input type="checkbox" checked={groupIds.includes(g.id)} onChange={(e) => setGroupIds(e.target.checked ? [...groupIds, g.id] : groupIds.filter((x) => x !== g.id))} /> {g.name}</label>
            ))}
          </div>
        </fieldset>
      )}
    </li>
  );
}

export function TeamTab({ q, onSaved }: { q: AdminQueue; onSaved: () => void }) {
  const [error, setError] = useState('');
  const [run, setRun] = useState('');
  const [role, setRole] = useState('AGENTE');
  const [scope, setScope] = useState('TODOS');
  const [group, setGroup] = useState('');
  const done = { onSuccess: () => { setError(''); onSaved(); }, onError: (e: unknown) => setError(errorMessage(e)) };
  const add = useMutation({ mutationFn: () => api('/ticket-admin/agents', { method: 'POST', json: { queueId: q.id, run, role, scope } }), ...done, onSuccess: () => { setRun(''); setError(''); onSaved(); } });
  const addGroup = useMutation({ mutationFn: () => api('/ticket-admin/groups', { method: 'POST', json: { queueId: q.id, name: group } }), ...done, onSuccess: () => { setGroup(''); setError(''); onSaved(); } });
  const toggleGroup = useMutation({ mutationFn: (g: { id: string; active: boolean }) => api(`/ticket-admin/groups/${g.id}`, { method: 'POST', json: { active: !g.active } }), ...done });
  return (
    <>
      {error && <Alert tone="danger">{error}</Alert>}
      <Card title="Quiénes atienden y qué ven">
        <p className="mb-2 text-sm text-[var(--color-muted)]">
          <strong>Agente</strong> atiende; <strong>Supervisor/a</strong> ve todo, reasigna y ve los informes; <strong>Solo lectura</strong> mira sin actuar.
          Cada persona puede ver todos los tickets de la cola, solo los de sus grupos (y los que le asignen) o solo los que le asignen.
        </p>
        {q.agents.length ? <ul>{q.agents.map((a) => <AgentRow key={a.id + a.role + a.scope + a.groupIds.join()} a={a} q={q} onSaved={onSaved} onError={setError} />)}</ul> : <p className="text-sm text-[var(--color-muted)]">Nadie atiende esta cola todavía.</p>}
        <form className="mt-3 flex flex-wrap items-end gap-2" aria-label={`Agregar agente a ${q.name}`} onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <FormField label="RUN de la persona" value={run} onChange={(e) => setRun(e.target.value)} />
          <SelectField label="Rol" value={role} onChange={(e) => setRole(e.target.value)}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
          <SelectField label="Qué tickets ve" value={scope} onChange={(e) => setScope(e.target.value)}>{Object.entries(SCOPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
          <Button type="submit" disabled={!run || add.isPending}>Agregar agente</Button>
        </form>
      </Card>
      <Card title="Grupos de trabajo">
        <p className="mb-2 text-sm text-[var(--color-muted)]">Un grupo reúne a quienes atienden cierto tipo de solicitudes (por ejemplo Cuentas, Redes o Visitas). Se asigna un grupo a cada tipo de solicitud.</p>
        <ul className="mb-2 text-sm">
          {q.groups.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-2 py-1">
              <span className="min-w-40 font-medium">{g.name}{!g.active && <em className="ml-1 text-[var(--color-muted)]">(apagado)</em>}</span>
              <span className="flex-1 text-[var(--color-muted)]">{g.members.length ? g.members.map((m) => m.name).join(', ') : 'Sin integrantes'}</span>
              <Button type="button" variant="secondary" onClick={() => toggleGroup.mutate(g)} aria-label={`${g.active ? 'Apagar' : 'Encender'} el grupo ${g.name}`}>{g.active ? 'Apagar' : 'Encender'}</Button>
            </li>
          ))}
        </ul>
        <form className="flex flex-wrap items-end gap-2" aria-label="Nuevo grupo" onSubmit={(e) => { e.preventDefault(); addGroup.mutate(); }}>
          <FormField label="Nombre del grupo nuevo" value={group} onChange={(e) => setGroup(e.target.value)} />
          <Button type="submit" variant="secondary" disabled={group.trim().length < 2 || addGroup.isPending}>Crear grupo</Button>
        </form>
      </Card>
    </>
  );
}
