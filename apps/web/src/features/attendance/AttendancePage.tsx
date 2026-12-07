import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Button, Card, EmptyState, FormField, LinkButton, PageTitle, SelectField, Tabs, TextAreaField } from '../../components/ui';
import { useMemoOptions } from './MemoPage';
import { api, errorMessage } from '../../lib/api';

export interface Item {
  id: string; date: string; type: string; typeLabel: string; entry: string | null; exit: string | null; owedMinutes: number; status: string; statusLabel: string;
  reason: string | null; reasonLabel: string | null; justification: string | null; reviewNote: string | null; period?: { from: string; to: string; status: string };
  declaredEntry?: string | null; declaredExit?: string | null;
}
interface Mine { reasons: { code: string; label: string }[]; periods: { period: { id: string; from: string; to: string; status: string }; items: Item[] }[] }
interface Team { isBoss: boolean; people: { id: string; name: string; position: string | null; toReview: number; pending: number; items: Item[] }[] }

export const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('es-CL', { weekday: 'short', day: '2-digit', month: '2-digit' });
export const hhmm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const fmtPeriod = (p: { from: string; to: string }) => `${new Date(`${p.from}T00:00:00`).toLocaleDateString('es-CL')} al ${new Date(`${p.to}T00:00:00`).toLocaleDateString('es-CL')}`;

/** Qué hora debe declarar la persona según la marca que falta. */
export const needsEntry = (type: string) => type === 'SIN_MARCA_ENTRADA' || type === 'SIN_MARCAS';
export const needsExit = (type: string) => type === 'SIN_MARCA_SALIDA' || type === 'SIN_MARCAS';
const WORKED = ['OLVIDO_MARCA', 'FALLA_RELOJ', 'TELETRABAJO'];
const declared = (i: Item) => [i.declaredEntry ? `llegó ${i.declaredEntry}` : null, i.declaredExit ? `se fue ${i.declaredExit}` : null].filter(Boolean).join(' · ');

function DayLine({ i, checked, onToggle, selectable }: { i: Item; checked: boolean; onToggle: () => void; selectable: boolean }) {
  return (
    <div className="flex flex-wrap items-start gap-3 border-t border-[var(--color-border)] py-2">
      {selectable ? <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`Seleccionar ${fmtDay(i.date)}`} className="mt-1" /> : <span className="w-4" />}
      <div className="min-w-60 flex-1">
        <p className="font-medium">{fmtDay(i.date)} · {i.typeLabel}</p>
        <p className="text-sm text-[var(--color-muted)]">Entrada {i.entry ?? '—'} · Salida {i.exit ?? '—'} · {hhmm(i.owedMinutes)} h por justificar</p>
        {declared(i) && <p className="text-sm">Hora declarada: {declared(i)}</p>}
        {i.justification && <p className="text-sm">{i.reasonLabel}: {i.justification}</p>}
        {i.reviewNote && <p className="text-sm text-[var(--color-danger)]">Observación de la jefatura: {i.reviewNote}</p>}
      </div>
      <span className="text-sm font-semibold">{i.statusLabel}</span>
    </div>
  );
}

interface Draft { reason: string; comment: string; entry: string; exit: string }
const emptyDraft = (i: Item): Draft => ({ reason: i.reason ?? 'OLVIDO_MARCA', comment: i.status === 'RECHAZADA' ? i.justification ?? '' : '', entry: i.declaredEntry ?? '', exit: i.declaredExit ?? '' });

/** Problemas de un día antes de enviarlo (el servidor aplica las mismas reglas). */
export function draftProblem(i: Item, d: Draft): string | null {
  if (d.comment.trim().length < 10) return 'explica lo ocurrido (mínimo 10 caracteres)';
  if (i.type === 'SIN_MARCA_ENTRADA' && !d.entry) return 'indica la hora en que llegaste';
  if (i.type === 'SIN_MARCA_SALIDA' && !d.exit) return 'indica la hora en que te fuiste';
  if (i.type === 'SIN_MARCAS' && WORKED.includes(d.reason) && (!d.entry || !d.exit)) return 'indica la hora en que llegaste y en que te fuiste';
  if (i.type === 'SIN_MARCAS' && !!d.entry !== !!d.exit) return 'indica ambas horas, o ninguna';
  const e = d.entry || i.entry;
  const x = d.exit || i.exit;
  if (e && x && (needsEntry(i.type) || needsExit(i.type)) && e >= x) return 'la hora de llegada debe ser anterior a la de salida';
  return null;
}

function DayForm({ i, d, reasons, onChange, problem }: { i: Item; d: Draft; reasons: Mine['reasons']; onChange: (d: Draft) => void; problem: string | null }) {
  const label = fmtDay(i.date);
  return (
    <div className="mb-2 ml-7 grid gap-2 rounded border border-[var(--color-border)] bg-[var(--color-surface,#f8f9fb)] p-3 md:grid-cols-4">
      <SelectField label={`Motivo (${label})`} value={d.reason} onChange={(e) => onChange({ ...d, reason: e.target.value })}>
        {reasons.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
      </SelectField>
      {needsEntry(i.type) && <FormField label={`Hora en que llegaste (${label})`} type="time" value={d.entry} onChange={(e) => onChange({ ...d, entry: e.target.value })} />}
      {needsExit(i.type) && <FormField label={`Hora en que te fuiste (${label})`} type="time" value={d.exit} onChange={(e) => onChange({ ...d, exit: e.target.value })} />}
      <div className={needsEntry(i.type) && needsExit(i.type) ? 'md:col-span-1' : needsEntry(i.type) || needsExit(i.type) ? 'md:col-span-2' : 'md:col-span-3'}>
        <TextAreaField label={`Qué ocurrió (${label})`} value={d.comment} onChange={(e) => onChange({ ...d, comment: e.target.value })} />
      </div>
      {i.type === 'SIN_MARCAS' && <p className="text-sm text-[var(--color-muted)] md:col-span-4">Si viniste a la oficina, indica la hora en que llegaste y en que te fuiste. Si estuviste en cometido, capacitación o con permiso, puedes dejarlas en blanco.</p>}
      {i.type === 'JORNADA_INCOMPLETA' && <p className="text-sm text-[var(--color-muted)] md:col-span-4">Tus marcas existen, pero la jornada quedó incompleta: explica por qué llegaste más tarde o te fuiste antes.</p>}
      {problem && d.comment && <p className="text-sm text-[var(--color-danger)] md:col-span-4">Falta: {problem}.</p>}
    </div>
  );
}

function MyDays() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['attendance', 'mine'], queryFn: () => api<Mine>('/attendance/mine') });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [bulkReason, setBulkReason] = useState('OLVIDO_MARCA');
  const [bulkComment, setBulkComment] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const all = q.data?.periods.flatMap((p) => p.items) ?? [];
  const draftOf = (i: Item) => drafts[i.id] ?? emptyDraft(i);
  const chosen = all.filter((i) => sel.has(i.id));
  const problems = chosen.map((i) => ({ i, p: draftProblem(i, draftOf(i)) })).filter((x) => x.p);
  const send = useMutation({
    mutationFn: () => api<{ updated: number }>('/attendance/justify', {
      method: 'POST', json: { items: chosen.map((i) => { const d = draftOf(i); return { id: i.id, reason: d.reason, comment: d.comment.trim(), entry: needsEntry(i.type) ? d.entry : '', exit: needsExit(i.type) ? d.exit : '' }; }) },
    }),
    onSuccess: (r) => {
      setError(''); setOk(`Enviaste ${r.updated} día(s) a tu jefatura. Te avisaremos por correo cuando los revise.`);
      setSel(new Set()); setDrafts({}); qc.invalidateQueries({ queryKey: ['attendance'] }); qc.invalidateQueries({ queryKey: ['me', 'pending'] });
    },
    onError: (e) => { setOk(''); setError(errorMessage(e)); },
  });
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const applyBulk = () => setDrafts((ds) => {
    const n = { ...ds };
    for (const i of chosen) n[i.id] = { ...draftOf(i), reason: bulkReason, comment: bulkComment };
    return n;
  });
  if (q.isLoading) return <p role="status">Cargando…</p>;
  if (!q.data?.periods.length) return <EmptyState title="No tienes días por justificar">Cuando Gestión de Personas cargue el libro de asistencia, aquí aparecerán los días con diferencias.</EmptyState>;
  return (
    <>
      {ok && <Alert tone="success">{ok}</Alert>}
      <p className="mb-3 text-sm text-[var(--color-muted)]">Marca cada día que vas a justificar. Para cada uno elige el motivo, explica lo ocurrido y, si te falta una marca, indica la hora en que llegaste o te fuiste.</p>
      {q.data.periods.map(({ period, items }) => {
        const editable = items.filter((i) => ['PENDIENTE', 'RECHAZADA'].includes(i.status));
        const open = period.status === 'ABIERTO';
        return (
          <Card key={period.id} title={`Período ${fmtPeriod(period)}${open ? '' : ' (cerrado)'}`}>
            {open && editable.length > 0 && (
              <p className="mb-2"><button type="button" className="underline" onClick={() => setSel(new Set(editable.map((i) => i.id)))}>Seleccionar todos los pendientes ({editable.length})</button></p>
            )}
            <ul>
              {items.map((i) => {
                const selectable = open && ['PENDIENTE', 'RECHAZADA'].includes(i.status);
                return (
                  <li key={i.id}>
                    <DayLine i={i} checked={sel.has(i.id)} onToggle={() => toggle(i.id)} selectable={selectable} />
                    {selectable && sel.has(i.id) && (
                      <DayForm i={i} d={draftOf(i)} reasons={q.data.reasons} problem={draftProblem(i, draftOf(i))} onChange={(d) => setDrafts((ds) => ({ ...ds, [i.id]: d }))} />
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
      {chosen.length > 1 && (
        <Card title="Mismo motivo para varios días (opcional)">
          <p className="mb-2 text-sm text-[var(--color-muted)]">Copia el motivo y la explicación a los {chosen.length} días marcados. Las horas se completan en cada día.</p>
          <div className="grid gap-2 md:grid-cols-3">
            <SelectField label="Motivo para todos" value={bulkReason} onChange={(e) => setBulkReason(e.target.value)}>{q.data.reasons.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}</SelectField>
            <div className="md:col-span-2"><TextAreaField label="Explicación para todos" value={bulkComment} onChange={(e) => setBulkComment(e.target.value)} /></div>
          </div>
          <Button type="button" variant="secondary" disabled={bulkComment.trim().length < 10} onClick={applyBulk}>Copiar a los días marcados</Button>
        </Card>
      )}
      <Card title="Enviar a mi jefatura">
        {chosen.length === 0 && <p className="text-sm">Marca al menos un día.</p>}
        {problems.length > 0 && (
          <Alert tone="warning">
            Antes de enviar, completa: {problems.map(({ i, p }) => `${fmtDay(i.date)}: ${p}`).join(' · ')}
          </Alert>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        <Button type="button" disabled={send.isPending || chosen.length === 0 || problems.length > 0} onClick={() => send.mutate()}>Enviar {chosen.length || ''} día(s) a mi jefatura</Button>
      </Card>
    </>
  );
}
function MyTeam() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['attendance', 'team'], queryFn: () => api<Team>('/attendance/team') });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const decide = useMutation({
    mutationFn: (decision: 'APROBADA' | 'RECHAZADA') => api<{ updated: number }>('/attendance/review', { method: 'POST', json: { ids: [...sel], decision, note } }),
    onSuccess: (r, d) => { setError(''); setOk(`${r.updated} día(s) ${d === 'APROBADA' ? 'aprobados' : 'rechazados'}.`); setSel(new Set()); setNote(''); qc.invalidateQueries({ queryKey: ['attendance'] }); },
    onError: (e) => { setOk(''); setError(errorMessage(e)); },
  });
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  if (q.isLoading) return <p role="status">Cargando…</p>;
  if (!q.data?.people.length) return <EmptyState title="Tu equipo no tiene días por justificar" />;
  const reviewable = q.data.people.flatMap((p) => p.items.filter((i) => i.status === 'JUSTIFICADA' && i.period?.status === 'ABIERTO'));
  return (
    <>
      {ok && <Alert tone="success">{ok}</Alert>}
      <p className="mb-2"><button type="button" className="underline" onClick={() => setSel(new Set(reviewable.map((i) => i.id)))} disabled={!reviewable.length}>Seleccionar todo lo que espera tu autorización ({reviewable.length})</button></p>
      {q.data.people.map((p) => (
        <Card key={p.id} title={<>{p.name}<span className="ml-2 text-sm font-normal text-[var(--color-muted)]">{p.toReview} por autorizar · {p.pending} sin justificar</span></>}>
          <ul>{p.items.map((i) => <li key={i.id}><DayLine i={i} checked={sel.has(i.id)} onToggle={() => toggle(i.id)} selectable={i.status === 'JUSTIFICADA' && i.period?.status === 'ABIERTO'} /></li>)}</ul>
        </Card>
      ))}
      <Card title="Autorizar los días seleccionados">
        <FormField label="Observación (obligatoria si rechazas)" value={note} onChange={(e) => setNote(e.target.value)} />
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="mt-2 flex gap-2">
          <Button type="button" disabled={decide.isPending || sel.size === 0} onClick={() => decide.mutate('APROBADA')}>Aprobar {sel.size || ''} día(s)</Button>
          <Button type="button" variant="secondary" disabled={decide.isPending || sel.size === 0 || note.trim().length < 5} onClick={() => decide.mutate('RECHAZADA')}>Rechazar</Button>
        </div>
      </Card>
    </>
  );
}

export function AttendancePage() {
  const summary = useQuery({ queryKey: ['attendance', 'summary'], queryFn: () => api<{ mine: number; toReview: number }>('/attendance/summary'), retry: false });
  const team = useQuery({ queryKey: ['attendance', 'team'], queryFn: () => api<Team>('/attendance/team'), retry: false });
  const [tab, setTab] = useState<'mios' | 'equipo'>('mios');
  const memo = useMemoOptions();
  const s = summary.data;
  return (
    <>
      <Breadcrumb items={[{ label: 'Asistencia: justificar horas' }]} />
      <PageTitle actions={memo.data?.units.length ? <LinkButton to="/asistencia/memo" variant="secondary">Memorándum de la unidad</LinkButton> : undefined}>Justificar horas de asistencia</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        Los días con diferencias entre tu jornada y tus marcas se justifican aquí. Tu jefatura directa los autoriza y Gestión de Personas recibe el consolidado.
      </p>
      {s && s.mine > 0 && <Alert tone="warning">Tienes {s.mine} día(s) por justificar.</Alert>}
      {s && s.toReview > 0 && <Alert tone="info">Tienes {s.toReview} día(s) de tu equipo esperando tu autorización.</Alert>}
      {team.data?.isBoss ? (
        <>
          <Tabs label="Vistas de asistencia" tabs={[{ id: 'mios', label: 'Mis días' }, { id: 'equipo', label: `Mi equipo${s?.toReview ? ` (${s.toReview})` : ''}` }]} value={tab} onChange={setTab} />
          {tab === 'mios' ? <MyDays /> : <MyTeam />}
        </>
      ) : <MyDays />}
    </>
  );
}
