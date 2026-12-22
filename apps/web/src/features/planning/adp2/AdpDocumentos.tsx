import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, FormField, SelectField } from '../../../components/ui';
import { api, downloadFile, errorMessage, postForm } from '../../../lib/api';
import { Cover, DocSlot, DocsResult, fmtDate, fmtDateTime } from './types';

const BASE = '/planning/adp-ii';

/** Expediente del directivo ADP II: REX de nombramiento, de convenio y de calificación por año, con sus versiones. */
export function AdpDocumentos({ cover }: { cover: Cover }) {
  const qc = useQueryClient();
  const key = ['adp2', cover.id, 'documents'];
  const q = useQuery({ queryKey: key, queryFn: () => api<DocsResult>(`${BASE}/plans/${cover.id}/documents`) });
  const [kind, setKind] = useState('REX_CALIFICACION');
  const [convYear, setConvYear] = useState('1');
  const [number, setNumber] = useState('');
  const [docDate, setDocDate] = useState('');
  const [docName, setDocName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const data = q.data;
  const row = data?.rows.find((r) => r.kind === kind);
  const needsYear = !!row?.needsYear;
  const upload = useMutation({
    mutationFn: () => postForm<DocsResult>(`${BASE}/plans/${cover.id}/documents`, { kind, ...(needsYear ? { convYear } : {}), number, docDate, docName }, file ?? undefined),
    onSuccess: (r) => { qc.setQueryData(key, r); setMsg({ tone: 'success', text: 'Documento cargado.' }); setFile(null); setFileKey((k) => k + 1); setNumber(''); setDocDate(''); setDocName(''); },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const open = (d: { id: string; file: { filename: string } }) => downloadFile(`/api/v1${BASE}/plans/${cover.id}/documents/${d.id}/file`, d.file.filename).catch((e) => setMsg({ tone: 'danger', text: errorMessage(e) }));
  const pick = (k: string, y?: number) => { setKind(k); if (y) setConvYear(String(y)); setMsg(null); };
  if (q.isError) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  if (!data) return <p role="status">Cargando el expediente…</p>;

  const Cell = ({ d, k, y }: { d: DocSlot | null; k: string; y?: number }) => (
    d ? (
      <>
        <td className="px-2 py-1">{d.docName || d.file.filename}{d.number ? <span className="block text-sm text-[var(--color-muted)]">N.° {d.number}{d.docDate ? ` · ${fmtDate(d.docDate)}` : ''}</span> : null}</td>
        <td className="px-2 py-1">
          <Button type="button" variant="secondary" onClick={() => open(d)}>Ver</Button>{' '}
          <Button type="button" variant="secondary" onClick={() => pick(k, y)}>Reemplazar</Button>
          {d.versions.length > 0 && (
            <details className="mt-1 text-sm"><summary className="cursor-pointer underline">Versiones anteriores ({d.versions.length})</summary>
              <ul className="mt-1 list-disc pl-5">{d.versions.map((v) => <li key={v.id}><button type="button" className="underline" onClick={() => open(v)}>{v.docName || v.file.filename}</button> · {fmtDateTime(v.at)}</li>)}</ul>
            </details>
          )}
        </td>
      </>
    ) : (
      <>
        <td className="px-2 py-1 italic text-[var(--color-muted)]">Pendiente de carga</td>
        <td className="px-2 py-1"><Button type="button" onClick={() => pick(k, y)}>Cargar</Button></td>
      </>
    )
  );

  return (
    <div className="grid gap-3">
      <Card title="Documentos · expediente del directivo ADP II">
        <dl className="mb-3 grid gap-3 md:grid-cols-2">
          <div><dt className="field-label">Directivo/a</dt><dd className="rounded bg-[var(--color-surface-2,#f1f3f5)] p-2">{data.owner ?? 'Sin nombre registrado'}</dd></div>
          <div><dt className="field-label">Denominación del convenio</dt><dd className="rounded bg-[var(--color-surface-2,#f1f3f5)] p-2">{data.title}</dd></div>
        </dl>
        {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
        <form className="grid gap-3 rounded border border-[var(--color-border)] p-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setMsg(null); upload.mutate(); }} aria-label="Cargar documento del expediente">
          <SelectField label="Tipo de documento" value={kind} onChange={(e) => setKind(e.target.value)}>
            {data.rows.map((r) => <option key={r.kind} value={r.kind}>{r.label}</option>)}
          </SelectField>
          {needsYear && (
            <SelectField label="Año de convenio" value={convYear} onChange={(e) => setConvYear(e.target.value)}>
              {Array.from({ length: data.totalYears }, (_, i) => <option key={i + 1} value={i + 1}>Año {i + 1}</option>)}
            </SelectField>
          )}
          <FormField label="Número de REX" value={number} onChange={(e) => setNumber(e.target.value)} />
          <FormField label="Fecha de REX" type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} />
          <FormField label="Nombre del documento" value={docName} onChange={(e) => setDocName(e.target.value)} />
          <FormField key={fileKey} label="Archivo (PDF, Word, Excel, imagen; máx. 10 MB)" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <div className="md:col-span-2"><Button type="submit" disabled={upload.isPending || !file}>Cargar documento</Button></div>
        </form>
      </Card>
      <Card title="Documentos del expediente">
        <table className="w-full text-left">
          <caption className="sr-only">Documentos del expediente del directivo</caption>
          <thead><tr className="border-b border-[var(--color-border)]"><th className="px-2 py-1">Tipo de documento</th><th className="px-2 py-1">Año de convenio</th><th className="px-2 py-1">Documento</th><th className="px-2 py-1">Acciones</th></tr></thead>
          <tbody>
            {data.rows.flatMap((r) => (r.years
              ? r.years.map((y) => <tr key={`${r.kind}-${y.convYear}`} className="border-b border-[var(--color-border)]"><td className="px-2 py-1">{r.label}</td><td className="px-2 py-1">{y.label}</td><Cell d={y.doc} k={r.kind} y={y.convYear} /></tr>)
              : [<tr key={r.kind} className="border-b border-[var(--color-border)]"><td className="px-2 py-1">{r.label}</td><td className="px-2 py-1">General</td><Cell d={r.doc} k={r.kind} /></tr>]))}
          </tbody>
        </table>
        <p className="mt-2 text-sm text-[var(--color-muted)]">Los años se despliegan según la duración del convenio. La REX de calificación corresponde al cierre anual. Cada carga nueva conserva la versión anterior.</p>
      </Card>
    </div>
  );
}
