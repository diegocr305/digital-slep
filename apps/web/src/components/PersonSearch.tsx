import { useQuery } from '@tanstack/react-query';
import { KeyboardEvent, useEffect, useId, useState } from 'react';
import { errorMessage } from '../lib/api';
import { Button } from './ui';

export interface PersonHit { id: string; name: string; detail?: string }

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/**
 * Buscador de personas para todos los módulos: se escribe el nombre o el RUN y, mientras se escribe, aparece de inmediato la lista de
 * resultados para elegir con un clic (o con ↑ ↓ y Enter). No hay un desplegable aparte que abrir.
 * - `search` pide los resultados al servidor (se espera un instante tras la última tecla para no consultar en cada letra).
 * - `selected` muestra a la persona elegida con «Cambiar». Para elegir a varias personas seguidas, usar `clearOnPick` y no pasar `selected`.
 * - `className` va en el contenedor (por ejemplo, md:col-span-2): el buscador es un campo más de la grilla y se alinea con sus vecinos.
 * Accesibilidad: patrón «combobox» con lista (roles combobox, listbox y option) y aviso de la cantidad de resultados.
 */
export function PersonSearch<T>({ label, hint, scope, search, toHit, onPick, selected, onClear, clearOnPick = false, minChars = 2, className = '' }: {
  label: string; hint?: string;
  /** Identifica la búsqueda (para no mezclar resultados de módulos distintos). */
  scope: string;
  search: (query: string) => Promise<T[]>;
  toHit: (item: T) => PersonHit;
  onPick: (item: T) => void;
  selected?: { name: string; detail?: string } | null;
  onClear?: () => void;
  clearOnPick?: boolean;
  minChars?: number;
  className?: string;
}) {
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState(false);
  const uid = useId();
  const inputId = `${uid}-in`;
  const hintId = `${uid}-hint`;
  const listId = `${uid}-list`;
  const q = useDebounced(text.trim());
  const typed = text.trim().length >= minChars;
  const found = useQuery({ queryKey: ['person-search', scope, q], queryFn: () => search(q), enabled: !selected && q.length >= minChars, retry: false, staleTime: 30_000 });
  const items = typed && q === text.trim() ? (found.data ?? []) : [];
  const open = !selected && typed && !closed;
  const waiting = open && (q !== text.trim() || found.isFetching);

  if (selected) {
    return (
      <div className={`field mb-4 ${className}`}>
        <span className="field-label">{label}</span>
        <div className="field-static">
          <p className="flex flex-wrap items-center gap-2">
            <span>{selected.name}{selected.detail ? <span className="text-[var(--color-muted)]"> · {selected.detail}</span> : null}</span>
            <Button type="button" variant="secondary" onClick={() => { onClear?.(); setText(''); setClosed(false); }} aria-label={`Cambiar ${selected.name}`}>Cambiar</Button>
          </p>
        </div>
      </div>
    );
  }
  const pick = (i: number) => {
    const item = items[i];
    if (!item) return;
    onPick(item);
    if (clearOnPick) { setText(''); setActive(0); }
    setClosed(true);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && open && items.length) { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp' && open && items.length) { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter' && open && items.length) { e.preventDefault(); pick(active); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); setClosed(true); }
  };
  const status = !open ? '' : waiting ? 'Buscando…' : found.isError ? '' : items.length ? `${items.length} resultado${items.length === 1 ? '' : 's'}. Use las flechas y Enter, o haga clic.` : 'Sin resultados.';
  return (
    <div className={`field mb-4 ${className}`}>
      <label htmlFor={inputId} className="field-label">{label}</label>
      <input
        id={inputId} className="field-control" value={text} autoComplete="off" aria-describedby={hintId}
        role="combobox" aria-expanded={open && items.length > 0} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={open && items[active] ? `${listId}-${active}` : undefined}
        onChange={(e) => { setText(e.target.value); setActive(0); setClosed(false); }} onKeyDown={onKeyDown}
      />
      {/* Ayuda y resultados van en la última fila del campo: crecen hacia abajo sin mover a los vecinos. */}
      <div className="field-extra">
        <p id={hintId} className="field-help">{hint ?? 'Escriba el nombre o el RUN: los resultados aparecen abajo y usted elige.'}</p>
        <p role="status" className="sr-only">{status}</p>
        {open && waiting && !items.length && <p className="mt-2 text-sm text-[var(--color-muted)]">Buscando…</p>}
        {open && found.isError && <p role="alert" className="mt-2 text-sm text-[var(--color-danger)]">{errorMessage(found.error)}</p>}
        {open && !waiting && !found.isError && !items.length && <p className="mt-2 text-sm text-[var(--color-muted)]">No hay personas que coincidan con «{text.trim()}».</p>}
        <ul id={listId} role="listbox" aria-label={`Resultados para ${label.toLowerCase()}`} hidden={!(open && items.length > 0)} className="mt-2 max-h-72 divide-y overflow-auto rounded border border-[var(--color-border)] bg-white shadow-sm">
          {items.map((item, i) => {
            const h = toHit(item);
            return (
              <li
                key={h.id} id={`${listId}-${i}`} role="option" aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i)} onMouseEnter={() => setActive(i)}
                className={`cursor-pointer px-3 py-2 ${i === active ? 'bg-[var(--color-surface-alt,#eef3fb)]' : ''}`}
              >
                <span className="font-semibold">{h.name}</span>
                {h.detail && <span className="block text-sm text-[var(--color-muted)]">{h.detail}</span>}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
