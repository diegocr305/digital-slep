import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, FormField } from '../../../components/ui';
import { errorMessage, postForm } from '../../../lib/api';

interface MatrizResult {
  applied: boolean; hasErrors: boolean; problems: string[];
  lines: { level: 'ok' | 'info' | 'warn' | 'error'; text: string }[];
  convenios: { key: string; position: string; indicators: number; media: number }[];
}
const LEVEL: Record<MatrizResult['lines'][number]['level'], string> = { ok: 'Aplicado', info: 'Detalle', warn: 'Atención', error: 'Error' };

/**
 * Carga de la matriz de monitoreo que entrega Planificación (Excel). «Revisar» muestra qué cambiaría sin guardar nada;
 * «Aplicar cambios» guarda lo mismo que se revisó. Solo la administración de Planificación.
 */
export function AdpMatriz({ onChanged }: { onChanged: () => void }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<MatrizResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: (apply: boolean) => postForm<MatrizResult>('/planning/adp-ii/matriz', { apply: String(apply) }, file ?? undefined),
    onSuccess: (r) => { setError(null); setResult(r); if (r.applied) { qc.invalidateQueries({ queryKey: ['adp2'] }); onChanged(); } },
    onError: (e) => { setResult(null); setError(errorMessage(e)); },
  });
  const choose = (f: File | null) => { setFile(f); setResult(null); setError(null); };
  return (
    <Card title="Matriz de monitoreo (Excel de Planificación)">
      <p className="mb-2 text-sm text-[var(--color-muted)]">
        Sube el Excel que entregó Planificación. Primero «Revisar»: muestra qué cambiaría en metas, ponderaciones, notas técnicas y medios de verificación, sin guardar nada.
        Si está bien, «Aplicar cambios». Rige el convenio firmado: la corrección pendiente queda solo como aviso en la ficha del indicador. Repetirlo no duplica nada.
      </p>
      <form aria-label="Cargar la matriz" className="grid gap-2 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); send.mutate(false); }}>
        <FormField label="Excel de la matriz" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
        <div className="self-end pb-4"><Button type="submit" variant="secondary" disabled={!file || send.isPending}>{send.isPending && !result ? 'Revisando…' : 'Revisar'}</Button></div>
        <div className="self-end pb-4"><Button type="button" disabled={!result || result.applied || result.hasErrors || send.isPending} onClick={() => send.mutate(true)}>Aplicar cambios</Button></div>
      </form>
      {error && <Alert tone="danger">{error}</Alert>}
      {result && (
        <div className="mt-2">
          <Alert tone={result.applied ? 'success' : result.hasErrors ? 'danger' : 'info'} title={result.applied ? 'Matriz aplicada' : result.hasErrors ? 'Hay errores: no se puede aplicar' : 'Revisión lista: todavía no se guardó nada'}>
            {result.convenios.map((c) => `${c.key}${c.position ? ` (${c.position})` : ''}: ${c.indicators} indicadores y ${c.media} medios`).join('. ')}.
          </Alert>
          {result.problems.length > 0 && (
            <Alert tone="warning" title="La matriz tiene datos incompletos">
              <ul className="list-disc pl-4">{result.problems.map((p) => <li key={p}>{p}</li>)}</ul>
            </Alert>
          )}
          <ul aria-label="Detalle de la revisión" className="mt-2 grid gap-1 text-sm">
            {result.lines.map((l, i) => <li key={i}><span className="mr-1 font-semibold">{LEVEL[l.level]}:</span>{l.text}</li>)}
          </ul>
        </div>
      )}
    </Card>
  );
}
