import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { InstallApp } from '../../components/InstallApp';
import { Alert, Breadcrumb, Button, Card, DataTable, FormField, PageTitle } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { CHANNEL_LABEL, KIND_LABEL, MarkView, MonthDays, Today, fmtDay, geoDetail } from './types';
/** Hora y vía de la marca, con cómo se validó (geocerca del celular o tableta). */
function MarkCell({ m }: { m?: MarkView }) {
  if (!m) return <>—</>;
  return <>{m.time} · {CHANNEL_LABEL[m.channel] ?? m.channel}<span className="block text-sm text-[var(--color-muted)]">{geoDetail(m)}</span></>;
}
const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }).slice(0, 7);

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
                  ? <>Para registrar su <strong>{KIND_LABEL[t.next].toLowerCase()}</strong>, use la tableta de la oficina con su RUN y su PIN, o escanee con la cámara de su celular el código QR que muestra la tableta.</>
                  : 'Hoy ya registró su entrada y su salida.'}
              </p>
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
