import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LEGAL_ACCESS_LABEL, LEGAL_ACCESS_ROLES, LEGAL_MODULE_LABEL, LEGAL_MODULE_OF_TYPE } from '@slep/shared';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, DataTable, EmptyState, FormField, PageTitle, SelectField, Tabs, TextAreaField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { DocumentsTab, FilesTab, HearingsTab, PartiesTab } from './CaseTabs';
import { AccessRow, CaseDetail, DeadlineView, EventRow, PersonLite, STATE_TONE, fmtDate, fmtDateTime } from './legalTypes';
import { PersonPicker } from './PersonPicker';

type Tab = 'resumen' | 'participantes' | 'diligencias' | 'documentos' | 'archivos' | 'equipo' | 'bitacora';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
type Props = { c: CaseDetail; onChanged: () => void };

function StateChip({ d }: { d: Pick<DeadlineView, 'state' | 'stateLabel'> }) {
  return <span className={`rounded px-2 py-0.5 text-sm ${STATE_TONE[d.state] ?? ''}`}>{d.stateLabel ?? d.state}</span>;
}

function DeadlineRow({ c, d, onChanged, setError }: { c: CaseDetail; d: DeadlineView; onChanged: () => void; setError: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [due, setDue] = useState(d.dueDate);
  const [reason, setReason] = useState('');
  const extend = useMutation({
    mutationFn: () => api<{ warning: string | null }>(`/legal/cases/${c.id}/deadlines/${d.id}/extend`, { method: 'POST', json: { dueDate: due, reason } }),
    onSuccess: (r) => { setError(r.warning ?? ''); setOpen(false); setReason(''); onChanged(); }, onError: (e) => setError(errorMessage(e)),
  });
  const close = useMutation({
    mutationFn: (status: 'CUMPLIDO' | 'CANCELADO') => api(`/legal/cases/${c.id}/deadlines/${d.id}/close`, { method: 'POST', json: { status, reason: status === 'CANCELADO' ? window.prompt('¿Por qué se cancela este plazo?') ?? '' : undefined } }),
    onSuccess: () => { setError(''); onChanged(); }, onError: (e) => setError(errorMessage(e)),
  });
  if (d.status !== 'VIGENTE' || !c.me.lead || c.closedAt) return null;
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        {d.canExtend && <Button type="button" variant="secondary" onClick={() => setOpen(!open)}>Ampliar</Button>}
        <Button type="button" variant="secondary" disabled={close.isPending} onClick={() => close.mutate('CUMPLIDO')}>Dar por cumplido</Button>
      </div>
      {open && (
        <form className="grid gap-2 rounded border border-[var(--color-border)] p-2" aria-label="Ampliar plazo" onSubmit={(e) => { e.preventDefault(); extend.mutate(); }}>
          <FormField label="Nuevo vencimiento" type="date" value={due} min={d.dueDate} onChange={(e) => setDue(e.target.value)} required />
          <TextAreaField label="Razón de la ampliación" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} required minLength={5} />
          <div><Button type="submit" disabled={extend.isPending || reason.trim().length < 5 || due <= d.dueDate}>Guardar ampliación</Button></div>
        </form>
      )}
    </div>
  );
}

function SummaryTab({ c, onChanged }: Props) {
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [stage, setStage] = useState('');
  const [reason, setReason] = useState('');
  const [manual, setManual] = useState({ label: '', startDate: today(), days: '' });
  const m = c.milestones.find((x) => x.code === code);
  const milestone = useMutation({
    mutationFn: () => api(`/legal/cases/${c.id}/milestones`, { method: 'POST', json: { code, date, note: note || undefined } }),
    onSuccess: () => { setError(''); setCode(''); setNote(''); onChanged(); }, onError: (e) => setError(errorMessage(e)),
  });
  const move = useMutation({
    mutationFn: () => api(`/legal/cases/${c.id}/stage`, { method: 'POST', json: { stage, reason } }),
    onSuccess: () => { setError(''); setStage(''); setReason(''); onChanged(); }, onError: (e) => setError(errorMessage(e)),
  });
  const addDeadline = useMutation({
    mutationFn: () => api(`/legal/cases/${c.id}/deadlines`, { method: 'POST', json: { label: manual.label, startDate: manual.startDate, days: Number(manual.days) } }),
    onSuccess: () => { setError(''); setManual({ label: '', startDate: today(), days: '' }); onChanged(); }, onError: (e) => setError(errorMessage(e)),
  });
  const open = !c.closedAt;
  return (
    <>
      {error && <Alert tone="warning">{error}</Alert>}
      <Card title="Plazos (días hábiles, de lunes a viernes sin festivos)">
        {!c.deadlines.length ? <EmptyState title="Sin plazos">Los plazos aparecen al registrar los hitos del procedimiento.</EmptyState> : (
          <DataTable<DeadlineView> caption="Plazos" rows={c.deadlines} rowKey={(d) => d.id} columns={[
            { header: 'Plazo', cell: (d) => <>{d.label}{d.provisional && <span className="block text-sm text-[var(--color-muted)]">Plazo provisorio: Jurídica debe confirmarlo</span>}</> },
            { header: 'Corre desde', cell: (d) => `${fmtDate(d.startDate)}${d.days ? ` · ${d.days} días hábiles` : ''}` },
            { header: 'Vence', cell: (d) => <>{fmtDate(d.dueDate)}{d.extended && <span className="block text-sm text-[var(--color-muted)]">Original: {fmtDate(d.originalDueDate)}</span>}</> },
            { header: 'Estado', cell: (d) => (d.status === 'VIGENTE' ? <StateChip d={d} /> : d.status === 'CUMPLIDO' ? `Cumplido${d.doneAt ? ` el ${fmtDate(d.doneAt)}` : ''}` : 'Cancelado') },
            { header: 'Acciones', cell: (d) => <DeadlineRow c={c} d={d} onChanged={onChanged} setError={setError} /> },
          ]} />
        )}
        {open && c.me.lead && (
          <form className="mt-3 flex flex-wrap items-end gap-2" aria-label="Agregar plazo" onSubmit={(e) => { e.preventDefault(); addDeadline.mutate(); }}>
            <FormField label="Otro plazo" value={manual.label} onChange={(e) => setManual({ ...manual, label: e.target.value })} minLength={3} />
            <FormField label="Desde" type="date" value={manual.startDate} onChange={(e) => setManual({ ...manual, startDate: e.target.value })} />
            <FormField label="Días hábiles" type="number" min={1} value={manual.days} onChange={(e) => setManual({ ...manual, days: e.target.value })} />
            <Button type="submit" variant="secondary" disabled={addDeadline.isPending || manual.label.trim().length < 3 || !Number(manual.days)}>Agregar plazo</Button>
          </form>
        )}
      </Card>
      {open && c.me.lead && (
        <Card title="Registrar un hito">
          <p className="mb-2 text-sm">Cada hito mueve el expediente de etapa y arranca o cumple los plazos que corresponden.</p>
          <form className="grid gap-3 md:grid-cols-3" aria-label="Registrar hito" onSubmit={(e) => { e.preventDefault(); milestone.mutate(); }}>
            <SelectField label="Hito" value={code} onChange={(e) => setCode(e.target.value)} required><option value="">Seleccione</option>{c.milestones.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField>
            <FormField label="Fecha" type="date" value={date} max={today()} min={c.openedAt} onChange={(e) => setDate(e.target.value)} required />
            <FormField label="Observación (opcional)" value={note} onChange={(e) => setNote(e.target.value)} />
            {m && <p className="text-sm md:col-span-3">{m.help}{m.toStage ? ` Pasa a «${m.toStage}».` : ''}{m.closes ? ' Cierra el expediente.' : ''}</p>}
            <div className="md:col-span-3"><Button type="submit" disabled={!code || milestone.isPending}>Registrar hito</Button></div>
          </form>
          <details className="mt-3">
            <summary className="cursor-pointer font-semibold">Cambiar de etapa sin hito</summary>
            <form className="mt-2 grid gap-2 md:grid-cols-3" aria-label="Cambiar etapa" onSubmit={(e) => { e.preventDefault(); move.mutate(); }}>
              <SelectField label="Etapa" value={stage} onChange={(e) => setStage(e.target.value)}><option value="">Seleccione</option>{c.stages.filter((s) => s.code !== c.stage && s.code !== 'CERRADO').map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}</SelectField>
              <FormField label="Razón" value={reason} onChange={(e) => setReason(e.target.value)} hint="Por ejemplo, el Director ordena nuevas diligencias." />
              <div className="self-end"><Button type="submit" variant="secondary" disabled={!stage || reason.trim().length < 5 || move.isPending}>Cambiar etapa</Button></div>
            </form>
          </details>
        </Card>
      )}
      {c.subject && <Card title="Hechos o antecedentes (reservado)"><p className="whitespace-pre-wrap text-sm">{c.subject}</p></Card>}
    </>
  );
}

function TeamTab({ c, onChanged }: Props) {
  const [error, setError] = useState('');
  const [person, setPerson] = useState<PersonLite | null>(null);
  const [role, setRole] = useState('COLABORADOR');
  const [note, setNote] = useState('');
  const add = useMutation({
    mutationFn: () => api(`/legal/cases/${c.id}/access`, { method: 'POST', json: { userId: person!.id, role, note: note || undefined } }),
    onSuccess: () => { setError(''); setPerson(null); setNote(''); onChanged(); }, onError: (e) => setError(errorMessage(e)),
  });
  const end = useMutation({
    mutationFn: (a: AccessRow) => api(`/legal/cases/${c.id}/access/${a.id}/end`, { method: 'POST', json: { note: window.prompt(`Razón para terminar la calidad de ${a.roleLabel} de ${a.name}:`) ?? '' } }),
    onSuccess: () => { setError(''); onChanged(); }, onError: (e) => setError(errorMessage(e)),
  });
  const roles = c.type === 'INVESTIGACION_SUMARIA' ? LEGAL_ACCESS_ROLES.filter((r) => r !== 'FISCAL') : LEGAL_ACCESS_ROLES.filter((r) => r !== 'INVESTIGADOR');
  return (
    <>
      {error && <Alert tone="danger">{error}</Alert>}
      <Card title="Quién interviene en este expediente">
        <p className="mb-2 text-sm">Solo ven el expediente quienes tienen una calidad vigente y quienes administran Jurídica. Si cambia el fiscal, el anterior pierde el acceso y queda el historial.</p>
        <DataTable<AccessRow> caption="Equipo del expediente" rows={c.access} rowKey={(a) => a.id} columns={[
          { header: 'Persona', cell: (a) => <><strong>{a.name}</strong>{a.position && <span className="block text-sm text-[var(--color-muted)]">{a.position}</span>}</> },
          { header: 'Calidad', cell: (a) => a.roleLabel },
          { header: 'Desde', cell: (a) => fmtDateTime(a.fromAt) },
          { header: 'Hasta', cell: (a) => (a.toAt ? fmtDateTime(a.toAt) : 'Vigente') },
          { header: 'Nota', cell: (a) => a.note ?? '—' },
          { header: 'Acciones', cell: (a) => (!a.toAt && c.me.manage && !c.closedAt ? <Button type="button" variant="secondary" disabled={end.isPending} onClick={() => end.mutate(a)}>Terminar</Button> : null) },
        ]} />
      </Card>
      {c.me.manage && !c.closedAt && (
        <Card title="Designar a una persona">
          <form className="grid gap-3 md:grid-cols-3" aria-label="Designar" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
            <PersonPicker label="Persona" value={person} onPick={setPerson} />
            <SelectField label="Calidad" value={role} onChange={(e) => setRole(e.target.value)}>{roles.map((r) => <option key={r} value={r}>{LEGAL_ACCESS_LABEL[r]}</option>)}</SelectField>
            <FormField label="Nota (por ejemplo, N.º de la resolución)" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="md:col-span-3"><Button type="submit" disabled={!person || add.isPending}>Designar</Button></div>
          </form>
        </Card>
      )}
    </>
  );
}

function LogTab({ c }: { c: CaseDetail }) {
  return (
    <Card title="Bitácora del expediente">
      <p className="mb-2 text-sm text-[var(--color-muted)]">Cada acción queda aquí con su fecha y su autor. No se puede borrar.</p>
      <DataTable<EventRow> caption="Bitácora" rows={c.events} rowKey={(e) => e.id} columns={[{ header: 'Fecha', cell: (e) => fmtDateTime(e.at) }, { header: 'Quién', cell: (e) => e.actor }, { header: 'Detalle', cell: (e) => e.body }]} />
    </Card>
  );
}

/** Un expediente jurídico: resumen y plazos, participantes, diligencias, documentos, archivos, equipo y bitácora. */
export function LegalCasePage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('resumen');
  const q = useQuery({ queryKey: ['legal', 'case', id], queryFn: () => api<CaseDetail>(`/legal/cases/${id}`), retry: false });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['legal'] }); };
  const c = q.data;
  if (q.isLoading) return <p role="status">Cargando…</p>;
  if (q.isError || !c) return <Alert tone="warning">No encontramos este expediente o no tiene acceso a él.</Alert>;
  const mod = LEGAL_MODULE_OF_TYPE[c.type];
  const idx = c.stages.findIndex((s) => s.code === c.stage);
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: LEGAL_MODULE_LABEL[mod], to: `/juridica/${mod.replace('juridica_', '')}` }, { label: c.code }]} />
      <PageTitle>{c.code} · {c.title}</PageTitle>
      <p className="mb-3 text-sm">
        {c.typeLabel}{c.regime ? ` · ${c.regime}` : ''}{c.rexNumber ? ` · Resolución N.º ${c.rexNumber}${c.rexDate ? ` del ${fmtDate(c.rexDate)}` : ''}` : ''}{c.externalRef ? ` · ${c.externalRef}` : ''} · <strong>Reservado</strong>
      </p>
      <ol className="mb-3 flex flex-wrap gap-2" aria-label="Etapas">
        {c.stages.map((s, i) => <li key={s.code} aria-current={s.code === c.stage ? 'step' : undefined} className={`rounded px-3 py-1 text-sm ${s.code === c.stage ? 'bg-[var(--color-navy,#232d6b)] font-semibold text-white' : i < idx ? 'bg-[var(--color-surface-2,#eef1f6)]' : 'border border-[var(--color-border)]'}`}>{s.label}</li>)}
      </ol>
      {c.closedAt && <Alert tone="info" title="Expediente cerrado">Cerrado el {fmtDate(c.closedAt.slice(0, 10))}{c.closeNote ? `: ${c.closeNote}` : ''}. No admite más cambios.</Alert>}
      {c.nextDeadline && !c.closedAt && <Alert tone={c.nextDeadline.state === 'VENCIDO' ? 'danger' : 'info'}>Próximo plazo: {c.nextDeadline.label}, vence el {fmtDate(c.nextDeadline.dueDate)} ({c.nextDeadline.stateLabel}).</Alert>}
      <Tabs<Tab> label="Secciones del expediente" value={tab} onChange={setTab} tabs={[
        { id: 'resumen', label: 'Resumen y plazos' }, { id: 'participantes', label: `Participantes (${c.parties.length})` }, { id: 'diligencias', label: `Diligencias (${c.hearings.length})` },
        { id: 'documentos', label: `Documentos (${c.documents.length})` }, { id: 'archivos', label: `Archivos (${c.files.length})` }, { id: 'equipo', label: 'Equipo' }, { id: 'bitacora', label: 'Bitácora' },
      ]} />
      {tab === 'resumen' && <SummaryTab c={c} onChanged={refresh} />}
      {tab === 'participantes' && <PartiesTab c={c} onChanged={refresh} />}
      {tab === 'diligencias' && <HearingsTab c={c} onChanged={refresh} />}
      {tab === 'documentos' && <DocumentsTab c={c} onChanged={refresh} />}
      {tab === 'archivos' && <FilesTab c={c} onChanged={refresh} />}
      {tab === 'equipo' && <TeamTab c={c} onChanged={refresh} />}
      {tab === 'bitacora' && <LogTab c={c} />}
    </>
  );
}
