import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ReactNode, useEffect, useState } from 'react';
import { Alert, Button, Card, Column, DataTable } from '../../components/ui';
import { TemplateButton } from '../../components/TemplateButton';
import { ApiError, errorMessage, uploadFiles } from '../../lib/api';
import type { CsvTemplate } from '../../lib/csvTemplate';

type Severity = 'error' | 'warning' | 'info';
export interface EtlResult<R> {
  dryRun: boolean; applied: boolean;
  summary: Record<string, number> & { errors: number };
  findings: { severity: Severity; code: string; message: string; ref?: string }[];
  rows: R[];
}
const SEVERITY: Record<Severity, string> = { error: 'Errores (impiden importar)', warning: 'Advertencias', info: 'Información' };

/**
 * Carga de un archivo con vista previa: primero simula (dryRun), muestra el resumen, los hallazgos por gravedad y el detalle,
 * y recién después permite importar. Sin errores no hay bloqueo; las advertencias se revisan antes de confirmar.
 */
export function EtlUpload<R>({ endpoint, accept, label, hint, columns, rowKey, summaryText, confirmText, invalidate = [], template, query = '' }: {
  endpoint: string; accept: string; label: string; hint: ReactNode; columns: Column<R>[]; rowKey: (r: R) => string;
  summaryText: (s: EtlResult<R>['summary']) => string; confirmText: string; invalidate?: string[][]; template?: CsvTemplate;
  /** Parámetros adicionales de la consulta, por ejemplo «&estado=VALIDADO». */
  query?: string;
}) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | undefined>();
  const [result, setResult] = useState<EtlResult<R> | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Si cambian las opciones de la carga, la vista previa anterior deja de valer.
  useEffect(() => { setResult(null); }, [query]);
  const run = useMutation({
    mutationFn: (dryRun: boolean) => uploadFiles<EtlResult<R>>(endpoint, { file }, `?dryRun=${dryRun}${query}`),
    onSuccess: (r) => { setResult(r); if (r.applied) { qc.invalidateQueries(); invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k })); } },
    onError: (e) => {
      if (e instanceof ApiError && e.body.code === 'ETL_HAS_ERRORS') setResult({ ...(e.body as unknown as EtlResult<R>), dryRun: false, applied: false });
      setError(errorMessage(e));
    },
  });
  const go = (dryRun: boolean) => {
    setError(null);
    if (!file) return setError('Selecciona un archivo.');
    if (!dryRun && !window.confirm(confirmText)) return;
    run.mutate(dryRun);
  };
  const s = result?.summary;
  return (
    <>
      <Card title="Archivo">
        <label htmlFor="etl-file" className="mb-1 block text-sm font-semibold text-[var(--color-ink)]">{label}</label>
        <input id="etl-file" type="file" accept={accept} className="min-h-[var(--target-min)] w-full text-sm" onChange={(e) => { setResult(null); setFile(e.target.files?.[0]); }} />
        <p className="mt-1 text-sm text-[var(--color-muted)]">{hint}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {template && <TemplateButton template={template} />}
          <Button type="button" disabled={run.isPending} onClick={() => go(true)}>Vista previa</Button>
          {result?.dryRun && s && s.errors === 0 && <Button type="button" disabled={run.isPending} onClick={() => go(false)}>Importar</Button>}
        </div>
      </Card>
      {error && <Alert tone="danger">{error}</Alert>}
      {result && s && (
        <>
          <Alert tone={result.applied ? 'success' : s.errors ? 'danger' : 'info'}>
            {result.applied ? 'Importación aplicada. ' : 'Vista previa (aún no se guarda nada). '}{summaryText(s)}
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
          <Card title="Detalle"><DataTable caption="Resultado de la carga" rows={result.rows} rowKey={rowKey} columns={columns} /></Card>
        </>
      )}
    </>
  );
}
