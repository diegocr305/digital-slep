import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, FormField, SelectField, TextAreaField } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { PRIORITY_LABEL } from '../TicketsPage';
import { FIELD_TYPE_LABEL, FieldDef, FieldType, VARIABLES } from '../ticketTypes';
import { AdminCategory, AdminQueue } from './adminTypes';

interface EditField extends FieldDef { optionsText: string }
const toEdit = (f: FieldDef): EditField => ({ ...f, optionsText: (f.options ?? []).join(', ') });
const blankField = (): EditField => ({ key: '', label: '', type: 'text', required: true, optionsText: '' });

/** Editor de una categoría: prioridad, plazo propio, grupo, respuesta automática y los campos que pide el formulario. */
function CategoryEditor({ q, c, onSaved, onClose }: { q: AdminQueue; c?: AdminCategory; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = useState(c?.name ?? '');
  const [priority, setPriority] = useState(c?.priority ?? 'MEDIA');
  const [useOwnSla, setUseOwnSla] = useState(c?.useOwnSla ?? false);
  const [slaHours, setSlaHours] = useState(String(c?.slaHours ?? 24));
  const [description, setDescription] = useState(c?.description ?? '');
  const [groupId, setGroupId] = useState(c?.groupId ?? '');
  const [audience, setAudience] = useState<string>(c?.audience ?? 'INTERNO');
  const [autoReply, setAutoReply] = useState(c?.autoReply ?? '');
  const [autoClose, setAutoClose] = useState(c?.autoClose ?? false);
  const [fields, setFields] = useState<EditField[]>((c?.fields ?? []).map(toEdit));
  const [error, setError] = useState('');
  const setField = (i: number, patch: Partial<EditField>) => setFields(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const body = () => ({
    name, priority, useOwnSla, slaHours: Number(slaHours) || 1, description: description || null, groupId: groupId || null, audience, autoReply: autoReply || null, autoClose,
    fields: fields.map(({ optionsText, ...f }) => ({ ...f, help: f.help || undefined, options: f.type === 'select' ? optionsText.split(',').map((s) => s.trim()).filter(Boolean) : undefined })),
  });
  const save = useMutation({
    mutationFn: () => (c ? api(`/ticket-admin/categories/${c.id}`, { method: 'POST', json: body() }) : api('/ticket-admin/categories', { method: 'POST', json: { queueId: q.id, ...body() } })),
    onSuccess: () => { setError(''); onSaved(); onClose(); }, onError: (e) => setError(errorMessage(e)),
  });
  return (
    <form className="mt-2 grid gap-3 rounded border border-[var(--color-border)] p-3" aria-label={c ? `Editar ${c.name}` : 'Nueva categoría'} onSubmit={(e) => { e.preventDefault(); setError(''); save.mutate(); }}>
      <div className="grid gap-3 md:grid-cols-3">
        <FormField label="Nombre de la solicitud" value={name} onChange={(e) => setName(e.target.value)} required />
        <SelectField label="Prioridad" value={priority} onChange={(e) => setPriority(e.target.value)}>{Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
        <SelectField label="Grupo que la atiende" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
          <option value="">Sin grupo (la ve todo el equipo)</option>{q.groups.filter((g) => g.active).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </SelectField>
      </div>
      <SelectField label="Quién puede pedirla" value={audience} onChange={(e) => setAudience(e.target.value)}>
        <option value="INTERNO">Funcionarios del Servicio</option><option value="ESTABLECIMIENTO">Personal de establecimientos</option><option value="AMBOS">Ambos</option>
      </SelectField>
      <TextAreaField label="Explicación para quien solicita (opcional)" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex items-center gap-2"><input type="checkbox" checked={useOwnSla} onChange={(e) => setUseOwnSla(e.target.checked)} /> Plazo propio de esta solicitud</label>
        {useOwnSla && <FormField label="Horas hábiles para resolver" type="number" min={1} value={slaHours} onChange={(e) => setSlaHours(e.target.value)} />}
        {!useOwnSla && <span className="text-sm text-[var(--color-muted)]">Usa el plazo de la política por prioridad ({PRIORITY_LABEL[priority]}).</span>}
      </div>
      <fieldset className="rounded border border-[var(--color-border)] p-3">
        <legend className="px-1 font-semibold">Respuesta automática</legend>
        <TextAreaField label="Texto de la respuesta (vacío: no responde sola)" value={autoReply} onChange={(e) => setAutoReply(e.target.value)} rows={5} hint={`Variables: ${VARIABLES.filter((v) => !v.includes('clave')).join(' ')}`} />
        <label className="flex items-center gap-2"><input type="checkbox" checked={autoClose} onChange={(e) => setAutoClose(e.target.checked)} disabled={!autoReply.trim()} /> Cerrar la solicitud al responder (la persona puede reabrirla)</label>
      </fieldset>
      <fieldset className="rounded border border-[var(--color-border)] p-3">
        <legend className="px-1 font-semibold">Datos que debe completar quien solicita</legend>
        {fields.length === 0 && <p className="text-sm text-[var(--color-muted)]">Sin formulario: la persona solo escribe asunto y descripción.</p>}
        {fields.map((f, i) => (
          <div key={i} className="mb-3 grid gap-2 border-b border-[var(--color-border)] pb-3 md:grid-cols-4">
            <FormField label={`Etiqueta del campo ${i + 1}`} value={f.label} onChange={(e) => setField(i, { label: e.target.value })} />
            <FormField label={`Clave interna ${i + 1}`} value={f.key} onChange={(e) => setField(i, { key: e.target.value })} hint="minúsculas y _ (ej. correo_alternativo)" />
            <SelectField label={`Tipo ${i + 1}`} value={f.type} onChange={(e) => setField(i, { type: e.target.value as FieldType })}>{Object.entries(FIELD_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
            <label className="flex items-center gap-2 self-end pb-2"><input type="checkbox" checked={f.required} onChange={(e) => setField(i, { required: e.target.checked })} /> Obligatorio</label>
            {f.type === 'select' && <div className="md:col-span-2"><FormField label={`Opciones ${i + 1} (separadas por coma)`} value={f.optionsText} onChange={(e) => setField(i, { optionsText: e.target.value })} /></div>}
            <div className={f.type === 'select' ? 'md:col-span-2' : 'md:col-span-3'}><FormField label={`Ayuda ${i + 1} (opcional)`} value={f.help ?? ''} onChange={(e) => setField(i, { help: e.target.value })} /></div>
            <div className="self-end"><Button type="button" variant="secondary" onClick={() => setFields(fields.filter((_, j) => j !== i))} aria-label={`Quitar el campo ${i + 1}`}>Quitar campo</Button></div>
          </div>
        ))}
        <Button type="button" variant="secondary" onClick={() => setFields([...fields, blankField()])}>Agregar campo</Button>
      </fieldset>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex gap-2"><Button type="submit" disabled={save.isPending || name.trim().length < 3}>Guardar</Button><Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button></div>
    </form>
  );
}

export function CategoriesTab({ q, onSaved }: { q: AdminQueue; onSaved: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState('');
  const toggle = useMutation({
    mutationFn: (c: AdminCategory) => api(`/ticket-admin/categories/${c.id}`, { method: 'POST', json: { active: !c.active } }),
    onSuccess: () => { setError(''); onSaved(); }, onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Card title="Tipos de solicitud">
      <p className="mb-3 text-sm text-[var(--color-muted)]">Cada tipo de solicitud tiene su prioridad, el formulario que llena quien solicita y, si corresponde, una respuesta automática. Apagarlo lo oculta sin borrar los tickets que ya existen.</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <ul>
        {q.categories.map((c) => (
          <li key={c.id} className="border-t border-[var(--color-border)] py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-48 flex-1 font-medium">{c.name}{!c.active && <em className="ml-2 text-sm text-[var(--color-muted)]">(apagada)</em>}
                <span className="block text-sm font-normal text-[var(--color-muted)]">{PRIORITY_LABEL[c.priority]} · {c.fields.length} campo(s){c.autoReply ? ` · responde sola${c.autoClose ? ' y cierra' : ''}` : ''}{c.useOwnSla ? ` · plazo propio ${c.slaHours} h` : ''}{c.groupId ? ` · grupo ${q.groups.find((g) => g.id === c.groupId)?.name ?? ''}` : ''}</span>
              </span>
              <Button type="button" variant="secondary" onClick={() => setEditing(editing === c.id ? null : c.id)} aria-label={`Editar ${c.name}`}>Editar</Button>
              <Button type="button" variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(c)} aria-label={`${c.active ? 'Apagar' : 'Encender'} ${c.name}`}>{c.active ? 'Apagar' : 'Encender'}</Button>
            </div>
            {editing === c.id && <CategoryEditor key={c.id} q={q} c={c} onSaved={onSaved} onClose={() => setEditing(null)} />}
          </li>
        ))}
      </ul>
      <div className="mt-3">
        {editing === 'nueva' ? <CategoryEditor q={q} onSaved={onSaved} onClose={() => setEditing(null)} /> : <Button type="button" onClick={() => setEditing('nueva')}>Nuevo tipo de solicitud</Button>}
      </div>
    </Card>
  );
}
