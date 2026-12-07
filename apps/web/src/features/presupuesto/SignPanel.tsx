import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Alert, Button, Card, TextAreaField } from '../../components/ui';
import { ApiError, api, downloadFile, errorMessage } from '../../lib/api';
import { useMe } from '../auth/auth';
import { declarationFor } from '../movements/MovementDetailPage';
import { CdpDetail } from './types';

/**
 * Firma del certificado. Muestra con claridad la calidad con que se firma (por ejemplo, Encargada de Presupuesto o
 * Subdirectora (s)), porque una misma persona puede tener que firmar en dos calidades distintas.
 */
export function SignPanel({ d, onDone }: { d: CdpDetail; onDone: () => void }) {
  const location = useLocation();
  const { me } = useMe();
  const method = me?.authMethod ?? 'claveunica';
  const reauthUrl = `/auth/${method === 'google' ? 'google' : 'claveunica'}/login?returnTo=${encodeURIComponent(location.pathname)}`;
  const s = d.signing!;
  const [accept, setAccept] = useState(false);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<{ text: string; reauth?: boolean } | null>(null);
  const fail = (e: unknown) => setError({ text: errorMessage(e), reauth: e instanceof ApiError && e.body.code === 'REAUTH_REQUIRED' });
  const sign = useMutation({
    mutationFn: () => api(`/presupuesto/requests/${d.id}/sign`, { method: 'POST', json: { accept: true, documentSha256: s.documentSha256 } }),
    onSuccess: () => { setAccept(false); onDone(); }, onError: fail,
  });
  const decline = useMutation({
    mutationFn: () => api(`/presupuesto/requests/${d.id}/decline`, { method: 'POST', json: { reason } }),
    onSuccess: onDone, onError: fail,
  });
  const sameSigner = s.signers.filter((x) => x.mine).length > 1;
  return (
    <Card title="Tu firma del certificado">
      {s.myTurn ? (
        <>
          <Alert tone="info" title={`Vas a firmar como: ${s.signAs}`}>
            Firma {s.position} de {s.total}.{sameSigner && ' Este certificado lleva dos firmas tuyas, cada una en una calidad distinta: revisa con cuál firmas ahora.'}
          </Alert>
          <ol className="mb-3 list-decimal pl-5 text-sm">
            <li>Revisa el certificado: <button className="underline" onClick={() => downloadFile(`/api/v1/presupuesto/requests/${d.id}/certificates/${s.cdpId}/pdf?which=original`, `cdp-${d.cdp?.number ?? ''}.pdf`).catch((e) => setError({ text: errorMessage(e) }))}>descargar PDF</button>.</li>
            <li>Confirma la declaración y firma.</li>
          </ol>
          <p className="mb-2 text-sm">Huella del documento (SHA-256): <code className="break-all text-xs">{s.documentSha256}</code></p>
          <label className="mb-3 flex items-start gap-2">
            <input type="checkbox" className="mt-1 h-5 w-5" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
            <span>{declarationFor(method)} <strong>Firmo en calidad de {s.signAs}.</strong></span>
          </label>
          {error && (
            <Alert tone="danger">
              {error.text} {error.reauth && <a className="font-semibold underline" href={reauthUrl}>{method === 'google' ? 'Volver a ingresar con Google' : 'Volver a ingresar con ClaveÚnica'}</a>}
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!accept || sign.isPending} onClick={() => { setError(null); sign.mutate(); }}>Firmar como {s.signAs}</Button>
            <Button type="button" variant="secondary" onClick={() => setDeclineOpen((x) => !x)}>Devolver sin firmar</Button>
          </div>
          {declineOpen && (
            <div className="mt-3">
              <TextAreaField label="Motivo para devolver a Presupuesto" value={reason} onChange={(e) => setReason(e.target.value)} hint="Mínimo 10 caracteres. Las firmas ya dadas quedan sin efecto." />
              <Button type="button" disabled={reason.trim().length < 10 || decline.isPending} onClick={() => { setError(null); decline.mutate(); }}>Devolver a Presupuesto</Button>
            </div>
          )}
        </>
      ) : (
        <p className="text-sm">Aún no es tu turno: falta la firma anterior.</p>
      )}
    </Card>
  );
}
