import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Button, Card, EmptyState, FormField, PageTitle, SelectField, Tabs } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { AdminQueue } from './admin/adminTypes';
import { CategoriesTab } from './admin/CategoriesTab';
import { HoursSlaTab } from './admin/HoursSlaTab';
import { JiraImportTab } from './admin/JiraImportTab';
import { RepliesTab } from './admin/RepliesTab';
import { ReportTab } from './admin/ReportTab';
import { SchoolStaffTab } from './admin/SchoolStaffTab';
import { TeamTab } from './admin/TeamTab';

type Tab = 'solicitudes' | 'escuelas' | 'equipo' | 'plazos' | 'respuestas' | 'opciones' | 'informe' | 'importar';

function OptionsTab({ q, onSaved }: { q: AdminQueue; onSaved: () => void }) {
  const [name, setName] = useState(q.name);
  const [description, setDescription] = useState(q.description ?? '');
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: (body: object) => api(`/ticket-admin/queues/${q.id}`, { method: 'POST', json: body }),
    onSuccess: () => { setError(''); onSaved(); }, onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Card title="Opciones de la cola">
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid gap-3 md:grid-cols-2">
        <FormField label="Nombre" value={name} onChange={(e) => setName(e.target.value)} />
        <FormField label="Descripción" value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="mt-2"><Button type="button" variant="secondary" disabled={save.isPending || name.trim().length < 3} onClick={() => save.mutate({ name, description })}>Guardar nombre y descripción</Button></div>
      <label className="mt-4 flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={q.copyTeam} onChange={(e) => save.mutate({ copyTeam: e.target.checked })} />
        <span><strong>Enviar copia al equipo</strong> cuando llega una solicitud nueva o la persona responde. Los avisos salen por correo cuando se configure el buzón institucional; mientras tanto quedan registrados en la auditoría.</span>
      </label>
      <div className="mt-4"><Button type="button" variant="secondary" disabled={save.isPending} onClick={() => save.mutate({ active: !q.active })}>{q.active ? 'Apagar la cola (deja de recibir solicitudes)' : 'Encender la cola'}</Button></div>
    </Card>
  );
}

export function TicketAdminPage() {
  const qc = useQueryClient();
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('solicitudes');
  const [selected, setSelected] = useState('');
  const list = useQuery({ queryKey: ['ticket-admin', 'queues'], queryFn: () => api<AdminQueue[]>('/ticket-admin/queues'), retry: false });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['ticket-admin'] }); qc.invalidateQueries({ queryKey: ['tickets'] }); };
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [done, setDone] = useState('');
  const create = useMutation({
    mutationFn: () => api('/ticket-admin/queues', { method: 'POST', json: { code, name } }),
    onSuccess: () => { setCode(''); setName(''); setError(''); refresh(); }, onError: (e) => setError(errorMessage(e)),
  });
  const defaults = useMutation({
    mutationFn: () => api<{ queue: number; categories: number; hours: number; sla: number; replies: number; supervisor?: number }>('/ticket-admin/defaults', { method: 'POST', json: {} }),
    onSuccess: (r) => { setError(''); setDone(`Catálogo de TI cargado: ${r.categories} tipos de solicitud, ${r.replies} respuestas frecuentes${r.hours ? ', horario' : ''}${r.sla ? ' y plazos sugeridos' : ''} nuevos${r.supervisor ? '. Quedó como supervisor de la mesa' : ''}. Lo que ya existía no se tocó; para aplicar los plazos sugeridos a lo existente use Horario y plazos.`); refresh(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const q = list.data?.find((x) => x.id === selected) ?? list.data?.find((x) => x.code === 'TI') ?? list.data?.[0];
  return (
    <>
      <Breadcrumb items={[{ label: 'Mesa de ayuda', to: '/mesa-ayuda' }, { label: 'Administrar' }]} />
      <PageTitle>Administrar la mesa de ayuda</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">Tipos de solicitud con su formulario, quiénes atienden y qué ven, horario y plazos, respuestas frecuentes e informe.</p>
      {list.isError && <Alert tone="warning">No tienes acceso a esta sección.</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {done && <Alert tone="success" onClose={() => setDone('')}>{done}</Alert>}
      {list.data && (
        <>
          <Card title={list.data.length ? 'Cola' : 'Primeros pasos'}>
            <div className="flex flex-wrap items-end gap-3">
              {list.data.length > 0 && (
                <SelectField label="Cola que administra" value={q?.id ?? ''} onChange={(e) => setSelected(e.target.value)}>
                  {list.data.map((x) => <option key={x.id} value={x.id}>{x.name}{x.active ? '' : ' (apagada)'}</option>)}
                </SelectField>
              )}
              <Button type="button" variant="secondary" disabled={defaults.isPending} onClick={() => defaults.mutate()}>Cargar catálogo sugerido de TI</Button>
            </div>
            <details className="mt-3">
              <summary className="cursor-pointer font-semibold">Crear otra cola</summary>
              <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); create.mutate(); }} aria-label="Nueva cola">
                <FormField label="Código (ej. GDP)" value={code} onChange={(e) => setCode(e.target.value)} />
                <FormField label="Nombre del área" value={name} onChange={(e) => setName(e.target.value)} />
                <Button type="submit" disabled={code.length < 2 || name.length < 3 || create.isPending}>Crear cola</Button>
              </form>
            </details>
          </Card>
          {!q && <EmptyState title="Aún no hay colas">Cargue el catálogo sugerido de TI o cree una.</EmptyState>}
          {q && (
            <>
              <Tabs<Tab> label="Secciones de la administración" value={tab} onChange={setTab} tabs={[
                { id: 'solicitudes', label: 'Tipos de solicitud' }, { id: 'escuelas', label: 'Establecimientos' }, { id: 'equipo', label: 'Equipo y visibilidad' }, { id: 'plazos', label: 'Horario y plazos' },
                { id: 'respuestas', label: 'Respuestas frecuentes' }, { id: 'opciones', label: 'Opciones' }, { id: 'informe', label: 'Informe' }, { id: 'importar', label: 'Importar de Jira' },
              ]} />
              {tab === 'solicitudes' && <CategoriesTab key={q.id + JSON.stringify(q.categories)} q={q} onSaved={refresh} />}
              {tab === 'escuelas' && <SchoolStaffTab />}
              {tab === 'equipo' && <TeamTab q={q} onSaved={refresh} />}
              {tab === 'plazos' && <HoursSlaTab key={q.id + JSON.stringify([q.hours, q.sla])} q={q} onSaved={refresh} />}
              {tab === 'respuestas' && <RepliesTab key={q.id} queueId={q.id} />}
              {tab === 'opciones' && <OptionsTab key={q.id + q.name + q.copyTeam + q.active} q={q} onSaved={refresh} />}
              {tab === 'importar' && <JiraImportTab q={q} />}
              {tab === 'informe' && <ReportTab queues={list.data.map((x) => ({ id: x.id, name: x.name }))} />}
            </>
          )}
        </>
      )}
    </>
  );
}
