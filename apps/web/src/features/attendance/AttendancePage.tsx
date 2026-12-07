import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Button, Card, EmptyState, FormField, LinkButton, PageTitle, SelectField, Tabs, TextAreaField } from '../../components/ui';
import { useMemoOptions } from './MemoPage';
import { api, errorMessage } from '../../lib/api';

export interface Item {
  id: string; date: string; type: string; typeLabel: string; entry: string | null; exit: string | null; owedMinutes: number; status: string; statusLabel: string;
  reason: string | null; reasonLabel: string | null; justification: string | null; reviewNote: string | null; period?: { from: string; to: string; status: string };
}
interface Mine { reasons: { code: string; label: string }[]; periods: { period: { id: string; from: string; to: string; status: string }; items: Item[] }[] }
interface Team { isBoss: boolean; people: { id: string; name: string; position: string | null; toReview: number; pending: number; items: Item[] }[] }

export const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('es-CL', { weekday: 'short', day: '2-digit', month: '2-digit' });
export const hhmm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const fmtPeriod = (p: { from: string; to: string }) => `${new Date(`${p.from}T00:00:00`).toLocaleDateString('es-CL')} al ${new Date(`${p.to}T00:00:00`).toLocaleDateString('es-CL')}`;

function DayLine({ i, checked, onToggle, selectable }: { i: Item; checked: boolean; onToggle: () => void; selectable: boolean }) {
  return (
    <li className="flex flex-wrap items-start gap-3 border-t border-[var(--color-border)] py-2">
      {selectable ? <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`Seleccionar ${fmtDay(i.date)}`} className="mt-1" /> : <span className="w-4" />}
      <div className="min-w-60 flex-1">
        <p className="font-medium">{fmtDay(i.date)} · {i.typeLabel}</p>
        <p className="text-sm text-[var(--color-muted)]">Entrada {i.entry ?? '—'} · Salida {i.exit ?? '—'} · {hhmm(i.owedMinutes)} h por justificar</p>
        {i.justification && <p className="text-sm">{i.reasonLabel}: {i.justification}</p>}
        {i.reviewNote && <p className="text-sm text-[var(--color-danger)]">Observación de la jefatura: {i.reviewNote}</p>}
      </div>
      <span className="text-sm font-semibold">{i.statusLabel}</span>
    </li>
  );
}

function MyDays() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['attendance', 'mine'], queryFn: () => api<Mine>('/attendance/mine') });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState('OLVIDO_MARCA');
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const send = useMutation({
    mutationFn: () => api<{ updated: number }>('/attendance/justify', { method: 'POST', json: { ids: [...sel], reason, comment } }),
    onSuccess: (r) => { setError(''); setOk(`Enviaste ${r.updated} día(s) a tu jefatura para su autorización.`); setSel(new Set()); setComment(''); qc.invalidateQueries({ queryKey: ['attendance'] }); },
    onError: (e) => { setOk(''); setError(errorMessage(e)); },
  });
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  if (q.isLoading) return <p role="status">Cargando…</p>;
  if (!q.data?.periods.length) return <EmptyState title="No tienes días por justificar">Cuando Gestión de Personas cargue el libro de asistencia, aquí aparecerán los días con diferencias.</EmptyState>;
  return (
    <>
      {ok && <Alert tone="success">{ok}</Alert>}
      {q.data.periods.map(({ period, items }) => {
        const editable = items.filter((i) => ['PENDIENTE', 'RECHAZADA'].includes(i.status));
        const open = period.status === 'ABIERTO';
        return (
          <Card key={period.id} title={`Período ${fmtPeriod(period)}${open ? '' : ' (cerrado)'}`}>
            {open && editable.length > 0 && (
              <p className="mb-2"><button type="button" className="underline" onClick={() => setSel(new Set(editable.map((i) => i.id)))}>Seleccionar todos los pendientes ({editable.length})</button></p>
            )}
            <ul>{items.map((i) => <DayLine key={i.id} i={i} checked={sel.has(i.id)} onToggle={() => toggle(i.id)} selectable={open && ['PENDIENTE', 'RECHAZADA'].includes(i.status)} />)}</ul>
          </Card>
        );
      })}
      <Card title="Justificar los días seleccionados">
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); send.mutate(); }} aria-label="Justificar días">
          <SelectField label="Motivo" value={reason} onChange={(e) => setReason(e.target.value)}>{q.data.reasons.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}</SelectField>
          <TextAreaField label="Explica lo ocurrido (mínimo 10 caracteres)" value={comment} onChange={(e) => setComment(e.target.value)} />
          {error && <Alert tone="danger">{error}</Alert>}
          <div><Button type="submit" disabled={send.isPending || sel.size === 0 || comment.trim().length < 10}>Enviar {sel.size || ''} día(s) a mi jefatura</Button></div>
        </form>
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
          <ul>{p.items.map((i) => <DayLine key={i.id} i={i} checked={sel.has(i.id)} onToggle={() => toggle(i.id)} selectable={i.status === 'JUSTIFICADA' && i.period?.status === 'ABIERTO'} />)}</ul>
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
