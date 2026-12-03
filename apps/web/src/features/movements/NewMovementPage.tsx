import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CreateMovementInput, ITEM_CONDITIONS, MOVEMENT_TYPES, MOVEMENT_TYPE_LABEL, createMovementSchema } from '@slep/shared';
import { useFieldArray, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { Breadcrumb, Button, FormField } from '../../components/ui';
import { ApiError, api } from '../../lib/api';

/** Formulario Único Entrega-Recepción (REX 5339/2026). Las reglas de validación vienen de @slep/shared, las mismas del servidor. */
export function NewMovementPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { register, control, handleSubmit, watch, setError, formState: { errors } } = useForm<CreateMovementInput>({
    resolver: zodResolver(createMovementSchema) as never,
    defaultValues: { type: 'ENTREGA_INICIAL', items: [{ description: '', brandModel: '', serialOrInventory: '', condition: 'N' }] },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const type = watch('type');

  const save = useMutation({
    mutationFn: (v: CreateMovementInput) => api('/movements', { method: 'POST', json: v, headers: { 'Idempotency-Key': crypto.randomUUID() } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['movements'] }); nav('/equipamiento/movimientos'); },
    onError: (e) => {
      if (e instanceof ApiError) setError('root', { message: e.body.issues?.map((i) => i.message).join('; ') ?? e.body.message ?? 'No se pudo guardar el borrador' });
    },
  });

  const sel = 'min-h-[var(--target-min)] w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-white px-3';
  return (
    <>
      <Breadcrumb items={[{ label: 'Equipamiento', to: '/equipamiento' }, { label: 'Movimientos', to: '/equipamiento/movimientos' }, { label: 'Nuevo' }]} />
      <h1 className="mb-4 text-2xl font-bold text-[var(--color-ink)]">Formulario único entrega - recepción</h1>
      <form noValidate onSubmit={handleSubmit((v) => save.mutate(v))} className="max-w-3xl rounded-[var(--radius)] bg-white p-4 shadow-[var(--shadow-card)]">
        <fieldset className="mb-4">
          <legend className="mb-1 font-semibold text-[var(--color-ink)]">Tipo de movimiento</legend>
          <div className="flex flex-wrap gap-4">
            {MOVEMENT_TYPES.map((t) => (
              <label key={t} className="flex min-h-[var(--target-min)] items-center gap-2">
                <input type="radio" value={t} {...register('type')} /> {MOVEMENT_TYPE_LABEL[t]}
              </label>
            ))}
          </div>
        </fieldset>

        <FormField label="RUT del funcionario" {...register('recipientRun')} error={errors.recipientRun?.message} />
        {type === 'PRESTAMO_TEMPORAL' && <FormField label="Fecha esperada de devolución" type="date" {...register('expectedReturnDate')} error={errors.expectedReturnDate?.message as string | undefined} />}

        <h2 className="mb-2 mt-4 font-semibold text-[var(--color-ink)]">Detalle del equipamiento y accesorios</h2>
        {fields.map((f, i) => (
          <div key={f.id} className="mb-3 rounded border border-[var(--color-border)] p-3">
            <p className="mb-1 text-sm font-semibold">Ítem {i + 1}</p>
            <FormField label="Equipo / Accesorio" {...register(`items.${i}.description`)} error={errors.items?.[i]?.description?.message} />
            <FormField label="Marca / Modelo" {...register(`items.${i}.brandModel`)} />
            <FormField label="N° Serie / Inventario" {...register(`items.${i}.serialOrInventory`)} />
            <label className="mb-1 block text-sm font-semibold text-[var(--color-ink)]" htmlFor={`cond-${i}`}>Estado</label>
            <select id={`cond-${i}`} className={sel} {...register(`items.${i}.condition`)}>
              {ITEM_CONDITIONS.map((c) => <option key={c} value={c}>{{ N: 'N - Nuevo', U: 'U - Usado', R: 'R - Reacondicionado', D: 'D - Defectuoso' }[c]}</option>)}
            </select>
            {watch(`items.${i}.condition`) === 'D' && <FormField label="Detalle del defecto" {...register(`items.${i}.conditionDetail`)} error={errors.items?.[i]?.conditionDetail?.message} />}
            {fields.length > 1 && <Button type="button" variant="secondary" className="mt-2" onClick={() => remove(i)}>Quitar ítem {i + 1}</Button>}
          </div>
        ))}
        {errors.items?.message && <p role="alert" className="text-sm text-[var(--color-danger)]">{errors.items.message}</p>}
        <Button type="button" variant="secondary" onClick={() => append({ description: '', brandModel: '', serialOrInventory: '', condition: 'N' })}>Agregar ítem</Button>

        <label className="mb-1 mt-4 block text-sm font-semibold text-[var(--color-ink)]" htmlFor="obs">Observaciones y condiciones de entrega</label>
        <textarea id="obs" rows={4} className={`${sel} py-2`} {...register('observations')} />

        {errors.root?.message && <p role="alert" className="mt-3 text-[var(--color-danger)]">{errors.root.message}</p>}
        <div className="mt-4 flex gap-3">
          <Button type="submit" disabled={save.isPending}>Guardar borrador</Button>
        </div>
        <p className="mt-3 text-sm text-[var(--color-muted)]">La firma electrónica avanzada (FirmaGob) está pendiente de integración. El ingreso con ClaveÚnica no equivale a firma.</p>
      </form>
    </>
  );
}
