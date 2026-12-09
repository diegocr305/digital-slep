import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LEGAL_HEARING_KINDS, LEGAL_HEARING_LABEL, LEGAL_HEARING_STATUS_LABEL, LEGAL_MODALITIES, LEGAL_MODALITY_LABEL, LEGAL_NOTICE_LABEL, LEGAL_NOTICE_VIAS, LEGAL_PARTY_KINDS, LEGAL_PARTY_LABEL } from '@slep/shared';
import { useState, Suspense, lazy } from 'react';
import { Alert, Button, Card, DataTable, EmptyState, FormField, SelectField, TextAreaField } from '../../components/ui';
import { api, errorMessage, postForm } from '../../lib/api';
import { CaseDetail, DocSummary, Hearing, Party, fmtDateTime, santiagoParts } from './legalTypes';
const RichTextEditor = lazy(() => import('../../components/RichTextEditor').then((m) => ({ default: m.RichTextEditor })));

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
type Props = { c: CaseDetail; onChanged: () => void };
const usePost = (path: string, onChanged: () => void, setError: (m: string) => void) => useMutation({
  mutationFn: (json: object) => api<unknown>(path, { method: 'POST', json }),
  onSuccess: () => { setError(''); onChanged(); }, onError: (e) => setError(errorMessage(e)),
});

// ---------- participantes ----------
export function PartiesTab({ c, onChanged }: Props) {
  const [error, setError] = useState('');
  const [f, setF] = useState({ kind: 'TESTIGO', fullName: '', run: '', position: '', email: '', phone: '' });
  const add = usePost(`/legal/cases/${c.id}/parties`, () => { setF({ kind: 'TESTIGO', fullName: '', run: '', position: '', email: '', phone: '' }); onChanged(); }, setError);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      {error && <Alert tone="danger">{error}</Alert>}
      <Card title="Participantes">
        {!c.parties.length ? <EmptyState title="Sin participantes">Agregue a inculpados, denunciantes y testigos para citarlos.</EmptyState> : (
          <DataTable<Party> caption="Participantes" rows={c.parties} rowKey={(p) => p.id} columns={[
            { header: 'Nombre', cell: (p) => <><strong>{p.fullName}</strong>{p.run && <span className="block text-sm text-[var(--color-muted)]">{p.run}</span>}</> },
            { header: 'Calidad', cell: (p) => LEGAL_PARTY_LABEL[p.kind as keyof typeof LEGAL_PARTY_LABEL] ?? p.kind },
            { header: 'Cargo', cell: (p) => p.position ?? '—' },
            { header: 'Contacto', cell: (p) => [p.email, p.phone].filter(Boolean).join(' · ') || '—' },
          ]} />
        )}
      </Card>
      {c.me.write && !c.closedAt && (
        <Card title="Agregar participante">
          <form className="grid gap-3 md:grid-cols-3" aria-label="Agregar participante" onSubmit={(e) => { e.preventDefault(); add.mutate({ ...f, run: f.run || undefined, email: f.email || undefined }); }}>
            <SelectField label="Calidad" value={f.kind} onChange={set('kind')}>{LEGAL_PARTY_KINDS.map((k) => <option key={k} value={k}>{LEGAL_PARTY_LABEL[k]}</option>)}</SelectField>
            <FormField label="Nombre completo" value={f.fullName} onChange={set('fullName')} required minLength={3} />
            <FormField label="RUN (opcional)" value={f.run} onChange={set('run')} />
            <FormField label="Cargo o calidad funcionaria" value={f.position} onChange={set('position')} />
            <FormField label="Correo" type="email" value={f.email} onChange={set('email')} />
            <FormField label="Teléfono" value={f.phone} onChange={set('phone')} />
            <div className="md:col-span-3"><Button type="submit" disabled={add.isPending || f.fullName.trim().length < 3}>Agregar</Button></div>
          </form>
        </Card>
      )}
    </>
  );
}

// ---------- diligencias ----------
function HearingRow({ h, c, onChanged, setError }: { h: Hearing; c: CaseDetail; onChanged: () => void; setError: (m: string) => void }) {
  const p = santiagoParts(h.scheduledAt);
  const [mode, setMode] = useState<'' | 'move' | 'result'>('');
  const [date, setDate] = useState(p.date);
  const [time, setTime] = useState(p.time);
  const [reason, setReason] = useState('');
  const [status, setStatus] = useState('REALIZADA');
  const [note, setNote] = useState('');
  const done = () => { setMode(''); setReason(''); setNote(''); onChanged(); };
  const move = usePost(`/legal/cases/${c.id}/hearings/${h.id}/reschedule`, done, setError);
  const result = usePost(`/legal/cases/${c.id}/hearings/${h.id}/result`, done, setError);
  return (
    <div className="grid gap-2">
      {h.status !== 'REALIZADA' && c.me.write && !c.closedAt && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => setMode(mode === 'move' ? '' : 'move')}>Reprogramar</Button>
          <Button type="button" variant="secondary" onClick={() => setMode(mode === 'result' ? '' : 'result')}>Registrar resultado</Button>
        </div>
      )}
      {mode === 'move' && (
        <form className="grid gap-2 rounded border border-[var(--color-border)] p-2" aria-label="Reprogramar diligencia" onSubmit={(e) => { e.preventDefault(); move.mutate({ date, time, reason }); }}>
          <div className="grid gap-2 md:grid-cols-3"><FormField label="Nueva fecha" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /><FormField label="Hora" type="time" value={time} onChange={(e) => setTime(e.target.value)} required /></div>
          <TextAreaField label="Razón del cambio" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} required minLength={5} />
          <div><Button type="submit" disabled={move.isPending || reason.trim().length < 5}>Guardar cambio</Button></div>
        </form>
      )}
      {mode === 'result' && (
        <form className="grid gap-2 rounded border border-[var(--color-border)] p-2" aria-label="Resultado de la diligencia" onSubmit={(e) => { e.preventDefault(); result.mutate({ status, note: note || undefined }); }}>
          <SelectField label="Resultado" value={status} onChange={(e) => setStatus(e.target.value)}><option value="REALIZADA">Realizada</option><option value="NO_COMPARECE">No compareció</option><option value="SUSPENDIDA">Suspendida</option></SelectField>
          <TextAreaField label="Constancia" value={note} onChange={(e) => setNote(e.target.value)} rows={2} hint="Obligatoria si no se realizó." />
          <div><Button type="submit" disabled={result.isPending || (status !== 'REALIZADA' && note.trim().length < 3)}>Guardar resultado</Button></div>
        </form>
      )}
    </div>
  );
}

export function HearingsTab({ c, onChanged }: Props) {
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [f, setF] = useState({ partyId: '', kind: 'DECLARACION', modality: 'PRESENCIAL', date: today(), time: '10:00', place: '' });
  const add = usePost(`/legal/cases/${c.id}/hearings`, onChanged, setError);
  const [n, setN] = useState({ partyId: '', subject: '', via: 'PERSONAL', outcome: 'EXITOSA', note: '' });
  const notice = useMutation({
    mutationFn: () => api<{ failed: number; hint: string | null }>(`/legal/cases/${c.id}/notices`, { method: 'POST', json: { ...n, note: n.note || undefined } }),
    onSuccess: (r) => { setError(''); setMsg(r.hint ?? 'Notificación registrada.'); setN({ ...n, subject: '', note: '' }); onChanged(); }, onError: (e) => { setMsg(''); setError(errorMessage(e)); },
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const can = c.me.write && !c.closedAt;
  return (
    <>
      {error && <Alert tone="danger">{error}</Alert>}
      <Card title="Diligencias y citaciones">
        <p className="mb-2 text-sm text-[var(--color-muted)]">La agenda no es una notificación formal: registre abajo cada intento de notificación con su resultado.</p>
        {!c.hearings.length ? <EmptyState title="Sin diligencias">Programe la primera citación.</EmptyState> : (
          <DataTable<Hearing> caption="Diligencias" rows={c.hearings} rowKey={(h) => h.id} columns={[
            { header: 'Fecha y hora', cell: (h) => fmtDateTime(h.scheduledAt) },
            { header: 'Diligencia', cell: (h) => <>{LEGAL_HEARING_LABEL[h.kind as keyof typeof LEGAL_HEARING_LABEL] ?? h.kind}<span className="block text-sm text-[var(--color-muted)]">{LEGAL_MODALITY_LABEL[h.modality as keyof typeof LEGAL_MODALITY_LABEL] ?? h.modality}{h.place ? ` · ${h.place}` : ''}</span></> },
            { header: 'Participante', cell: (h) => h.partyName ?? '—' },
            { header: 'Estado', cell: (h) => <>{LEGAL_HEARING_STATUS_LABEL[h.status as keyof typeof LEGAL_HEARING_STATUS_LABEL] ?? h.status}{h.note && <span className="block text-sm text-[var(--color-muted)]">{h.note}</span>}</> },
            { header: 'Acciones', cell: (h) => <HearingRow h={h} c={c} onChanged={onChanged} setError={setError} /> },
          ]} />
        )}
      </Card>
      {can && (
        <Card title="Programar una diligencia">
          <form className="grid gap-3 md:grid-cols-3" aria-label="Programar diligencia" onSubmit={(e) => { e.preventDefault(); add.mutate({ ...f, partyId: f.partyId || undefined, place: f.place || undefined }); }}>
            <SelectField label="Diligencia" value={f.kind} onChange={set('kind')}>{LEGAL_HEARING_KINDS.map((k) => <option key={k} value={k}>{LEGAL_HEARING_LABEL[k]}</option>)}</SelectField>
            <SelectField label="Participante" value={f.partyId} onChange={set('partyId')}><option value="">Sin participante</option>{c.parties.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</SelectField>
            <SelectField label="Modalidad" value={f.modality} onChange={set('modality')}>{LEGAL_MODALITIES.map((m) => <option key={m} value={m}>{LEGAL_MODALITY_LABEL[m]}</option>)}</SelectField>
            <FormField label="Fecha" type="date" value={f.date} onChange={set('date')} required />
            <FormField label="Hora" type="time" value={f.time} onChange={set('time')} required />
            <FormField label="Lugar o enlace" value={f.place} onChange={set('place')} />
            <div className="md:col-span-3"><Button type="submit" disabled={add.isPending}>Programar</Button></div>
          </form>
        </Card>
      )}
      {can && !!c.parties.length && (
        <Card title="Registrar una notificación">
          {msg && <Alert tone="info" onClose={() => setMsg('')}>{msg}</Alert>}
          <form className="grid gap-3 md:grid-cols-3" aria-label="Registrar notificación" onSubmit={(e) => { e.preventDefault(); notice.mutate(); }}>
            <SelectField label="Persona notificada" value={n.partyId} onChange={(e) => setN({ ...n, partyId: e.target.value })} required><option value="">Seleccione</option>{c.parties.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</SelectField>
            <FormField label="Qué se notifica" value={n.subject} onChange={(e) => setN({ ...n, subject: e.target.value })} required minLength={3} />
            <SelectField label="Vía" value={n.via} onChange={(e) => setN({ ...n, via: e.target.value })}>{LEGAL_NOTICE_VIAS.map((v) => <option key={v} value={v}>{LEGAL_NOTICE_LABEL[v]}</option>)}</SelectField>
            <SelectField label="Resultado" value={n.outcome} onChange={(e) => setN({ ...n, outcome: e.target.value })}><option value="EXITOSA">Efectuada</option><option value="INFRUCTUOSA">Intento infructuoso</option></SelectField>
            <FormField label="Observación" value={n.note} onChange={(e) => setN({ ...n, note: e.target.value })} />
            <div className="md:col-span-3"><Button type="submit" disabled={notice.isPending || !n.partyId || n.subject.trim().length < 3}>Registrar</Button></div>
          </form>
        </Card>
      )}
    </>
  );
}

// ---------- documentos ----------
interface DocDetail { id: string; title: string; status: string; currentVersion: number; version: number; content: string; versionStatus: 'BORRADOR' | 'FINAL'; missing: string[]; versions: { version: number; status: string; reason: string | null }[] }

function DocEditor({ c, doc, onChanged }: { c: CaseDetail; doc: DocSummary; onChanged: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['legal', 'doc', c.id, doc.id, doc.currentVersion, doc.status], queryFn: () => api<DocDetail>(`/legal/cases/${c.id}/documents/${doc.id}`) });
  const [text, setText] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const d = q.data;
  const content = text ?? d?.content ?? '';
  const final = d?.versionStatus === 'FINAL';
  const missing = [...new Set([...content.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/gi)].map((m) => m[1]))];
  const refresh = () => { setText(null); setReason(''); qc.invalidateQueries({ queryKey: ['legal', 'doc', c.id, doc.id] }); onChanged(); };
  const save = useMutation({
    mutationFn: () => api<{ version: number; created: boolean }>(`/legal/cases/${c.id}/documents/${doc.id}`, { method: 'POST', json: { content, reason: reason || undefined } }),
    onSuccess: (r) => { setError(''); setInfo(r.created ? `Se creó la versión ${r.version}.` : 'Borrador guardado.'); refresh(); }, onError: (e) => { setInfo(''); setError(errorMessage(e)); },
  });
  const finalize = useMutation({
    mutationFn: async () => { if (text !== null && text !== d?.content) await api(`/legal/cases/${c.id}/documents/${doc.id}`, { method: 'POST', json: { content: text } }); return api<{ version: number; folioFrom: number; folioTo: number }>(`/legal/cases/${c.id}/documents/${doc.id}/finalize`, { method: 'POST', json: {} }); },
    onSuccess: (r) => { setError(''); setInfo(`Finalizado: versión ${r.version}, fojas ${r.folioFrom} a ${r.folioTo}.`); refresh(); }, onError: (e) => { setInfo(''); setError(errorMessage(e)); },
  });
  if (q.isLoading || !d) return <p role="status">Cargando…</p>;
  const pdf = (v?: number) => `/api/v1/legal/cases/${c.id}/documents/${doc.id}/pdf${v ? `?version=${v}` : ''}`;
  return (
    <div className="mt-3 grid gap-3" aria-label={`Documento ${doc.title}`}>
      {error && <Alert tone="danger">{error}</Alert>}
      {info && <Alert tone="success" onClose={() => setInfo('')}>{info}</Alert>}
      {!!missing.length && !final && <Alert tone="warning" title="Faltan datos">Complete {missing.map((m) => `{{${m}}}`).join(', ')}: se llenan solos desde el expediente (designe a la persona) o escríbalos en el texto.</Alert>}
      <p className="text-sm">Versión {d.version} de {d.currentVersion} · {final ? 'finalizada: no se edita, una corrección crea una versión nueva' : 'borrador'}</p>
      <Suspense fallback={<p role="status">Cargando el editor…</p>}><RichTextEditor key={`${doc.id}-${d.version}-${d.versionStatus}`} label="Texto del documento" value={d.content} onChange={setText} disabled={!c.me.write || !!c.closedAt} rows={18}
        hint="Use la barra para dar formato. Lo que ve aquí es lo que sale en el PDF." /></Suspense>
      {final && c.me.write && <FormField label="Razón de la corrección" hint="Obligatoria: la versión final no se modifica, se crea una nueva." value={reason} onChange={(e) => setReason(e.target.value)} />}
      <div className="flex flex-wrap gap-2">
        {c.me.write && !c.closedAt && <Button type="button" variant="secondary" disabled={save.isPending || (text === null) || (final && reason.trim().length < 3)} onClick={() => save.mutate()}>{final ? 'Guardar como versión nueva' : 'Guardar borrador'}</Button>}
        {c.me.write && !c.closedAt && !final && <Button type="button" disabled={finalize.isPending} onClick={() => finalize.mutate()}>Finalizar y generar PDF</Button>}
        {doc.versions.filter((v) => v.hasPdf).map((v) => <a key={v.version} className="underline" href={pdf(v.version)}>PDF versión {v.version} (fojas {v.folioFrom}-{v.folioTo})</a>)}
      </div>
    </div>
  );
}

export function DocumentsTab({ c, onChanged }: Props) {
  const [error, setError] = useState('');
  const [tpl, setTpl] = useState('');
  const [party, setParty] = useState('');
  const [title, setTitle] = useState('');
  const [open, setOpen] = useState<string>('');
  const create = useMutation({
    mutationFn: () => api<{ id: string }>(`/legal/cases/${c.id}/documents`, { method: 'POST', json: { templateCode: tpl || undefined, partyId: party || undefined, title: title || undefined } }),
    onSuccess: (r) => { setError(''); setTitle(''); setOpen(r.id); onChanged(); }, onError: (e) => setError(errorMessage(e)),
  });
  const folders = [...new Set(c.templates.map((t) => t.folder ?? 'General'))];
  const sel = c.documents.find((d) => d.id === open);
  return (
    <>
      {error && <Alert tone="danger">{error}</Alert>}
      {c.me.write && !c.closedAt && (
        <Card title="Nuevo documento">
          <form className="grid gap-3 md:grid-cols-3" aria-label="Nuevo documento" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <SelectField label="Plantilla" value={tpl} onChange={(e) => setTpl(e.target.value)}>
              <option value="">Documento en blanco</option>
              {folders.map((f) => <optgroup key={f} label={f}>{c.templates.filter((t) => (t.folder ?? 'General') === f).map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</optgroup>)}
            </SelectField>
            <SelectField label="Dirigido a o relativo a" value={party} onChange={(e) => setParty(e.target.value)}><option value="">Nadie en particular</option>{c.parties.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</SelectField>
            <FormField label={tpl ? 'Título (opcional)' : 'Título'} value={title} onChange={(e) => setTitle(e.target.value)} />
            <div className="md:col-span-3"><Button type="submit" disabled={create.isPending || (!tpl && title.trim().length < 3)}>Crear documento</Button></div>
          </form>
        </Card>
      )}
      <Card title="Documentos del expediente">
        {!c.documents.length ? <EmptyState title="Sin documentos">Cree el primero desde una plantilla.</EmptyState> : (
          <DataTable<DocSummary> caption="Documentos" rows={c.documents} rowKey={(d) => d.id} columns={[
            { header: 'Documento', cell: (d) => <strong>{d.title}</strong> },
            { header: 'Estado', cell: (d) => `${d.status === 'FINAL' ? 'Finalizado' : 'Borrador'} · versión ${d.currentVersion}` },
            { header: 'Fojas', cell: (d) => d.versions.filter((v) => v.folioFrom).map((v) => `v${v.version}: ${v.folioFrom}-${v.folioTo}`).join(', ') || '—' },
            { header: 'Acciones', cell: (d) => <Button type="button" variant="secondary" onClick={() => setOpen(open === d.id ? '' : d.id)}>{open === d.id ? 'Cerrar' : 'Abrir'}</Button> },
          ]} />
        )}
        {sel && <DocEditor key={sel.id} c={c} doc={sel} onChanged={onChanged} />}
      </Card>
    </>
  );
}

// ---------- archivos ----------
export function FilesTab({ c, onChanged }: Props) {
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('ANTECEDENTE');
  const [file, setFile] = useState<File | undefined>();
  const up = useMutation({
    mutationFn: () => postForm<{ id: string }>(`/legal/cases/${c.id}/files`, { title, kind }, file),
    onSuccess: () => { setError(''); setTitle(''); setFile(undefined); onChanged(); }, onError: (e) => setError(errorMessage(e)),
  });
  return (
    <>
      {error && <Alert tone="danger">{error}</Alert>}
      <Card title="Archivos y antecedentes">
        {!c.files.length ? <EmptyState title="Sin archivos">Adjunte la resolución, denuncia, descargos y demás antecedentes.</EmptyState> : (
          <DataTable<CaseDetail['files'][number]> caption="Archivos" rows={c.files} rowKey={(f) => f.id} columns={[
            { header: 'Título', cell: (f) => <a className="underline" href={`/api/v1/legal/cases/${c.id}/files/${f.id}`}>{f.title}</a> },
            { header: 'Archivo', cell: (f) => `${f.filename} (${Math.round(f.size / 1024)} KB)` },
            { header: 'Fojas', cell: (f) => (f.folioFrom ? `${f.folioFrom}-${f.folioTo}` : 'Sin foliar') },
          ]} />
        )}
      </Card>
      {c.me.write && !c.closedAt && (
        <Card title="Agregar un archivo">
          <form className="grid gap-3 md:grid-cols-3" aria-label="Agregar archivo" onSubmit={(e) => { e.preventDefault(); up.mutate(); }}>
            <FormField label="Título" value={title} onChange={(e) => setTitle(e.target.value)} required minLength={3} />
            <SelectField label="Tipo" value={kind} onChange={(e) => setKind(e.target.value)}><option value="ANTECEDENTE">Antecedente</option><option value="ESCRITO">Escrito</option><option value="DESCARGOS">Descargos</option><option value="RESOLUCION">Resolución</option><option value="OTRO">Otro</option></SelectField>
            <FormField label="Archivo (PDF, Office, imagen; máx. 10 MB)" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0])} required />
            <div className="md:col-span-3"><Button type="submit" disabled={up.isPending || !file || title.trim().length < 3}>Subir</Button></div>
          </form>
          <p className="mt-2 text-sm text-[var(--color-muted)]">Los PDF se foliaron automáticamente (una foja por página). Foliación provisoria, a validar con Jurídica.</p>
        </Card>
      )}
      {!!c.index.length && (
        <Card title="Índice del expediente">
          <DataTable<CaseDetail['index'][number]> caption="Índice" rows={c.index} rowKey={(i) => `${i.folioFrom}-${i.title}`} columns={[{ header: 'Fojas', cell: (i) => `${i.folioFrom}-${i.folioTo}` }, { header: 'Contenido', cell: (i) => i.title }, { header: 'Tipo', cell: (i) => (i.kind === 'DOCUMENTO' ? 'Documento' : 'Archivo') }]} />
        </Card>
      )}
    </>
  );
}
