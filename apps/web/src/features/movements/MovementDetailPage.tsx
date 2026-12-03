import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MOVEMENT_TYPE_LABEL, MovementType } from '@slep/shared';
import { useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, DataTable, Fields, PageTitle, StatusChip } from '../../components/ui';
import { TI_ADMINS, TI_STAFF, api, downloadDocument, errorMessage, hasAny, upload, useAppConfig } from '../../lib/api';
import { useMe } from '../auth/auth';

interface Doc { id: string; version: number; status: string; signatureStatus: string; originalSha256: string; signedSha256?: string | null; createdAt: string }
interface Movement {
  id: string; type: MovementType; status: string; createdAt: string; effectiveAt?: string | null; expectedReturnDate?: string | null;
  recipientName: string; recipientRun: string; recipientPosition?: string | null; recipientUnit?: string | null; recipientEmail?: string | null;
  observations?: string | null;
  items: { id: string; position: number; description: string; brandModel: string; serialOrInventory: string; condition: string; conditionDetail?: string | null; missing: boolean }[];
  case: { documents: Doc[]; deadlines: { id: string; label: string; dueAt: string; status: string }[]; tasks: { id: string; title: string; status: string }[] };
}

const fmt = (d?: string | null) => (d ? new Date(d).toLocaleString('es-CL') : '—');
const CONDITION: Record<string, string> = { N: 'Nuevo', U: 'Usado', R: 'Reacondicionado', D: 'Defectuoso' };

export function MovementDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useMe();
  const qc = useQueryClient();
  const cfg = useAppConfig();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const q = useQuery({ queryKey: ['movement', id], queryFn: () => api<Movement>(`/movements/${id}`) });

  const act = useMutation({
    mutationFn: async (a: { kind: string; file?: File }) => {
      const base = `/movements/${id}`;
      switch (a.kind) {
        case 'submit': case 'approve': case 'observe': case 'cancel': case 'close':
          return api(`${base}/${a.kind}`, { method: 'POST' });
        case 'preview': return api(`${base}/documents/preview`, { method: 'POST' });
        case 'finalize': return api(`${base}/documents/finalize`, { method: 'POST' });
        case 'sign': return api(`${base}/signatures`, { method: 'POST', headers: { 'Idempotency-Key': crypto.randomUUID() } });
        case 'upload': return upload(`${base}/documents/signed-scan`, a.file!);
      }
    },
    onSuccess: (_r, a) => {
      const done: Record<string, string> = {
        submit: 'Enviado a revisión.', approve: 'Aprobado: listo para firma.', observe: 'Movimiento observado.', cancel: 'Movimiento anulado.',
        close: 'Movimiento cerrado.', preview: 'Vista previa generada.', finalize: 'Acta final generada. Descárgala, imprímela y fírmala.',
        sign: 'Firma procesada.', upload: 'Acta firmada recibida. La custodia de los equipos quedó actualizada.',
      };
      setMsg({ tone: 'success', text: done[a.kind] });
      if (fileRef.current) fileRef.current.value = '';
      qc.invalidateQueries({ queryKey: ['movement', id] });
      qc.invalidateQueries({ queryKey: ['movements'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });

  if (q.isLoading) return <p role="status">Cargando…</p>;
  if (q.isError || !q.data) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  const m = q.data;
  const docs = m.case.documents;
  const last = docs.at(-1);
  const isTI = hasAny(me, TI_STAFF);
  const isAdmin = hasAny(me, TI_ADMINS);
  const sig = cfg.data?.signature;
  const awaitingScan = m.status === 'FIRMA_EN_PROCESO' && last?.signatureStatus === 'PENDIENTE_FIRMA_MANUSCRITA';
  const run = (kind: string, confirmText?: string) => () => {
    if (confirmText && !window.confirm(confirmText)) return;
    setMsg(null);
    act.mutate({ kind });
  };
  const busy = act.isPending;
  const docName = (d: Doc, signed: boolean) => `acta-${m.type.toLowerCase()}-${m.id.slice(0, 8)}-v${d.version}${signed ? '-firmada' : ''}.pdf`;
  const download = (d: Doc, signed: boolean) => downloadDocument(d.id, signed, docName(d, signed)).catch((e) => setMsg({ tone: 'danger', text: errorMessage(e) }));

  return (
    <>
      <Breadcrumb items={[{ label: 'Equipamiento', to: '/equipamiento' }, { label: 'Movimientos', to: '/equipamiento/movimientos' }, { label: MOVEMENT_TYPE_LABEL[m.type] }]} />
      <PageTitle actions={<StatusChip status={m.status} />}>{MOVEMENT_TYPE_LABEL[m.type]} · {m.recipientName}</PageTitle>

      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}

      {isTI && (
        <Card title="Acciones">
          {sig?.provider === 'MOCK' && <Alert tone="warning">Ambiente de desarrollo: la firma electrónica es una SIMULACIÓN sin validez.</Alert>}
          {sig && !sig.enabled && m.status === 'LISTO_PARA_FIRMA' && (
            <Alert tone="info">
              La firma electrónica avanzada está pendiente de integración. Para formalizar el acta: 1) genera el acta final,
              2) imprímela y fírmenla el funcionario y Tecnología e Informática, 3) sube el PDF escaneado.
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            {['BORRADOR', 'OBSERVADO'].includes(m.status) && <Button disabled={busy} onClick={run('submit')}>Enviar a revisión</Button>}
            {m.status === 'EN_REVISION' && isAdmin && <Button disabled={busy} onClick={run('approve')}>Aprobar</Button>}
            {['EN_REVISION', 'LISTO_PARA_FIRMA'].includes(m.status) && isAdmin && <Button variant="secondary" disabled={busy} onClick={run('observe')}>Observar</Button>}
            {!['FIRMA_EN_PROCESO', 'FIRMADO', 'CERRADO', 'ANULADO'].includes(m.status) && (
              <Button variant="secondary" disabled={busy} onClick={run('preview')}>Generar vista previa (borrador)</Button>
            )}
            {m.status === 'LISTO_PARA_FIRMA' && <Button disabled={busy} onClick={run('finalize', 'Se generará el acta final y quedará congelada. ¿Continuar?')}>Generar acta final para firma manuscrita</Button>}
            {m.status === 'LISTO_PARA_FIRMA' && sig?.enabled && <Button disabled={busy} onClick={run('sign')}>Firmar electrónicamente</Button>}
            {m.status === 'FIRMADO' && <Button variant="secondary" disabled={busy} onClick={run('close')}>Cerrar movimiento</Button>}
            {isAdmin && (['BORRADOR', 'EN_REVISION', 'LISTO_PARA_FIRMA', 'OBSERVADO', 'INCIDENCIA_FIRMA'].includes(m.status) || awaitingScan) && (
              <Button variant="danger" disabled={busy} onClick={run('cancel', 'El movimiento quedará ANULADO (el historial se conserva). ¿Continuar?')}>Anular</Button>
            )}
          </div>

          {awaitingScan && (
            <form className="mt-4 border-t border-[var(--color-border)] pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                const f = fileRef.current?.files?.[0];
                if (!f) return setMsg({ tone: 'danger', text: 'Selecciona el PDF escaneado del acta firmada.' });
                setMsg(null);
                act.mutate({ kind: 'upload', file: f });
              }}>
              <label htmlFor="scan" className="mb-1 block text-sm font-semibold text-[var(--color-ink)]">PDF escaneado del acta firmada (máx. 10 MB)</label>
              <input id="scan" ref={fileRef} type="file" accept="application/pdf" className="mb-3 block min-h-[var(--target-min)]" />
              <Button type="submit" disabled={busy}>Subir acta firmada</Button>
            </form>
          )}
        </Card>
      )}

      <Card title="Identificación del funcionario">
        <Fields items={[
          ['Nombre', m.recipientName], ['RUT', m.recipientRun], ['Cargo / Función', m.recipientPosition],
          ['Subdirección / Área', m.recipientUnit], ['Correo institucional', m.recipientEmail],
          ['Creado', fmt(m.createdAt)], ['Fecha efectiva', fmt(m.effectiveAt)],
          ...(m.expectedReturnDate ? [['Devolución esperada', new Date(m.expectedReturnDate).toLocaleDateString('es-CL')] as [string, string]] : []),
        ]} />
      </Card>

      <Card title="Detalle del equipamiento y accesorios">
        <DataTable
          caption="Ítems del movimiento"
          rows={m.items}
          rowKey={(i) => i.id}
          columns={[
            { header: 'N°', cell: (i) => i.position },
            { header: 'Equipo / Accesorio', cell: (i) => i.description },
            { header: 'Marca / Modelo', cell: (i) => i.brandModel || '—' },
            { header: 'N° Serie / Inventario', cell: (i) => i.serialOrInventory || '—' },
            { header: 'Estado', cell: (i) => `${i.condition} · ${CONDITION[i.condition] ?? ''}${i.conditionDetail ? ` (${i.conditionDetail})` : ''}` },
            ...(m.type === 'DEVOLUCION' ? [{ header: 'Devuelto', cell: (i: Movement['items'][number]) => (i.missing ? <StatusChip status="PENDIENTE" /> : 'Sí') }] : []),
          ]}
        />
        {m.observations && <p className="mt-3"><span className="font-semibold">Observaciones: </span>{m.observations}</p>}
      </Card>

      <Card title="Actas y documentos">
        <DataTable<Doc>
          caption="Versiones del acta"
          rows={docs}
          rowKey={(d) => d.id}
          columns={[
            { header: 'Versión', cell: (d) => `v${d.version}` },
            { header: 'Tipo', cell: (d) => <StatusChip status={d.status} /> },
            { header: 'Firma', cell: (d) => <StatusChip status={d.signatureStatus} /> },
            { header: 'Generado', cell: (d) => fmt(d.createdAt) },
            { header: 'SHA-256', cell: (d) => <code title={d.originalSha256} className="text-xs">{d.originalSha256.slice(0, 12)}…</code> },
            {
              header: 'Descargar', cell: (d) => (
                <div className="flex flex-wrap gap-2">
                  <button className="underline" onClick={() => download(d, false)}>Original</button>
                  {d.signedSha256 && <button className="underline" onClick={() => download(d, true)}>Firmada</button>}
                </div>
              ),
            },
          ]}
        />
      </Card>

      {(m.case.tasks.length > 0 || m.case.deadlines.length > 0) && (
        <Card title="Seguimiento">
          {m.case.deadlines.map((d) => (
            <p key={d.id} className="mb-1">{d.label}: {new Date(d.dueAt).toLocaleDateString('es-CL')} <StatusChip status={d.status} /></p>
          ))}
          {m.case.tasks.map((t) => (
            <p key={t.id} className="mb-1">{t.title} <StatusChip status={t.status} /></p>
          ))}
        </Card>
      )}
    </>
  );
}
