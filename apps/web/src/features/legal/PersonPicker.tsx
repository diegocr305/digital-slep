import { PersonSearch } from '../../components/PersonSearch';
import { api } from '../../lib/api';
import type { PersonLite } from './legalTypes';

/** Busca a una persona de la plataforma por nombre o RUN: la lista aparece al escribir y se elige con un clic. */
export function PersonPicker({ label, value, onPick, hint }: { label: string; value: { id: string; fullName: string } | null; onPick: (p: PersonLite | null) => void; hint?: string }) {
  return (
    <PersonSearch<PersonLite>
      label={label} hint={hint} scope="legal" search={(q) => api<PersonLite[]>(`/legal/people?query=${encodeURIComponent(q)}`)}
      toHit={(p) => ({ id: p.id, name: p.fullName, detail: p.position ?? undefined })} onPick={onPick} selected={value ? { name: value.fullName } : null} onClear={() => onPick(null)}
    />
  );
}
