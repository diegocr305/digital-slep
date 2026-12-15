import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, FormField, PageTitle, SelectField, TextAreaField } from '../../components/ui';
import { ApiError, api, errorMessage, postForm } from '../../lib/api';
import { PdfPreviewButton } from '../../components/PdfPreviewButton';
import { AttachmentList } from './Attachments';
import { CdpDetail, CdpFormData, CdpItem, CdpOptions, PROGRAMS, SUBSIDIES, clp } from './types';

const EMPTY: CdpFormData = {
  program: 'P02', title: '', subsidy: 'REGULAR', justification: '', uatpApproval: false, inPac: true, pacCode: '', projectId: '', imputationHint: '', taxExempt: false, dispatchAddress: '', contact: '',
  items: [{ cmCode: '', quantity: 1, detail: '', unitPrice: 0 }],
};
/** Número con coma o punto decimal; vacío = 0. */
const toNum = (s: string) => { const n = Number(s.replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

export function CdpFormPage() {
  const { id } = useParams<{ id?: string }>();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [f, setF] = useState<CdpFormData>(EMPTY);
  const [error, setError] = useState<{ text: string; issues?: { field: string; message: string }[] } | null>(null);
  const [saved, setSaved] = useState(false);
  const options = useQuery({ queryKey: ['cdp', 'options'], queryFn: () => api<CdpOptions>('/presupuesto/options') });
  const detail = useQuery({ queryKey: ['cdp', 'detail', id], enabled: !!id, queryFn: () => api<CdpDetail>(`/presupuesto/requests/${id}`) });
  useEffect(() => { if (detail.data) setF({ ...EMPTY, ...detail.data.form }); }, [detail.data?.id, detail.data?.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const lineTotals = f.items.map((i) => Math.round(i.quantity * i.unitPrice));
  const net = lineTotals.reduce((a, b) => a + b, 0);
  const tax = f.taxExempt ? 0 : Math.round(net * (options.data?.rules.taxRate ?? 0.19));
  const set = <K extends keyof CdpFormData>(k: K, v: CdpFormData[K]) => { setSaved(false); setF((x) => ({ ...x, [k]: v })); };
  const setItem = (i: number, patch: Partial<CdpItem>) => set('items', f.items.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const onFail = (e: unknown) => setError({ text: errorMessage(e), issues: e instanceof ApiError ? (e.body.issues as { field: string; message: string }[] | undefined) : undefined });
  const save = useMutation({
    mutationFn: async () => (id ? api<{ id: string }>(`/presupuesto/requests/${id}`, { method: 'PUT', json: f }) : api<{ id: string }>('/presupuesto/requests', { method: 'POST', json: f })),
    onSuccess: (r) => { setError(null); setSaved(true); qc.invalidateQueries({ queryKey: ['cdp'] }); if (!id) nav(`/presupuesto/solicitudes/${r.id}/editar`, { replace: true }); },
    onError: onFail,
  });
  const send = useMutation({
    mutationFn: async () => {
      const r = id ? await api<{ id: string }>(`/presupuesto/requests/${id}`, { method: 'PUT', json: f }) : await api<{ id: string }>('/presupuesto/requests', { method: 'POST', json: f });
      await api(`/presupuesto/requests/${r.id}/submit`, { method: 'POST' });
      return r.id;
    },
    onSuccess: (rid) => { qc.invalidateQueries({ queryKey: ['cdp'] }); nav(`/presupuesto/solicitudes/${rid}`); },
    onError: onFail,
  });
  const upload = useMutation({
    mutationFn: ({ kind, file }: { kind: string; file: File }) => postForm(`/presupuesto/requests/${id}/attachments`, { kind }, file),
    onSuccess: () => { setError(null); qc.invalidateQueries({ queryKey: ['cdp', 'detail', id] }); },
    onError: onFail,
  });
  const remove = useMutation({
    mutationFn: (aid: string) => api(`/presupuesto/requests/${id}/attachments/${aid}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['cdp', 'detail', id] }),
    onError: onFail,
  });
  const d = detail.data;
  const locked = !!d && !d.abilities.edit;
  const submit = (e: FormEvent) => { e.preventDefault(); setError(null); save.mutate(); };
  const needs = d?.checks.filter((c) => c.blocking && !c.ok) ?? [];

  return (
    <>
      <Breadcrumb items={[{ label: 'Presupuesto' }, { label: 'Solicitudes de CDP', to: '/presupuesto' }, { label: id ? (d?.code ?? 'Solicitud') : 'Nueva solicitud' }]} />
      <PageTitle>{id ? `Solicitud ${d?.code ?? ''}` : 'Nueva solicitud de CDP'}</PageTitle>
      {d?.returned && (
        <Alert tone="warning" title={`Devuelta por ${d.returned.by ?? 'Presupuesto'}`}>
          {d.returned.reason}
          {d.returned.fields.length > 0 && <ul className="mt-1 list-disc pl-5">{d.returned.fields.map((x) => <li key={x.field}><strong>{x.field}:</strong> {x.message}</li>)}</ul>}
        </Alert>
      )}
      {locked && <Alert tone="info">Esta solicitud ya fue enviada y no se puede modificar. Revísala en su <a className="underline" href={`/presupuesto/solicitudes/${id}`}>página de seguimiento</a>.</Alert>}
      <form onSubmit={submit} aria-label="Solicitud de CDP">
        <fieldset disabled={locked} className="m-0 border-0 p-0">
          <Card title="La compra">
            <div className="grid gap-3 md:grid-cols-2">
              <SelectField label="Programa presupuestario" value={f.program} onChange={(e) => set('program', e.target.value as 'P01' | 'P02')}>
                {PROGRAMS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </SelectField>
              <SelectField label="Subvención a utilizar" value={f.subsidy} onChange={(e) => set('subsidy', e.target.value)}>
                {SUBSIDIES.map((s) => <option key={s}>{s}</option>)}
              </SelectField>
              <div className="md:col-span-2"><FormField label="Nombre de la compra o actividad" value={f.title} onChange={(e) => set('title', e.target.value)} required hint="Por ejemplo: P02 Renovación de licencias del simulador" /></div>
              <div className="md:col-span-2"><TextAreaField label="Justificación (opcional)" value={f.justification} onChange={(e) => set('justification', e.target.value)} /></div>
              <SelectField label="¿Está en el Plan Anual de Compras (PAC)?" value={f.inPac ? 'si' : 'no'} onChange={(e) => set('inPac', e.target.value === 'si')}>
                <option value="si">Sí</option><option value="no">No (compra fuera del PAC)</option>
              </SelectField>
              {f.inPac && (options.data?.pac.length
                ? (
                  <SelectField label="Código del PAC" value={f.pacCode} onChange={(e) => set('pacCode', e.target.value)}>
                    <option value="">Seleccione</option>
                    {options.data.pac.map((p) => <option key={p.code} value={p.code}>{p.code} · {p.label}</option>)}
                  </SelectField>
                )
                : <FormField label="Código del PAC" value={f.pacCode} onChange={(e) => set('pacCode', e.target.value)} />)}
              <FormField label="ID del proyecto (si corresponde)" value={f.projectId} onChange={(e) => set('projectId', e.target.value)} />
              <FormField label="Folio de imputación presupuestaria (si lo conoce)" value={f.imputationHint} onChange={(e) => set('imputationHint', e.target.value)} />
              <label className="flex items-center gap-2"><input type="checkbox" checked={f.uatpApproval} onChange={(e) => set('uatpApproval', e.target.checked)} /> La compra tiene aprobación de UATP</label>
            </div>
          </Card>
          <Card title="Productos o servicios">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Productos o servicios de la compra</caption>
                <thead><tr><th className="p-1">Código CM</th><th className="p-1">Cantidad</th><th className="p-1">Detalle</th><th className="p-1">Precio unitario (sin impuestos)</th><th className="p-1 text-right">Total sin impuestos</th><th /></tr></thead>
                <tbody>
                  {f.items.map((it, i) => (
                    <tr key={i}>
                      <td className="p-1"><input aria-label={`Código CM ${i + 1}`} className="w-24 rounded border p-1" value={it.cmCode ?? ''} onChange={(e) => setItem(i, { cmCode: e.target.value })} /></td>
                      <td className="p-1"><input aria-label={`Cantidad ${i + 1}`} inputMode="decimal" className="w-20 rounded border p-1" value={String(it.quantity)} onChange={(e) => setItem(i, { quantity: toNum(e.target.value) })} /></td>
                      <td className="p-1"><input aria-label={`Detalle ${i + 1}`} className="w-full min-w-[14rem] rounded border p-1" value={it.detail} onChange={(e) => setItem(i, { detail: e.target.value })} /></td>
                      <td className="p-1"><input aria-label={`Precio unitario ${i + 1}`} inputMode="numeric" className="w-32 rounded border p-1" value={String(it.unitPrice)} onChange={(e) => setItem(i, { unitPrice: Math.round(toNum(e.target.value)) })} /></td>
                      <td className="p-1 text-right">{clp(lineTotals[i])}</td>
                      <td className="p-1">{f.items.length > 1 && <Button type="button" variant="secondary" onClick={() => set('items', f.items.filter((_, j) => j !== i))} aria-label={`Quitar ítem ${i + 1}`}>Quitar</Button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-2"><Button type="button" variant="secondary" onClick={() => set('items', [...f.items, { cmCode: '', quantity: 1, detail: '', unitPrice: 0 }])}>Agregar producto o servicio</Button></div>
            <dl className="mt-4 grid max-w-sm grid-cols-2 gap-1 text-sm">
              <dt>Neto</dt><dd className="text-right">{clp(net)}</dd>
              <dt>Impuesto ({f.taxExempt ? 'exenta' : '19 %'})</dt><dd className="text-right">{clp(tax)}</dd>
              <dt className="font-bold">Total con impuestos</dt><dd className="text-right font-bold">{clp(net + tax)}</dd>
            </dl>
            <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={f.taxExempt} onChange={(e) => set('taxExempt', e.target.checked)} /> La compra está exenta de impuestos</label>
          </Card>
          <Card title="Entrega">
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label="Dirección de despacho" value={f.dispatchAddress} onChange={(e) => set('dispatchAddress', e.target.value)} />
              <FormField label="Contacto" value={f.contact} onChange={(e) => set('contact', e.target.value)} />
            </div>
          </Card>
        </fieldset>
        {error && (
          <Alert tone="danger" title="No se pudo guardar o enviar">
            {error.text}
            {error.issues && error.issues.length > 1 && <ul className="mt-1 list-disc pl-5">{error.issues.map((x) => <li key={x.field + x.message}>{x.message}</li>)}</ul>}
          </Alert>
        )}
        {saved && !error && <Alert tone="success">Borrador guardado.</Alert>}
        {!locked && (
          <div className="mb-4 flex flex-wrap gap-2">
            <Button type="submit" variant="secondary" disabled={save.isPending}>Guardar borrador</Button>
          <PdfPreviewButton title="Vista previa de la solicitud" url="/api/v1/presupuesto/requests/preview" json={() => f} filename="solicitud-vista-previa.pdf" />
          </div>
        )}
      </form>
      {id && d && (
        <Card title="Adjuntos">
          <p className="mb-2 text-sm text-[var(--color-muted)]">Bases técnicas o TDR son obligatorias. En compras SEP, agrega la evidencia del PME; en compras fuera del PAC, la justificación. PDF, Word, Excel, PowerPoint, PNG o JPG, hasta 10 MB.</p>
          <AttachmentList requestId={d.id} items={d.attachments} canEdit={!locked} onUpload={(kind, file) => upload.mutate({ kind, file })} onRemove={(aid) => remove.mutate(aid)} kinds={['BASES', 'PME', 'PAC', 'UATP', 'OTRO']} busy={upload.isPending} />
          {needs.length > 0 && <Alert tone="warning" title="Antes de enviar falta">{<ul className="list-disc pl-5">{needs.map((c) => <li key={c.code}>{c.label}</li>)}</ul>}</Alert>}
        </Card>
      )}
      {!locked && (
        <div className="mb-8">
          <Button type="button" disabled={send.isPending} onClick={() => { setError(null); send.mutate(); }}>Guardar y enviar a mi jefatura</Button>
          <p className="mt-1 text-sm text-[var(--color-muted)]">Se enviará a tu jefatura directa y después al responsable de tu centro de responsabilidad. Los adjuntos se suben después de guardar el borrador.</p>
        </div>
      )}
    </>
  );
}
