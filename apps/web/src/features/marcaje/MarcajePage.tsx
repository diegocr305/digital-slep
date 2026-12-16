import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { InstallApp } from '../../components/InstallApp';
import { Alert, Breadcrumb, Button, Card, DataTable, FormField, PageTitle } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { phoneKey } from './phoneKey';
import { QrScanner } from './QrScanner';
import { CHANNEL_LABEL, KIND_LABEL, MarkView, MonthDays, MyPhones, Today, fmtDay, geoDetail } from './types';
/** Hora y vía de la marca, con cómo se validó (geocerca del celular o tableta). */
function MarkCell({ m }: { m?: MarkView }) {
  if (!m) return <>—</>;
  return <>{m.time} · {CHANNEL_LABEL[m.channel] ?? m.channel}<span className="block text-sm text-[var(--color-muted)]">{geoDetail(m)}</span></>;
}
const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }).slice(0, 7);
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-CL', { timeZone: 'America/Santiago' }).replace(/\//g, '-') : '—');
/** Celulares de confianza de la persona: el primero con que marca queda registrado solo; puede registrar este celular, renombrarlo o quitar uno. */
function MyPhonesCard() {
  const qc = useQueryClient();
  const key = phoneKey();
  const q = useQuery({ queryKey: ['marcaje', 'phones'], queryFn: () => api<MyPhones>('/marcaje/me/phones', { headers: { 'x-phone-key': key } }) });
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const done = (text: string) => (r: MyPhones) => { qc.setQueryData(['marcaje', 'phones'], r); setMsg({ tone: 'success', text }); setName(''); };
  const add = useMutation({ mutationFn: () => api<MyPhones>('/marcaje/me/phones', { method: 'POST', json: { key, name } }), onSuccess: done('Celular guardado.'), onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }) });
  const remove = useMutation({ mutationFn: (id: string) => api<MyPhones>(`/marcaje/me/phones/${id}/remove`, { method: 'POST', headers: { 'x-phone-key': key } }), onSuccess: done('Celular quitado.'), onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }) });
  const d = q.data;
  const current = d?.phones.find((p) => p.current);
  return (
    <Card title="Mi celular para marcar">
      <p className="mb-2 text-sm text-[var(--color-muted)]">Para marcar desde el celular se usa su celular registrado. Si marca desde otro, la marca se registra igual pero queda <strong>observada</strong> para revisión de Gestión de Personas. El primer celular con que marca queda registrado solo. Puede tener hasta {d?.max ?? 2}.</p>
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      {q.isError && <Alert tone="danger">{errorMessage(q.error)}</Alert>}
      {d && (d.phones.length ? (
        <ul className="mb-3 divide-y rounded border border-[var(--color-border)]" aria-label="Celulares registrados">
          {d.phones.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-2">
              <span><strong>{p.name}</strong>{p.current && <span className="ml-2 rounded bg-[var(--color-surface-alt,#eef3fb)] px-2 py-0.5 text-sm">Este celular</span>}<span className="block text-sm text-[var(--color-muted)]">Registrado el {fmtDate(p.createdAt)} · último uso {fmtDate(p.lastUsedAt)}</span></span>
              <Button type="button" variant="secondary" disabled={remove.isPending} aria-label={`Quitar ${p.name}`} onClick={() => { setMsg(null); if (window.confirm(`¿Quitar «${p.name}»? Las marcas desde ese celular quedarán observadas.`)) remove.mutate(p.id); }}>Quitar</Button>
            </li>
          ))}
        </ul>
      ) : <p className="mb-3 text-sm">Todavía no tiene un celular registrado.</p>)}
      {d && key && (
        <form className="grid gap-2 md:grid-cols-[1fr_auto]" aria-label={current ? 'Cambiar el nombre de este celular' : 'Registrar este celular'} onSubmit={(e) => { e.preventDefault(); setMsg(null); add.mutate(); }}>
          <FormField label={current ? 'Nuevo nombre para este celular' : 'Nombre para este celular'} value={name} onChange={(e) => setName(e.target.value)} hint="Por ejemplo, «Mi Samsung»." maxLength={40} />
          <div className="self-end pb-4"><Button type="submit" disabled={add.isPending || name.trim().length < 2 || (!current && d.phones.length >= d.max)}>{current ? 'Cambiar nombre' : 'Registrar este celular'}</Button></div>
        </form>
      )}
      {d && !current && d.phones.length >= d.max && <p className="text-sm">Ya tiene {d.max} celulares registrados: quite uno para registrar este.</p>}
    </Card>
  );
}

/** Marcar asistencia: estado de hoy, PIN de la tableta y marcas del mes. La marca por celular se hace al escanear el QR de la tableta. */
export function MarcajePage() {
  const qc = useQueryClient();
  const today = useQuery({ queryKey: ['marcaje', 'today'], queryFn: () => api<Today>('/marcaje/me/today') });
  const [month, setMonth] = useState(thisMonth());
  const marks = useQuery({ queryKey: ['marcaje', 'marks', month], queryFn: () => api<MonthDays>(`/marcaje/me/marks?month=${month}`) });
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const save = useMutation({
    mutationFn: () => api('/marcaje/me/pin', { method: 'POST', json: { pin } }),
    onSuccess: () => { setMsg({ tone: 'success', text: 'PIN guardado. Ya puede marcar en la tableta con su RUN y este PIN.' }); setPin(''); setAgain(''); qc.invalidateQueries({ queryKey: ['marcaje', 'today'] }); },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const nav = useNavigate();
  const [scanning, setScanning] = useState(false);
  const t = today.data;
  const mismatch = again !== '' && again !== pin;
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'Marcar asistencia' }]} />
      <PageTitle>Marcar asistencia</PageTitle>
      {today.isError && <Alert tone="danger">{errorMessage(today.error)}</Alert>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`Hoy, ${t ? fmtDay(t.day) : ''}`}>
          {t && (
            <>
              <dl className="grid grid-cols-2 gap-3">
                {(['ENTRADA', 'SALIDA'] as const).map((k) => {
                  const m = t.marks.find((x) => x.kind === k);
                  return <div key={k}><dt className="font-semibold">{KIND_LABEL[k]}</dt><dd className="text-2xl">{m ? m.time : '—'}</dd>{m && <dd className="text-sm text-[var(--color-muted)]">{CHANNEL_LABEL[m.channel] ?? m.channel}<span className="block">{geoDetail(m)}</span></dd>}</div>;
                })}
              </dl>
              <p className="mt-3">
                {t.next
                  ? <>Para registrar su <strong>{KIND_LABEL[t.next].toLowerCase()}</strong>, escanee el QR de la tableta con el botón de abajo (o con la cámara del celular), o use la tableta con su RUN y su PIN.</>
                  : 'Hoy ya registró su entrada y su salida.'}
              </p>
              {t.next && <div className="mt-3"><Button type="button" onClick={() => setScanning(true)}>Escanear el QR de la tableta</Button></div>}
              <p className="mt-2 text-sm text-[var(--color-muted)]">Desde el celular solo se puede marcar dentro de las dependencias del Servicio. La ubicación se consulta únicamente en el momento de marcar y no se hace seguimiento.</p>
            </>
          )}
        </Card>
        <Card title="PIN de la tableta">
          <p className="mb-2 text-sm">{t?.hasPin ? `Ya tiene un PIN (actualizado el ${fmtDay(t.pinUpdatedAt ?? '')}). Puede cambiarlo aquí.` : 'Todavía no tiene PIN. Créelo para poder marcar en la tableta.'}</p>
          {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
          <form onSubmit={(e) => { e.preventDefault(); setMsg(null); save.mutate(); }} aria-label="Crear o cambiar el PIN">
            <FormField label="Nuevo PIN de 6 dígitos" type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} hint="No use dígitos repetidos, secuencias ni partes de su RUN." />
            <FormField label="Repita el PIN" type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={again} onChange={(e) => setAgain(e.target.value.replace(/\D/g, ''))} error={mismatch ? 'Los PIN no coinciden' : undefined} />
            <Button type="submit" disabled={save.isPending || pin.length !== 6 || pin !== again}>Guardar PIN</Button>
          </form>
        </Card>
      </div>
      {scanning && <QrScanner onClose={() => setScanning(false)} onToken={(tk) => { setScanning(false); nav(`/marcar?t=${encodeURIComponent(tk)}`); }} />}
      <div className="mt-4"><MyPhonesCard /></div>
      <div className="mt-4"><InstallApp /></div>
      <div className="mt-4">
        <Card title="Mis marcas">
          <FormField label="Mes" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          {marks.data && (
            <DataTable<MonthDays['days'][number]> caption="Mis marcas del mes" rows={marks.data.days} rowKey={(d) => d.day} columns={[
              { header: 'Día', cell: (d) => fmtDay(d.day) },
              { header: 'Entrada', cell: (d) => <MarkCell m={d.entry} /> },
              { header: 'Salida', cell: (d) => <MarkCell m={d.exit} /> },
            ]} />
          )}
        </Card>
      </div>
    </>
  );
}
