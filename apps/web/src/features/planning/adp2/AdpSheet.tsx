import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { Sheet } from './types';

/** Ficha técnica completa del indicador, solo lectura. El año seleccionado va destacado. */
export function AdpSheet({ planId, indicatorId, year, onClose }: { planId: string; indicatorId: string; year: number; onClose: () => void }) {
  const q = useQuery({ queryKey: ['adp2', planId, 'sheet', indicatorId, year], queryFn: () => api<Sheet>(`/planning/adp-ii/plans/${planId}/indicators/${indicatorId}/sheet?year=${year}`) });
  if (q.isError) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  const s = q.data;
  if (!s) return null;
  const row = (label: string, value: React.ReactNode) => (value ? <div><dt className="font-semibold">{label}</dt><dd className="whitespace-pre-line">{value}</dd></div> : null);
  return (
    <Card title={<>Ficha del indicador <span className="font-mono">{s.code}</span></>}>
      <p className="mb-3 text-sm text-[var(--color-muted)]">Consulta de solo lectura: no modifica el convenio.</p>
      <dl className="grid gap-3">
        {row('Denominación', s.name)}
        {row('Objetivo', s.objective)}
        {row('Fórmula', s.formula)}
        {row('Ponderación', s.weight != null ? `${s.weight} %` : null)}
        {row('Unidad responsable', s.responsibleUnit)}
        {s.warning && row('Advertencia', s.warning)}
      </dl>
      {s.correction && (
        <Alert tone="info" title="Corrección del convenio pendiente de formalizar">
          Rige la fórmula del convenio firmado (la de arriba). Planificación remitió esta corrección{s.correction.sent ? ` (${s.correction.sent})` : ''}, que se aplicará cuando se formalice: <span className="font-semibold">{s.correction.formula}</span>
        </Alert>
      )}
      <table className="mt-4 w-full text-left text-sm">
        <caption className="mb-1 text-left font-semibold">Metas y medios de verificación por año</caption>
        <thead><tr><th className="p-1">Año</th><th className="p-1">Meta</th><th className="p-1">Medios de verificación</th></tr></thead>
        <tbody>
          {s.goals.map((g) => (
            <tr key={g.year} className={g.year === year ? 'bg-[var(--color-surface-alt,#eef3fb)] font-semibold' : ''} aria-current={g.year === year ? 'true' : undefined}>
              <td className="p-1 align-top">Año {g.year}{g.year === year ? ' (seleccionado)' : ''}</td>
              <td className="p-1 align-top">{g.goal != null ? `${g.goal} %` : '—'}{g.criterion ? ` (${g.criterion})` : ''}</td>
              <td className="p-1 align-top">{g.media.length ? <ul className="list-disc pl-4">{g.media.map((m) => <li key={m}>{m}</li>)}</ul> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {s.notes && <div className="mt-4"><h3 className="font-semibold">Notas técnicas y supuestos del convenio</h3><p className="whitespace-pre-line text-sm">{s.notes}</p></div>}
      <div className="mt-4"><Button type="button" variant="secondary" onClick={onClose}>Cerrar la ficha</Button></div>
    </Card>
  );
}
