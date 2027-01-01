import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, FormField, SelectField } from '../../../components/ui';
import { api, downloadFile, errorMessage, openFile, postForm } from '../../../lib/api';
import { type CdcCover, type CdcResolution, type CdcSettings, fmtDate } from './shared';

type Notice = { tone: 'success' | 'danger'; text: string } | null;
const KIND: Record<string, string> = { RESOLUCION: 'Resolución', MODIFICACION: 'Modificación' };

/**
 * Convenio: parámetros que fija Planificación (plazo mensual, cierre de antecedentes, recordatorio), bloqueo temporal de la edición mientras revisa,
 * y la resolución de cada año con el registro de sus modificaciones. Quien reporta consulta; solo Planificación modifica.
 */
export function CdcConvenio({ cover }: { cover: CdcCover }) {
  const admin = !!cover.canAdmin;
  return (
    <>
      <Settings cover={cover} admin={admin} />
      {admin && <Lock cover={cover} />}
      <Resolutions cover={cover} admin={admin} />
    </>
  );
}

function Settings({ cover, admin }: { cover: CdcCover; admin: boolean }) {
  const qc = useQueryClient();
  const s = cover.settings;
  const [form, setForm] = useState<{ day: string; closing: string; reminder: string } | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const f = form ?? { day: String(s?.reportDeadlineDay ?? 15), closing: s?.closingDate ?? '', reminder: String(s?.reminderDay ?? 1) };
  const save = useMutation({
    mutationFn: () => api<CdcSettings>(`/planning/cdc/plans/${cover.id}/settings`, { method: 'PUT', json: { reportDeadlineDay: Number(f.day), closingDate: f.closing, reminderDay: Number(f.reminder) } }),
    onSuccess: () => { setForm(null); setNotice({ tone: 'success', text: 'Parámetros guardados.' }); void qc.invalidateQueries({ queryKey: ['planning', 'cdc'] }); },
    onError: (e) => setNotice({ tone: 'danger', text: errorMessage(e) }),
  });
  const remind = useMutation({
    mutationFn: () => api<{ sent: number }>(`/planning/cdc/plans/${cover.id}/reminders`, { method: 'POST' }),
    onSuccess: (r) => setNotice({ tone: 'success', text: r.sent ? `Recordatorio enviado a ${r.sent} persona(s) que reportan.` : 'Nadie tiene reportes pendientes: no se envió ningún recordatorio.' }),
    onError: (e) => setNotice({ tone: 'danger', text: errorMessage(e) }),
  });
  return (
    <Card title="Parámetros del convenio">
      {s && (
        <ul className="mb-3 list-disc pl-5 text-sm">
          <li>Los reportes se ingresan <strong>a mes vencido</strong>: cada mes se habilita al terminar.</li>
          <li>Plazo de cada mes: el <strong>día {s.reportDeadlineDay}</strong> del mes siguiente. Pasado el plazo el reporte figura como atrasado, sin impedir su ingreso.</li>
          <li>Los antecedentes (reportes y medios de verificación) se pueden completar hasta el <strong>{fmtDate(s.closingDate)}</strong>. Los medios no bloquean el envío del reporte mensual.</li>
          <li>Recordatorio mensual por correo a quienes reportan: desde el <strong>día {s.reminderDay}</strong> de cada mes.</li>
        </ul>
      )}
      {notice && <Alert tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Alert>}
      {admin ? (
        <form className="grid gap-3 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} aria-label="Parámetros del convenio">
          <FormField label="Día límite de cada mes (1 a 28, del mes siguiente)" type="number" min={1} max={28} value={f.day} onChange={(e) => setForm({ ...f, day: e.target.value })} />
          <FormField label="Fecha de cierre de antecedentes" type="date" value={f.closing} onChange={(e) => setForm({ ...f, closing: e.target.value })} />
          <FormField label="Día del recordatorio mensual (1 a 28)" type="number" min={1} max={28} value={f.reminder} onChange={(e) => setForm({ ...f, reminder: e.target.value })} />
          <div className="flex flex-wrap gap-2 md:col-span-3">
            <Button type="submit" disabled={save.isPending || !form}>Guardar parámetros</Button>
            <Button type="button" variant="secondary" disabled={remind.isPending} onClick={() => window.confirm('Se enviará ahora el correo de recordatorio a quienes reportan y tienen pendientes. ¿Continuar?') && remind.mutate()}>Enviar el recordatorio ahora</Button>
          </div>
        </form>
      ) : <p className="text-sm text-[var(--color-muted)]">Los parámetros los fija Planificación.</p>}
    </Card>
  );
}

function Lock({ cover }: { cover: CdcCover }) {
  const qc = useQueryClient();
  const [scope, setScope] = useState<'PLAN' | 'EQUIPO' | 'INDICADOR'>('PLAN');
  const [equipo, setEquipo] = useState(cover.teams[0] ?? '');
  const [ind, setInd] = useState(cover.items[0]?.id ?? '');
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const run = useMutation({
    mutationFn: (locked: boolean) => api<{ changed: number }>(`/planning/cdc/plans/${cover.id}/lock`, { method: 'POST', json: { locked, scope, equipo: scope === 'EQUIPO' ? equipo : undefined, indicatorId: scope === 'INDICADOR' ? ind : undefined, note: note || undefined } }),
    onSuccess: (r, locked) => { setNotice({ tone: 'success', text: r.changed ? `${locked ? 'Edición bloqueada' : 'Edición habilitada'} en ${r.changed} indicador(es).` : 'No había nada que cambiar.' }); void qc.invalidateQueries({ queryKey: ['planning', 'cdc'] }); },
    onError: (e) => setNotice({ tone: 'danger', text: errorMessage(e) }),
  });
  const locked = cover.items.filter((i) => i.locked);
  return (
    <Card title="Bloqueo temporal de la edición">
      <p className="mb-3 text-sm text-[var(--color-muted)]">
        Mientras Planificación revisa, puedes bloquear que los equipos modifiquen sus reportes y archivos. Habilítalo de nuevo cuando haya observaciones por corregir (se avisa a quienes reportan).
        La revisión de Planificación sigue disponible.
      </p>
      {notice && <Alert tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Alert>}
      <div className="grid gap-3 md:grid-cols-3">
        <SelectField label="Alcance" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
          <option value="PLAN">Todo el convenio</option><option value="EQUIPO">Un equipo</option><option value="INDICADOR">Un indicador</option>
        </SelectField>
        {scope === 'EQUIPO' && <SelectField label="Equipo" value={equipo} onChange={(e) => setEquipo(e.target.value)}>{cover.teams.map((t) => <option key={t} value={t}>{t}</option>)}</SelectField>}
        {scope === 'INDICADOR' && <SelectField label="Indicador" value={ind} onChange={(e) => setInd(e.target.value)}>{cover.items.map((i) => <option key={i.id} value={i.id}>{i.code} · {i.name}</option>)}</SelectField>}
        <FormField label="Nota para los equipos (opcional)" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" disabled={run.isPending} onClick={() => run.mutate(true)}>Bloquear edición</Button>
        <Button type="button" variant="secondary" disabled={run.isPending} onClick={() => run.mutate(false)}>Habilitar edición</Button>
      </div>
      <p className="mt-3 text-sm">{locked.length ? <>Bloqueados ahora: <strong>{locked.map((i) => i.code).join(', ')}</strong></> : 'Ningún indicador está bloqueado.'}</p>
    </Card>
  );
}

function Resolutions({ cover, admin }: { cover: CdcCover; admin: boolean }) {
  const qc = useQueryClient();
  const key = ['planning', 'cdc', cover.id, 'resolutions'];
  const q = useQuery({ queryKey: key, queryFn: () => api<CdcResolution[]>(`/planning/cdc/plans/${cover.id}/resolutions`) });
  const [kind, setKind] = useState('RESOLUCION');
  const [number, setNumber] = useState('');
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [notice, setNotice] = useState<Notice>(null);
  const add = useMutation({
    mutationFn: () => postForm(`/planning/cdc/plans/${cover.id}/resolutions`, { kind, number, date, note }, file ?? undefined),
    onSuccess: () => { setNumber(''); setDate(''); setNote(''); setFile(null); setFileKey((k) => k + 1); setNotice({ tone: 'success', text: 'Resolución adjuntada.' }); void qc.invalidateQueries({ queryKey: key }); },
    onError: (e) => setNotice({ tone: 'danger', text: errorMessage(e) }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/planning/cdc/plans/${cover.id}/resolutions/${id}`, { method: 'DELETE' }),
    onSuccess: () => { setNotice({ tone: 'success', text: 'Resolución quitada. Queda registrada en el historial.' }); void qc.invalidateQueries({ queryKey: key }); },
    onError: (e) => setNotice({ tone: 'danger', text: errorMessage(e) }),
  });
  const list = q.data ?? [];
  const url = (r: CdcResolution) => `/api/v1/planning/cdc/plans/${cover.id}/resolutions/${r.id}`;
  const fail = (e: unknown) => setNotice({ tone: 'danger', text: errorMessage(e) });
  const submit = () => {
    const dup = list.find((r) => r.name === file?.name && (r.number ?? '') === number.trim());
    if (dup) { setNotice({ tone: 'danger', text: 'Ese archivo ya está adjunto con el mismo número. Quite el anterior si desea reemplazarlo.' }); return; }
    add.mutate();
  };
  return (
    <Card title="Resolución del convenio y sus modificaciones">
      {cover.resolution && <p className="mb-2 text-sm">Resolución registrada en el catálogo: <strong>{cover.resolution}</strong></p>}
      {q.isError && <Alert tone="danger">{errorMessage(q.error)}</Alert>}
      {q.data && !list.length && <p className="mb-2 text-sm text-[var(--color-muted)]">Aún no se adjunta el archivo de la resolución de este año.</p>}
      <ul className="mb-4 divide-y divide-[var(--color-card-border)]">
        {list.map((r) => (
          <li key={r.id} className="py-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <strong>{KIND[r.kind] ?? r.kind}{r.number ? ` N.º ${r.number}` : ''}</strong>{r.date ? ` · ${fmtDate(r.date)}` : ''}
                <p className="text-[var(--color-muted)]">{r.name}</p>
                {r.note && <p>{r.note}</p>}
                <p className="text-xs text-[var(--color-muted)]">Registrada por {r.by} el {fmtDate(r.at)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" icon="visibility" aria-label={`Abrir ${r.name}`} onClick={() => openFile(url(r), r.name).catch(fail)}>Abrir</Button>
                <Button type="button" variant="tertiary" icon={null} aria-label={`Descargar ${r.name}`} onClick={() => downloadFile(url(r), r.name).catch(fail)}>Descargar</Button>
                {admin && <Button type="button" variant="danger" icon="delete" aria-label={`Quitar ${r.name}`} disabled={remove.isPending} onClick={() => { if (window.confirm(`¿Quitar «${r.name}»? Se retira de la lista y queda registrado en el historial.`)) remove.mutate(r.id); }}>Quitar</Button>}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {admin && (
        <form className="grid gap-3 border-t border-[var(--color-card-border)] pt-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); submit(); }} aria-label="Adjuntar resolución">
          <h3 className="text-base font-semibold md:col-span-2">Adjuntar una resolución</h3>
          <SelectField label="Tipo" value={kind} onChange={(e) => setKind(e.target.value)}><option value="RESOLUCION">Resolución del año</option><option value="MODIFICACION">Modificación</option></SelectField>
          <FormField label="Número (opcional)" value={number} maxLength={40} onChange={(e) => setNumber(e.target.value)} hint="Por ejemplo 05844/2026" />
          <FormField label="Fecha (opcional)" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <FormField label="Qué cambia o a qué corresponde (opcional)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          <div className="md:col-span-2">
            <label htmlFor="cdc-res-file" className="mb-1 block text-sm font-semibold">Archivo de la resolución (PDF)</label>
            <div className="flex flex-wrap items-center gap-3">
              <input key={fileKey} id="cdc-res-file" type="file" accept=".pdf,.doc,.docx" className="peer sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              <label htmlFor="cdc-res-file" className="btn btn-secondary cursor-pointer peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">Elegir archivo</label>
              <span className="text-sm">{file ? file.name : 'Ningún archivo elegido'}</span>
              {file && <button type="button" className="text-sm text-[var(--color-primary)] underline" onClick={() => { setFile(null); setFileKey((k) => k + 1); }}>Quitar selección</button>}
            </div>
          </div>
          {notice && <div className="md:col-span-2"><Alert tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Alert></div>}
          <div className="md:col-span-2"><Button type="submit" icon="upload" disabled={add.isPending || !file}>Adjuntar resolución</Button></div>
        </form>
      )}
      {!admin && notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
    </Card>
  );
}