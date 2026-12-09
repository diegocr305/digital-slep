import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Button, Card, DataTable, EmptyState, FormField, PageTitle, SelectField, TextAreaField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useMe } from '../auth/auth';

interface Person { id: string; run: string; fullName: string; position: string | null }
interface Item {
  id: string; status: 'VIGENTE' | 'PROGRAMADA' | 'FINALIZADA' | 'TERMINADA'; absent: Person | { id: string; fullName: string; position: string | null }; substitute: { id: string; fullName: string; position: string | null } | null;
  reasonLabel: string; fromDate: string; toDate: string | null; note: string | null; document: string | null; createdBy: string; actingNow: string | null; canEnd: boolean;
}
interface Listing { canManageAll: boolean; today: string; items: Item[] }
interface Created { id: string; reports: number; actingNow: string | null; startsToday: boolean }

const REASONS: [string, string][] = [['VACACIONES', 'Feriado legal'], ['LICENCIA', 'Licencia médica'], ['PERMISO', 'Permiso'], ['COMISION', 'Comisión de servicio'], ['DESVINCULACION', 'Desvinculación o cese'], ['OTRO', 'Otro motivo']];
const STATUS_LABEL: Record<Item['status'], string> = { VIGENTE: 'Vigente', PROGRAMADA: 'Programada', FINALIZADA: 'Finalizada', TERMINADA: 'Terminada' };
const fmt = (iso: string) => iso.split('-').reverse().join('-');

/** Busca a una persona por nombre o RUN y la deja elegida. */
function PersonPicker({ label, value, onPick, hint }: { label: string; value: { id: string; fullName: string } | null; onPick: (p: Person | null) => void; hint?: string }) {
  const [query, setQuery] = useState('');
  const found = useQuery({ queryKey: ['subrogations', 'people', query], queryFn: () => api<Person[]>(`/subrogations/people?query=${encodeURIComponent(query)}`), enabled: query.trim().length >= 2, retry: false });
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

function NewForm({ canManageAll, today, onDone }: { canManageAll: boolean; today: string; onDone: (c: Created, absentName: string) => void }) {
  const { me } = useMe();
  const [absent, setAbsent] = useState<{ id: string; fullName: string } | null>(null);
  const [mode, setMode] = useState<'CON' | 'SIN'>('CON');
  const [substitute, setSubstitute] = useState<{ id: string; fullName: string } | null>(null);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState('');
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('VACACIONES');
  const [document, setDocument] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: () => api<Created>('/subrogations', { method: 'POST', json: { absentId: absent!.id, substituteId: mode === 'CON' ? substitute!.id : null, fromDate: from, toDate: open ? null : to, reason, document, note } }),
    onSuccess: (c) => { setError(''); onDone(c, absent!.fullName); setAbsent(null); setSubstitute(null); setTo(''); setNote(''); setDocument(''); },
    onError: (e) => setError(errorMessage(e)),
  });
  const ready = !!absent && (mode === 'SIN' || !!substitute) && !!from && (open || !!to);
  return (
    <Card title="Registrar una ausencia">
      <p className="mb-3 text-sm">
        Mientras dure, las solicitudes y justificaciones de la jefatura ausente llegan a su subrogante. Si no hay subrogante, pasan al siguiente nivel de la jerarquía.
        {!canManageAll && ' Puede registrar la suya o la de quien depende de usted.'}
      </p>
      {error && <Alert tone="danger">{error}</Alert>}
      <form className="grid gap-4" aria-label="Registrar una ausencia" onSubmit={(e) => { e.preventDefault(); setError(''); save.mutate(); }}>
        {absent ? (
          <div><span className="block text-sm font-semibold">Persona que se ausenta</span><p className="mt-1">{absent.fullName} <Button type="button" variant="secondary" onClick={() => setAbsent(null)}>Cambiar</Button></p></div>
        ) : (
          <div className="grid gap-2">
            {me && <div><Button type="button" variant="secondary" onClick={() => setAbsent({ id: me.id, fullName: me.fullName })}>Soy yo: {me.fullName}</Button></div>}
            <PersonPicker label="O busque a otra persona" value={null} onPick={(p) => setAbsent(p)} />
          </div>
        )}
        <fieldset className="grid gap-2">
          <legend className="text-sm font-semibold">¿Quién la reemplaza?</legend>
          <label className="flex items-center gap-2"><input type="radio" name="modo" checked={mode === 'CON'} onChange={() => setMode('CON')} /> Una persona subrogante</label>
          <label className="flex items-center gap-2"><input type="radio" name="modo" checked={mode === 'SIN'} onChange={() => setMode('SIN')} /> Nadie: todo pasa al siguiente nivel de la jerarquía</label>
        </fieldset>
        {mode === 'CON' && <PersonPicker label="Subrogante" value={substitute} onPick={setSubstitute} />}
        <div className="grid gap-3 md:grid-cols-3">
          <FormField label="Desde" type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
          <FormField label="Hasta" type="date" value={to} onChange={(e) => setTo(e.target.value)} disabled={open} required={!open} min={from} />
          <label className="flex items-end gap-2 pb-2"><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /> Hasta nuevo aviso</label>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <SelectField label="Motivo" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
          <FormField label="Documento de respaldo (opcional)" hint="Número de resolución, memo o correo." value={document} onChange={(e) => setDocument(e.target.value)} maxLength={200} />
        </div>
        <TextAreaField label="Observación (opcional)" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} />
        <div><Button type="submit" disabled={!ready || save.isPending}>Registrar</Button></div>
      </form>
    </Card>
  );
}

/** Subrogancias: quién reemplaza a una jefatura mientras está ausente. */
export function SubrogationPage() {
  const qc = useQueryClient();
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const list = useQuery({ queryKey: ['subrogations'], queryFn: () => api<Listing>('/subrogations'), retry: false });
  const end = useMutation({
    mutationFn: (id: string) => api(`/subrogations/${id}/end`, { method: 'POST', json: {} }),
    onSuccess: () => { setError(''); setDone('Subrogancia terminada. Las solicitudes vuelven a la jefatura titular.'); qc.invalidateQueries({ queryKey: ['subrogations'] }); qc.invalidateQueries({ queryKey: ['me'] }); },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'Subrogancias' }]} />
      <PageTitle>Subrogancias</PageTitle>
      {list.isError && <Alert tone="warning">No tiene acceso a esta sección.</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {done && <Alert tone="success" onClose={() => setDone('')}>{done}</Alert>}
      {list.data && (
        <div className="grid gap-4">
          <NewForm canManageAll={list.data.canManageAll} today={list.data.today} onDone={(c, name) => {
            setError('');
            setDone(`Registrada la ausencia de ${name}. ${c.startsToday ? (c.actingNow ? `Desde hoy sus solicitudes llegan a ${c.actingNow}.` : 'Hoy no hay nadie que la reemplace: revise la jerarquía.') : 'Comenzará en la fecha indicada.'}${c.reports ? ` Tiene ${c.reports} persona(s) a su cargo.` : ''}`);
            qc.invalidateQueries({ queryKey: ['subrogations'] });
          }} />
          <Card title={list.data.canManageAll ? 'Todas las subrogancias' : 'Sus subrogancias y las de su equipo'}>
            {!list.data.items.length ? <EmptyState title="Sin subrogancias">Aún no se registra ninguna.</EmptyState> : (
              <DataTable<Item> caption="Subrogancias" rows={list.data.items} rowKey={(i) => i.id} columns={[
                { header: 'Persona que se ausenta', cell: (i) => <><strong>{i.absent.fullName}</strong>{i.absent.position && <span className="block text-sm text-[var(--color-muted)]">{i.absent.position}</span>}</> },
                { header: 'La reemplaza', cell: (i) => (i.substitute ? i.substitute.fullName : i.status === 'VIGENTE' && i.actingNow ? `Siguiente nivel: ${i.actingNow}` : 'Siguiente nivel') },
                { header: 'Período', cell: (i) => `${fmt(i.fromDate)} al ${i.toDate ? fmt(i.toDate) : 'nuevo aviso'}` },
                { header: 'Motivo', cell: (i) => <>{i.reasonLabel}{i.document && <span className="block text-sm text-[var(--color-muted)]">{i.document}</span>}</> },
                { header: 'Estado', cell: (i) => STATUS_LABEL[i.status] },
                { header: 'Acciones', cell: (i) => (i.canEnd ? <Button type="button" variant="secondary" disabled={end.isPending} onClick={() => end.mutate(i.id)}>Terminar</Button> : null) },
              ]} />
            )}
          </Card>
        </div>
      )}
    </>
  );
}
