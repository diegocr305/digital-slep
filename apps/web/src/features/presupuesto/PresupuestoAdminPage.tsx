import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useState } from 'react';
import { Alert, Breadcrumb, Button, Card, Chip, DataTable, FormField, PageTitle, SelectField, Tabs, TextAreaField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { downloadTextFile, readTextFile } from '../../lib/csvTemplate';

interface Signer { id: string; slot: string; slotLabel: string; userId: string; name: string; userActive: boolean; capacity: string; active: boolean; validFrom: string | null; validTo: string | null }
interface Person { id: string; name: string; position: string | null; unit: string | null }
interface CatalogItem { id: string; code: string; label: string; active: boolean }
const KINDS: Record<string, { label: string; hint: string; sample: string[] }> = {
  PAC: {
    label: 'Plan Anual de Compras', hint: 'Una línea por código: «1132470-5-PC25;Insumos y equipos tecnológicos»',
    sample: ['# Ejemplo de planilla. Una línea por código: código;nombre. Las líneas que empiezan con # se ignoran.', '1132470-5-PC25;Insumos y equipos tecnológicos', '1132471-1-PC25;Materiales de enseñanza y recursos de aprendizaje'],
  },
  IMPUTACION: {
    label: 'Imputaciones presupuestarias', hint: 'Una línea por imputación: «22 04 002;Gastos en recursos de aprendizaje» (subtítulo, ítem, asignación y glosa)',
    sample: ['# Ejemplo de planilla. Una línea por imputación: subtítulo ítem asignación;glosa. Las líneas que empiezan con # se ignoran.', '22 04 002;Gastos en recursos de aprendizaje', '29 07 001;Programas computacionales'],
  },
  LEY: { label: 'Ley de presupuestos', hint: 'Una línea por año: «2026;Ley N°21.796»', sample: ['# Ejemplo de planilla. Una línea por año: año;nombre de la ley. Las líneas que empiezan con # se ignoran.', '2026;Ley N°21.796'] },
};

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

function Signers() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['cdp', 'admin', 'signers'], queryFn: () => api<Signer[]>('/presupuesto/admin/signers') });
  const [person, setPerson] = useState<Person | null>(null);
  const [query, setQuery] = useState('');
  const q = useDebounced(query.trim());
  const found = useQuery({ queryKey: ['cdp', 'admin', 'people', q], enabled: !person && q.length >= 2, queryFn: () => api<Person[]>(`/presupuesto/admin/people?query=${encodeURIComponent(q)}`) });
  const [f, setF] = useState({ slot: 'PRESUPUESTO', capacity: '', validFrom: '', validTo: '' });
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => api('/presupuesto/admin/signers', { method: 'POST', json: { userId: person!.id, slot: f.slot, capacity: f.capacity, validFrom: f.validFrom, validTo: f.validTo } }),
    onSuccess: () => { setError(null); setPerson(null); setQuery(''); setF({ ...f, capacity: '', validFrom: '', validTo: '' }); qc.invalidateQueries({ queryKey: ['cdp'] }); }, onError: (e) => setError(errorMessage(e)),
  });
  const toggle = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => api(`/presupuesto/admin/signers/${id}/active`, { method: 'POST', json: { active } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['cdp'] }), onError: (e) => setError(errorMessage(e)),
  });
  const submit = (e: FormEvent) => { e.preventDefault(); setError(null); if (!person) return setError('Busque y elija a la persona.'); add.mutate(); };
  return (
    <>
      <Card title="Firmantes del CDP">
        <p className="mb-3 text-sm text-[var(--color-muted)]">
          Cada CDP lleva dos firmas: la de Presupuesto y la de la Subdirección de Planificación y Control de Gestión. Una persona puede estar registrada en las dos y en varias calidades
          (por ejemplo, Encargada de Presupuesto y Subdirectora (s)): al firmar, el sistema muestra siempre la calidad con que firma y la deja en el certificado.
          Para una subrogancia, registra al subrogante con su vigencia.
        </p>
        {list.data && <DataTable<Signer> caption="Firmantes registrados" rows={list.data} rowKey={(s) => s.id} columns={[
          { header: 'Persona', cell: (s) => <>{s.name}{!s.userActive && <span className="block text-sm text-[var(--color-danger)]">Inactiva en la plataforma</span>}</> },
          { header: 'Firma de', cell: (s) => s.slotLabel }, { header: 'Calidad', cell: (s) => s.capacity },
          { header: 'Vigencia', cell: (s) => (s.validFrom || s.validTo ? `${s.validFrom ?? '…'} a ${s.validTo ?? '…'}` : 'Sin límite') },
          { header: 'Estado', cell: (s) => (s.active ? 'Habilitado' : 'Deshabilitado') },
          { header: 'Acción', cell: (s) => <Button type="button" variant="secondary" onClick={() => toggle.mutate({ id: s.id, active: !s.active })}>{s.active ? 'Deshabilitar' : 'Habilitar'}</Button> },
        ]} />}
      </Card>
      <Card title="Agregar firmante">
        <form onSubmit={submit} className="grid gap-3 md:grid-cols-2" aria-label="Agregar firmante">
          {person ? (
            <div className="md:col-span-2"><p className="mb-1 font-semibold">Persona</p><Chip label={`Cambiar persona ${person.name}`} onRemove={() => setPerson(null)}>{person.name}{person.unit ? ` · ${person.unit}` : ''}</Chip></div>
          ) : (
            <div className="md:col-span-2">
              <FormField label="Buscar persona (nombre o correo)" value={query} onChange={(e) => setQuery(e.target.value)} hint="Escriba al menos 2 letras. Solo aparecen personas activas." />
              {found.data && found.data.length > 0 && (
                <ul className="mt-2 divide-y rounded border" aria-label="Resultados de la búsqueda">
                  {found.data.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 p-2">
                      <span>{p.name}<span className="block text-sm text-[var(--color-muted)]">{[p.position, p.unit].filter(Boolean).join(' · ')}</span></span>
                      <Button type="button" variant="secondary" aria-label={`Elegir a ${p.name}`} onClick={() => setPerson(p)}>Elegir</Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <SelectField label="Firma de" value={f.slot} onChange={(e) => setF({ ...f, slot: e.target.value })}>
            <option value="PRESUPUESTO">Presupuesto</option><option value="SUBDIRECCION">Subdirección de Planificación y Control de Gestión</option>
          </SelectField>
          <FormField label="Calidad con que firma" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} required hint="Como debe aparecer en el certificado, por ejemplo: Subdirectora de PyCG (s)" />
          <FormField label="Vigente desde (opcional)" type="date" value={f.validFrom} onChange={(e) => setF({ ...f, validFrom: e.target.value })} />
          <FormField label="Vigente hasta (opcional)" type="date" value={f.validTo} onChange={(e) => setF({ ...f, validTo: e.target.value })} />
          <div className="md:col-span-2"><Button type="submit" disabled={add.isPending}>Agregar firmante</Button></div>
        </form>
        {error && <Alert tone="danger">{error}</Alert>}
      </Card>
    </>
  );
}

function Catalogs() {
  const qc = useQueryClient();
  const [kind, setKind] = useState('LEY');
  const [text, setText] = useState('');
  const [replace, setReplace] = useState(false);
  const [preview, setPreview] = useState<{ summary: Record<string, number>; errors: string[]; applied: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['cdp', 'admin', 'catalog', kind], queryFn: () => api<CatalogItem[]>(`/presupuesto/admin/catalog/${kind}`) });
  const run = useMutation({
    mutationFn: (dryRun: boolean) => api<{ summary: Record<string, number>; errors: string[]; applied: boolean }>('/presupuesto/admin/catalog-import', { method: 'POST', json: { kind, text, replace, dryRun } }),
    onSuccess: (r) => { setError(null); setPreview(r); if (r.applied) { setText(''); qc.invalidateQueries({ queryKey: ['cdp'] }); } }, onError: (e) => setError(errorMessage(e)),
  });
  const toggle = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => api(`/presupuesto/admin/catalog-items/${id}/active`, { method: 'POST', json: { active } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['cdp'] }), onError: (e) => setError(errorMessage(e)),
  });
  return (
    <>
      <Card title="Cargar o actualizar un catálogo">
        <SelectField label="Catálogo" value={kind} onChange={(e) => { setKind(e.target.value); setPreview(null); }}>
          {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </SelectField>
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <Button type="button" variant="secondary" onClick={() => downloadTextFile(`ejemplo-catalogo-${kind.toLowerCase()}.csv`, `${KINDS[kind].sample.join('\r\n')}\r\n`)}>Descargar planilla de ejemplo</Button>
          <div>
            <label htmlFor="catalog-file" className="block text-sm font-semibold">Cargar desde archivo (.csv o .txt)</label>
            <input id="catalog-file" type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => { const f = e.target.files?.[0]; if (f) readTextFile(f).then((t) => { setText(t); setPreview(null); setError(null); }).catch(() => setError('No se pudo leer el archivo.')); e.target.value = ''; }} />
          </div>
        </div>
        <TextAreaField label="Datos" value={text} onChange={(e) => { setText(e.target.value); setPreview(null); }} hint={KINDS[kind].hint} rows={6} />
        <label className="mb-3 flex items-center gap-2"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Desactivar lo que no venga en este texto</label>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" disabled={!text.trim() || run.isPending} onClick={() => run.mutate(true)}>Vista previa</Button>
          <Button type="button" disabled={!text.trim() || !preview || preview.errors.length > 0 || run.isPending} onClick={() => run.mutate(false)}>Importar</Button>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        {preview && (
          <Alert tone={preview.errors.length ? 'danger' : 'info'} title={preview.applied ? 'Catálogo actualizado' : 'Vista previa'}>
            {preview.summary.entries} registros: {preview.summary.crear} por crear, {preview.summary.actualizar} por actualizar{preview.summary.desactivar ? `, ${preview.summary.desactivar} por desactivar` : ''}.
            {preview.errors.length > 0 && <ul className="mt-1 list-disc pl-5">{preview.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          </Alert>
        )}
      </Card>
      <Card title={`Vigentes: ${KINDS[kind].label}`}>
        {list.data && <DataTable<CatalogItem> caption={`Catálogo ${KINDS[kind].label}`} rows={list.data} rowKey={(c) => c.id} columns={[
          { header: 'Código', cell: (c) => c.code }, { header: 'Nombre', cell: (c) => c.label }, { header: 'Estado', cell: (c) => (c.active ? 'Vigente' : 'Inactivo') },
          { header: 'Acción', cell: (c) => <Button type="button" variant="secondary" onClick={() => toggle.mutate({ id: c.id, active: !c.active })}>{c.active ? 'Desactivar' : 'Activar'}</Button> },
        ]} />}
      </Card>
    </>
  );
}

export function PresupuestoAdminPage() {
  const [tab, setTab] = useState<'firmantes' | 'catalogos'>('firmantes');
  return (
    <>
      <Breadcrumb items={[{ label: 'Presupuesto' }, { label: 'Administrar Presupuesto' }]} />
      <PageTitle>Administrar Presupuesto</PageTitle>
      <Tabs label="Administración de Presupuesto" value={tab} onChange={setTab} tabs={[{ id: 'firmantes', label: 'Firmantes del CDP' }, { id: 'catalogos', label: 'Catálogos' }]} />
      {tab === 'firmantes' ? <Signers /> : <Catalogs />}
    </>
  );
}
