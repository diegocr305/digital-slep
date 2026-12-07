import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLE_LABEL } from '@slep/shared';
import { useState } from 'react';
import { Alert, Breadcrumb, Button, Card, FormField, PageTitle, SelectField } from '../../components/ui';
import { api, downloadFile, errorMessage } from '../../lib/api';

interface Grant { id: string; kind: 'ROLE' | 'UNIT' | 'USER'; ref: string; includeChildren: boolean; label: string }
interface Mod {
  code: string; name: string; description: string; section: string; managed: boolean; restricted: boolean; selfManaged: boolean;
  defaultRoles: string[] | null; enabled: boolean; sortOrder: number | null; editable: boolean; grants: Grant[];
}
interface Options { roles: string[]; units: { id: string; name: string; kind: string }[] }
interface Person { id: string; run: string; fullName: string; position: string | null }
const roleLabel = (r: string) => (ROLE_LABEL as Record<string, string>)[r] ?? r;
const KIND: Record<string, string> = { ROLE: 'Perfil', UNIT: 'Unidad', USER: 'Persona' };

function AudienceEditor({ mod, options, onChanged }: { mod: Mod; options?: Options; onChanged: () => void }) {
  const [kind, setKind] = useState<'ROLE' | 'UNIT' | 'USER'>('ROLE');
  const [ref, setRef] = useState('');
  const [children, setChildren] = useState(true);
  const [search, setSearch] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => api(`/admin/modules/${mod.code}/grants`, { method: 'POST', json: { kind, ref, includeChildren: children } }),
    onSuccess: () => { setError(null); setRef(''); onChanged(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/admin/modules/grants/${id}`, { method: 'DELETE' }),
    onSuccess: onChanged, onError: (e) => setError(errorMessage(e)),
  });
  const find = async () => {
    try { setPeople(await api<Person[]>(`/users?query=${encodeURIComponent(search)}`)); setError(null); } catch (e) { setError(errorMessage(e)); }
  };
  return (
    <div className="mt-3 border-t border-[var(--color-border)] pt-3">
      <h4 className="font-semibold">Audiencia ampliada</h4>
      <p className="text-sm text-[var(--color-muted)]">Además de quienes entran por defecto, ven este módulo:</p>
      {mod.grants.length ? (
        <ul className="my-2 space-y-1 text-sm">
          {mod.grants.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-2">
              <span>{KIND[g.kind]}: <strong>{g.kind === 'ROLE' ? roleLabel(g.label) : g.label}</strong>{g.kind === 'UNIT' ? (g.includeChildren ? ' y sus subunidades' : ' (solo la unidad)') : ''}</span>
              {mod.editable && <Button type="button" variant="secondary" disabled={remove.isPending} onClick={() => remove.mutate(g.id)} aria-label={`Quitar ${g.label} de ${mod.name}`}>Quitar</Button>}
            </li>
          ))}
        </ul>
      ) : <p className="my-2 text-sm">Nadie más por ahora.</p>}
      {mod.editable && (
        <form className="grid gap-2 md:grid-cols-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }} aria-label={`Ampliar audiencia de ${mod.name}`}>
          <SelectField label="Ampliar a" value={kind} onChange={(e) => { setKind(e.target.value as typeof kind); setRef(''); }}>
            <option value="ROLE">Un perfil</option><option value="UNIT">Una unidad o área</option><option value="USER">Una persona</option>
          </SelectField>
          {kind === 'ROLE' && (
            <SelectField label="Perfil" value={ref} onChange={(e) => setRef(e.target.value)}>
              <option value="">Seleccione</option>{options?.roles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
            </SelectField>
          )}
          {kind === 'UNIT' && (
            <>
              <SelectField label="Unidad o área" value={ref} onChange={(e) => setRef(e.target.value)}>
                <option value="">Seleccione</option>{options?.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </SelectField>
              <label className="flex items-center gap-2 self-end"><input type="checkbox" checked={children} onChange={(e) => setChildren(e.target.checked)} /> Incluir subunidades</label>
            </>
          )}
          {kind === 'USER' && (
            <>
              <FormField label="Buscar por nombre o RUN" value={search} onChange={(e) => setSearch(e.target.value)} />
              <div className="self-end"><Button type="button" variant="secondary" onClick={find}>Buscar</Button></div>
              <SelectField label="Persona" value={ref} onChange={(e) => setRef(e.target.value)}>
                <option value="">Seleccione</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}{p.position ? ` · ${p.position}` : ''}</option>)}
              </SelectField>
            </>
          )}
          <div className="self-end"><Button type="submit" disabled={!ref || add.isPending}>Agregar</Button></div>
        </form>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
    </div>
  );
}

function ModuleCard({ mod, options, onChanged }: { mod: Mod; options?: Options; onChanged: () => void }) {
  const [order, setOrder] = useState(mod.sortOrder == null ? '' : String(mod.sortOrder));
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: { enabled?: boolean; sortOrder?: number | null }) => api(`/admin/modules/${mod.code}`, { method: 'PATCH', json: body }),
    onSuccess: () => { setError(null); onChanged(); }, onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Card title={<>{mod.name} <span className="ml-2 text-sm font-normal text-[var(--color-muted)]">{mod.enabled ? 'Activo' : 'Apagado'}</span></>}>
      <p className="text-sm">{mod.description}</p>
      <p className="mt-1 text-sm text-[var(--color-muted)]">
        Entra por defecto: {mod.selfManaged ? 'quienes tengan asignado un instrumento (se administra dentro del módulo)' : mod.defaultRoles ? mod.defaultRoles.map(roleLabel).join(', ') : 'todas las personas'}.
      </p>
      {!mod.editable && <p className="mt-1 text-sm text-[var(--color-muted)]">Solo la administración de la plataforma cambia este módulo.</p>}
      {mod.editable && (
        <div className="mt-2 flex flex-wrap items-end gap-3">
          {!mod.restricted && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={mod.enabled} disabled={save.isPending} onChange={(e) => save.mutate({ enabled: e.target.checked })} aria-label={`Módulo ${mod.name} activo`} /> Módulo activo
            </label>
          )}
          <FormField label="Orden en el menú" type="number" min={0} max={1000} value={order} onChange={(e) => setOrder(e.target.value)} />
          <Button type="button" variant="secondary" disabled={save.isPending} onClick={() => save.mutate({ sortOrder: order === '' ? null : Number(order) })} aria-label={`Guardar orden de ${mod.name}`}>Guardar orden</Button>
        </div>
      )}
      {mod.defaultRoles && (mod.managed
        ? <AudienceEditor mod={mod} options={options} onChanged={onChanged} />
        : <p className="mt-2 text-sm text-[var(--color-muted)]">Este módulo todavía usa permisos fijos por perfil: no admite ampliar su audiencia.</p>)}
      {error && <Alert tone="danger">{error}</Alert>}
    </Card>
  );
}

/** Ejemplos de los correos de aviso, para revisar el formato antes de tener la casilla configurada. */
function MailSamples() {
  const q = useQuery({ queryKey: ['admin', 'mail-preview'], queryFn: () => api<{ code: string; label: string }[]>('/admin/mail-preview'), retry: false });
  const [error, setError] = useState('');
  if (!q.data) return null;
  return (
    <Card title="Correos de aviso">
      <p className="mb-2 text-sm text-[var(--color-muted)]">
        Ejemplos con datos ficticios de los correos que envía la plataforma. Se descargan como archivo HTML: ábrelo con tu navegador para ver cómo llegará.
        Los correos solo se envían a casillas @slepvalparaiso.cl y cuando la casilla institucional esté configurada en el servidor.
      </p>
      <ul className="space-y-1">
        {q.data.map((s) => (
          <li key={s.code}><button type="button" className="underline" onClick={() => downloadFile(`/api/v1/admin/mail-preview/${s.code}`, `ejemplo-${s.code}.html`).catch((e) => setError(errorMessage(e)))}>{s.label}</button></li>
        ))}
      </ul>
      {error && <Alert tone="danger">{error}</Alert>}
    </Card>
  );
}

export function ModulesPage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['admin', 'modules'], queryFn: () => api<Mod[]>('/admin/modules'), retry: false });
  const options = useQuery({ queryKey: ['admin', 'modules', 'options'], queryFn: () => api<Options>('/admin/modules/options'), retry: false });
  const changed = () => { qc.invalidateQueries({ queryKey: ['admin', 'modules'] }); qc.invalidateQueries({ queryKey: ['me', 'modules'] }); };
  const sections = [...new Set((list.data ?? []).map((m) => m.section))];
  return (
    <>
      <Breadcrumb items={[{ label: 'Administración' }, { label: 'Módulos y accesos' }]} />
      <PageTitle>Módulos y accesos</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        Define qué módulos aparecen en el menú y en los accesos rápidos, y para quién: por perfil, por unidad o área, o por persona.
        Lo que no se ve tampoco se puede usar: el servidor aplica la misma regla. Cada cambio queda en la auditoría.
      </p>
      {list.isError && <Alert tone="warning">Solo la administración de la plataforma y TI pueden ver esta sección.</Alert>}
      {sections.map((s) => (
        <section key={s} aria-labelledby={`sec-${s}`}>
          <h2 id={`sec-${s}`} className="mb-2 mt-4 text-lg font-semibold text-[var(--color-ink)]">{s}</h2>
          {list.data!.filter((m) => m.section === s).map((m) => <ModuleCard key={m.code + m.grants.length + m.enabled} mod={m} options={options.data} onChanged={changed} />)}
        </section>
      ))}
      {list.data && <MailSamples />}
    </>
  );
}
