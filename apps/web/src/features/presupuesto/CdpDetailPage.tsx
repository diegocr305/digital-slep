import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, DataTable, EmptyState, Fields, LinkButton, PageTitle, SelectField, Stepper, TextAreaField } from '../../components/ui';
import { api, downloadFile, errorMessage } from '../../lib/api';
import { PdfPreviewButton } from '../../components/PdfPreviewButton';
import { AttachmentList } from './Attachments';
import { CdpChip } from './Common';
import { CertificateLines, PresupuestoPanel } from './PresupuestoPanel';
import { SignPanel } from './SignPanel';
import { CdpDetail, CdpEvent, EVENT_LABEL, clp, fmtDate } from './types';

type Step = { label: string; state: 'done' | 'active' | 'todo' | 'failed' };
function steps(d: CdpDetail): Step[] {
  const closed = ['RECHAZADA', 'DESISTIDA', 'ANULADA'].includes(d.status);
  const out: Step[] = d.route.map((r) => ({ label: r.approverName.split(' ').slice(0, 2).join(' ') + ` · ${r.stage === 'JEFATURA' ? 'Jefatura' : 'Subdirección'}`, state: r.state === 'VISADO' ? 'done' : r.state === 'PENDIENTE' && !closed ? 'active' : 'todo' }));
  const inPres = d.status === 'PRESUPUESTO' || d.status === 'DEVUELTA' && d.route.every((r) => r.state === 'VISADO');
  out.push({ label: 'Presupuesto', state: ['EN_FIRMA', 'EMITIDA'].includes(d.status) ? 'done' : inPres ? 'active' : 'todo' });
  out.push({ label: 'Firma del CDP', state: d.status === 'EMITIDA' ? 'done' : d.status === 'EN_FIRMA' ? 'active' : 'todo' });
  out.push({ label: 'CDP emitido', state: d.status === 'EMITIDA' ? 'done' : 'todo' });
  if (closed) { const i = out.findIndex((s) => s.state === 'active' || s.state === 'todo'); if (i >= 0) out[i].state = 'failed'; }
  return out;
}

function Reason({ label, cta, minLength = 10, onSend, busy, tone = 'secondary' }: { label: string; cta: string; minLength?: number; onSend: (reason: string) => void; busy?: boolean; tone?: 'primary' | 'secondary' }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) return <Button type="button" variant={tone} onClick={() => setOpen(true)}>{cta}</Button>;
  return (
    <div className="w-full rounded border p-3">
      <TextAreaField label={label} value={reason} onChange={(e) => setReason(e.target.value)} hint={`Mínimo ${minLength} caracteres.`} />
      <div className="flex gap-2">
        <Button type="button" disabled={reason.trim().length < minLength || busy} onClick={() => { onSend(reason.trim()); setOpen(false); setReason(''); }}>{cta}</Button>
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancelar</Button>
      </div>
    </div>
  );
}

export function CdpDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const q = useQuery({ queryKey: ['cdp', 'detail', id], queryFn: () => api<CdpDetail>(`/presupuesto/requests/${id}`), retry: false });
  const staff = useQuery({ queryKey: ['cdp', 'staff'], enabled: !!q.data?.abilities.presupuesto, queryFn: () => api<{ id: string; name: string }[]>('/presupuesto/tray/staff') });
  const [assignTo, setAssignTo] = useState('');
  const [formNumber, setFormNumber] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['cdp'] });
  const act = useMutation({
    mutationFn: ({ path, body, ok }: { path: string; body?: object; ok?: string }) => api(`/presupuesto${path}`, { method: 'POST', json: body ?? {} }).then(() => ok),
    onSuccess: (ok) => { setMsg(ok ? { tone: 'success', text: ok } : null); refresh(); },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const d = q.data;
  if (q.isError) return <Alert tone="warning">No se encontró la solicitud o no tienes acceso.</Alert>;
  if (!d) return null;
  const a = d.abilities;
  const post = (path: string, body?: object, ok?: string) => { setMsg(null); act.mutate({ path: `/requests/${d.id}${path}`, body, ok }); };
  const tray = (path: string, body?: object, ok?: string) => { setMsg(null); act.mutate({ path: `/tray/requests/${d.id}${path}`, body, ok }); };
  const cert = d.cdp;
  const dl = (which: 'signed' | 'original') => downloadFile(`/api/v1/presupuesto/requests/${d.id}/certificates/${cert!.id}/pdf?which=${which}`, `cdp-${cert!.number}-${d.year}${which === 'signed' ? '-firmado' : ''}.pdf`).catch((e) => setMsg({ tone: 'danger', text: errorMessage(e) }));
  const fn = formNumber ?? d.formNumber ?? '';

  return (
    <>
      <Breadcrumb items={[{ label: 'Presupuesto' }, { label: 'Solicitudes de CDP', to: '/presupuesto' }, { label: d.code }]} />
      <PageTitle actions={<div className="flex flex-wrap items-center gap-2"><PdfPreviewButton label="Ver solicitud" title={`Solicitud ${d.code}`} url={`/api/v1/presupuesto/requests/${d.id}/preview`} filename={`solicitud-${d.code}-vista-previa.pdf`} /><CdpChip status={d.status} label={d.statusLabel} /></div>}>{d.code} · {d.title}</PageTitle>
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      {d.returned && (
        <Alert tone="warning" title={`Devuelta por ${d.returned.by ?? 'Presupuesto'}`}>
          {d.returned.reason}
          {d.returned.fields.length > 0 && <ul className="mt-1 list-disc pl-5">{d.returned.fields.map((x) => <li key={x.field}><strong>{x.field}:</strong> {x.message}</li>)}</ul>}
        </Alert>
      )}
      <Stepper steps={steps(d)} />

      <Card title="Resumen">
        <Fields items={[
          ['Solicita', `${d.requester.name}${d.requester.unit ? ` · ${d.requester.unit}` : ''}`], ['Programa', d.program], ['Subvención', d.subsidy], ['Plan Anual de Compras', d.form.inPac ? `En el PAC${d.form.pacCode ? ` (${d.form.pacCode})` : ''}` : 'Fuera del PAC'],
          ['Total con impuestos', clp(d.totals.total)], ['Versión enviada', d.version ? `v${d.version}` : 'Aún no enviada'],
          ['Analista de Presupuesto', d.assignee?.name ?? '—'], ['N° de formulario', d.formNumber],
        ]} />
        {d.route.length > 0 && (
          <ul className="mt-3 text-sm">
            {d.route.map((r) => <li key={r.stage}><strong>{r.label}:</strong> {r.approverName} · {r.state === 'VISADO' ? 'visó' : r.state === 'PENDIENTE' ? 'pendiente' : 'en espera'}</li>)}
          </ul>
        )}
      </Card>

      {(a.edit || a.desist || a.pronounce) && (
        <Card title="Qué puedes hacer">
          <div className="flex flex-wrap gap-2">
            {a.edit && <LinkButton to={`/presupuesto/solicitudes/${d.id}/editar`}>Editar y enviar</LinkButton>}
            {a.visar && <Button type="button" disabled={act.isPending} onClick={() => post('/visar', {}, 'Tu visación quedó registrada.')}>Visar como {a.pronounceAs?.toLowerCase()}</Button>}
            {a.pronounce && <Reason label="Qué debe corregir el requirente" cta="Devolver para corregir" busy={act.isPending} onSend={(reason) => post('/return', { reason }, 'La solicitud volvió al requirente.')} />}
            {a.pronounce && <Reason label="Motivo del rechazo" cta="Rechazar" busy={act.isPending} onSend={(reason) => post('/reject', { reason }, 'La solicitud fue rechazada.')} />}
            {a.desist && <Reason label="Motivo (opcional)" cta="Desistir de la solicitud" minLength={0} busy={act.isPending} onSend={(reason) => post('/desist', { reason }, 'Desististe de la solicitud.')} />}
          </div>
          {a.pronounce && <p className="mt-2 text-sm text-[var(--color-muted)]">Actúas como: <strong>{a.pronounceAs}</strong>.</p>}
        </Card>
      )}

      {a.presupuesto && d.status === 'PRESUPUESTO' && (
        <Card title="Gestión en Presupuesto">
          <div className="flex flex-wrap items-end gap-3">
            {a.takeable && <Button type="button" onClick={() => tray('/take', {}, 'La solicitud quedó asignada a ti.')}>Tomar la solicitud</Button>}
            <SelectField label="Asignar a" value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
              <option value="">Seleccione</option>
              {(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </SelectField>
            <Button type="button" variant="secondary" disabled={!assignTo} onClick={() => tray('/assign', { userId: assignTo }, 'Solicitud reasignada.')}>Asignar</Button>
            <div>
              <label htmlFor="formnum" className="mb-1 block text-sm font-semibold">N° de formulario</label>
              <input id="formnum" className="mr-2 rounded border p-2" value={fn} onChange={(e) => setFormNumber(e.target.value)} />
              <Button type="button" variant="secondary" onClick={() => tray('/form-number', { formNumber: fn }, 'N° de formulario guardado.')}>Guardar</Button>
            </div>
          </div>
        </Card>
      )}
      {a.prepareCdp && <PresupuestoPanel d={d} onChange={refresh} />}
      {a.sign && d.signing && <SignPanel d={d} onDone={refresh} />}

      {cert && (
        <Card title={cert.number ? `CDP N° ${cert.number}` : 'CDP en preparación'}>
          <p className="mb-2"><CdpChip status={cert.status} label={cert.statusLabel} /> {cert.voidReason && <span className="text-sm"> Motivo de anulación: {cert.voidReason}</span>}</p>
          <Fields items={[
            ['Actividad', cert.activity], ['Financiamiento', cert.financing], ['Folio presupuestario', cert.budgetFolio], ['Imputación', `${cert.subtitle} ${cert.item} ${cert.assignment}${cert.glosa ? ` · ${cert.glosa}` : ''}`],
            ['Año de ejercicio', String(cert.exerciseYear)], ['Total presupuestado', clp(cert.totalBudget)], ['Comprometido a la fecha', clp(cert.committed)], ['Monto de este acto', clp(cert.actAmount)], ['Saldo final', clp(cert.finalBalance)],
            ...(cert.balanceSource ? [['Fuente del saldo', `${cert.balanceSource} (${cert.balanceDate})`] as [string, string]] : []),
          ]} />
          <div className="mt-3"><CertificateLines lines={cert.lines} /></div>
          <div className="mt-3 flex flex-wrap gap-2">
            {a.downloadSigned && <PdfPreviewButton variant="primary" label="Ver CDP firmado" title={`CDP firmado ${d.code}`} url={`/api/v1/presupuesto/requests/${d.id}/certificates/${cert!.id}/pdf?which=signed`} filename={`cdp-${cert!.number}-firmado.pdf`} />}
            {a.downloadSigned && <Button type="button" onClick={() => dl('signed')}>Descargar CDP firmado (PDF)</Button>}
            {a.downloadOriginal && <PdfPreviewButton label="Ver versión sin constancia" title={`CDP ${d.code}`} url={`/api/v1/presupuesto/requests/${d.id}/certificates/${cert!.id}/pdf?which=original`} filename={`cdp-${cert!.number ?? 'borrador'}.pdf`} />}
            {a.downloadOriginal && <Button type="button" variant="secondary" onClick={() => dl('original')}>Descargar versión sin constancia</Button>}
            {d.signing?.verificationCode && <Link className="self-center underline" to={`/verificar/${d.signing.verificationCode}`}>Verificar autenticidad ({d.signing.verificationCode})</Link>}
          </div>
          {d.status === 'EMITIDA' && <p className="mt-2 text-sm text-[var(--color-muted)]">Para continuar la compra, envía por correo a Compras el formulario, este CDP firmado y las bases técnicas.</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {a.replaceCdp && <Reason label="Qué se rectifica" cta="Rectificar (nuevo CDP)" busy={act.isPending} onSend={(reason) => tray('/cdp/replace', { reason }, 'Se creó un borrador que reemplazará al CDP emitido.')} />}
            {a.voidCdp && <Reason label="Motivo de la anulación" cta="Anular el CDP" busy={act.isPending} onSend={(reason) => tray('/cdp/void', { reason }, 'El CDP quedó anulado.')} />}
          </div>
        </Card>
      )}
      {d.signing && !a.sign && d.status === 'EN_FIRMA' && (
        <Card title="Firmas del certificado">
          <ul className="text-sm">{d.signing.signers.map((s) => <li key={s.seq}>{s.seq + 1}. {s.name} · {s.capacity} · {s.status === 'FIRMADO' ? `firmó el ${fmtDate(s.signedAt)}` : 'pendiente'}</li>)}</ul>
        </Card>
      )}

      <Card title="Compra">
        <DataTable<CdpDetail['form']['items'][number] & { n: number }>
          caption="Productos o servicios" rows={d.form.items.map((x, n) => ({ ...x, n }))} rowKey={(r) => String(r.n)}
          columns={[
            { header: 'Detalle', cell: (r) => <>{r.detail}{r.cmCode ? <span className="block text-sm text-[var(--color-muted)]">CM {r.cmCode}</span> : null}</> },
            { header: 'Cantidad', cell: (r) => r.quantity }, { header: 'Precio unitario', cell: (r) => clp(r.unitPrice) }, { header: 'Total', cell: (r) => clp(d.totals.lines[r.n] ?? 0) },
          ]}
        />
        <p className="mt-2 text-sm">Neto {clp(d.totals.net)} · Impuesto {clp(d.totals.tax)} · <strong>Total {clp(d.totals.total)}</strong></p>
        {d.form.justification && <p className="mt-2 text-sm">{d.form.justification}</p>}
      </Card>
      <Card title="Adjuntos"><AttachmentList requestId={d.id} items={d.attachments} canEdit={false} kinds={['BASES']} /></Card>
      {d.checks.length > 0 && (
        <Card title="Revisión de la solicitud">
          <ul className="text-sm">{d.checks.map((c) => <li key={c.code}>{c.ok ? '✔' : c.blocking ? '✖' : '!'} {c.label}{c.detail ? `: ${c.detail}` : ''}</li>)}</ul>
        </Card>
      )}
      <Card title="Historial">
        {d.events.length ? (
          <DataTable<CdpEvent> caption="Historial de la solicitud" rows={[...d.events].reverse()} rowKey={(e) => e.id} columns={[
            { header: 'Fecha', cell: (e) => fmtDate(e.at) },
            { header: 'Quién y en qué calidad', cell: (e) => <>{e.actor}<span className="block text-sm text-[var(--color-muted)]">{e.capacity}</span></> },
            { header: 'Acción', cell: (e) => EVENT_LABEL[e.action] ?? e.action },
            { header: 'Detalle', cell: (e) => e.reason ?? '—' },
            { header: 'Sigue', cell: (e) => e.next ?? '—' },
          ]} />
        ) : <EmptyState title="Sin movimientos" />}
      </Card>
    </>
  );
}
