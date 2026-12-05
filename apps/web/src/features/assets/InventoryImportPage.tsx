import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Button, Card, DataTable, PageTitle } from '../../components/ui';
import { ApiError, errorMessage, uploadFiles } from '../../lib/api';

type Severity = 'error' | 'warning' | 'info';
interface InventoryResult {
  dryRun: boolean; applied: boolean;
  summary: { assets: number; withCustodian: number; available: number; recoveries: number; acquisitions: number; errors: number; warnings: number; crear: number; actualizar: number; completar: number; sin_cambios: number };
  findings: { severity: Severity; code: string; message: string; ref?: string }[];
  rows: { key: string; category: string; model: string | null; custodian: string | null; action: string; changes: string[] }[];
}
const SEVERITY: Record<Severity, string> = { error: 'Errores (impiden importar)', warning: 'Advertencias', info: 'Información' };
const ACTION: Record<string, string> = { crear: 'Crear', actualizar: 'Actualizar', completar: 'Completar vacíos', sin_cambios: 'Sin cambios' };

export function InventoryImportPage() {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | undefined>();
  const [result, setResult] = useState<InventoryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: (dryRun: boolean) => uploadFiles<InventoryResult>('/assets/import', { file }, `?dryRun=${dryRun}`),
    onSuccess: (r) => { setResult(r); if (r.applied) qc.invalidateQueries(); },
    onError: (e) => {
      if (e instanceof ApiError && e.body.code === 'ETL_HAS_ERRORS') setResult({ ...(e.body as unknown as InventoryResult), dryRun: false, applied: false });
      setError(errorMessage(e));
    },
  });
  const go = (dryRun: boolean) => {
    setError(null);
    if (!file) return setError('Selecciona el archivo Excel del inventario.');
    if (!dryRun && !window.confirm('Se crearán y actualizarán equipos, asignaciones y casos de recuperación según la vista previa. Los equipos con movimientos en la plataforma solo se completan. ¿Continuar?')) return;
    run.mutate(dryRun);
  };
  const s = result?.summary;
  return (
    <>
      <Breadcrumb items={[{ label: 'Equipamiento TI' }, { label: 'Cargar inventario' }]} />
      <PageTitle>Cargar inventario de equipos</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        Carga el Excel de inventario de TI (.xlsx). Primero se muestra una <strong>vista previa</strong> sin guardar nada. Se puede repetir: lo que no cambió queda igual,
        y en los equipos que ya tienen movimientos en la plataforma solo se completan datos vacíos.
      </p>
      <Card title="Archivo">
        <label htmlFor="inv-file" className="mb-1 block text-sm font-semibold text-[var(--color-ink)]">Inventario (Excel)</label>
        <input id="inv-file" type="file" accept=".xlsx" className="min-h-[var(--target-min)] w-full text-sm"
          onChange={(e) => { setResult(null); setFile(e.target.files?.[0]); }} />
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" disabled={run.isPending} onClick={() => go(true)}>Vista previa</Button>
          {result?.dryRun && s && s.errors === 0 && <Button type="button" disabled={run.isPending} onClick={() => go(false)}>Importar</Button>}
        </div>
      </Card>
      {error && <Alert tone="danger">{error}</Alert>}
      {result && s && (
        <>
          <Alert tone={result.applied ? 'success' : s.errors ? 'danger' : 'info'}>
            {result.applied ? 'Importación aplicada. ' : 'Vista previa (aún no se guarda nada). '}
            {s.assets} equipos ({s.withCustodian} con responsable, {s.available} disponibles, {s.recoveries} por recuperar):
            {' '}{s.crear} por crear, {s.actualizar} por actualizar, {s.completar} por completar, {s.sin_cambios} sin cambios.
          </Alert>
          {(['error', 'warning', 'info'] as Severity[]).map((sev) => {
            const list = result.findings.filter((f) => f.severity === sev);
            if (!list.length) return null;
            return (
              <Card key={sev} title={`${SEVERITY[sev]} (${list.length})`}>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {list.map((f, i) => <li key={`${f.code}-${i}`}>{f.message}{f.ref ? <span className="text-[var(--color-muted)]"> ({f.ref})</span> : null}</li>)}
                </ul>
              </Card>
            );
          })}
          <Card title="Detalle por equipo">
            <DataTable
              caption="Resultado por equipo"
              rows={result.rows}
              rowKey={(r) => r.key + r.category}
              columns={[
                { header: 'Serie', cell: (r) => r.key },
                { header: 'Tipo', cell: (r) => r.category },
                { header: 'Modelo', cell: (r) => r.model ?? '—' },
                { header: 'Responsable', cell: (r) => r.custodian ?? '—' },
                { header: 'Acción', cell: (r) => ACTION[r.action] ?? r.action },
                { header: 'Cambios', cell: (r) => r.changes.join(', ') || '—' },
              ]}
            />
          </Card>
        </>
      )}
    </>
  );
}
