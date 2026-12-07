import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useState } from 'react';
import { Alert, Breadcrumb, Button, Card, Chip, DataTable, FormField, PageTitle, SelectField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';

interface Grant { id: string; instrument: string; instrumentLabel: string; role: string; resources: string[]; canEvaluate: boolean; reference: { number: string; year: number } | null; person: { name: string; run: string; email: string | null } }
interface Person { id: string; name: string; position: string | null; unit: string | null; run: string }
interface Option { id: string; label: string; group: string | null }
const ROLES: Record<string, string[]> = {
  PLANIFICACION: ['administrador'], ADP_EE: ['administrador', 'coordinacion', 'comision'], ADP_II: ['administrador', 'reporta', 'revisa'], CGE: ['administrador'],
  FH: ['administrador', 'reporta', 'revisa'], PAL: ['administrador', 'reporta', 'revisa'], PEL: ['administrador', 'reporta', 'revisa'], CDC: ['administrador', 'reporta'], PMG: ['administrador', 'reporta', 'revisa'],
};
const INSTRUMENT: Record<string, string> = {
  PLANIFICACION: 'Planificación (administración general)', ADP_EE: 'ADP Directores de establecimientos', ADP_II: 'ADP II', CGE: 'CGE', FH: 'FH', PAL: 'PAL', PEL: 'PEL', CDC: 'CDC', PMG: 'PMG',
};
const ROLE: Record<string, string> = { administrador: 'Administrador/a', coordinacion: 'Coordinación UATP', comision: 'Comisión evaluadora', reporta: 'Reporta', revisa: 'Revisa' };

/** Espera a que el usuario deje de escribir antes de consultar. */
function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

function PersonPicker({ value, onChange }: { value: Person | null; onChange: (p: Person | null) => void }) {
  const [query, setQuery] = useState('');
  const q = useDebounced(query.trim());
  const found = useQuery({ queryKey: ['planning', 'people', q], queryFn: () => api<Person[]>(`/planning/people?query=${encodeURIComponent(q)}`), enabled: !value && q.length >= 2 });
  if (value) {
    return (
      <div className="md:col-span-2">
        <p className="mb-1 font-semibold">Persona</p>
        <Chip label={`Cambiar persona ${value.name}`} onRemove={() => onChange(null)}>{value.name}{value.unit ? ` · ${value.unit}` : ''}</Chip>
      </div>
    );
  }
  return (
    <div className="md:col-span-2">
      <FormField label="Buscar persona (nombre, RUN o correo)" value={query} onChange={(e) => setQuery(e.target.value)} hint="Escriba al menos 2 letras y elija a la persona de la lista. Solo aparecen personas activas en la plataforma." />
      {found.data && found.data.length === 0 && <p className="text-sm text-[var(--color-muted)]">No hay personas activas que coincidan.</p>}
      {found.data && found.data.length > 0 && (
        <ul className="mt-2 divide-y rounded border" aria-label="Resultados de la búsqueda">
          {found.data.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 p-2">
              <span>{p.name}<span className="block text-sm text-[var(--color-muted)]">{[p.position, p.unit, p.run].filter(Boolean).join(' · ')}</span></span>
              <Button type="button" variant="secondary" onClick={() => { onChange(p); setQuery(''); }} aria-label={`Elegir a ${p.name}`}>Elegir</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ScopePicker({ instrument, value, onChange }: { instrument: string; value: string[]; onChange: (v: string[]) => void }) {
  const opts = useQuery({ queryKey: ['planning', 'grant-options', instrument], queryFn: () => api<Option[]>(`/planning/grants/options?instrument=${instrument}`) });
  const all = value.includes('*');
  const what = instrument === 'ADP_EE' ? 'establecimientos con convenio' : 'indicadores';
  if (opts.data && opts.data.length === 0) {
    return (
      <div className="md:col-span-2">
        <FormField label={instrument === 'ADP_EE' ? 'Alcance (RBD separados por coma, o * para todos)' : 'Alcance (códigos de indicador separados por coma, o * para todos)'} value={value.join(', ')} onChange={(e) => onChange(e.target.value.split(/[\s,;]+/).filter(Boolean))} hint={`Aún no hay ${what} cargados en este instrumento.`} />
      </div>
    );
  }
  const groups = new Map<string, Option[]>();
  for (const o of opts.data ?? []) groups.set(o.group ?? '', [...(groups.get(o.group ?? '') ?? []), o]);
  const toggle = (id: string, on: boolean) => onChange(on ? [...value.filter((x) => x !== '*'), id] : value.filter((x) => x !== id));
  return (
    <fieldset className="md:col-span-2 rounded border p-3">
      <legend className="px-1 font-semibold">Alcance</legend>
      <label className="flex items-center gap-2"><input type="checkbox" checked={all} onChange={(e) => onChange(e.target.checked ? ['*'] : [])} /> Todos los {what} (incluye los que se carguen después)</label>
      {!all && opts.data && (
        <div className="mt-2 max-h-80 overflow-y-auto">
          {[...groups.entries()].map(([g, list]) => (
            <div key={g || '-'} className="mb-2">
              {g && <p className="font-semibold">{g}</p>}
              {list.map((o) => (
                <label key={o.id} className="flex items-center gap-2"><input type="checkbox" checked={value.includes(o.id)} onChange={(e) => toggle(o.id, e.target.checked)} /> {o.label}</label>
              ))}
            </div>
          ))}
        </div>
      )}
      {!all && <p className="mt-1 text-sm text-[var(--color-muted)]">{value.length} seleccionados.</p>}
    </fieldset>
  );
}

export function GrantsPage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['planning', 'grants'], queryFn: () => api<Grant[]>('/planning/grants'), retry: false });
  const [person, setPerson] = useState<Person | null>(null);
  const [f, setF] = useState({ instrument: 'ADP_EE', role: 'coordinacion', resources: ['*'], canEvaluate: false, refNumber: '', refYear: String(new Date().getFullYear()) });
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api('/planning/grants', {
      method: 'POST',
      json: {
        userId: person!.id, instrument: f.instrument, role: f.role, resources: f.resources, canEvaluate: f.canEvaluate,
        ...(f.role === 'comision' ? { reference: { number: f.refNumber, year: Number(f.refYear) } } : {}),
      },
    }),
    onSuccess: () => { setError(null); setOk(`Acceso guardado para ${person!.name}.`); setPerson(null); qc.invalidateQueries({ queryKey: ['planning'] }); },
    onError: (e) => setError(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/planning/grants/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['planning'] }),
    onError: (e) => setError(errorMessage(e)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault(); setError(null); setOk(null);
    if (!person) return setError('Busque y elija a la persona.');
    if (f.role !== 'administrador' && !f.resources.length) return setError('Elija al menos un elemento del alcance o marque «Todos».');
    save.mutate();
  };
  const roles = ROLES[f.instrument] ?? [];
  return (
    <>
      <Breadcrumb items={[{ label: 'Planificación y Control de Gestión', to: '/planificacion' }, { label: 'Accesos por instrumento' }]} />
      <PageTitle>Accesos por instrumento</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        Define quién puede ver y registrar en cada instrumento. El perfil «Administrador/a» tiene acceso completo al instrumento. Los demás perfiles se limitan a los establecimientos o indicadores elegidos.
        «Reporta» registra los avances; «Revisa» los aprueba u observa. Nadie revisa su propio reporte.
      </p>
      {list.isError && <Alert tone="warning">Solo la administración puede ver y modificar los accesos.</Alert>}
      {list.data && (
        <>
          <Card title="Asignar acceso">
            <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
              <PersonPicker value={person} onChange={setPerson} />
              <SelectField label="Instrumento" value={f.instrument} onChange={(e) => setF({ ...f, instrument: e.target.value, resources: ['*'], role: ROLES[e.target.value][ROLES[e.target.value].length > 1 ? 1 : 0] })}>
                {Object.keys(ROLES).map((k) => <option key={k} value={k}>{INSTRUMENT[k]}</option>)}
              </SelectField>
              <SelectField label="Perfil" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
                {roles.map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}
              </SelectField>
              {f.role !== 'administrador' && <ScopePicker instrument={f.instrument} value={f.resources} onChange={(resources) => setF({ ...f, resources })} />}
              {f.role === 'comision' && (
                <>
                  <FormField label="Resolución que designa la comisión" value={f.refNumber} onChange={(e) => setF({ ...f, refNumber: e.target.value })} required />
                  <FormField label="Año de evaluación" type="number" value={f.refYear} onChange={(e) => setF({ ...f, refYear: e.target.value })} required />
                  <label className="flex items-center gap-2"><input type="checkbox" checked={f.canEvaluate} onChange={(e) => setF({ ...f, canEvaluate: e.target.checked })} /> Habilitada para evaluar</label>
                </>
              )}
              <div className="md:col-span-2"><Button type="submit" disabled={save.isPending}>Guardar acceso</Button></div>
            </form>
            {error && <Alert tone="danger">{error}</Alert>}
            {ok && <Alert tone="success">{ok}</Alert>}
          </Card>
          <Card title="Accesos asignados">
            <DataTable<Grant>
              caption="Accesos asignados" rows={list.data} rowKey={(g) => g.id}
              columns={[
                { header: 'Persona', cell: (g) => <>{g.person.name}<span className="block text-sm text-[var(--color-muted)]">{g.person.email ?? g.person.run}</span></> },
                { header: 'Instrumento', cell: (g) => g.instrumentLabel }, { header: 'Perfil', cell: (g) => ROLE[g.role] ?? g.role },
                { header: 'Alcance', cell: (g) => (g.resources.includes('*') ? 'Todos' : g.resources.join(', ')) + (g.reference ? ` · ${g.reference.number} (${g.reference.year})` : '') },
                { header: 'Acción', cell: (g) => <Button type="button" variant="secondary" disabled={remove.isPending} onClick={() => window.confirm('¿Quitar este acceso?') && remove.mutate(g.id)}>Quitar</Button> },
              ]}
            />
          </Card>
        </>
      )}
    </>
  );
}
