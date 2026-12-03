import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreateMovementInput, ITEM_CONDITIONS, MOVEMENT_TYPES, MOVEMENT_TYPE_LABEL, createMovementSchema } from '@slep/shared';
import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { Breadcrumb, Button, FormField, StatusChip } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';

interface InvAsset { id: string; category: string; brand?: string | null; model?: string | null; serial?: string | null; inventoryNumber?: string | null; physicalStatus: string; operationalStatus: string }

/** Formulario Único Entrega-Recepción (REX 5339/2026). Las reglas de validación vienen de @slep/shared, las mismas del servidor. */
export function NewMovementPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { register, control, handleSubmit, watch, setError, formState: { errors } } = useForm<CreateMovementInput>({
    resolver: zodResolver(createMovementSchema) as never,
    defaultValues: { type: 'ENTREGA_INICIAL', items: [] },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const type = watch('type');
  const items = watch('items');
  const [search, setSearch] = useState('');
  // Entregas, reposiciones y préstamos: solo activos DISPONIBLES (el servidor vuelve a validarlo).
  const inventory = useQuery({
    queryKey: ['inventory-search', search, type], enabled: search.trim().length >= 2,
    queryFn: () => api<{ data: InvAsset[] }>(`/assets?query=${encodeURIComponent(search.trim())}&pageSize=10${type === 'DEVOLUCION' || type === 'OTRO' ? '' : '&status=DISPONIBLE'}`),
  });
  const addAsset = (a: InvAsset) => {
    if (items.some((i) => i.assetId === a.id)) return;
    append({ assetId: a.id, description: a.category, brandModel: [a.brand, a.model].filter(Boolean).join(' '), serialOrInventory: [a.serial, a.inventoryNumber].filter(Boolean).join(' / '), condition: (['N', 'U', 'R', 'D'].includes(a.physicalStatus) ? a.physicalStatus : 'U') as 'N' })
    setSearch('');
  };

  const save = useMutation({
    mutationFn: (v: CreateMovementInput) => api<{ id: string }>('/movements', { method: 'POST', json: v, headers: { 'Idempotency-Key': crypto.randomUUID() } }),
    onSuccess: (m) => { qc.invalidateQueries({ queryKey: ['movements'] }); nav(`/equipamiento/movimientos/${m.id}`); },
    onError: (e) => setError('root', { message: errorMessage(e) }),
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
        <div className="mb-3 rounded border border-[var(--color-border)] bg-[#f7f9fc] p-3">
          <FormField label="Agregar desde el inventario (serie, inventario, marca o modelo)" type="search" value={search} onChange={(e) => setSearch(e.target.value)}
            hint="Los equipos del inventario actualizan la custodia al firmarse el acta. Los ítems libres (accesorios sin registro) no." />
          {inventory.data && (inventory.data.data.length ? (
            <ul className="divide-y divide-[var(--color-border)] rounded border border-[var(--color-border)] bg-white">
              {inventory.data.data.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span>{a.category} {a.brand} {a.model} · Serie {a.serial ?? '—'} <StatusChip status={a.operationalStatus} /></span>
                  <Button type="button" variant="secondary" disabled={items.some((i) => i.assetId === a.id)} aria-label={`Agregar ${a.category} ${a.serial ?? ''}`.trim()} onClick={() => addAsset(a)}>Agregar</Button>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-[var(--color-muted)]">Sin equipos {type === 'DEVOLUCION' ? '' : 'disponibles '}que coincidan.</p>)}
        </div>        {fields.map((f, i) => (
          <div key={f.id} className="mb-3 rounded border border-[var(--color-border)] p-3">
            <p className="mb-1 text-sm font-semibold">Ítem {i + 1} {items[i]?.assetId ? <span className="font-normal text-[var(--color-muted)]">(del inventario)</span> : <span className="font-normal text-[var(--color-muted)]">(ítem libre)</span>}</p>
            <FormField label="Equipo / Accesorio" {...register(`items.${i}.description`)} error={errors.items?.[i]?.description?.message} />
            <FormField label="Marca / Modelo" {...register(`items.${i}.brandModel`)} />
            <FormField label="N° Serie / Inventario" {...register(`items.${i}.serialOrInventory`)} />
            <label className="mb-1 block text-sm font-semibold text-[var(--color-ink)]" htmlFor={`cond-${i}`}>Estado</label>
            <select id={`cond-${i}`} className={sel} {...register(`items.${i}.condition`)}>
              {ITEM_CONDITIONS.map((c) => <option key={c} value={c}>{{ N: 'N - Nuevo', U: 'U - Usado', R: 'R - Reacondicionado', D: 'D - Defectuoso' }[c]}</option>)}
            </select>
            {watch(`items.${i}.condition`) === 'D' && <FormField label="Detalle del defecto" {...register(`items.${i}.conditionDetail`)} error={errors.items?.[i]?.conditionDetail?.message} />}
            <Button type="button" variant="secondary" className="mt-2" onClick={() => remove(i)}>Quitar ítem {i + 1}</Button>
          </div>
        ))}
        {errors.items?.message && <p role="alert" className="text-sm text-[var(--color-danger)]">{errors.items.message}</p>}
        <Button type="button" variant="secondary" onClick={() => append({ description: '', brandModel: '', serialOrInventory: '', condition: 'N' })}>Agregar ítem libre</Button>

        <label className="mb-1 mt-4 block text-sm font-semibold text-[var(--color-ink)]" htmlFor="obs">Observaciones y condiciones de entrega</label>
        <textarea id="obs" rows={4} className={`${sel} py-2`} {...register('observations')} />

        {errors.root?.message && <p role="alert" className="mt-3 text-[var(--color-danger)]">{errors.root.message}</p>}
        <div className="mt-4 flex gap-3">
          <Button type="submit" disabled={save.isPending}>Guardar borrador</Button>
        </div>
      </form>
    </>
  );
}
