import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { Alert, Breadcrumb, Button, Card, DataTable, EmptyState, FormField, PageTitle, SelectField, Tabs, TextAreaField } from '../../components/ui';
import { api, downloadEvidence, downloadFile, errorMessage, postForm } from '../../lib/api';

interface Agreement { id: string; rbd: string; school: string; director: string; startYear: number; startDate: string; endDate: string; status: string }
interface Rec { id: string; type: string; verifierId: string | null; data: Record<string, string | boolean | null>; author: string; at: string; evidence: { id: string; filename: string; size: number } | null }
interface Verifier { id: string; number: number; medium: string; technicalNote: string | null; provisions: string | null; current: Rec | null }
interface Indicator { id: string; position: number; area: string; objective: string; name: string; formula: string | null; goals: string[]; goal: string | null; weight: number | null; weightRaw: string | null; assumptions: string | null; verifiers: Verifier[] }
interface Detail {
  id: string; rbd: string; school: string; director: string; currentDirector: string | null; startDate: string; endDate: string; status: string; statusNote: string | null;
  years: number[]; year: number; managementYear: number; abilities: { writeMedia: boolean; writeAccompaniment: boolean; evaluate: boolean };
  indicators: Indicator[]; accompaniment: Rec[]; commission: Rec | null; history: Rec[];
  canEditIndicators?: boolean; quality?: { issues: string[]; weightSum: number | null };
}
const fmt = (d: string) => new Date(d).toLocaleDateString('es-CL', { timeZone: 'UTC' });
const fmtTime = (d: string) => new Date(d).toLocaleString('es-CL');
const TYPE: Record<string, string> = { MEDIO: 'Medio de verificación', ACOMPANAMIENTO: 'Acompañamiento UATP', COMISION: 'Evaluación de comisión' };
type Tab = 'indicadores' | 'acompanamiento' | 'comision' | 'historial';
const TABS: { id: Tab; label: string }[] = [
  { id: 'indicadores', label: 'Indicadores y medios' }, { id: 'acompanamiento', label: 'Acompañamiento UATP' }, { id: 'comision', label: 'Evaluación de comisión' }, { id: 'historial', label: 'Historial' },
];

function EvidenceLink({ agreementId, e }: { agreementId: string; e: { id: string; filename: string } }) {
  return <button type="button" className="underline" onClick={() => downloadEvidence(agreementId, e.id, e.filename).catch(() => undefined)}>{e.filename}</button>;
}

function VerifierRow({ agreementId, year, v, canWrite, onSaved }: { agreementId: string; year: number; v: Verifier; canWrite: boolean; onSaved: () => void }) {
  const [loaded, setLoaded] = useState(v.current ? String(v.current.data.loaded) : 'false');
  const [comment, setComment] = useState(String(v.current?.data.comment ?? ''));
  const [file, setFile] = useState<File | undefined>();
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => postForm(`/planning/adp-ee/agreements/${agreementId}/records`, { year: String(year), type: 'MEDIO', verifierId: v.id, loaded, comment }, file),
    onSuccess: () => { setError(null); setFile(undefined); onSaved(); },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <li className="border-t border-[var(--color-border)] py-3">
      <p className="font-medium">Medio {v.number}: {v.medium}</p>
      {v.technicalNote && <p className="whitespace-pre-line text-sm text-[var(--color-muted)]">{v.technicalNote}</p>}
      {v.current ? (
        <p className="mt-1 text-sm">
          {v.current.data.loaded ? 'Con carga informada' : 'Sin carga informada'} · {v.current.author} · {fmtTime(v.current.at)}
          {v.current.evidence && <> · <EvidenceLink agreementId={agreementId} e={v.current.evidence} /></>}
          {v.current.data.comment ? <> · {String(v.current.data.comment)}</> : null}
        </p>
      ) : <p className="mt-1 text-sm text-[var(--color-muted)]">Sin registro este año.</p>}
      {canWrite && (
        <form className="mt-2 grid gap-2 md:grid-cols-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} aria-label={`Registrar medio ${v.number}`}>
          <SelectField label="¿Cargado?" value={loaded} onChange={(e) => setLoaded(e.target.value)}><option value="true">Sí</option><option value="false">No</option></SelectField>
          <FormField label="Respaldo (PDF, Office, imagen)" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0])} />
          <FormField label="Comentario" value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="self-end"><Button type="submit" disabled={save.isPending}>Guardar medio {v.number}</Button></div>
        </form>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
    </li>
  );
}

function AccompanimentForm({ agreementId, year, onSaved }: { agreementId: string; year: number; onSaved: () => void }) {
  const [f, setF] = useState({ date: new Date().toISOString().slice(0, 10), comment: '', commitment: '', dueDate: '' });
  const [file, setFile] = useState<File | undefined>();
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => postForm(`/planning/adp-ee/agreements/${agreementId}/records`, { year: String(year), type: 'ACOMPANAMIENTO', ...f }, file),
    onSuccess: () => { setError(null); setF({ ...f, comment: '', commitment: '', dueDate: '' }); setFile(undefined); onSaved(); },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} aria-label="Nueva entrada de acompañamiento">
      <FormField label="Fecha del acompañamiento" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required />
      <FormField label="Respaldo (opcional)" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0])} />
      <div className="md:col-span-2"><TextAreaField label="Comentario UATP" value={f.comment} onChange={(e) => setF({ ...f, comment: e.target.value })} required /></div>
      <FormField label="Compromiso (opcional)" value={f.commitment} onChange={(e) => setF({ ...f, commitment: e.target.value })} />
      <FormField label="Plazo del compromiso" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
      <div className="md:col-span-2"><Button type="submit" disabled={save.isPending}>Registrar acompañamiento</Button>{error && <Alert tone="danger">{error}</Alert>}</div>
    </form>
  );
}

function CommissionForm({ agreementId, year, current, onSaved }: { agreementId: string; year: number; current: Rec | null; onSaved: () => void }) {
  const [result, setResult] = useState(String(current?.data.result ?? 'Cumple'));
  const [observations, setObservations] = useState(String(current?.data.observations ?? ''));
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => postForm(`/planning/adp-ee/agreements/${agreementId}/records`, { year: String(year), type: 'COMISION', result, observations }),
    onSuccess: () => { setError(null); onSaved(); },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} aria-label="Evaluación de comisión">
      <SelectField label="Resultado de la evaluación" value={result} onChange={(e) => setResult(e.target.value)}>
        <option>Cumple</option><option>Cumple parcialmente</option><option>No cumple</option>
      </SelectField>
      <TextAreaField label="Observaciones" value={observations} onChange={(e) => setObservations(e.target.value)} />
      <div><Button type="submit" disabled={save.isPending}>Guardar evaluación</Button>{error && <Alert tone="danger">{error}</Alert>}</div>
    </form>
  );
}

/** Corrección de metas por año y ponderación (solo administración, queda auditada con su respaldo). */
function IndicatorEditor({ agreementId, i, onSaved }: { agreementId: string; i: Indicator; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [goals, setGoals] = useState(() => [...i.goals, '', '', '', '', ''].slice(0, 5));
  const [weight, setWeight] = useState(i.weight == null ? '' : String(Math.round(i.weight * 10000) / 100));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api(`/planning/adp-ee/agreements/${agreementId}/indicators/${i.id}`, { method: 'POST', json: { goals, weight: weight.trim() === '' ? null : Number(weight.replace(',', '.')), reason } }),
    onSuccess: () => { setError(null); setOpen(false); setReason(''); onSaved(); },
    onError: (e) => setError(errorMessage(e)),
  });
  if (!open) return <div className="mt-2"><Button type="button" variant="secondary" onClick={() => setOpen(true)} aria-label={`Corregir metas del indicador ${i.position}`}>Corregir metas y ponderación</Button></div>;
  return (
    <form className="mt-3 grid gap-2 rounded border p-3 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); setError(null); save.mutate(); }} aria-label={`Corregir indicador ${i.position}`}>
      {goals.map((g, k) => <FormField key={k} label={`Meta año ${k + 1}`} value={g} onChange={(e) => setGoals(goals.map((x, j) => (j === k ? e.target.value : x)))} />)}
      <FormField label="Ponderación (%)" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} />
      <div className="md:col-span-3"><TextAreaField label="Respaldo de la corrección" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={10} hint="Por ejemplo: «convenio firmado, página 4». Queda registrado en la auditoría con el valor anterior." /></div>
      <div className="flex gap-2 md:col-span-3">
        <Button type="submit" disabled={save.isPending}>Guardar corrección</Button>
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancelar</Button>
      </div>
      {error && <div className="md:col-span-3"><Alert tone="danger">{error}</Alert></div>}
    </form>
  );
}

export function AdpEePage() {
  const qc = useQueryClient();
  const [id, setId] = useState('');
  const [year, setYear] = useState<number | undefined>();
  const [tab, setTab] = useState<Tab>('indicadores');
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['planning', 'adp-ee', 'list'], queryFn: () => api<Agreement[]>('/planning/adp-ee/agreements'), retry: false });
  const detail = useQuery({
    queryKey: ['planning', 'adp-ee', id, year], enabled: !!id,
    queryFn: () => api<Detail>(`/planning/adp-ee/agreements/${id}${year ? `?year=${year}` : ''}`),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['planning', 'adp-ee', id] });
  const d = detail.data;
  return (
    <>
      <Breadcrumb items={[{ label: 'Planificación y Control de Gestión', to: '/planificacion' }, { label: 'ADP Directores de establecimientos' }]} />
      <PageTitle>ADP directores de establecimientos</PageTitle>
      {list.isError && <Alert tone="warning">No tiene acceso a este instrumento.</Alert>}
      {list.data && (
        <Card>
          <SelectField label="Convenio / establecimiento" value={id} onChange={(e) => { setId(e.target.value); setYear(undefined); setTab('indicadores'); }}>
            <option value="">Seleccione convenio</option>
            {list.data.map((a) => <option key={a.id} value={a.id}>{a.school} · inicio {a.startYear}{a.status === 'CERRADO' ? ' (cerrado)' : ''}</option>)}
          </SelectField>
          {!list.data.length && <p className="text-sm text-[var(--color-muted)]">Aún no hay convenios cargados.</p>}
        </Card>
      )}
      {detail.isError && <Alert tone="danger">{errorMessage(detail.error)}</Alert>}
      {d && (
        <>
          <Card title={d.school}>
            <dl className="grid gap-2 text-sm md:grid-cols-3">
              <div><dt className="font-semibold">RBD</dt><dd>{d.rbd}</dd></div>
              <div><dt className="font-semibold">Director/a del convenio</dt><dd>{d.director}</dd></div>
              <div><dt className="font-semibold">Vigencia</dt><dd>{fmt(d.startDate)} a {fmt(d.endDate)}</dd></div>
              <div><dt className="font-semibold">Estado</dt><dd>{d.status === 'CERRADO' ? `Cerrado${d.statusNote ? ` (${d.statusNote})` : ''}` : 'En seguimiento'}</dd></div>
              <div><dt className="font-semibold">Año de gestión</dt><dd>{d.managementYear}</dd></div>
              {d.currentDirector && d.currentDirector !== d.director && <div><dt className="font-semibold">Director/a vigente</dt><dd>{d.currentDirector}</dd></div>}
            </dl>
            <div className="mt-3 max-w-xs">
              <SelectField label="Año de consulta" value={d.year} onChange={(e) => setYear(Number(e.target.value))}>{d.years.map((y) => <option key={y} value={y}>{y}</option>)}</SelectField>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => downloadFile(`/api/v1/planning/adp-ee/agreements/${d.id}/ficha?year=${d.year}`, `ficha-adp-${d.rbd}-${d.year}.pdf`).catch((e) => setDownloadError(errorMessage(e)))}>Imprimir ficha de revisión (PDF)</Button>
              <Button type="button" variant="secondary" onClick={() => downloadFile(`/api/v1/planning/adp-ee/agreements/${d.id}/export`, `historial-adp-${d.rbd}.csv`).catch((e) => setDownloadError(errorMessage(e)))}>Descargar historial (Excel)</Button>
            </div>
            {downloadError && <Alert tone="danger" onClose={() => setDownloadError(null)}>{downloadError}</Alert>}
            {d.canEditIndicators && !!d.quality?.issues.length && (
              <Alert tone="warning" title="Observaciones de la carga">
                <ul className="list-disc pl-5">{d.quality.issues.map((x) => <li key={x}>{x}</li>)}</ul>
                Corrija cada indicador con «Corregir metas y ponderación», indicando el respaldo.
              </Alert>
            )}
          </Card>
          <Tabs label="Secciones del convenio" tabs={TABS} value={tab} onChange={setTab} />
          {tab === 'indicadores' && d.indicators.map((i) => (
            <Card key={i.id} title={`${i.position}. ${i.name}`}>
              <p className="text-sm text-[var(--color-muted)]">{i.area}{i.weight != null ? ` · ponderación ${Math.round(i.weight * 100)} %` : ''}</p>
              <p className="mt-1"><strong>Objetivo:</strong> {i.objective}</p>
              {i.formula && <p><strong>Fórmula:</strong> {i.formula}</p>}
              <p><strong>Meta del año {d.managementYear}:</strong> {i.goal || 'sin meta definida'}</p>
              {d.canEditIndicators && <IndicatorEditor key={`${i.id}-${i.goals.join('|')}-${i.weight}`} agreementId={d.id} i={i} onSaved={refresh} />}
              <ul>{i.verifiers.map((v) => <VerifierRow key={`${v.id}-${v.current?.id ?? 'x'}`} agreementId={d.id} year={d.year} v={v} canWrite={d.abilities.writeMedia && d.status !== 'CERRADO'} onSaved={refresh} />)}</ul>
            </Card>
          ))}
          {tab === 'acompanamiento' && (
            <Card title="Bitácora de acompañamiento del año">
              {d.abilities.writeAccompaniment && d.status !== 'CERRADO' && <AccompanimentForm agreementId={d.id} year={d.year} onSaved={refresh} />}
              {d.accompaniment.length ? (
                <DataTable<Rec> caption="Bitácora de acompañamiento" rows={d.accompaniment} rowKey={(r) => r.id} columns={[
                  { header: 'Fecha', cell: (r) => fmt(String(r.data.date)) }, { header: 'Registra', cell: (r) => r.author },
                  { header: 'Comentario', cell: (r) => r.data.comment }, { header: 'Compromiso', cell: (r) => (r.data.commitment ? `${r.data.commitment}${r.data.dueDate ? ` (plazo ${fmt(String(r.data.dueDate))})` : ''}` : '—') },
                  { header: 'Respaldo', cell: (r) => (r.evidence ? <EvidenceLink agreementId={d.id} e={r.evidence} /> : '—') },
                ]} />
              ) : <EmptyState title="Aún no hay entradas de acompañamiento para este convenio y año" />}
            </Card>
          )}
          {tab === 'comision' && (
            <Card title="Evaluación de comisión">
              {d.commission ? <p className="mb-3"><strong>{String(d.commission.data.result)}</strong> · {d.commission.author} · {fmtTime(d.commission.at)}{d.commission.data.resolution ? ` · ${String(d.commission.data.resolution)}` : ''}<br />{String(d.commission.data.observations ?? '')}</p> : <p className="mb-3 text-[var(--color-muted)]">Sin evaluación registrada para este año.</p>}
              {d.abilities.evaluate && d.status !== 'CERRADO' ? <CommissionForm key={d.commission?.id ?? 'new'} agreementId={d.id} year={d.year} current={d.commission} onSaved={refresh} /> : <p className="text-sm text-[var(--color-muted)]">La evaluación la registra la comisión habilitada para este año.</p>}
            </Card>
          )}
          {tab === 'historial' && (
            <Card title="Historial del convenio y año">
              <DataTable<Rec> caption="Historial de registros" rows={d.history} rowKey={(r) => r.id} columns={[
                { header: 'Fecha de registro', cell: (r) => fmtTime(r.at) }, { header: 'Tipo', cell: (r) => TYPE[r.type] ?? r.type }, { header: 'Quién registra', cell: (r) => r.author },
                { header: 'Detalle', cell: (r) => (r.type === 'MEDIO' ? `${r.data.loaded ? 'Con carga' : 'Sin carga'}${r.data.comment ? ` · ${r.data.comment}` : ''}` : String(r.data.result ?? r.data.comment ?? '')) },
                { header: 'Respaldo', cell: (r) => (r.evidence ? <EvidenceLink agreementId={d.id} e={r.evidence} /> : '—') },
              ]} />
            </Card>
          )}
        </>
      )}
    </>
  );
}
