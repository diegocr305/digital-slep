import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Alert, Button, Card, DataTable, FormField, SelectField, TextAreaField } from '../../components/ui';
import { ApiError, api, errorMessage, postForm } from '../../lib/api';
import { PdfPreviewButton } from '../../components/PdfPreviewButton';
import { AttachmentList } from './Attachments';
import { CdpDetail, CdpLine, clp } from './types';

interface Signer { id: string; slot: 'PRESUPUESTO' | 'SUBDIRECCION'; userId: string; name: string; capacity: string; validTo: string | null }
interface Problem { code: string; message: string; blocking: boolean }
const toInt = (s: string) => { const n = Math.round(Number(s.replace(/\./g, '').replace(',', '.'))); return Number.isFinite(n) ? n : 0; };

interface Draft {
  activity: string; financing: string; budgetFolio: string; projectCode: string; subtitle: string; item: string; assignment: string; exerciseYear: string; totalBudget: string; committed: string;
  actAmount: string; balanceSource: string; balanceDate: string; observations: string; lines: { rbd: string; subsidy: string; name: string; amount: string }[];
}
const blank = (d: CdpDetail): Draft => ({
  activity: d.title, financing: d.subsidy, budgetFolio: '', projectCode: '0', subtitle: '', item: '', assignment: '', exerciseYear: String(d.year), totalBudget: '', committed: '', actAmount: String(d.totals.total),
  balanceSource: '', balanceDate: new Date().toISOString().slice(0, 10), observations: '', lines: [{ rbd: '', subsidy: d.subsidy, name: '', amount: String(d.totals.total) }],
});
const fromCdp = (d: CdpDetail): Draft => {
  const c = d.cdp!;
  return {
    activity: c.activity, financing: c.financing, budgetFolio: c.budgetFolio, projectCode: c.projectCode, subtitle: c.subtitle, item: c.item, assignment: c.assignment, exerciseYear: String(c.exerciseYear),
    totalBudget: String(c.totalBudget), committed: String(c.committed), actAmount: String(c.actAmount), balanceSource: c.balanceSource ?? '', balanceDate: c.balanceDate ?? new Date().toISOString().slice(0, 10),
    observations: c.observations ?? '', lines: c.lines.map((l: CdpLine) => ({ ...l, amount: String(l.amount) })),
  };
};

/** Presupuesto: datos del certificado, distribución, saldo acreditado y envío a firma. */
export function PresupuestoPanel({ d, onChange }: { d: CdpDetail; onChange: () => void }) {
  const [f, setF] = useState<Draft>(() => (d.cdp ? fromCdp(d) : blank(d)));
  const [problems, setProblems] = useState<Problem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [num, setNum] = useState('');
  const [pick, setPick] = useState({ PRESUPUESTO: '', SUBDIRECCION: '' });
  useEffect(() => { setF(d.cdp ? fromCdp(d) : blank(d)); }, [d.id, d.cdp?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const signers = useQuery({ queryKey: ['cdp', 'signers'], queryFn: () => api<Signer[]>('/presupuesto/tray/signers') });
  const next = useQuery({ queryKey: ['cdp', 'next', d.program, d.year], queryFn: () => api<{ number: number }>(`/presupuesto/tray/next-number?program=${d.program}&year=${d.year}`) });
  const set = (patch: Partial<Draft>) => { setOk(null); setF((x) => ({ ...x, ...patch })); };
  const setLine = (i: number, patch: Partial<Draft['lines'][number]>) => set({ lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  const body = () => ({
    activity: f.activity, financing: f.financing, budgetFolio: f.budgetFolio, projectCode: f.projectCode || '0', subtitle: f.subtitle, item: f.item, assignment: f.assignment, exerciseYear: toInt(f.exerciseYear),
    totalBudget: toInt(f.totalBudget), committed: toInt(f.committed), actAmount: toInt(f.actAmount), balanceSource: f.balanceSource, balanceDate: f.balanceDate, observations: f.observations,
    lines: f.lines.map((l) => ({ rbd: l.rbd, subsidy: l.subsidy, name: l.name, amount: toInt(l.amount) })),
  });
  const saldo = toInt(f.totalBudget) - toInt(f.committed) - toInt(f.actAmount);
  const distributed = f.lines.reduce((n, l) => n + toInt(l.amount), 0);
  const fail = (e: unknown) => { setOk(null); setError(errorMessage(e)); if (e instanceof ApiError && Array.isArray(e.body.issues)) setProblems(e.body.issues as unknown as Problem[]); };

  const save = useMutation({
    mutationFn: () => api<{ problems: Problem[] }>(`/presupuesto/tray/requests/${d.id}/cdp`, { method: 'PUT', json: body() }),
    onSuccess: (r) => { setError(null); setProblems(r.problems); setOk('Borrador del CDP guardado.'); onChange(); }, onError: fail,
  });
  const send = useMutation({
    mutationFn: () => api(`/presupuesto/tray/requests/${d.id}/cdp/send-to-sign`, { method: 'POST', json: { ...(num ? { number: Number(num) } : {}), signers: pick } }),
    onSuccess: () => { setError(null); setProblems([]); onChange(); }, onError: fail,
  });
  const upload = useMutation({
    mutationFn: (file: File) => postForm(`/presupuesto/requests/${d.id}/attachments`, { kind: 'SALDO' }, file),
    onSuccess: () => { setError(null); onChange(); }, onError: fail,
  });
  const remove = useMutation({ mutationFn: (aid: string) => api(`/presupuesto/requests/${d.id}/attachments/${aid}`, { method: 'DELETE' }), onSuccess: onChange, onError: fail });
  const saldoFiles = d.attachments.filter((a) => a.kind === 'SALDO');
  const bySlot = (slot: string) => (signers.data ?? []).filter((s) => s.slot === slot);
  const sameWarning = pick.PRESUPUESTO && pick.SUBDIRECCION && signers.data?.find((s) => s.id === pick.PRESUPUESTO)?.userId === signers.data?.find((s) => s.id === pick.SUBDIRECCION)?.userId;

  return (
    <Card title="Certificado de disponibilidad (CDP)">
      <p className="mb-3 text-sm text-[var(--color-muted)]">El saldo lo acredita Presupuesto: indica de dónde sale, la fecha de la consulta y adjunta su respaldo. Con él se calcula el saldo final. Si falta saldo o algo no cuadra, el sistema bloquea la emisión.</p>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2"><FormField label="Nombre de la actividad (como irá en el certificado)" value={f.activity} onChange={(e) => set({ activity: e.target.value })} /></div>
        <FormField label="Financiamiento" value={f.financing} onChange={(e) => set({ financing: e.target.value })} />
        <FormField label="Folio presupuestario" value={f.budgetFolio} onChange={(e) => set({ budgetFolio: e.target.value })} />
        <FormField label="Código BIP o INI" value={f.projectCode} onChange={(e) => set({ projectCode: e.target.value })} />
        <FormField label="Año de ejercicio" inputMode="numeric" value={f.exerciseYear} onChange={(e) => set({ exerciseYear: e.target.value })} />
        <FormField label="Subtítulo (2 dígitos)" value={f.subtitle} onChange={(e) => set({ subtitle: e.target.value })} />
        <FormField label="Ítem (2 dígitos)" value={f.item} onChange={(e) => set({ item: e.target.value })} />
        <FormField label="Asignación (3 dígitos)" value={f.assignment} onChange={(e) => set({ assignment: e.target.value })} />
        <FormField label="Monto total contemplado en el presupuesto" inputMode="numeric" value={f.totalBudget} onChange={(e) => set({ totalBudget: e.target.value })} />
        <FormField label="Monto comprometido a la fecha" inputMode="numeric" value={f.committed} onChange={(e) => set({ committed: e.target.value })} />
        <FormField label="Monto comprometido por este acto" inputMode="numeric" value={f.actAmount} onChange={(e) => set({ actAmount: e.target.value })} hint={`Total de la solicitud: ${clp(d.totals.total)}`} />
        <div className="self-end"><p className="text-sm">Saldo final calculado</p><p className={`text-xl font-bold ${saldo < 0 ? 'text-[var(--color-danger)]' : ''}`}>{clp(saldo)}</p></div>
        <FormField label="Fuente del saldo acreditado" value={f.balanceSource} onChange={(e) => set({ balanceSource: e.target.value })} hint="Sistema, planilla o consulta de donde sale" />
        <FormField label="Fecha de la consulta" type="date" value={f.balanceDate} onChange={(e) => set({ balanceDate: e.target.value })} />
        <div className="md:col-span-2"><TextAreaField label="Observaciones (opcional)" value={f.observations} onChange={(e) => set({ observations: e.target.value })} /></div>
      </div>
      <h3 className="mb-1 mt-4 font-bold">Respaldo del saldo</h3>
      <AttachmentList requestId={d.id} items={saldoFiles} canEdit kinds={['SALDO']} onUpload={(_k, file) => upload.mutate(file)} onRemove={(aid) => remove.mutate(aid)} busy={upload.isPending} />
      <h3 className="mb-1 mt-4 font-bold">Distribución por establecimiento y fuente</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Distribución del monto</caption>
          <thead><tr><th className="p-1">RBD (o VS / AC)</th><th className="p-1">Subvención</th><th className="p-1">Nombre</th><th className="p-1">Monto</th><th /></tr></thead>
          <tbody>
            {f.lines.map((l, i) => (
              <tr key={i}>
                <td className="p-1"><input aria-label={`RBD ${i + 1}`} className="w-24 rounded border p-1" value={l.rbd} onChange={(e) => setLine(i, { rbd: e.target.value })} /></td>
                <td className="p-1"><input aria-label={`Subvención ${i + 1}`} className="w-28 rounded border p-1" value={l.subsidy} onChange={(e) => setLine(i, { subsidy: e.target.value })} /></td>
                <td className="p-1"><input aria-label={`Nombre ${i + 1}`} className="w-full min-w-[12rem] rounded border p-1" value={l.name} onChange={(e) => setLine(i, { name: e.target.value })} /></td>
                <td className="p-1"><input aria-label={`Monto ${i + 1}`} inputMode="numeric" className="w-32 rounded border p-1" value={l.amount} onChange={(e) => setLine(i, { amount: e.target.value })} /></td>
                <td className="p-1">{f.lines.length > 1 && <Button type="button" variant="secondary" aria-label={`Quitar línea ${i + 1}`} onClick={() => set({ lines: f.lines.filter((_, j) => j !== i) })}>Quitar</Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" onClick={() => set({ lines: [...f.lines, { rbd: '', subsidy: d.subsidy, name: '', amount: '0' }] })}>Agregar línea</Button>
        <span className={`text-sm ${distributed === toInt(f.actAmount) ? '' : 'font-bold text-[var(--color-danger)]'}`}>Distribuido: {clp(distributed)} de {clp(toInt(f.actAmount))}</span>
      </div>
      {problems.length > 0 && (
        <Alert tone={problems.some((p) => p.blocking) ? 'danger' : 'warning'} title="Revisión del certificado">
          <ul className="list-disc pl-5">{problems.map((p) => <li key={p.code}>{p.blocking ? '' : 'Aviso: '}{p.message}</li>)}</ul>
        </Alert>
      )}
      {error && !problems.length && <Alert tone="danger">{error}</Alert>}
      {ok && <Alert tone="success">{ok}</Alert>}
      <div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="secondary" disabled={save.isPending} onClick={() => { setError(null); save.mutate(); }}>Guardar borrador del CDP</Button>
        <PdfPreviewButton label="Vista previa del CDP" title={`Vista previa del CDP de ${d.code}`} url={`/api/v1/presupuesto/requests/${d.id}/cdp/preview`} json={() => ({ ...body(), ...(num ? { number: Number(num) } : {}), signers: { ...(pick.PRESUPUESTO ? { PRESUPUESTO: pick.PRESUPUESTO } : {}), ...(pick.SUBDIRECCION ? { SUBDIRECCION: pick.SUBDIRECCION } : {}) } })} filename={`cdp-${d.code}-vista-previa.pdf`} /></div>

      <h3 className="mb-1 mt-6 font-bold">Número y firmantes</h3>
      <div className="grid gap-3 md:grid-cols-3">
        <FormField label="N° del CDP" inputMode="numeric" value={num} onChange={(e) => setNum(e.target.value)} hint={next.data ? `Sugerido: ${d.cdp?.number ?? next.data.number} (déjalo vacío para usarlo)` : undefined} />
        <SelectField label="Firma de Presupuesto" value={pick.PRESUPUESTO} onChange={(e) => setPick({ ...pick, PRESUPUESTO: e.target.value })}>
          <option value="">Seleccione</option>
          {bySlot('PRESUPUESTO').map((s) => <option key={s.id} value={s.id}>{s.name} · {s.capacity}</option>)}
        </SelectField>
        <SelectField label="Firma de la Subdirección de PyCG" value={pick.SUBDIRECCION} onChange={(e) => setPick({ ...pick, SUBDIRECCION: e.target.value })}>
          <option value="">Seleccione</option>
          {bySlot('SUBDIRECCION').map((s) => <option key={s.id} value={s.id}>{s.name} · {s.capacity}</option>)}
        </SelectField>
      </div>
      {signers.data && signers.data.length === 0 && <Alert tone="warning">No hay firmantes vigentes. Regístralos en Administrar Presupuesto.</Alert>}
      {sameWarning && <Alert tone="info">La misma persona firmará dos veces, cada una en la calidad indicada. Quedará registrado en la bitácora.</Alert>}
      <div className="mt-3">
        <Button type="button" disabled={!d.cdp || !pick.PRESUPUESTO || !pick.SUBDIRECCION || send.isPending} onClick={() => { setError(null); send.mutate(); }}>Asignar número y enviar a firma</Button>
        {!d.cdp && <p className="mt-1 text-sm text-[var(--color-muted)]">Guarda primero el borrador del CDP.</p>}
      </div>
    </Card>
  );
}

export function CertificateLines({ lines }: { lines: CdpLine[] }) {
  return <DataTable<CdpLine> caption="Distribución del certificado" rows={lines} rowKey={(l) => `${l.rbd}-${l.subsidy}-${l.name}`} columns={[{ header: 'RBD', cell: (l) => l.rbd }, { header: 'Subvención', cell: (l) => l.subsidy }, { header: 'Nombre', cell: (l) => l.name }, { header: 'Monto', cell: (l) => clp(l.amount) }]} />;
}
