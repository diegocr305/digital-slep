import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, DataTable, EmptyState, FormField, TextAreaField } from '../../../components/ui';
import { TemplateButton } from '../../../components/TemplateButton';
import { api, errorMessage } from '../../../lib/api';
import { DIRECTORIO_TEMPLATE } from '../../../lib/templates';

interface Staff { id: string; run: string; fullName: string; email: string | null; active: boolean; rbd: string; school: string; roleLabel: string; phone: string | null; confirmed: boolean }
interface Counts { creada: number; actualizada: number; sin_cambios: number; error: number }
interface ImportResult { applied: boolean; counts: Counts; rows: { line: number; run: string; status: string; message?: string }[] }
interface DirectorsResult { applied: boolean; total: number; counts: Counts; problems: { rbd: string; school: string; message: string }[] }

const STATUS: Record<string, string> = { creada: 'Se crea', actualizada: 'Se actualiza', sin_cambios: 'Sin cambios', error: 'Con error' };
const EXAMPLE = 'N°;RBD;Establecimiento;Director;RUT;Email Institucional;Celular;Dirección\n1;9001;Escuela de Ejemplo;Ana Ejemplo Pérez;11.111.111-1;ana.ejemplo@slepvalparaiso.cl;911111111;CALLE FICTICIA 100';

/** Personal de establecimientos con acceso a la mesa de ayuda: alta por planilla, directores del directorio y bajas. */
export function SchoolStaffTab() {
  const qc = useQueryClient();
  const [query, setQuery] = useState('');
  const [csv, setCsv] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [dirs, setDirs] = useState<DirectorsResult | null>(null);
  const list = useQuery({ queryKey: ['ticket-admin', 'school-staff', query], queryFn: () => api<Staff[]>(`/ticket-admin/school-staff?query=${encodeURIComponent(query)}`), retry: false });
  const refresh = () => qc.invalidateQueries({ queryKey: ['ticket-admin', 'school-staff'] });
  const imp = useMutation({
    mutationFn: (apply: boolean) => api<ImportResult>('/ticket-admin/school-staff/import', { method: 'POST', json: { csv, apply } }),
    onSuccess: (r) => { setError(''); setResult(r); if (r.applied) refresh(); }, onError: (e) => { setResult(null); setError(errorMessage(e)); },
  });
  const directors = useMutation({
    mutationFn: (apply: boolean) => api<DirectorsResult>('/ticket-admin/school-staff/directors', { method: 'POST', json: { apply } }),
    onSuccess: (r) => { setError(''); setDirs(r); if (r.applied) refresh(); }, onError: (e) => { setDirs(null); setError(errorMessage(e)); },
  });
  const toggle = useMutation({
    mutationFn: (s: Staff) => api(`/ticket-admin/school-staff/${s.id}/active`, { method: 'POST', json: { active: !s.active } }),
    onSuccess: () => { setError(''); refresh(); }, onError: (e) => setError(errorMessage(e)),
  });
  const pending = result && !result.applied;
  return (
    <>
      {error && <Alert tone="danger">{error}</Alert>}
      <Card title="Dar acceso a personal de establecimientos">
        <p className="mb-3 text-sm">
          Cada persona entra con su ClaveÚnica (por su RUN) o con su correo institucional, y solo ve la mesa de ayuda y «Mi establecimiento». Quien ya es funcionario/a no se convierte.
          Puede usar la misma planilla del directorio de establecimientos: cada fila con RBD, Director, RUT, Email Institucional y Celular se habilita, y la fila con «SUBROGANTE» en Dirección queda como director/a subrogante. Descargue la planilla de ejemplo para ver el formato.
        </p>
        <TextAreaField label="Planilla pegada (separada por «;» o «,»)" hint="Columnas: RBD, Director (o nombre) y RUT (obligatorias); Email Institucional, Celular, Cargo y Dirección (opcionales). Puede copiarla desde Excel. Cada persona pertenece a un solo establecimiento." value={csv} onChange={(e) => { setCsv(e.target.value); setResult(null); }} rows={6} placeholder={EXAMPLE} />
        <div className="mt-2 flex flex-wrap gap-2">
          <TemplateButton template={DIRECTORIO_TEMPLATE} />
          <Button type="button" variant="secondary" disabled={csv.trim().length < 10 || imp.isPending} onClick={() => imp.mutate(false)}>Revisar</Button>
          <Button type="button" disabled={!pending || result.counts.error === result.rows.length || imp.isPending} onClick={() => imp.mutate(true)}>Cargar las filas válidas</Button>
        </div>
        {result && (
          <div className="mt-3" role="status">
            <Alert tone={result.counts.error ? 'warning' : 'success'}>
              {result.applied ? 'Carga realizada' : 'Revisión (aún no se guardó nada)'}: {result.counts.creada} nuevas, {result.counts.actualizada} actualizadas, {result.counts.sin_cambios} sin cambios, {result.counts.error} con error.
            </Alert>
            {result.rows.some((r) => r.status === 'error') && (
              <DataTable<{ line: number; run: string; status: string; message?: string }> caption="Filas con error" rows={result.rows.filter((r) => r.status === 'error')} rowKey={(r) => `${r.line}`}
                columns={[{ header: 'Línea', cell: (r) => r.line }, { header: 'RUN', cell: (r) => r.run }, { header: 'Motivo', cell: (r) => r.message ?? STATUS[r.status] }]} />
            )}
          </div>
        )}
      </Card>
      <Card title="Directores del directorio de establecimientos">
        <p className="mb-2 text-sm">Habilita de una vez a los directores vigentes que ya están registrados en Planificación. Revise antes de cargar.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={directors.isPending} onClick={() => directors.mutate(false)}>Revisar directores</Button>
          <Button type="button" disabled={!dirs || dirs.applied || dirs.counts.creada + dirs.counts.actualizada === 0 || directors.isPending} onClick={() => directors.mutate(true)}>Habilitar a los directores</Button>
        </div>
        {dirs && (
          <div className="mt-3" role="status">
            <Alert tone={dirs.counts.error ? 'warning' : 'info'}>
              {dirs.applied ? 'Habilitados' : 'Revisión'}: de {dirs.total} directores, {dirs.counts.creada} se habilitan, {dirs.counts.actualizada} se actualizan, {dirs.counts.sin_cambios} ya estaban, {dirs.counts.error} no se pueden.
            </Alert>
            {dirs.problems.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm">{dirs.problems.map((p) => <li key={p.rbd}>{p.school} (RBD {p.rbd}): {p.message}</li>)}</ul>}
          </div>
        )}
      </Card>
      <Card title="Personal con acceso">
        <FormField label="Buscar por nombre, RUN, establecimiento o RBD" value={query} onChange={(e) => setQuery(e.target.value)} />
        {list.isLoading && <p role="status">Cargando…</p>}
        {list.data && !list.data.length && <EmptyState title="Sin personal habilitado">Cargue una planilla o habilite a los directores.</EmptyState>}
        {!!list.data?.length && (
          <DataTable<Staff> caption="Personal de establecimientos" rows={list.data} rowKey={(s) => s.id} columns={[
            { header: 'Persona', cell: (s) => <><strong>{s.fullName}</strong><span className="block text-sm text-[var(--color-muted)]">{s.run} · {s.email ?? 'sin correo'}</span></> },
            { header: 'Establecimiento', cell: (s) => `${s.school} (${s.rbd})` },
            { header: 'Cargo y teléfono', cell: (s) => `${s.roleLabel}${s.phone ? ` · ${s.phone}` : ''}` },
            { header: 'Estado', cell: (s) => (!s.active ? 'Sin acceso' : s.confirmed ? 'Activo' : 'Falta confirmar datos') },
            { header: 'Acciones', cell: (s) => <Button type="button" variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(s)}>{s.active ? 'Quitar acceso' : 'Dar acceso'}</Button> },
          ]} />
        )}
      </Card>
    </>
  );
}
