import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Alert, Button, Card } from '../../components/ui';
import { ApiError, downloadFile, errorMessage, upload } from '../../lib/api';
interface Finding { severity: 'error' | 'warning' | 'info'; code: string; message: string; run?: string }
interface Result {
  dryRun: boolean; applied: boolean; findings: Finding[];
  summary: { unidades: { crear: number; actualizar: number; sin_cambios: number }; integrantes: { crear: number; actualizar: number; sin_cambios: number; omitidos: number }; roles: { crear: number; sin_cambios: number; omitidos: number }; errores: number; advertencias: number };
}
const TONE = { error: 'danger', warning: 'warning', info: 'info' } as const;
/** Exporta el organigrama a un libro de Excel y lo importa en otro ambiente (de QA a producción), con vista previa. */
export function OrgTransferCard() {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const exp = async (path: string, name: string) => {
    setBusy(true); setError(null);
    try { await downloadFile(path, name); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const run = useMutation({
    mutationFn: (dryRun: boolean) => upload<Result>('/admin/org-transfer/import', fileRef.current!.files![0], `?dryRun=${dryRun}`),
    onSuccess: (r) => { setResult(r); if (r.applied) qc.invalidateQueries(); },
    onError: (e) => {
      if (e instanceof ApiError && e.body.code === 'ORG_IMPORT_HAS_ERRORS') setResult({ ...(e.body as unknown as Result), dryRun: false, applied: false });
      setError(errorMessage(e));
    },
  });
  const go = (dryRun: boolean) => {
    setError(null);
    if (!fileRef.current?.files?.[0]) return setError('Selecciona el libro de Excel del organigrama.');
    if (!dryRun && !window.confirm('Se crearán y actualizarán unidades, integrantes y roles según la vista previa. No se borra ni se quita nada. ¿Continuar?')) return;
    run.mutate(dryRun);
  };
  const s = result?.summary;
  return (
    <Card title="Pasar el organigrama entre ambientes (QA a producción)">
      <p className="mb-3 text-sm text-[var(--color-muted)]">
        Exporta el organigrama y los usuarios de este ambiente para importarlos en otro sin armarlos a mano. Orden en el ambiente de destino:
        <strong> 1)</strong> importar el libro del organigrama, <strong>2)</strong> importar el CSV de usuarios (Administración → Usuarios), <strong>3)</strong> volver a importar el libro, para asignar unidades, jefaturas y roles a las personas ya creadas.
        Importar se puede repetir: crea y actualiza, nunca borra. El CSV de usuarios no incluye las cuentas de prueba «(prueba QA)».
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => exp('/api/v1/admin/org-transfer/export', 'organigrama-slep-digital.xlsx')}>Exportar el organigrama (Excel)</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => exp('/api/v1/admin/users/export', 'usuarios-slep-digital.csv')}>Exportar los usuarios (CSV)</Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="org-book" className="sr-only">Libro del organigrama (Excel)</label>
        <input id="org-book" ref={fileRef} type="file" accept=".xlsx" className="min-h-[var(--target-min)]" onChange={() => { setResult(null); setError(null); }} />
        <Button type="button" disabled={run.isPending} onClick={() => go(true)}>Revisar el libro</Button>
        {result?.dryRun && s?.errores === 0 && <Button type="button" disabled={run.isPending} onClick={() => go(false)}>Importar el libro</Button>}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {result && s && (
        <div className="mt-3 grid gap-2">
          <Alert tone={result.applied ? 'success' : s.errores ? 'warning' : 'info'}>
            {result.applied ? 'Importación aplicada. ' : 'Vista previa (aún no se guarda nada). '}
            Unidades: {s.unidades.crear} nuevas, {s.unidades.actualizar} a actualizar, {s.unidades.sin_cambios} sin cambios. Integrantes: {s.integrantes.crear} nuevos, {s.integrantes.actualizar} a actualizar, {s.integrantes.omitidos} omitidos. Roles por unidad: {s.roles.crear} nuevos, {s.roles.omitidos} omitidos.
          </Alert>
          {result.findings.map((f, i) => <Alert key={`${f.code}-${i}`} tone={TONE[f.severity]}>{f.message}{f.run ? ` (${f.run})` : ''}</Alert>)}
        </div>
      )}
    </Card>
  );
}