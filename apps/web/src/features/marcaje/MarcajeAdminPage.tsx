import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { PersonSearch } from '../../components/PersonSearch';
import { Alert, Breadcrumb, Button, Card, DataTable, FormField, PageTitle, SelectField, Tabs, TextAreaField } from '../../components/ui';
import { AuthConfig, api, authApi, downloadFile, errorMessage } from '../../lib/api';
import { PinsTab } from './PinsTab';
import { AdminMark, CHANNEL_LABEL, Device, Phone, REJECTION_LABEL, Rejection, SharedPhone, Site, Summary, SummaryRow, fmtMinutes, geoDetail } from './types';
function MarkCell({ m }: { m?: AdminMark }) {
  if (!m) return <>—</>;
  return <>{m.time} · {CHANNEL_LABEL[m.channel] ?? m.channel}<span className="block text-sm text-[var(--color-muted)]">{geoDetail(m)}</span>{m.phone && <span className="block text-sm text-[var(--color-muted)]">Celular {m.phone}</span>}</>;
}

type Tab = 'hoy' | 'sede' | 'tabletas' | 'pines' | 'celulares' | 'exportar' | 'contingencia';
const BASE = '/marcaje/admin';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const COLUMNS: [string, string][] = [['run', 'RUN'], ['nombre', 'Nombre'], ['fecha', 'Fecha'], ['entrada', 'Entrada'], ['salida', 'Salida'], ['minutos', 'Minutos'], ['estado', 'Estado'], ['via_entrada', 'Vía de entrada'], ['via_salida', 'Vía de salida'], ['celular_entrada', 'Celular de entrada'], ['celular_salida', 'Celular de salida']];

function TodayTab() {
  const [date, setDate] = useState(today());
  const qc = useQueryClient();
  const [reviewing, setReviewing] = useState<{ id: string; label: string } | null>(null);
  const [result, setResult] = useState<'CONFORME' | 'OBJETADA'>('CONFORME');
  const [reason, setReason] = useState('');
  const [rvError, setRvError] = useState('');
  const review = useMutation({
    mutationFn: () => api(`${BASE}/marks/${reviewing!.id}/review`, { method: 'POST', json: { result, reason } }),
    onSuccess: () => { setReviewing(null); setReason(''); setRvError(''); qc.invalidateQueries({ queryKey: ['marcaje-admin'] }); },
    onError: (e) => setRvError(errorMessage(e)),
  });
  const q = useQuery({ queryKey: ['marcaje-admin', 'summary', date], queryFn: () => api<Summary>(`${BASE}/summary?date=${date}`), refetchInterval: 60_000 });
  return (
    <Card title="Marcas del día">
      <FormField label="Día" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
      {q.isError && <Alert tone="danger">{errorMessage(q.error)}</Alert>}
      {q.data && (
        <>
          {q.data.totals.pendingReview > 0 && <Alert tone="warning">Hay {q.data.totals.pendingReview} marca(s) observada(s) por revisar. Use el botón «Revisar» de la fila: la revisión deja registrado quién la hizo, cuándo y por qué, y no modifica la marca.</Alert>}
          <p className="mb-2 text-sm">{q.data.totals.people} persona(s) con marcas ({q.data.totals.marks} marcas). Las marcas no se editan: lo que falte se corrige en Rectificación de asistencia o con una marca de contingencia.</p>
          {reviewing && (
            <form aria-label="Revisar marca observada" className="mb-3 rounded border border-[var(--color-border)] p-3" onSubmit={(e) => { e.preventDefault(); review.mutate(); }}>
              <p className="mb-2 font-semibold">Revisar la {reviewing.label}</p>
              <SelectField label="Resultado" value={result} onChange={(e) => setResult(e.target.value as 'CONFORME' | 'OBJETADA')}>
                <option value="CONFORME">Conforme: la marca es válida</option>
                <option value="OBJETADA">Objetada: hay que investigar</option>
              </SelectField>
              <TextAreaField label="Motivo" value={reason} onChange={(e) => setReason(e.target.value)} required />
              <p className="mb-2 text-sm text-[var(--color-muted)]">Por ejemplo: «era el celular de su pareja, que trabaja en la oficina». Queda guardado con su nombre y la fecha; la marca original no se modifica.</p>
              {rvError && <Alert tone="danger">{rvError}</Alert>}
              <div className="flex gap-2"><Button type="submit" disabled={review.isPending || reason.trim().length < 5}>Guardar la revisión</Button><Button type="button" variant="secondary" onClick={() => setReviewing(null)}>Cancelar</Button></div>
            </form>
          )}
          <DataTable<SummaryRow> caption="Marcas del día" rows={q.data.rows} rowKey={(r) => r.userId} columns={[
            { header: 'Persona', cell: (r) => <>{r.name}<span className="block text-sm text-[var(--color-muted)]">{r.run}</span></> },
            { header: 'Entrada', cell: (r) => <MarkCell m={r.entry} /> },
            { header: 'Salida', cell: (r) => <MarkCell m={r.exit} /> },
            { header: 'Marcas del día', cell: (r) => {
              const all = r.all ?? [];
              const ins = all.filter((m) => m.kind === 'ENTRADA').length, outs = all.length - ins;
              return all.length ? (
                <details>
                  <summary className="cursor-pointer font-semibold">{all.length} {all.length === 1 ? 'marca' : 'marcas'} ({ins} {ins === 1 ? 'entrada' : 'entradas'}, {outs} {outs === 1 ? 'salida' : 'salidas'})</summary>
                  <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">{all.map((m) => <li key={m.id}><strong>{m.kind === 'ENTRADA' ? 'Entrada' : 'Salida'}</strong> {m.time} · {CHANNEL_LABEL[m.channel] ?? m.channel}{m.status !== 'VALIDA' ? ` · ${m.status.toLowerCase()}` : ''}</li>)}</ol>
                </details>
              ) : '—';
            } },            { header: 'Tiempo', cell: (r) => fmtMinutes(r.minutes) },
            { header: 'Avisos', cell: (r) => (r.flags.length ? <ul className="list-none space-y-1">{r.flags.map((f) => <li key={f} className={f.startsWith('ALERTA') ? 'font-bold text-[var(--color-danger)]' : 'font-semibold text-[var(--color-danger)]'}>{f}</li>)}</ul> : '—') },
            { header: 'Revisión', cell: (r) => {
              const pending = ([['Entrada', r.entry], ['Salida', r.exit]] as const).filter(([, m]) => m && m.status === 'OBSERVADA' && !m.review);
              return pending.length ? <div className="flex flex-wrap gap-2">{pending.map(([l, m]) => <Button key={l} type="button" variant="secondary" onClick={() => { setReviewing({ id: m!.id, label: `${l.toLowerCase()} de ${r.name} (${m!.time})` }); setRvError(''); }}>Revisar {l.toLowerCase()}</Button>)}</div> : '—';
            } },
          ]} />
          {q.data.pinStats.initial > 0 && <Alert tone="info">{q.data.pinStats.initial} de {q.data.pinStats.withPin} personas con PIN siguen con el <strong>PIN inicial</strong> (no lo han cambiado). Sus marcas en la tableta salen con el aviso «PIN inicial sin cambiar».</Alert>}
          {!!q.data.pinFailures.length && <p className="mb-2 text-sm"><strong>Intentos fallidos de PIN hoy:</strong> {q.data.pinFailures.map((f) => `${f.name} (${f.count})`).join(', ')}.</p>}
          <h3 className="mt-4 font-semibold">Intentos rechazados del día ({q.data.totals.rejected})</h3>
          <p className="mb-2 text-sm text-[var(--color-muted)]">Marcas desde el celular que el sistema no aceptó. Sirven para comprobar que la geocerca funciona; la distancia es aproximada y no se guardan coordenadas.</p>
          {q.data.rejections.length ? (
            <DataTable<Rejection> caption="Intentos rechazados del día" rows={q.data.rejections} rowKey={(r) => `${r.at}-${r.name}`} columns={[
              { header: 'Hora', cell: (r) => r.time },
              { header: 'Persona', cell: (r) => r.name },
              { header: 'Motivo', cell: (r) => REJECTION_LABEL[r.code] ?? r.code },
              { header: 'Distancia a la sede', cell: (r) => (r.distanceM != null ? `${r.distanceM.toLocaleString('es-CL')} m` : '—') },
              { header: 'Precisión', cell: (r) => (r.accuracyM != null ? `±${r.accuracyM} m` : '—') },
            ]} />
          ) : <p className="text-sm">Ninguno.</p>}
          {!!q.data.withoutEntry.length && <p className="mt-3 text-sm"><strong>Sin entrada este día</strong> (personas con PIN o con marcas en los últimos 30 días): {q.data.withoutEntry.map((p) => p.name).join(', ')}.</p>}
        </>
      )}
    </Card>
  );
}

type MailFields = { mailUser: string; mailFromName: string; mailPass: string };
/** Lo que se envía de la casilla: la clave solo si se escribió una nueva; sin correo se quita la casilla (y su clave). */
const mailJson = (f: MailFields) => ({ mailUser: f.mailUser.trim() || null, mailFromName: f.mailFromName.trim() || null, ...(f.mailPass.trim() ? { mailPass: f.mailPass } : {}) });
/** Casilla de Google propia de la sede: de ahí salen los comprobantes de las tabletas de ese establecimiento. */
function SiteMailFields<T extends MailFields>({ f, set, configured }: { f: T; set: (k: keyof T) => (e: { target: { value: string } }) => void; configured: boolean }) {
  return (
    <fieldset className="mb-3 rounded border border-[var(--color-border)] p-3">
      <legend className="px-1 font-semibold">Casilla de envío de esta sede (opcional)</legend>
      <p className="mb-2 text-sm text-[var(--color-muted)]">Los comprobantes de las marcas hechas en las tabletas de esta sede salen desde esta casilla de Google, para repartir la cuota diaria de envío entre los establecimientos. Sin casilla, salen de la casilla general.</p>
      <div className="grid gap-3 md:grid-cols-3">
        <FormField label="Correo de la casilla" type="email" value={f.mailUser} onChange={set('mailUser' as keyof T)} placeholder="asistencia.escuelaamerica@slepvalparaiso.cl" autoComplete="off" />
        <FormField label="Nombre que ve la persona" value={f.mailFromName} onChange={set('mailFromName' as keyof T)} placeholder="Asistencia · Escuela América" autoComplete="off" />
        <FormField label="Clave de aplicación de Google" type="password" value={f.mailPass} onChange={set('mailPass' as keyof T)} autoComplete="new-password" placeholder={configured ? 'Guardada (escriba otra para cambiarla)' : 'abcd efgh ijkl mnop'} hint="La casilla necesita verificación en dos pasos. La clave se guarda cifrada y no se vuelve a mostrar." />
      </div>
      {configured && <p className="text-sm">Para quitar la casilla, deje el correo en blanco y guarde la sede.</p>}
    </fieldset>
  );
}

function NewSiteForm({ onSaved }: { onSaved: () => void }) {
  const [f, setF] = useState({ name: '', lat: '', lng: '', mailUser: '', mailFromName: '', mailPass: '' });
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const create = useMutation({
    mutationFn: () => api(`${BASE}/sites`, { method: 'POST', json: { name: f.name, lat: Number(f.lat.replace(',', '.')), lng: Number(f.lng.replace(',', '.')), ...mailJson(f) } }),
    onSuccess: () => { setF({ name: '', lat: '', lng: '', mailUser: '', mailFromName: '', mailPass: '' }); setMsg({ tone: 'success', text: 'Sede creada. Ajuste su radio si hace falta y luego inscriba sus tabletas.' }); onSaved(); },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); setMsg(null); create.mutate(); }} aria-label="Agregar una sede">
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <div className="grid gap-3 md:grid-cols-3">
        <FormField label="Nombre del establecimiento o sede" value={f.name} onChange={set('name')} />
        <FormField label="Latitud del punto central" value={f.lat} onChange={set('lat')} hint="Se copia de un mapa; negativa en Chile." />
        <FormField label="Longitud del punto central" value={f.lng} onChange={set('lng')} />
      </div>
      <SiteMailFields f={f} set={set} configured={false} />
      <Button type="submit" disabled={create.isPending || f.name.trim().length < 3 || !f.lat.trim() || !f.lng.trim()}>Agregar la sede</Button>
    </form>
  );
}

function SiteForm({ s, onSaved }: { s: Site; onSaved: () => void }) {
  const [f, setF] = useState({ name: s.name, lat: String(s.lat), lng: String(s.lng), radiusM: String(s.radiusM), accuracyTolM: String(s.accuracyTolM), maxAccuracyM: String(s.maxAccuracyM), minIntervalMin: String(s.minIntervalMin), kioskPinEnabled: s.kioskPinEnabled !== false, receiptEmail: s.receiptEmail !== false, active: s.active, mailUser: s.mailUser ?? '', mailFromName: s.mailFromName ?? '', mailPass: '' });
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const save = useMutation({
    mutationFn: () => api(`${BASE}/sites/${s.id}`, { method: 'POST', json: { name: f.name, lat: Number(f.lat.replace(',', '.')), lng: Number(f.lng.replace(',', '.')), radiusM: Number(f.radiusM), accuracyTolM: Number(f.accuracyTolM), maxAccuracyM: Number(f.maxAccuracyM), minIntervalMin: Number(f.minIntervalMin), kioskPinEnabled: f.kioskPinEnabled, receiptEmail: f.receiptEmail, active: f.active, ...mailJson(f) } }),
    onSuccess: () => { setF((x) => ({ ...x, mailPass: '' })); setMsg({ tone: 'success', text: 'Sede guardada.' }); onSaved(); }, onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const test = useMutation({
    mutationFn: () => api<{ to: string; from: string }>(`${BASE}/sites/${s.id}/mail-test`, { method: 'POST', json: {} }),
    onSuccess: (r) => setMsg({ tone: 'success', text: `Correo de prueba enviado a ${r.to} desde ${r.from}. Revise su bandeja.` }), onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); setMsg(null); save.mutate(); }} aria-label={`Sede ${s.name}`}>
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <div className="grid gap-3 md:grid-cols-3">
        <FormField label="Nombre de la sede" value={f.name} onChange={set('name')} />
        <FormField label="Latitud del punto central" value={f.lat} onChange={set('lat')} hint="Se copia de un mapa; negativa en Chile." />
        <FormField label="Longitud del punto central" value={f.lng} onChange={set('lng')} />
        <FormField label="Radio de la geocerca (metros)" type="number" value={f.radiusM} onChange={set('radiusM')} />
        <FormField label="Tolerancia por imprecisión del GPS (metros)" type="number" value={f.accuracyTolM} onChange={set('accuracyTolM')} hint="Se suma al radio, hasta este máximo." />
        <FormField label="Error máximo aceptado del GPS (metros)" type="number" value={f.maxAccuracyM} onChange={set('maxAccuracyM')} hint="Con más error, el celular no marca." />
        <FormField label="Minutos mínimos entre entrada y salida" type="number" value={f.minIntervalMin} onChange={set('minIntervalMin')} />
      </div>
      <label className="mb-1 flex items-center gap-2"><input type="checkbox" checked={f.kioskPinEnabled} onChange={(e) => setF({ ...f, kioskPinEnabled: e.target.checked })} /> Permitir marcar con RUN y PIN en la tableta</label>
      <p className="mb-3 ml-6 text-sm text-[var(--color-muted)]">Desactívelo cuando todo el personal ya marque con ClaveÚnica. Si ClaveÚnica falla, vuelva a activarlo. Cada cambio queda en la auditoría.</p>
      <label className="mb-1 flex items-center gap-2"><input type="checkbox" checked={f.receiptEmail} onChange={(e) => setF({ ...f, receiptEmail: e.target.checked })} /> Enviar por correo el comprobante de cada marca</label>
      <p className="mb-3 ml-6 text-sm text-[var(--color-muted)]">Cada persona recibe en su correo institucional la hora de su entrada o salida, apenas marca. Hay un tope diario para no agotar la cuota de la casilla de correo; si se alcanza, el resto de las marcas se registran igual, sin correo. Las marcas de contingencia no envían comprobante.</p>
      <SiteMailFields f={f} set={set} configured={!!s.mailConfigured} />
      {s.mailConfigured && <div className="mb-3"><Button type="button" variant="secondary" disabled={test.isPending} onClick={() => { setMsg(null); test.mutate(); }}>Enviarme un correo de prueba desde esta casilla</Button><p className="mt-1 text-sm text-[var(--color-muted)]">Guarde primero los cambios. La prueba llega a su propio correo institucional.</p></div>}
      <label className="mb-3 flex items-center gap-2"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Sede activa</label>
      <Button type="submit" disabled={save.isPending}>Guardar la sede</Button>
    </form>
  );
}

function SiteTab() {
  const qc = useQueryClient();
  const sites = useQuery({ queryKey: ['marcaje-admin', 'sites'], queryFn: () => api<Site[]>(`${BASE}/sites`) });
  const defaults = useMutation({ mutationFn: () => api(`${BASE}/defaults`, { method: 'POST', json: {} }), onSuccess: () => qc.invalidateQueries({ queryKey: ['marcaje-admin'] }) });
  return (
    <div className="grid gap-4">
      {sites.data && !sites.data.length && <Alert tone="info" title="Todavía no hay sede">Cree la sede inicial (Blanco 937, Valparaíso) y luego ajuste su punto central y sus radios si hace falta.<div className="mt-2"><Button type="button" disabled={defaults.isPending} onClick={() => defaults.mutate()}>Crear la sede inicial</Button></div></Alert>}
      {sites.data?.map((s) => <Card key={s.id} title={s.name}><SiteForm s={s} onSaved={() => qc.invalidateQueries({ queryKey: ['marcaje-admin', 'sites'] })} /></Card>)}
      {!!sites.data?.length && <Card title="Agregar otra sede"><NewSiteForm onSaved={() => qc.invalidateQueries({ queryKey: ['marcaje-admin', 'sites'] })} /></Card>}
    </div>
  );
}

function DevicesTab() {
  const qc = useQueryClient();
  const sites = useQuery({ queryKey: ['marcaje-admin', 'sites'], queryFn: () => api<Site[]>(`${BASE}/sites`) });
  const devices = useQuery({ queryKey: ['marcaje-admin', 'devices'], queryFn: () => api<Device[]>(`${BASE}/devices`) });
  const [name, setName] = useState('');
  const [siteId, setSiteId] = useState('');
  const [secret, setSecret] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (!siteId && sites.data?.[0]) setSiteId(sites.data[0].id); }, [sites.data, siteId]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['marcaje-admin', 'devices'] });
  const create = useMutation({
    mutationFn: () => api<{ id: string; token: string }>(`${BASE}/devices`, { method: 'POST', json: { siteId, name } }),
    onSuccess: (r) => { setCopied(false); setSecret({ name, token: r.token }); setName(''); setError(''); refresh(); }, onError: (e) => setError(errorMessage(e)),
  });
  const rotate = useMutation({ mutationFn: (d: Device) => api<{ token: string }>(`${BASE}/devices/${d.id}/rotate`, { method: 'POST', json: {} }).then((r) => ({ name: d.name, token: r.token })), onSuccess: (r) => { setCopied(false); setSecret(r); refresh(); }, onError: (e) => setError(errorMessage(e)) });
  const remove = useMutation({ mutationFn: (d: Device) => api(`${BASE}/devices/${d.id}/delete`, { method: 'POST', json: {} }), onSuccess: refresh, onError: (e) => setError(errorMessage(e)) });
  const toggle = useMutation({ mutationFn: (d: Device) => api(`${BASE}/devices/${d.id}/active`, { method: 'POST', json: { active: !d.active } }), onSuccess: refresh, onError: (e) => setError(errorMessage(e)) });
  return (
    <div className="grid gap-4">
      {secret && (
        <Alert tone="warning" title={`Código de «${secret.name}»`} onClose={() => setSecret(null)}>
          Cópielo ahora: no se vuelve a mostrar. En la tableta, abra <strong>/tableta</strong> y péguelo en «Inscribir esta tableta».
          <code className="my-2 block select-all break-all rounded bg-white p-3 font-mono text-lg tracking-wider" data-testid="device-token">{secret.token}</code>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" onClick={() => { navigator.clipboard?.writeText(secret.token).then(() => setCopied(true), () => setCopied(false)); }}>Copiar código</Button>
          {copied && <span role="status" className="text-sm">Código copiado.</span>}
          <span className="text-sm">Se puede escribir con o sin guiones, en mayúsculas o minúsculas.</span>
        </div>
        </Alert>
      )}
      {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}
      <Card title="Inscribir una tableta">
        <form className="grid gap-3 md:grid-cols-3" aria-label="Inscribir una tableta" onSubmit={(e) => { e.preventDefault(); setError(''); create.mutate(); }}>
          <FormField label="Nombre de la tableta" value={name} onChange={(e) => setName(e.target.value)} hint="Por ejemplo, «Recepción»." />
          <SelectField label="Sede" value={siteId} onChange={(e) => setSiteId(e.target.value)}>{sites.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>
          <div className="self-end pb-4"><Button type="submit" disabled={create.isPending || name.trim().length < 3 || !siteId}>Crear tableta y código</Button></div>
        </form>
      </Card>
      <Card title="Tabletas">
        {devices.data && (
          <DataTable<Device> caption="Tabletas" rows={devices.data} rowKey={(d) => d.id} columns={[
            { header: 'Tableta', cell: (d) => <>{d.name}<span className="block text-sm text-[var(--color-muted)]">{d.site}</span></> },
            { header: 'Estado', cell: (d) => (d.active ? 'Activa' : 'Desactivada') },
            { header: 'Último contacto', cell: (d) => (d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' }) : 'Nunca') },
            { header: 'Acciones', cell: (d) => <div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" onClick={() => toggle.mutate(d)} aria-label={`${d.active ? 'Desactivar' : 'Activar'} ${d.name}`}>{d.active ? 'Desactivar' : 'Activar'}</Button><Button type="button" variant="secondary" onClick={() => { if (window.confirm('Se genera un código nuevo y el anterior deja de servir. ¿Continuar?')) rotate.mutate(d); }} aria-label={`Generar un código nuevo para ${d.name}`}>Código nuevo</Button>{!d.active && <Button type="button" variant="secondary" onClick={() => { if (window.confirm('Se elimina esta tableta. Solo es posible si nunca registró marcas. ¿Continuar?')) remove.mutate(d); }} aria-label={`Eliminar ${d.name}`}>Eliminar</Button>}</div> },
          ]} />
        )}
      </Card>
    </div>
  );
}

function SharedPhonesTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['marcaje-admin', 'shared-phones'], queryFn: () => api<SharedPhone[]>(`${BASE}/phones/shared`) });
  const [error, setError] = useState('');
  const remove = useMutation({
    mutationFn: (id: string) => api(`${BASE}/phones/${id}/remove`, { method: 'POST', json: {} }),
    onSuccess: () => { setError(''); qc.invalidateQueries({ queryKey: ['marcaje-admin'] }); },
    onError: (e) => setError(errorMessage(e)),
  });
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' }) : '—');
  return (
    <Card title="Celulares compartidos">
      <p className="mb-3 text-sm text-[var(--color-muted)]">Celulares que usaron o tienen registrados varias personas en los últimos 30 días. El código es el mismo que aparece en «Marcas del día» y en el CSV. «Quitar celular» borra el registro de esa persona; no cambia sus marcas anteriores.</p>
      {error && <Alert tone="danger">{error}</Alert>}
      {q.isError && <Alert tone="danger">{errorMessage(q.error)}</Alert>}
      {q.data && !q.data.length && <p>No hay celulares usados por más de una persona en los últimos 30 días.</p>}
      {q.data?.map((g) => (
        <section key={g.code} aria-label={`Celular ${g.code}`} className="mb-4">
          <h3 className="font-semibold">Celular {g.code} · {g.marks} marca(s) · última vez {when(g.lastAt)}</h3>
          <DataTable<SharedPhone['people'][number]> caption={`Personas del celular ${g.code}`} rows={g.people} rowKey={(p) => p.userId} columns={[
            { header: 'Persona', cell: (p) => <>{p.name}{!p.active && <span className="block text-sm text-[var(--color-muted)]">Inactiva</span>}</> },
            { header: 'Marcas (30 días)', cell: (p) => p.marks },
            { header: 'Última vez', cell: (p) => when(p.lastAt) },
            { header: 'Registro', cell: (p) => (p.phoneId ? <Button type="button" variant="secondary" disabled={remove.isPending} onClick={() => { if (window.confirm(`¿Quitar el celular ${g.code} de ${p.name}?`)) remove.mutate(p.phoneId!); }} aria-label={`Quitar el celular ${g.code} de ${p.name}`}>Quitar celular</Button> : 'No lo tiene registrado') },
          ]} />
        </section>
      ))}
    </Card>
  );
}
function ExportTab() {
  const [from, setFrom] = useState(`${today().slice(0, 7)}-01`);
  const [to, setTo] = useState(today());
  const [cols, setCols] = useState<string[]>(['run', 'nombre', 'fecha', 'entrada', 'salida', 'minutos', 'estado']);
  const [error, setError] = useState('');
  const go = () => downloadFile(`/api/v1${BASE}/export?from=${from}&to=${to}&columns=${cols.join(',')}`, `marcas-${from}-a-${to}.csv`).then(() => setError('')).catch((e) => setError(errorMessage(e)));
  return (
    <Card title="Exportar marcas">
      <p className="mb-3 text-sm text-[var(--color-muted)]">Archivo CSV con una fila por persona y día. Elija las columnas que necesita el sistema de destino (remuneraciones u otro). Cuando el formato quede definido, se deja fijo.</p>
      <div className="grid gap-3 md:grid-cols-2"><FormField label="Desde" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><FormField label="Hasta" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      <fieldset className="mb-3"><legend className="font-semibold">Columnas</legend>
        <div className="flex flex-wrap gap-4">{COLUMNS.map(([k, l]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={cols.includes(k)} onChange={(e) => setCols(e.target.checked ? COLUMNS.map(([c]) => c).filter((c) => c === k || cols.includes(c)) : cols.filter((c) => c !== k))} /> {l}</label>)}</div>
      </fieldset>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="button" disabled={!cols.length || !from || !to} onClick={go}>Descargar CSV</Button>
    </Card>
  );
}

interface Person { id: string; fullName: string; position: string | null }
function PersonPick({ label, value, onPick }: { label: string; value: Person | null; onPick: (p: Person | null) => void }) {
  return (
    <PersonSearch<Person>
      label={label} scope="marcaje-admin" search={(q) => api<Person[]>(`${BASE}/people?query=${encodeURIComponent(q)}`)}
      toHit={(p) => ({ id: p.id, name: p.fullName, detail: p.position ?? undefined })} onPick={onPick} selected={value ? { name: value.fullName } : null} onClear={() => onPick(null)}
    />
  );
}
/** Celulares de confianza de una persona: Gestión de Personas los revisa y quita (por ejemplo, si cambió de celular o hay una marca observada). */
function PhonesCard() {
  const [person, setPerson] = useState<Person | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['marcaje-admin', 'phones', person?.id], enabled: !!person, queryFn: () => api<Phone[]>(`${BASE}/users/${person!.id}/phones`) });
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: (id: string) => api<Phone[]>(`${BASE}/phones/${id}/remove`, { method: 'POST', json: {} }),
    onSuccess: (r) => { qc.setQueryData(['marcaje-admin', 'phones', person?.id], r); setMsg('Celular quitado. Si la persona marca desde él, la marca quedará observada; el siguiente celular con que marque, si no tiene otro, queda registrado.'); },
  });
  return (
    <Card title="Celulares registrados de una persona">
      <p className="mb-3 text-sm text-[var(--color-muted)]">Cada persona tiene hasta 2 celulares para marcar. Una marca desde otro celular se registra igual, pero queda observada. No se guarda el modelo ni la ubicación del equipo.</p>
      {msg && <Alert tone="success" onClose={() => setMsg(null)}>{msg}</Alert>}
      <PersonPick label="Persona" value={person} onPick={(p) => { setPerson(p); setMsg(null); }} />
      {q.data && (q.data.length ? (
        <ul className="divide-y rounded border border-[var(--color-border)]" aria-label="Celulares de la persona">
          {q.data.map((ph) => (
            <li key={ph.id} className="flex flex-wrap items-center justify-between gap-2 p-2">
              <span><strong>{ph.name}</strong><span className="block text-sm text-[var(--color-muted)]">Registrado el {new Date(ph.createdAt).toLocaleDateString('es-CL', { timeZone: 'America/Santiago' })}{ph.lastUsedAt ? ` · último uso ${new Date(ph.lastUsedAt).toLocaleDateString('es-CL', { timeZone: 'America/Santiago' })}` : ''}</span></span>
              <Button type="button" variant="secondary" disabled={remove.isPending} aria-label={`Quitar ${ph.name}`} onClick={() => { if (window.confirm(`¿Quitar «${ph.name}» de ${person?.fullName}?`)) remove.mutate(ph.id); }}>Quitar</Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm">No tiene celulares registrados.</p>)}
    </Card>
  );
}
function ContingencyTab() {
  const [person, setPerson] = useState<Person | null>(null);
  const [kind, setKind] = useState('ENTRADA');
  const [date, setDate] = useState(today());
  const [time, setTime] = useState('08:30');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pinPerson, setPinPerson] = useState<Person | null>(null);
  const manual = useMutation({
    mutationFn: () => api(`${BASE}/manual`, { method: 'POST', json: { userId: person!.id, kind, date, time, reason } }),
    onSuccess: () => { setMsg({ tone: 'success', text: 'Marca de contingencia registrada. Quedó identificada y con su motivo.' }); setReason(''); }, onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const reset = useMutation({
    mutationFn: () => api(`${BASE}/users/${pinPerson!.id}/pin/reset`, { method: 'POST', json: {} }),
    onSuccess: () => { setMsg({ tone: 'success', text: 'PIN restablecido: la persona debe crear uno nuevo en «Marcar asistencia».' }); setPinPerson(null); }, onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  return (
    <div className="grid gap-4">
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <Card title="Registrar una marca de contingencia">
        <p className="mb-3 text-sm text-[var(--color-muted)]">Para cortes de internet o tableta caída, según el procedimiento de contingencia. No reemplaza la rectificación de asistencia: no modifica marcas existentes. Se registra solo si falta esa marca ese día.</p>
        <form aria-label="Marca de contingencia" onSubmit={(e) => { e.preventDefault(); setMsg(null); manual.mutate(); }}>
          <PersonPick label="Persona" value={person} onPick={setPerson} />
          <div className="grid gap-3 md:grid-cols-3">
            <SelectField label="Marca" value={kind} onChange={(e) => setKind(e.target.value)}><option value="ENTRADA">Entrada</option><option value="SALIDA">Salida</option></SelectField>
            <FormField label="Día" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
            <FormField label="Hora" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
          <TextAreaField label="Motivo (mínimo 10 caracteres)" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
          <Button type="submit" disabled={manual.isPending || !person || reason.trim().length < 10}>Registrar la marca</Button>
        </form>
      </Card>
      <Card title="Restablecer el PIN de una persona">
        <p className="mb-3 text-sm text-[var(--color-muted)]">Si olvidó su PIN o quedó bloqueado. Se borra el PIN y la persona crea uno nuevo con su sesión.</p>
        <PersonPick label="Persona" value={pinPerson} onPick={setPinPerson} />
        <Button type="button" variant="secondary" disabled={!pinPerson || reset.isPending} onClick={() => { if (window.confirm(`¿Restablecer el PIN de ${pinPerson?.fullName}?`)) reset.mutate(); }}>Restablecer el PIN</Button>
      </Card>
      <PhonesCard />
    </div>
  );
}

/** Administración del marcaje: Gestión de Personas y la administración de la plataforma. */
export function MarcajeAdminPage() {
  const [tab, setTab] = useState<Tab>('hoy');
  const cfg = useQuery({ queryKey: ['auth-config'], queryFn: () => authApi<AuthConfig>('/config'), staleTime: Infinity });
  const demo = cfg.data?.deploymentEnv !== 'production';
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'Administrar marcaje' }]} />
      <PageTitle>Administrar marcaje</PageTitle>
      <Tabs label="Administración del marcaje" value={tab} onChange={setTab} tabs={[{ id: 'hoy', label: 'Marcas del día' }, { id: 'sede', label: 'Sede y geocerca' }, { id: 'tabletas', label: 'Tabletas' }, { id: 'pines', label: 'PIN de las personas' }, { id: 'celulares', label: 'Celulares compartidos' }, { id: 'exportar', label: 'Exportar' }, { id: 'contingencia', label: 'Contingencia y PIN' }]} />
      {tab === 'hoy' && <TodayTab />}
      {tab === 'sede' && <SiteTab />}
      {tab === 'tabletas' && <DevicesTab />}
      {tab === 'pines' && <PinsTab demo={demo} />}
      {tab === 'celulares' && <SharedPhonesTab />}
      {tab === 'exportar' && <ExportTab />}
      {tab === 'contingencia' && <ContingencyTab />}
    </>
  );
}
