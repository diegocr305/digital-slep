import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, FormField, SelectField } from '../../components/ui';
import { api } from '../../lib/api';
import type { PersonLite } from './legalTypes';

/** Busca a una persona de la plataforma por nombre o RUN y la deja elegida. */
export function PersonPicker({ label, value, onPick, hint }: { label: string; value: { id: string; fullName: string } | null; onPick: (p: PersonLite | null) => void; hint?: string }) {
  const [query, setQuery] = useState('');
  const found = useQuery({ queryKey: ['legal', 'people', query], queryFn: () => api<PersonLite[]>(`/legal/people?query=${encodeURIComponent(query)}`), enabled: query.trim().length >= 2, retry: false });
  if (value) {
    return (
      <div>
        <span className="block text-sm font-semibold">{label}</span>
        <p className="mt-1">{value.fullName} <Button type="button" variant="secondary" onClick={() => { onPick(null); setQuery(''); }}>Cambiar</Button></p>
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      <FormField label={label} hint={hint ?? 'Escriba al menos 2 letras del nombre, o el RUN.'} value={query} onChange={(e) => setQuery(e.target.value)} />
      {found.data && !found.data.length && <p className="text-sm text-[var(--color-muted)]">Sin resultados.</p>}
      {!!found.data?.length && (
        <SelectField label={`Resultados para «${query}»`} value="" onChange={(e) => { const p = found.data!.find((x) => x.id === e.target.value); if (p) onPick(p); }}>
          <option value="">Seleccione</option>
          {found.data.map((p) => <option key={p.id} value={p.id}>{p.fullName}{p.position ? ` · ${p.position}` : ''}</option>)}
        </SelectField>
      )}
    </div>
  );
}
