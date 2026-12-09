import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { Alert, Breadcrumb, Button, Card, DataTable, FormField, PageTitle } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { DIRECTORIO_TEMPLATE } from '../../lib/templates';
import { EtlUpload } from './EtlUpload';
import { usePlanningMe } from './PlanningHome';

interface School { id: string; rbd: string; name: string; active: boolean; agreements: number; hasAdp: boolean; address: string | null; director: { name: string; email: string | null; phone: string | null } | null }
interface Row { rbd: string; name: string; school: string; director: string; directorAction: string }
interface History { rbd: string; name: string; directors: { name: string; from: string; to: string | null }[] }
const ACTION: Record<string, string> = { crear: 'Crear', actualizar: 'Actualizar', sin_cambios: 'Sin cambios', nuevo: 'Director nuevo', cambio: 'Cambio de director', igual: 'Mismo director', sin_director: 'Sin director' };
const day = (s: string | null) => (s ? s.slice(0, 10).split('-').reverse().join('-') : 'vigente');

/** Ficha editable de un establecimiento: datos, director vigente y su historial. */
function SchoolEditor({ school, onClose }: { school: School; onClose: () => void }) {
  const qc = useQueryClient();
  const [data, setData] = useState({ name: school.name, address: school.address ?? '', active: school.active });
  const [dir, setDir] = useState({ run: '', name: '', phone: school.director?.phone ?? '', startedAt: '' });
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const history = useQuery({ queryKey: ['planning', 'schools', school.id, 'directors'], queryFn: () => api<History>(`/planning/schools/${school.id}/directors`) });
  const done = (text: string) => { setMsg({ tone: 'success', text }); qc.invalidateQueries({ queryKey: ['planning', 'schools'] }); };
  const fail = (e: unknown) => setMsg({ tone: 'danger', text: errorMessage(e) });
  const saveData = useMutation({
    mutationFn: () => api(`/planning/schools/${school.id}`, { method: 'POST', json: { name: data.name, address: data.address || null, active: data.active } }),
    onSuccess: () => done('Datos del establecimiento guardados.'), onError: fail,
  });
  const saveDirector = useMutation({
    mutationFn: () => api(`/planning/schools/${school.id}/director`, {
      method: 'POST',
      json: { ...(dir.run ? { run: dir.run, name: dir.name || undefined, startedAt: dir.startedAt || undefined } : {}), phone: dir.phone },
    }),
    onSuccess: () => { done(dir.run ? 'Director/a actualizado. El anterior quedó en el historial.' : 'Celular actualizado.'); setDir({ ...dir, run: '', name: '', startedAt: '' }); },
    onError: fail,
  });
  const submitData = (e: FormEvent) => { e.preventDefault(); setMsg(null); saveData.mutate(); };
  const submitDir = (e: FormEvent) => { e.preventDefault(); setMsg(null); saveDirector.mutate(); };
  return (
    <Card title={`Editar ${school.name} (RBD ${school.rbd})`}>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <form onSubmit={submitData} className="grid gap-3 md:grid-cols-2" aria-label="Datos del establecimiento">
        <FormField label="Nombre" value={data.name} onChange={(e) => setData({ ...data, name: e.target.value })} required minLength={3} />
        <FormField label="Dirección" value={data.address} onChange={(e) => setData({ ...data, address: e.target.value })} />
        <label className="flex items-center gap-2"><input type="checkbox" checked={data.active} onChange={(e) => setData({ ...data, active: e.target.checked })} /> Establecimiento vigente</label>
        <div className="md:col-span-2"><Button type="submit" disabled={saveData.isPending}>Guardar datos</Button></div>
      </form>
      <h3 className="mt-6 font-bold">Director/a</h3>
      <p className="text-sm text-[var(--color-muted)]">
        Vigente: {school.director?.name ?? 'sin director'}. Para cambiarlo indique el RUN de la nueva persona (y su nombre si no está en la plataforma). Para corregir solo el celular, deje el RUN vacío.
        Los directores quedan registrados sin acceso a la plataforma; si deben ingresar, TI los activa en Usuarios.
      </p>
      <form onSubmit={submitDir} className="grid gap-3 md:grid-cols-2" aria-label="Director del establecimiento">
        <FormField label="RUN del nuevo director/a" value={dir.run} onChange={(e) => setDir({ ...dir, run: e.target.value })} />
        <FormField label="Nombre completo (si es nuevo en la plataforma)" value={dir.name} onChange={(e) => setDir({ ...dir, name: e.target.value })} />
        <FormField label="Celular" value={dir.phone} onChange={(e) => setDir({ ...dir, phone: e.target.value })} hint="9 dígitos, empieza con 9" />
        <FormField label="Desde (fecha de asunción)" type="date" value={dir.startedAt} onChange={(e) => setDir({ ...dir, startedAt: e.target.value })} />
        <div className="md:col-span-2"><Button type="submit" disabled={saveDirector.isPending}>Guardar director/a</Button></div>
      </form>
      <h3 className="mt-6 font-bold">Historial de directores</h3>
      {history.data && (
        <ul className="list-disc pl-5">
          {history.data.directors.map((d, i) => <li key={i}>{d.name}: {day(d.from)} a {day(d.to)}</li>)}
          {history.data.directors.length === 0 && <li>Sin registros.</li>}
        </ul>
      )}
      <div className="mt-4"><Button type="button" variant="secondary" onClick={onClose}>Cerrar</Button></div>
    </Card>
  );
}

export function SchoolsPage() {
  const me = usePlanningMe();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<School | null>(null);
  const list = useQuery({ queryKey: ['planning', 'schools', query], queryFn: () => api<School[]>(`/planning/schools?query=${encodeURIComponent(query)}`), retry: false });
  const admin = !!me.data?.admin;
  return (
    <>
      <Breadcrumb items={[{ label: 'Planificación y Control de Gestión', to: '/planificacion' }, { label: 'Establecimientos y directores' }]} />
      <PageTitle>Establecimientos y directores</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">Solo los directores con convenio de desempeño son ADP. Los demás aparecen aquí como datos de contacto del establecimiento.</p>
      {admin && (
        <EtlUpload<Row>
          endpoint="/planning/schools/import" accept=".csv,text/csv" template={DIRECTORIO_TEMPLATE} label="Directorio de establecimientos (CSV)"
          hint="Columnas: RBD, Establecimiento, Director, RUT, Email Institucional, Celular, Dirección. Si un director cambia, el anterior queda en el historial."
          confirmText="Se crearán y actualizarán establecimientos y directores según la vista previa. ¿Continuar?" invalidate={[['planning']]}
          summaryText={(s) => `${s.schools} establecimientos: ${s.crear} por crear, ${s.actualizar} por actualizar, ${s.cambiosDeDirector} cambios de director, ${s.usuariosNuevos} personas nuevas.`}
          rowKey={(r) => r.rbd}
          columns={[
            { header: 'RBD', cell: (r) => r.rbd }, { header: 'Establecimiento', cell: (r) => r.name }, { header: 'Establecimiento: acción', cell: (r) => ACTION[r.school] ?? r.school },
            { header: 'Director/a', cell: (r) => r.director }, { header: 'Director: acción', cell: (r) => ACTION[r.directorAction] ?? r.directorAction },
          ]}
        />
      )}
      {admin && editing && <SchoolEditor key={editing.id} school={editing} onClose={() => setEditing(null)} />}
      <Card title="Establecimientos cargados">
        <FormField label="Buscar por nombre o RBD" value={query} onChange={(e) => setQuery(e.target.value)} />
        {list.isError && <Alert tone="warning">No tiene acceso a este listado.</Alert>}
        {list.data && (
          <DataTable<School>
            caption="Establecimientos" rows={list.data} rowKey={(s) => s.id}
            columns={[
              { header: 'RBD', cell: (s) => s.rbd }, { header: 'Establecimiento', cell: (s) => <>{s.name}{!s.active && <span className="block text-sm text-[var(--color-muted)]">No vigente</span>}</> },
              { header: 'Director/a', cell: (s) => s.director?.name ?? '—' },
              ...(admin ? [{ header: 'Contacto', cell: (s: School) => [s.director?.email, s.director?.phone].filter(Boolean).join(' · ') || '—' }] : []),
              { header: 'ADP', cell: (s) => (s.hasAdp ? `Sí (${s.agreements} convenio${s.agreements === 1 ? '' : 's'})` : 'No') },
              ...(admin ? [{ header: 'Acción', cell: (s: School) => <Button type="button" variant="secondary" onClick={() => setEditing(s)} aria-label={`Editar ${s.name}`}>Editar</Button> }] : []),
            ]}
          />
        )}
      </Card>
    </>
  );
}
