import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button } from '../../../components/ui';
import { api, downloadFile, errorMessage, openFile } from '../../../lib/api';
import { type CdcResolution, fmtDate } from './shared';
const KIND: Record<string, string> = { RESOLUCION: 'Resolución', MODIFICACION: 'Modificación' };
/** Resolución (REX) del convenio: lista los archivos adjuntos con «Abrir» y «Descargar». Adjuntar o quitar se hace en «Convenio y parámetros». */
export function CdcRex({ planId, text, admin, onManage }: { planId: string; text: string | null; admin: boolean; onManage: () => void }) {
  const q = useQuery({ queryKey: ['planning', 'cdc', planId, 'resolutions'], queryFn: () => api<CdcResolution[]>(`/planning/cdc/plans/${planId}/resolutions`) });
  const [err, setErr] = useState<string | null>(null);
  const list = q.data ?? [];
  const url = (r: CdcResolution) => `/api/v1/planning/cdc/plans/${planId}/resolutions/${r.id}`;
  return (
    <div className="mt-2" role="region" aria-label="Resolución del convenio">
      {q.isError && <Alert tone="danger">{errorMessage(q.error)}</Alert>}
      {err && <Alert tone="danger" onClose={() => setErr(null)}>{err}</Alert>}
      {text && <Alert tone="info" title="Resolución que fija el convenio">{text}</Alert>}
      {list.length > 0 && (
        <ul className="divide-y divide-[var(--color-card-border)] rounded border border-[var(--color-card-border)] bg-white px-3">
          {list.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span><strong>{KIND[r.kind] ?? r.kind}{r.number ? ` N.º ${r.number}` : ''}</strong>{r.date ? ` · ${fmtDate(r.date)}` : ''}<br /><span className="text-[var(--color-muted)]">{r.name}</span></span>
              <span className="flex gap-2">
                <Button type="button" variant="secondary" icon="visibility" aria-label={`Abrir ${r.name}`} onClick={() => openFile(url(r), r.name).catch((e) => setErr(errorMessage(e)))}>Abrir</Button>
                <Button type="button" variant="tertiary" icon={null} aria-label={`Descargar ${r.name}`} onClick={() => downloadFile(url(r), r.name).catch((e) => setErr(errorMessage(e)))}>Descargar</Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {q.data && !list.length && !text && (
        <Alert tone="warning">
          Aún no hay una resolución adjunta para este convenio.{' '}
          {admin ? <button type="button" className="underline" onClick={onManage}>Adjuntarla en «Convenio y parámetros»</button> : 'Planificación la adjuntará.'}
        </Alert>
      )}
      {admin && list.length > 0 && <p className="mt-1 text-sm"><button type="button" className="text-[var(--color-primary)] underline" onClick={onManage}>Adjuntar otra o quitar una en «Convenio y parámetros»</button></p>}
    </div>
  );
}