import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ITEM_CONDITIONS, TECH_CLASSIFICATIONS, TECH_CLASSIFICATION_LABEL, TechClassification } from '@slep/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, EmptyState, FormField, PageTitle, SelectField, TextAreaField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';

interface UserHit { id: string; run: string; fullName: string; position?: string | null }
interface Asset { id: string; category: string; brand?: string | null; model?: string | null; serial?: string | null; inventoryNumber?: string | null }
interface ReturnLine { include: boolean; condition: string; detail: string; missing: boolean }

const CONDITION_LABEL: Record<string, string> = { N: 'N - Nuevo', U: 'U - Usado', R: 'R - Reacondicionado', D: 'D - Defectuoso' };

/** Recepción física (REX 5339/2026 punto 5.3). Crea un movimiento de DEVOLUCIÓN en borrador con los equipos asignados. */
function NewReturn() {
  const nav = useNavigate();
  const [query, setQuery] = useState('');
  const [person, setPerson] = useState<UserHit | null>(null);
  const [lines, setLines] = useState<Record<string, ReturnLine>>({});
  const [observations, setObservations] = useState('');
  const [error, setError] = useState<string | null>(null);

  const hits = useQuery({
    queryKey: ['users-search', query], enabled: query.trim().length >= 3 && !person,
    queryFn: () => api<UserHit[]>(`/users?query=${encodeURIComponent(query.trim())}`),
  });
  const assets = useQuery({
    queryKey: ['custody', person?.id], enabled: !!person,
    queryFn: async () => {
      const r = await api<{ data: Asset[] }>(`/assets?custodianId=${person!.id}&pageSize=100`);
      setLines(Object.fromEntries(r.data.map((a) => [a.id, { include: true, condition: 'U', detail: '', missing: false }])));
      return r.data;
    },
  });
  const create = useMutation({
    mutationFn: () => {
      const items = (assets.data ?? []).filter((a) => lines[a.id]?.include).map((a) => {
        const l = lines[a.id];
        return {
          assetId: a.id, description: a.category, brandModel: [a.brand, a.model].filter(Boolean).join(' '),
          serialOrInventory: [a.serial, a.inventoryNumber].filter(Boolean).join(' / '),
          condition: l.condition, conditionDetail: l.detail || undefined, missing: l.missing,
        };
      });
      return api<{ id: string }>('/movements', {
        method: 'POST', headers: { 'Idempotency-Key': crypto.randomUUID() },
        json: { type: 'DEVOLUCION', recipientRun: person!.run, items, observations: observations || undefined },
      });
    },
    onSuccess: (m) => nav(`/equipamiento/movimientos/${m.id}`),
    onError: (e) => setError(errorMessage(e)),
  });
  const set = (id: string, patch: Partial<ReturnLine>) => setLines((s) => ({ ...s, [id]: { ...s[id], ...patch } }));

  return (
    <Card title="1. Recepción de equipos">
      {!person ? (
        <>
          <FormField label="Buscar funcionario por nombre o RUN" type="search" value={query} onChange={(e) => setQuery(e.target.value)} hint="Escribe al menos 3 caracteres" />
          {hits.data && (hits.data.length ? (
            <ul className="divide-y divide-[var(--color-border)] rounded border border-[var(--color-border)]">
              {hits.data.map((u) => (
                <li key={u.id}>
                  <button className="block min-h-[var(--target-min)] w-full px-3 py-2 text-left hover:bg-[#f3f5f8]" onClick={() => setPerson(u)}>
                    <span className="font-medium">{u.fullName}</span> <span className="text-sm text-[var(--color-muted)]">{u.run} · {u.position ?? ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-[var(--color-muted)]">Sin resultados.</p>)}
        </>
      ) : (
        <>
          <p className="mb-3">
            <span className="font-semibold">{person.fullName}</span> ({person.run}){' '}
            <button className="underline" onClick={() => { setPerson(null); setLines({}); }}>Cambiar</button>
          </p>
          {assets.isLoading && <p role="status">Buscando equipos asignados…</p>}
          {assets.data && !assets.data.length && <EmptyState title="No tiene equipos asignados en el registro" />}
          {assets.data && assets.data.length > 0 && (
            <form onSubmit={(e) => { e.preventDefault(); setError(null); create.mutate(); }}>
              <p className="mb-2 text-sm text-[var(--color-muted)]">Verifica cada equipo: tipo, marca, modelo, serie, estado físico, pantalla, carcasa, teclado, puertos, cargador y accesorios.</p>
              {assets.data.map((a) => {
                const l = lines[a.id];
                if (!l) return null;
                return (
                  <fieldset key={a.id} className="mb-3 rounded border border-[var(--color-border)] p-3">
                    <legend className="px-1 font-semibold">{a.category} {a.brand} {a.model} · Serie {a.serial ?? '—'} · Inv. {a.inventoryNumber ?? '—'}</legend>
                    <label className="mb-2 flex min-h-[var(--target-min)] items-center gap-2">
                      <input type="checkbox" checked={l.include} onChange={(e) => set(a.id, { include: e.target.checked })} /> Incluir en esta acta
                    </label>
                    {l.include && (
                      <>
                        <label className="mb-2 flex min-h-[var(--target-min)] items-center gap-2">
                          <input type="checkbox" checked={l.missing} onChange={(e) => set(a.id, { missing: e.target.checked })} /> No fue devuelto (queda pendiente y se crea tarea de seguimiento)
                        </label>
                        {!l.missing && (
                          <div className="grid gap-x-4 sm:grid-cols-2">
                            <SelectField label="Estado" value={l.condition} onChange={(e) => set(a.id, { condition: e.target.value })}>
                              {ITEM_CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}
                            </SelectField>
                            {l.condition === 'D' && <FormField label="Detalle del defecto" value={l.detail} onChange={(e) => set(a.id, { detail: e.target.value })} />}
                          </div>
                        )}
                      </>
                    )}
                  </fieldset>
                );
              })}
              <TextAreaField label="Observaciones (excepciones, entrega por un tercero, nueva fecha comprometida, etc.)" value={observations} onChange={(e) => setObservations(e.target.value)} />
              {error && <Alert tone="danger">{error}</Alert>}
              <Button type="submit" disabled={create.isPending}>Crear borrador de acta de devolución</Button>
            </form>
          )}
        </>
      )}
    </Card>
  );
}

const CHECKLIST: [string, string][] = [
  ['funcionamiento', 'Funcionamiento general'], ['almacenamiento', 'Almacenamiento'], ['bateria', 'Batería'], ['conectividad', 'Conectividad'],
  ['puertos', 'Puertos'], ['perifericos', 'Periféricos'], ['estado_fisico', 'Estado físico'], ['bloqueos_admin', 'Bloqueos de administración'],
  ['respaldo_info', 'Información institucional verificada con la jefatura y respaldada si correspondía (5.5)'],
];

/** Revisión técnica posterior (REX 5339/2026 punto 5.4), separada de la recepción física. */
function TechnicalReview() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['assets', 'EN_REVISION'], queryFn: () => api<{ data: Asset[] }>('/assets?status=EN_REVISION&pageSize=100') });
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<{ classification: TechClassification; checklist: Record<string, boolean>; observations: string }>({ classification: 'OPERATIVO', checklist: {}, observations: '' });
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const save = useMutation({
    mutationFn: (assetId: string) => api(`/assets/${assetId}/technical-inspections`, { method: 'POST', json: { ...form, observations: form.observations || undefined } }),
    onSuccess: () => {
      setMsg({ tone: 'success', text: `Revisión registrada: ${TECH_CLASSIFICATION_LABEL[form.classification]}.` });
      setOpen(null);
      qc.invalidateQueries({ queryKey: ['assets'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });

  return (
    <Card title="2. Revisión técnica posterior">
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {q.data && !q.data.data.length && <EmptyState title="No hay equipos esperando revisión técnica" />}
      <ul className="divide-y divide-[var(--color-border)]">
        {q.data?.data.map((a) => (
          <li key={a.id} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span><span className="font-medium">{a.category} {a.brand} {a.model}</span> <span className="text-sm text-[var(--color-muted)]">Serie {a.serial ?? '—'}</span></span>
              {open !== a.id && <Button variant="secondary" onClick={() => { setOpen(a.id); setMsg(null); setForm({ classification: 'OPERATIVO', checklist: {}, observations: '' }); }}>Registrar revisión</Button>}
            </div>
            {open === a.id && (
              <form className="mt-3 rounded border border-[var(--color-border)] p-3" onSubmit={(e) => { e.preventDefault(); save.mutate(a.id); }}>
                <fieldset className="mb-3">
                  <legend className="mb-1 text-sm font-semibold">Aspectos revisados</legend>
                  <div className="grid gap-1 sm:grid-cols-2">
                    {CHECKLIST.map(([k, label]) => (
                      <label key={k} className="flex min-h-[var(--target-min)] items-center gap-2">
                        <input type="checkbox" checked={!!form.checklist[k]} onChange={(e) => setForm((f) => ({ ...f, checklist: { ...f.checklist, [k]: e.target.checked } }))} /> {label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <SelectField label="Clasificación" value={form.classification} onChange={(e) => setForm((f) => ({ ...f, classification: e.target.value as TechClassification }))}>
                  {TECH_CLASSIFICATIONS.map((c) => <option key={c} value={c}>{TECH_CLASSIFICATION_LABEL[c]}</option>)}
                </SelectField>
                <TextAreaField label="Observaciones" value={form.observations} onChange={(e) => setForm((f) => ({ ...f, observations: e.target.value }))} />
                <div className="flex gap-2">
                  <Button type="submit" disabled={save.isPending}>Guardar revisión</Button>
                  <Button type="button" variant="secondary" onClick={() => setOpen(null)}>Cancelar</Button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function ReturnsPage() {
  return (
    <>
      <Breadcrumb items={[{ label: 'Equipamiento', to: '/equipamiento' }, { label: 'Devoluciones' }]} />
      <PageTitle>Devoluciones</PageTitle>
      <NewReturn />
      <TechnicalReview />
    </>
  );
}
