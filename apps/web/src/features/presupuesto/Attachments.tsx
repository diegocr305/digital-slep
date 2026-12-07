import { useState } from 'react';
import { Button, SelectField } from '../../components/ui';
import { downloadFile } from '../../lib/api';
import { ATTACHMENT_KINDS } from './types';

interface Att { id: string; kind: string; kindLabel: string; filename: string }

/** Lista de adjuntos con descarga; si `canEdit`, permite subir uno nuevo (con su tipo) y quitar. */
export function AttachmentList({ requestId, items, canEdit, kinds, onUpload, onRemove, busy }: {
  requestId: string; items: Att[]; canEdit: boolean; kinds: string[]; onUpload?: (kind: string, file: File) => void; onRemove?: (id: string) => void; busy?: boolean;
}) {
  const [kind, setKind] = useState(kinds[0]);
  const [file, setFile] = useState<File | undefined>();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      {items.length === 0 ? <p className="mb-2 text-sm text-[var(--color-muted)]">Sin adjuntos.</p> : (
        <ul className="mb-3 divide-y rounded border">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-2">
              <span><strong>{a.kindLabel}</strong>: {a.filename}</span>
              <span className="flex gap-2">
                <Button type="button" variant="secondary" aria-label={`Descargar ${a.filename}`} onClick={() => downloadFile(`/api/v1/presupuesto/requests/${requestId}/attachments/${a.id}/download`, a.filename).catch(() => setErr('No se pudo descargar el archivo'))}>Descargar</Button>
                {canEdit && onRemove && <Button type="button" variant="secondary" aria-label={`Quitar ${a.filename}`} onClick={() => window.confirm('¿Quitar este adjunto?') && onRemove(a.id)}>Quitar</Button>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {err && <p role="alert" className="mb-2 text-sm text-[var(--color-danger)]">{err}</p>}
      {canEdit && onUpload && (
        <div className="flex flex-wrap items-end gap-2">
          <SelectField label="Tipo de adjunto" value={kind} onChange={(e) => setKind(e.target.value)}>
            {kinds.map((k) => <option key={k} value={k}>{ATTACHMENT_KINDS[k]}</option>)}
          </SelectField>
          <div>
            <label htmlFor={`att-${requestId}`} className="mb-1 block text-sm font-semibold">Archivo</label>
            <input id={`att-${requestId}`} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0])} />
          </div>
          <Button type="button" disabled={!file || busy} onClick={() => { if (file) { onUpload(kind, file); setFile(undefined); } }}>Adjuntar</Button>
        </div>
      )}
    </div>
  );
}
