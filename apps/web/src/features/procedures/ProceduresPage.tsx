import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Card, DataTable, FormField, PageTitle, SelectField, StatCard } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';

interface Item { id: string; code: string; name: string; kind: string; area: string; volume: number; pattern: string; wave: string; system: string | null; note: string | null; status: string; dimensions: Record<string, unknown> }
interface Listing { canEdit: boolean; total: number; waves: { wave: string; procedures: number; volume: number; ready: number }[]; areas: { value: string; count: number }[]; patterns: { value: string; count: number }[]; items: Item[] }

export const WAVE_LABEL: Record<string, string> = { HECHO: 'Ya cubierto', V1: 'Versión 1', V2: 'Versión 2', V3: 'Versión 3', EXTERNO: 'Sistema externo' };
export const PATTERN_LABEL: Record<string, string> = {
  SOLICITUD_APROBACION: 'Solicitud con aprobación', SOLICITUD_ESTABLECIMIENTO: 'Solicitud desde el establecimiento', TICKETS: 'Solicitud con seguimiento (mesa)', EXPEDIENTE_JURIDICO: 'Expediente jurídico',
  PLANIFICACION: 'Proceso de planificación', INTERNO: 'Proceso interno', ORGANO_COLEGIADO: 'Órgano colegiado', CIUDADANIA: 'Atención a la ciudadanía', EXTERNO: 'Sistema externo',
};
export const STATUS_LABEL: Record<string, string> = { PENDIENTE: 'Pendiente', EN_CURSO: 'En curso', LISTO: 'Listo' };
const nf = new Intl.NumberFormat('es-CL');

/** Catálogo de procedimientos del diagnóstico CPAT con su ola de digitalización. La administración corrige la clasificación y carga el catálogo. */
export function ProceduresPage() {
  const qc = useQueryClient();
  const [wave, setWave] = useState('');
  const [area, setArea] = useState('');
  const [query, setQuery] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const qs = new URLSearchParams({ ...(wave && { wave }), ...(area && { area }), ...(query.trim() && { query: query.trim() }) }).toString();
  const list = useQuery({ queryKey: ['procedures', qs], queryFn: () => api<Listing>(`/procedures${qs ? `?${qs}` : ''}`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['procedures'] });
  const update = useMutation({
    mutationFn: (v: { id: string; body: object }) => api(`/procedures/${v.id}`, { method: 'POST', json: v.body }),
    onSuccess: () => { setMsg(null); refresh(); }, onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const load = useMutation({
    mutationFn: async (file: File) => api<{ created: number; updated: number }>('/procedures/import', { method: 'POST', json: JSON.parse(await file.text()) }),
    onSuccess: (r) => { setMsg({ tone: 'success', text: `Catálogo cargado: ${r.created} nuevos y ${r.updated} actualizados. La ola, el estado y las notas que ya editó no se tocan.` }); refresh(); },
    onError: (e) => setMsg({ tone: 'danger', text: e instanceof SyntaxError ? 'El archivo no es un JSON válido.' : errorMessage(e) }),
  });
  const d = list.data;
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'Catálogo de procedimientos' }]} />
      <PageTitle>Catálogo de procedimientos</PageTitle>
      <p className="mb-3 max-w-3xl text-[var(--color-muted)]">
        Procedimientos del Servicio según el diagnóstico CPAT, con su patrón de flujo y la versión en que se digitalizan. Lo que ya resuelve un sistema externo (compras, finanzas, DOC Digital) no se reconstruye.
      </p>
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      {list.isError && <Alert tone="danger">{errorMessage(list.error)}</Alert>}
      {d && (
        <div className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {d.waves.map((w) => <StatCard key={w.wave} label={`${WAVE_LABEL[w.wave]} · ${nf.format(w.volume)} trámites al año`} value={w.wave === 'EXTERNO' || w.wave === 'HECHO' ? w.procedures : `${w.ready}/${w.procedures}`} />)}
          </div>
          <Card title="Procedimientos">
            <div className="mb-3 grid gap-3 sm:grid-cols-3">
              <FormField label="Buscar por nombre o código" value={query} onChange={(e) => setQuery(e.target.value)} />
              <SelectField label="Versión" value={wave} onChange={(e) => setWave(e.target.value)}>
                <option value="">Todas</option>
                {Object.entries(WAVE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </SelectField>
              <SelectField label="Área responsable" value={area} onChange={(e) => setArea(e.target.value)}>
                <option value="">Todas</option>
                {d.areas.map((a) => <option key={a.value} value={a.value}>{a.value} ({a.count})</option>)}
              </SelectField>
            </div>
            <DataTable<Item> caption="Procedimientos" rows={d.items} rowKey={(i) => i.id} columns={[
              { header: 'Procedimiento', cell: (i) => <><strong>{i.name}</strong><span className="block text-sm text-[var(--color-muted)]">{i.area}</span></> },
              { header: 'Trámites al año', cell: (i) => nf.format(i.volume) },
              { header: 'Patrón', cell: (i) => PATTERN_LABEL[i.pattern] ?? i.pattern },
              { header: 'Dónde se atiende', cell: (i) => <>{i.system ?? '—'}{i.note && <span className="block text-sm text-[var(--color-muted)]">{i.note}</span>}</> },
              {
                header: 'Versión', cell: (i) => (d.canEdit
                  ? <select className="field-control" aria-label={`Versión de ${i.name}`} value={i.wave} disabled={update.isPending} onChange={(e) => update.mutate({ id: i.id, body: { wave: e.target.value } })}>{Object.entries(WAVE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  : WAVE_LABEL[i.wave]),
              },
              {
                header: 'Estado', cell: (i) => (i.wave === 'EXTERNO' ? '—' : d.canEdit
                  ? <select className="field-control" aria-label={`Estado de ${i.name}`} value={i.status} disabled={update.isPending} onChange={(e) => update.mutate({ id: i.id, body: { status: e.target.value } })}>{Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  : STATUS_LABEL[i.status]),
              },
            ]} />
          </Card>
          {d.canEdit && (
            <Card title="Cargar o actualizar el catálogo">
              <p className="mb-2 text-sm text-[var(--color-muted)]">Archivo JSON preparado con <code>tools/etl/cpat-catalogo.cjs</code>. Repetir la carga actualiza nombre, área, dimensiones y volumen; no pisa la versión, el estado ni las notas que ya se editaron.</p>
              <label className="block text-sm font-semibold" htmlFor="proc-file">Archivo del catálogo (.json)</label>
              <input id="proc-file" type="file" accept=".json,application/json" disabled={load.isPending} onChange={(e) => { const f = e.target.files?.[0]; if (f) load.mutate(f); e.target.value = ''; }} />
            </Card>
          )}
        </div>
      )}
    </>
  );
}
