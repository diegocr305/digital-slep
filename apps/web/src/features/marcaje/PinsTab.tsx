import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, DataTable } from '../../components/ui';
import { downloadFile, errorMessage, upload } from '../../lib/api';

interface PinRow { line: number; run: string; name: string; action: 'crear' | 'reemplazar' | 'sin_cambios' | 'omitida' | 'error'; note: string }
interface PinResult { dryRun: boolean; applied: boolean; rows: PinRow[]; totals: Record<PinRow['action'], number> }
const BASE = '/marcaje/admin';
const ACTION_LABEL: Record<PinRow['action'], string> = { crear: 'Se crea', reemplazar: 'Se reemplaza', sin_cambios: 'Sin cambios', omitida: 'Se omite', error: 'Con error' };

/** Carga masiva de PIN: Gestión de Personas deja listos los PIN iniciales y luego cada persona crea el suyo. */
export function PinsTab({ demo }: { demo: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [useRunPin, setUseRunPin] = useState(false);
  const [replaceOwn, setReplaceOwn] = useState(false);
  const [error, setError] = useState('');
  const query = (dryRun: boolean) => `?dryRun=${dryRun}&useRunPin=${useRunPin}&replaceOwn=${replaceOwn}`;
  const run = useMutation({
    mutationFn: (dryRun: boolean) => upload<PinResult>(`${BASE}/pins/import`, file!, query(dryRun)),
    onError: (e) => setError(errorMessage(e)),
    onMutate: () => setError(''),
  });
  const r = run.data;
  const download = () => downloadFile(`/api/v1${BASE}/pins/template`, 'plantilla-pin.csv').then(() => setError('')).catch((e) => setError(errorMessage(e)));
  return (
    <div className="space-y-4">
      <Card title="Dejar listos los PIN de las personas">
        <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm">
          <li>Descargue la planilla: trae a todas las personas que pueden marcar, con su RUN, su nombre y el estado de su PIN.</li>
          <li>Complete la columna <strong>pin</strong> (6 números) o use la opción del PIN inicial armado con el RUN{demo ? '' : ' (no disponible en producción)'}.</li>
          <li>Suba el archivo y pulse <strong>Revisar</strong>: muestra qué haría, sin guardar nada.</li>
          <li>Si todo está bien, pulse <strong>Aplicar</strong>. Las personas quedan con un <strong>PIN inicial</strong> y deben crear el suyo en «Marcar asistencia».</li>
        </ol>
        <Button type="button" variant="secondary" onClick={download}>Descargar planilla</Button>
      </Card>
      <Card title="Subir la planilla">
        <div className="space-y-3">
          <div>
            <label htmlFor="pins-file" className="mb-1 block text-sm font-semibold text-[var(--color-ink)]">Archivo CSV</label>
            <input id="pins-file" type="file" accept=".csv,text/csv" className="block min-h-[var(--target-min)]" onChange={(e) => { setFile(e.target.files?.[0] ?? null); run.reset(); }} />
          </div>
          <label className={`flex items-start gap-2 text-sm ${demo ? '' : 'opacity-60'}`}>
            <input type="checkbox" className="mt-1" checked={useRunPin} disabled={!demo} onChange={(e) => { setUseRunPin(e.target.checked); run.reset(); }} />
            <span>Si la columna <strong>pin</strong> va vacía, usar como PIN inicial los <strong>6 primeros dígitos del RUN</strong> (sin el dígito verificador). Solo para las pruebas: cualquiera que conozca el RUN de otra persona podría marcar por ella.</span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={replaceOwn} onChange={(e) => { setReplaceOwn(e.target.checked); run.reset(); }} />
            <span>Reemplazar también el PIN de quien ya creó el suyo (si no, se respeta).</span>
          </label>
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!file || run.isPending} onClick={() => run.mutate(true)}>Revisar</Button>
            <Button type="button" variant="secondary" disabled={!file || run.isPending || !r || r.applied || r.totals.crear + r.totals.reemplazar === 0} onClick={() => { if (window.confirm(`¿Aplicar? Se dejarán ${r!.totals.crear + r!.totals.reemplazar} PIN iniciales.`)) run.mutate(false); }}>Aplicar</Button>
          </div>
        </div>
      </Card>
      {r && (
        <Card title={r.applied ? 'Resultado: PIN cargados' : 'Revisión: todavía no se guardó nada'}>
          <p className="mb-2 text-sm">
            {r.totals.crear} por crear · {r.totals.reemplazar} por reemplazar · {r.totals.sin_cambios} sin cambios · {r.totals.omitida} omitidas · <strong className={r.totals.error ? 'text-[var(--color-danger)]' : ''}>{r.totals.error} con error</strong>.
            {r.applied ? ' Las filas con error no se cargaron: corríjalas en la planilla y vuelva a subirla.' : ' Las filas con error no se cargarán.'}
          </p>
          <DataTable<PinRow> caption="Detalle de la carga de PIN" rows={r.rows.filter((x) => x.action !== 'sin_cambios')} rowKey={(x) => String(x.line)} columns={[
            { header: 'Línea', cell: (x) => x.line },
            { header: 'RUN', cell: (x) => x.run },
            { header: 'Persona', cell: (x) => x.name || '—' },
            { header: 'Resultado', cell: (x) => <span className={x.action === 'error' ? 'font-semibold text-[var(--color-danger)]' : ''}>{ACTION_LABEL[x.action]}</span> },
            { header: 'Detalle', cell: (x) => x.note || '—' },
          ]} />
        </Card>
      )}
    </div>
  );
}
