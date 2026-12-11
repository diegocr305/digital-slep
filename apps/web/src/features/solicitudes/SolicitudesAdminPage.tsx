import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Button, Card, Chip, FormField, PageTitle, SelectField, TextAreaField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { EditField, FieldsEditor, fromEditFields, toEditFields } from './FormFields';
import { AdminType, fmtDate } from './types';

interface Person { id: string; fullName: string; position: string | null }
interface StepDraft { label: string; users: { id: string; name: string }[] }
const AUDIENCE: Record<string, string> = { ESTABLECIMIENTO: 'Personal de establecimientos', INTERNO: 'Funcionarios del Servicio', AMBOS: 'Ambos' };
const VARIABLES = '{{solicitud}} {{establecimiento}} {{rbd}} {{fecha}} {{datos.clave_del_campo}}';

/** Busca personas del Servicio y las agrega a un paso de revisión. */
function ReviewerPicker({ label, onPick }: { label: string; onPick: (p: Person) => void }) {
  const [q, setQ] = useState('');
  const found = useQuery({ queryKey: ['solicitudes-admin', 'people', q], queryFn: () => api<Person[]>(`/solicitudes-admin/people?query=${encodeURIComponent(q)}`), enabled: q.trim().length >= 2, retry: false });
  return (
    <div className="grid gap-1">
      <FormField label={label} value={q} onChange={(e) => setQ(e.target.value)} hint="Escriba al menos 2 letras del nombre o el RUN." />
      {!!found.data?.length && (
        <SelectField label={`Resultados para «${q}»`} value="" onChange={(e) => { const p = found.data!.find((x) => x.id === e.target.value); if (p) { onPick(p); setQ(''); } }}>
          <option value="">Seleccione</option>
          {found.data.map((p) => <option key={p.id} value={p.id}>{p.fullName}{p.position ? ` · ${p.position}` : ''}</option>)}
        </SelectField>
      )}
    </div>
  );
}

function TypeEditor({ t, onClose, onSaved }: { t: AdminType; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(t.name);
  const [description, setDescription] = useState(t.description ?? '');
  const [audience, setAudience] = useState<string>(t.audience);
  const [responseDays, setResponseDays] = useState(String(t.responseDays));
  const [fields, setFields] = useState<EditField[]>(toEditFields(t.fields));
  const [steps, setSteps] = useState<StepDraft[]>(t.steps.map((s) => ({ label: s.label, users: s.users.map((u) => ({ id: u.id, name: u.name })) })));
  const [windows, setWindows] = useState(t.windows);
  const [letterTo, setLetterTo] = useState(t.letterTo ?? '');
  const [letterBody, setLetterBody] = useState(t.letterBody ?? '');
  const [active, setActive] = useState(t.active);
  const [error, setError] = useState('');
  const setStep = (i: number, patch: Partial<StepDraft>) => setSteps(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const save = useMutation({
    mutationFn: () => api(`/solicitudes-admin/types/${t.id}`, {
      method: 'POST',
      json: {
        name, description: description || null, audience, responseDays: Number(responseDays) || 5, fields: fromEditFields(fields), windows,
        steps: steps.filter((s) => s.users.length).map((s) => ({ label: s.label, userIds: s.users.map((u) => u.id) })), letterTo: letterTo || null, letterBody: letterBody || null, active,
      },
    }),
    onSuccess: () => { setError(''); onSaved(); onClose(); }, onError: (e) => setError(errorMessage(e)),
  });
  return (
    <form className="mt-2 grid gap-3 rounded border border-[var(--color-border)] p-3" aria-label={`Editar ${t.name}`} onSubmit={(e) => { e.preventDefault(); setError(''); save.mutate(); }}>
      <div className="grid gap-3 md:grid-cols-3">
        <FormField label="Nombre del trámite" value={name} onChange={(e) => setName(e.target.value)} required />
        <SelectField label="Quién puede pedirlo" value={audience} onChange={(e) => setAudience(e.target.value)}>{Object.entries(AUDIENCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
        <FormField label="Días hábiles para responder" type="number" min={1} max={60} value={responseDays} onChange={(e) => setResponseDays(e.target.value)} />
      </div>
      <TextAreaField label="Explicación para quien solicita" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
      <FieldsEditor fields={fields} onChange={setFields} />
      <fieldset className="rounded border border-[var(--color-border)] p-3">
        <legend className="px-1 font-semibold">Quién revisa (en orden)</legend>
        {steps.length === 0 && <p className="text-sm text-[var(--color-muted)]">Sin pasos: el trámite no se puede encender.</p>}
        {steps.map((s, i) => (
          <div key={i} className="mb-3 grid gap-2 border-b border-[var(--color-border)] pb-3 md:grid-cols-2">
            <FormField label={`Nombre del paso ${i + 1}`} value={s.label} onChange={(e) => setStep(i, { label: e.target.value })} />
            <ReviewerPicker label={`Agregar revisor al paso ${i + 1}`} onPick={(p) => !s.users.some((u) => u.id === p.id) && setStep(i, { users: [...s.users, { id: p.id, name: p.fullName }] })} />
            <div className="md:col-span-2 flex flex-wrap items-center gap-2">
              {s.users.map((u) => <Chip key={u.id} label={`Quitar a ${u.name}`} onRemove={() => setStep(i, { users: s.users.filter((x) => x.id !== u.id) })}>{u.name}</Chip>)}
              <span className="text-sm text-[var(--color-muted)]">Resuelve cualquiera de ellos, o quien lo subrogue.</span>
              <Button type="button" variant="secondary" onClick={() => setSteps(steps.filter((_, j) => j !== i))} aria-label={`Quitar el paso ${i + 1}`}>Quitar paso</Button>
            </div>
          </div>
        ))}
        <Button type="button" variant="secondary" onClick={() => setSteps([...steps, { label: '', users: [] }])}>Agregar paso</Button>
      </fieldset>
      <fieldset className="rounded border border-[var(--color-border)] p-3">
        <legend className="px-1 font-semibold">Períodos en que se puede pedir</legend>
        <p className="mb-2 text-sm text-[var(--color-muted)]">Sin períodos, se puede pedir siempre.</p>
        {windows.map((w, i) => (
          <div key={i} className="mb-2 flex flex-wrap items-end gap-2">
            <FormField label={`Desde ${i + 1}`} type="date" value={w.from} onChange={(e) => setWindows(windows.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} />
            <FormField label={`Hasta ${i + 1}`} type="date" value={w.to} onChange={(e) => setWindows(windows.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} />
            <Button type="button" variant="secondary" onClick={() => setWindows(windows.filter((_, j) => j !== i))} aria-label={`Quitar el período ${i + 1}`}>Quitar</Button>
          </div>
        ))}
        <Button type="button" variant="secondary" onClick={() => setWindows([...windows, { from: '', to: '' }])}>Agregar período</Button>
      </fieldset>
      <fieldset className="rounded border border-[var(--color-border)] p-3">
        <legend className="px-1 font-semibold">Carta de término (opcional)</legend>
        <FormField label="Destinatario" value={letterTo} onChange={(e) => setLetterTo(e.target.value)} />
        <TextAreaField label="Texto de la carta (vacío: la solicitud se cierra al aprobarse)" value={letterBody} onChange={(e) => setLetterBody(e.target.value)} rows={8} hint={`Variables: ${VARIABLES}. Separe los párrafos con una línea en blanco.`} />
      </fieldset>
      <label className="flex items-center gap-2"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Trámite encendido (visible para quien puede pedirlo)</label>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex gap-2"><Button type="submit" disabled={save.isPending || name.trim().length < 3}>Guardar</Button><Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button></div>
    </form>
  );
}

/** Administración de los trámites del motor de solicitudes. */
export function SolicitudesAdminPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const types = useQuery({ queryKey: ['solicitudes-admin', 'types'], queryFn: () => api<AdminType[]>('/solicitudes-admin/types') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['solicitudes-admin'] });
  const defaults = useMutation({
    mutationFn: () => api<{ created: number }>('/solicitudes-admin/defaults', { method: 'POST', json: {} }),
    onSuccess: (r) => { setMsg({ tone: 'success', text: r.created ? `Se cargaron ${r.created} trámites sugeridos. Quedan apagados: defina quién revisa y enciéndalos.` : 'Ya estaban todos los trámites sugeridos.' }); refresh(); },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'Solicitudes', to: '/solicitudes' }, { label: 'Administrar' }]} />
      <PageTitle actions={<Button type="button" variant="secondary" disabled={defaults.isPending} onClick={() => defaults.mutate()}>Cargar trámites sugeridos</Button>}>Administrar solicitudes</PageTitle>
      <p className="mb-3 max-w-3xl text-[var(--color-muted)]">Cada trámite define su formulario, quién lo revisa, los períodos en que se puede pedir y la carta de término. Los sugeridos son borradores: confirme los campos con el área antes de encenderlos.</p>
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      {types.isError && <Alert tone="danger">{errorMessage(types.error)}</Alert>}
      <div className="grid gap-3">
        {types.data?.map((t) => (
          <Card key={t.id} title={<>{t.name} <span className="text-sm font-normal text-[var(--color-muted)]">· {t.code}</span></>}>
            <p className="text-sm">
              {t.active ? <strong>Encendido</strong> : <strong>Apagado</strong>} · {AUDIENCE[t.audience]} · {t.fields.length} campos · {t.responseDays} días hábiles · {t.requests} solicitudes
              {t.windows.length ? ` · períodos: ${t.windows.map((w) => `${fmtDate(w.from)} a ${fmtDate(w.to)}`).join(', ')}` : ' · se puede pedir siempre'}
            </p>
            <p className="text-sm text-[var(--color-muted)]">{t.steps.length ? t.steps.map((s) => `${s.label}: ${s.users.map((u) => u.name).join(', ')}`).join(' → ') : 'Sin revisores definidos.'}</p>
            <div className="mt-2"><Button type="button" variant="secondary" onClick={() => setEditing(editing === t.id ? null : t.id)} aria-label={`Editar ${t.name}`}>Editar</Button></div>
            {editing === t.id && <TypeEditor key={t.id + JSON.stringify(t.steps)} t={t} onClose={() => setEditing(null)} onSaved={refresh} />}
          </Card>
        ))}
      </div>
    </>
  );
}
