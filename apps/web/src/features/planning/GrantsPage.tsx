import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { Alert, Breadcrumb, Button, Card, DataTable, FormField, PageTitle, SelectField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';

interface Grant { id: string; instrument: string; instrumentLabel: string; role: string; resources: string[]; canEvaluate: boolean; reference: { number: string; year: number } | null; person: { name: string; run: string; email: string | null } }
const ROLES: Record<string, string[]> = {
  PLANIFICACION: ['administrador'], ADP_EE: ['administrador', 'coordinacion', 'comision'], ADP_II: ['administrador', 'reporta', 'revisa'], CGE: ['administrador'],
  FH: ['administrador', 'reporta', 'revisa'], PAL: ['administrador', 'reporta', 'revisa'], PEL: ['administrador', 'reporta', 'revisa'], CDC: ['administrador', 'reporta'], PMG: ['administrador', 'reporta', 'revisa'],
};
const INSTRUMENT: Record<string, string> = {
  PLANIFICACION: 'Planificación (administración general)', ADP_EE: 'ADP Directores de establecimientos', ADP_II: 'ADP II', CGE: 'CGE', FH: 'FH', PAL: 'PAL', PEL: 'PEL', CDC: 'CDC', PMG: 'PMG',
};
const ROLE: Record<string, string> = { administrador: 'Administrador/a', coordinacion: 'Coordinación UATP', comision: 'Comisión evaluadora', reporta: 'Reporta', revisa: 'Revisa' };

export function GrantsPage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['planning', 'grants'], queryFn: () => api<Grant[]>('/planning/grants'), retry: false });
  const [f, setF] = useState({ run: '', instrument: 'ADP_EE', role: 'coordinacion', resources: '*', canEvaluate: false, refNumber: '', refYear: String(new Date().getFullYear()) });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api('/planning/grants', {
      method: 'POST',
      json: {
        run: f.run, instrument: f.instrument, role: f.role, resources: f.resources.split(/[\s,;]+/).filter(Boolean), canEvaluate: f.canEvaluate,
        ...(f.role === 'comision' ? { reference: { number: f.refNumber, year: Number(f.refYear) } } : {}),
      },
    }),
    onSuccess: () => { setError(null); setF({ ...f, run: '' }); qc.invalidateQueries({ queryKey: ['planning'] }); },
    onError: (e) => setError(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/planning/grants/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['planning'] }),
    onError: (e) => setError(errorMessage(e)),
  });
  const submit = (e: FormEvent) => { e.preventDefault(); setError(null); save.mutate(); };
  const roles = ROLES[f.instrument] ?? [];
  return (
    <>
      <Breadcrumb items={[{ label: 'Planificación y Control de Gestión', to: '/planificacion' }, { label: 'Accesos por instrumento' }]} />
      <PageTitle>Accesos por instrumento</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        Define quién puede ver y registrar en cada instrumento. El perfil «Administrador/a» tiene acceso completo al instrumento. Los demás perfiles se limitan a los establecimientos o indicadores indicados.
        La persona debe existir y estar activa en la plataforma.
      </p>
      {list.isError && <Alert tone="warning">Solo la administración puede ver y modificar los accesos.</Alert>}
      {list.data && (
        <>
          <Card title="Asignar acceso">
            <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
              <FormField label="RUN de la persona" value={f.run} onChange={(e) => setF({ ...f, run: e.target.value })} required />
              <SelectField label="Instrumento" value={f.instrument} onChange={(e) => setF({ ...f, instrument: e.target.value, role: ROLES[e.target.value][ROLES[e.target.value].length > 1 ? 1 : 0] })}>
                {Object.keys(ROLES).map((k) => <option key={k} value={k}>{INSTRUMENT[k]}</option>)}
              </SelectField>
              <SelectField label="Perfil" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
                {roles.map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}
              </SelectField>
              {f.role !== 'administrador' && <FormField label={f.instrument === 'ADP_EE' ? 'Alcance (RBD separados por coma, o * para todos)' : 'Alcance (códigos de indicador separados por coma, p. ej. FH2027-01, o * para todos)'} value={f.resources} onChange={(e) => setF({ ...f, resources: e.target.value })} />}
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
