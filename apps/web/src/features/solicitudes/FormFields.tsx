import { Button, FormField, SelectField, TextAreaField } from '../../components/ui';
import { FIELD_TYPE_LABEL, FieldDef, FieldType } from '../tickets/ticketTypes';

/** Un campo del formulario de un trámite, según su tipo. */
export function DynamicField({ f, value, onChange, schools, error }: { f: FieldDef; value: string; onChange: (v: string) => void; schools: { rbd: string; name: string }[]; error?: string }) {
  const common = { label: f.label + (f.required ? '' : ' (opcional)'), hint: f.help, error, required: f.required, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  if (f.type === 'longtext') return <TextAreaField {...common} rows={5} />;
  if (f.type === 'select') return <SelectField {...common}><option value="">Seleccione</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</SelectField>;
  if (f.type === 'school') return <SelectField {...common}><option value="">Seleccione</option>{schools.map((s) => <option key={s.rbd} value={s.rbd}>{s.name} (RBD {s.rbd})</option>)}</SelectField>;
  return <FormField {...common} type={f.type === 'date' ? 'date' : f.type === 'email' ? 'email' : 'text'} />;
}

export interface EditField extends FieldDef { optionsText: string }
export const toEditFields = (fields: FieldDef[]): EditField[] => fields.map((f) => ({ ...f, optionsText: (f.options ?? []).join(', ') }));
export const fromEditFields = (fields: EditField[]): FieldDef[] =>
  fields.map(({ optionsText, ...f }) => ({ ...f, help: f.help || undefined, options: f.type === 'select' ? optionsText.split(',').map((s) => s.trim()).filter(Boolean) : undefined }));
const blank = (): EditField => ({ key: '', label: '', type: 'text', required: true, optionsText: '' });

/** Editor de los campos de un formulario (administración). */
export function FieldsEditor({ fields, onChange }: { fields: EditField[]; onChange: (f: EditField[]) => void }) {
  const set = (i: number, patch: Partial<EditField>) => onChange(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  return (
    <fieldset className="rounded border border-[var(--color-border)] p-3">
      <legend className="px-1 font-semibold">Datos que debe completar quien solicita</legend>
      {fields.length === 0 && <p className="text-sm text-[var(--color-muted)]">Sin campos: el trámite no pide datos.</p>}
      {fields.map((f, i) => (
        <div key={i} className="mb-3 grid gap-2 border-b border-[var(--color-border)] pb-3 md:grid-cols-4">
          <FormField label={`Etiqueta del campo ${i + 1}`} value={f.label} onChange={(e) => set(i, { label: e.target.value })} />
          <FormField label={`Clave interna ${i + 1}`} value={f.key} onChange={(e) => set(i, { key: e.target.value })} hint="minúsculas y _ (ej. fecha_salida)" />
          <SelectField label={`Tipo ${i + 1}`} value={f.type} onChange={(e) => set(i, { type: e.target.value as FieldType })}>{Object.entries(FIELD_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
          <label className="flex items-center gap-2 self-end pb-2"><input type="checkbox" checked={f.required} onChange={(e) => set(i, { required: e.target.checked })} /> Obligatorio</label>
          {f.type === 'select' && <div className="md:col-span-2"><FormField label={`Opciones ${i + 1} (separadas por coma)`} value={f.optionsText} onChange={(e) => set(i, { optionsText: e.target.value })} /></div>}
          <div className={f.type === 'select' ? 'md:col-span-2' : 'md:col-span-3'}><FormField label={`Ayuda ${i + 1} (opcional)`} value={f.help ?? ''} onChange={(e) => set(i, { help: e.target.value })} /></div>
          <div className="self-end"><Button type="button" variant="secondary" onClick={() => onChange(fields.filter((_, j) => j !== i))} aria-label={`Quitar el campo ${i + 1}`}>Quitar campo</Button></div>
        </div>
      ))}
      <Button type="button" variant="secondary" onClick={() => onChange([...fields, blank()])}>Agregar campo</Button>
    </fieldset>
  );
}
