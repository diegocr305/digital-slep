import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Button, Card, DataTable, PageTitle } from '../../components/ui';
import { TemplateButton } from '../../components/TemplateButton';
import { ApiError, errorMessage, uploadFiles } from '../../lib/api';
import { OrgTransferCard } from './OrgTransferCard';
import { ORG_AREA_USUARIOS_TEMPLATE, ORG_FUNCIONARIOS_TEMPLATE, ORG_RUTAS_TEMPLATE } from '../../lib/templates';

type Severity = 'error' | 'warning' | 'info';
interface EtlResult {
  dryRun: boolean; applied: boolean;
  summary: { people: number; active: number; inactive: number; units: number; roots: number; errors: number; warnings: number; crear: number; actualizar: number; sin_cambios: number; desactivar: number; omitido: number };
  findings: { severity: Severity; code: string; message: string; run?: string }[];
  units: { code: string; name: string; kind: string }[];
  rows: { run: string; fullName: string; action: string; changes: string[] }[];
}
const SEVERITY: Record<Severity, { label: string; tone: 'danger' | 'warning' | 'info' }> = {
  error: { label: 'Errores (impiden importar)', tone: 'danger' },
  warning: { label: 'Advertencias', tone: 'warning' },
  info: { label: 'Información', tone: 'info' },
};
const ACTION: Record<string, string> = { crear: 'Crear', actualizar: 'Actualizar', sin_cambios: 'Sin cambios', desactivar: 'Desactivar', omitido: 'Omitido' };
const FIELDS = [
  { name: 'funcionarios', label: 'Funcionarios (obligatorio)', hint: 'funcionarios_rows.csv: ficha laboral, unidad y jefatura. Manda sobre los demás.', required: true },
  { name: 'rutas', label: 'Rutas de aprobación (recomendado)', hint: 'rutas_aprobacion_rows.csv: define al responsable del centro de responsabilidad de cada unidad.' },
  { name: 'area_usuarios', label: 'Áreas de usuarios (opcional)', hint: 'area_usuarios_rows.csv: solo se usa para contrastar jefaturas.' },
] as const;

export function OrgEtlPage() {
  const qc = useQueryClient();
  const [files, setFiles] = useState<Record<string, File | undefined>>({});
  const [result, setResult] = useState<EtlResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: (dryRun: boolean) => uploadFiles<EtlResult>('/admin/org-etl', files, `?dryRun=${dryRun}`),
    onSuccess: (r) => { setResult(r); if (r.applied) qc.invalidateQueries(); },
    onError: (e) => {
      if (e instanceof ApiError && e.body.code === 'ETL_HAS_ERRORS') setResult({ ...(e.body as unknown as EtlResult), dryRun: false, applied: false });
      setError(errorMessage(e));
    },
  });
  const go = (dryRun: boolean) => {
    setError(null);
    if (!files.funcionarios) return setError('Selecciona el archivo de funcionarios.');
    if (!dryRun && !window.confirm('Se crearán y actualizarán personas, unidades, jefaturas y roles según la vista previa. No se quitan roles ni se desactivan administradores. ¿Continuar?')) return;
    run.mutate(dryRun);
  };
  const s = result?.summary;

  return (
    <>
      <Breadcrumb items={[{ label: 'Administración' }, { label: 'Cargar organigrama' }]} />
      <PageTitle>Cargar organigrama y funcionarios</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        Carga los archivos CSV de Gestión de Personas. Primero se muestra una <strong>vista previa</strong> sin guardar nada; recién después se puede importar.
        Se puede repetir las veces que haga falta: lo que no cambió queda igual.
      </p>
      <Card title="Archivos">
        <div className="grid gap-4 md:grid-cols-3">
          {FIELDS.map((f) => (
            <div key={f.name}>
              <label htmlFor={`etl-${f.name}`} className="mb-1 block text-sm font-semibold text-[var(--color-ink)]">{f.label}</label>
              <input id={`etl-${f.name}`} type="file" accept=".csv,text/csv" className="min-h-[var(--target-min)] w-full text-sm"
                onChange={(e) => { setResult(null); setFiles((s0) => ({ ...s0, [f.name]: e.target.files?.[0] })); }} />
              <p className="mt-1 text-sm text-[var(--color-muted)]">{f.hint}</p>
              <div className="mt-1"><TemplateButton template={{ funcionarios: ORG_FUNCIONARIOS_TEMPLATE, rutas: ORG_RUTAS_TEMPLATE, area_usuarios: ORG_AREA_USUARIOS_TEMPLATE }[f.name]} /></div>
            </div>
          ))}
        </div>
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
            {s.people} personas ({s.active} activas, {s.inactive} inactivas) en {s.units} unidades:
            {' '}{s.crear} por crear, {s.actualizar} por actualizar, {s.sin_cambios} sin cambios, {s.desactivar} por desactivar, {s.omitido} omitidas.
          </Alert>
          {(['error', 'warning', 'info'] as Severity[]).map((sev) => {
            const list = result.findings.filter((f) => f.severity === sev);
            if (!list.length) return null;
            return (
              <Card key={sev} title={`${SEVERITY[sev].label} (${list.length})`}>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {list.map((f, i) => <li key={`${f.code}-${i}`}>{f.message}{f.run ? <span className="text-[var(--color-muted)]"> ({f.run})</span> : null}</li>)}
                </ul>
              </Card>
            );
          })}
          <Card title="Unidades">
            <p className="text-sm">{result.units.map((u) => u.name).join(' · ')}</p>
          </Card>
          <Card title="Detalle por persona">
            <DataTable
              caption="Resultado por persona"
              rows={result.rows}
              rowKey={(r) => r.run + r.fullName}
              columns={[
                { header: 'RUN', cell: (r) => r.run },
                { header: 'Nombre', cell: (r) => r.fullName },
                { header: 'Acción', cell: (r) => ACTION[r.action] ?? r.action },
                { header: 'Cambios', cell: (r) => r.changes.join(', ') || '—' },
              ]}
            />
          </Card>
        </>
      )}
      <div className="mt-6"><OrgTransferCard /></div>
    </>
  );
}
