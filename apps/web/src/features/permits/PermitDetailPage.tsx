import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, Fields, PageTitle, Stepper, StatusChip, TextAreaField } from '../../components/ui';
import { ApiError, api, downloadPermit, errorMessage } from '../../lib/api';
import { useMe } from '../auth/auth';
import { declarationFor } from '../movements/MovementDetailPage';
import { Permit, amountText, dmy, num, period } from './types';

const DAY_PART = { MANANA: 'mañana', TARDE: 'tarde' } as const;

function SignCard({ p, onDone }: { p: Permit; onDone: (m: string) => void }) {
  const location = useLocation();
  const { me } = useMe();
  const method = me?.authMethod ?? 'claveunica';
  const reauthUrl = `/auth/${method === 'google' ? 'google' : 'claveunica'}/login?returnTo=${encodeURIComponent(location.pathname)}`;
  const [accept, setAccept] = useState(false);
  const [error, setError] = useState<{ text: string; reauth?: boolean } | null>(null);
  const sign = useMutation({
    mutationFn: () => api(`/permits/${p.id}/sign`, { method: 'POST', json: { accept: true, documentSha256: p.document!.sha256 } }),
    onSuccess: () => onDone('Tu firma quedó registrada.'),
    onError: (e) => setError({ text: errorMessage(e), reauth: e instanceof ApiError && e.body.code === 'REAUTH_REQUIRED' }),
  });
  const mine = p.signers.find((s) => s.current)!;
  const isRequester = mine.role === 'SOLICITANTE';
  return (
    <Card title={isRequester ? 'Revisa y firma tu solicitud' : `Tu firma como ${mine.roleLabel.toLowerCase()}`}>
      <ol className="mb-3 list-decimal pl-5 text-sm">
        <li>Revisa el documento: <button className="underline" onClick={() => downloadPermit(p.id, false, `solicitud-${p.id.slice(0, 8)}.pdf`).catch((e) => setError({ text: errorMessage(e) }))}>descargar PDF</button>.</li>
        <li>Confirma la declaración y firma.</li>
      </ol>
      <p className="mb-2 text-sm">Huella del documento (SHA-256): <code className="break-all text-xs">{p.document!.sha256}</code></p>
      <label className="mb-3 flex items-start gap-2">
        <input type="checkbox" className="mt-1 h-5 w-5" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
        <span>{declarationFor(method)}</span>
      </label>
      {error && (
        <Alert tone="danger">
          {error.text}{' '}
          {error.reauth && <a className="font-semibold underline" href={reauthUrl}>{method === 'google' ? 'Volver a ingresar con Google' : 'Volver a ingresar con ClaveÚnica'}</a>}
        </Alert>
      )}
      <Button disabled={!accept || sign.isPending} onClick={() => { setError(null); sign.mutate(); }}>
        {isRequester ? 'Firmar y enviar a mi jefatura' : 'Firmar y aprobar'}
      </Button>
    </Card>
  );
}

function RejectCard({ p, onDone }: { p: Permit; onDone: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const reject = useMutation({
    mutationFn: () => api(`/permits/${p.id}/reject`, { method: 'POST', json: { reason } }),
    onSuccess: () => onDone('La solicitud fue rechazada. Se informó el motivo al solicitante.'),
    onError: (e) => setError(errorMessage(e)),
  });
  if (!open) return <Button variant="danger" onClick={() => setOpen(true)}>Rechazar solicitud…</Button>;
  return (
    <Card title="Rechazar solicitud">
      <TextAreaField label="Motivo del rechazo (visible para el solicitante)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex gap-2">
        <Button variant="danger" disabled={reason.trim().length < 5 || reject.isPending} onClick={() => { setError(null); reject.mutate(); }}>Confirmar rechazo</Button>
        <Button variant="secondary" onClick={() => setOpen(false)}>Volver</Button>
      </div>
    </Card>
  );
}

export function PermitDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const q = useQuery({ queryKey: ['permit', id], queryFn: () => api<Permit>(`/permits/${id}`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['permit', id] }); qc.invalidateQueries({ queryKey: ['permits'] }); qc.invalidateQueries({ queryKey: ['permit-balances'] }); };
  const cancel = useMutation({
    mutationFn: () => api(`/permits/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => { setMsg({ tone: 'success', text: 'Solicitud anulada.' }); refresh(); },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  if (q.isLoading) return <p role="status">Cargando…</p>;
  if (q.isError || !q.data) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  const p = q.data;
  const done = (text: string) => { setMsg({ tone: 'success', text }); refresh(); };
  const dl = (signed: boolean) => downloadPermit(p.id, signed, `solicitud-${p.kind.toLowerCase()}-${p.id.slice(0, 8)}${signed ? '-firmada' : ''}.pdf`).catch((e) => setMsg({ tone: 'danger', text: errorMessage(e) }));

  return (
    <>
      <Breadcrumb items={[{ label: 'Gestión de Personas' }, { label: 'Permisos', to: '/permisos' }, { label: p.kindLabel }]} />
      <PageTitle actions={<StatusChip status={p.status} />}>{p.kindLabel} · {p.requester.name}</PageTitle>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {p.rejection && <Alert tone="danger">Rechazada por {p.rejection.role}: {p.rejection.reason}</Alert>}
      {p.status === 'APROBADA' && <Alert tone="success">Solicitud aprobada con las cuatro firmas. El documento firmado ya está disponible.</Alert>}

      {p.canSign && p.document && <SignCard p={p} onDone={done} />}
      {p.canReject && <div className="mb-4"><RejectCard p={p} onDone={done} /></div>}

      <Card title="Solicitud">
        <Fields items={[
          ['Funcionario/a', `${p.requester.name} (${p.requester.runMasked})`],
          ['Cargo', p.requester.position], ['Unidad', p.requester.unit],
          ['Tipo', p.kindLabel],
          [p.kind === 'PERMISO_COMPENSATORIO' ? 'A contar de' : 'Período', p.kind === 'PERMISO_COMPENSATORIO' ? dmy(p.startDate) : period(p)],
          ['Cantidad', amountText(p) + (p.dayPart ? ` (medio día, ${DAY_PART[p.dayPart]})` : '')],
          ...(p.startTime && p.endTime ? [['Horario', `${p.startTime} a ${p.endTime}`] as [string, string]] : []),
          ['Motivo', p.reason],
          ['Saldo informado al solicitar', p.balanceAtRequest == null ? 'No informado' : `${num(p.balanceAtRequest)} ${p.unit}`],
          ...(p.exceptionReason ? [['Solicitud excepcional', p.exceptionReason] as [string, string]] : []),
          ['Solicitada', new Date(p.createdAt).toLocaleString('es-CL')],
        ]} />
      </Card>

      <Card title="Firmas">
        <Stepper steps={p.signers.map((s) => ({ label: s.roleLabel, state: s.status === 'FIRMADO' ? 'done' : p.status === 'RECHAZADA' || p.status === 'ANULADA' ? (s.current ? 'failed' : 'todo') : s.current ? 'active' : 'todo' }))} />
        <ol className="space-y-2">
          {p.signers.map((s) => (
            <li key={s.role} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius)] border border-[var(--color-border)] p-3">
              <span><strong>{s.roleLabel}</strong> · {s.name}{s.onBehalfOf && <em className="text-[var(--color-muted)]"> (en lugar de {s.onBehalfOf}, que está ausente)</em>}</span>
              <span className="text-sm">
                {s.status === 'FIRMADO' ? `Firmó el ${new Date(s.signedAt!).toLocaleString('es-CL')}` : s.current ? <strong>Pendiente: es su turno</strong> : p.status === 'RECHAZADA' || p.status === 'ANULADA' ? 'Sin efecto' : 'Pendiente'}
              </span>
            </li>
          ))}
        </ol>
      </Card>

      <Card title="Documento">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={() => dl(false)}>Descargar solicitud (PDF)</Button>
          {p.document?.signedSha256 && <Button variant="secondary" onClick={() => dl(true)}>Descargar documento firmado</Button>}
          {p.document?.verificationCode && <Link className="underline" to={`/verificar/${p.document.verificationCode}`}>Verificar con el código {p.document.verificationCode}</Link>}
          {p.canCancel && <Button variant="danger" disabled={cancel.isPending} onClick={() => { if (window.confirm('¿Anular esta solicitud? Se liberará el saldo y el trámite terminará.')) { setMsg(null); cancel.mutate(); } }}>Anular solicitud</Button>}
        </div>
      </Card>
    </>
  );
}
