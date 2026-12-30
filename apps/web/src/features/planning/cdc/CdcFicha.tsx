import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { PERIODICITY, fmtDate } from './shared';

interface Ficha {
  plan: { id: string; code: string; title: string };
  indicator: {
    id: string; code: string; name: string; shortName: string | null; group: string | null; objective: string | null; formula: string | null; unit: string | null; kind: string; goal: string | null; weight: number | null;
    responsibleUnit: string | null; numeratorLabel: string | null; denominatorLabel: string | null; verification: string | null; notes: string | null; extra: Record<string, unknown>;
  };
  medios: { code: string; name: string; periodicity: string; due: string[]; notes: string | null }[];
}
const Block = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mb-4"><h3 className="font-bold">{title}</h3><div className="whitespace-pre-line text-[var(--color-text)]">{children}</div></section>
);
const KIND: Record<string, string> = { percent: 'Porcentaje', variation: 'Variación porcentual', ratio: 'Razón o monto', literal: 'Texto' };

/** 2. Ficha del indicador: completa y en solo lectura, sin abreviar la denominación, las notas técnicas ni los medios del convenio. */
export function CdcFicha({ planId, indId, back }: { planId: string; indId: string; back: () => void }) {
  const q = useQuery({ queryKey: ['planning', 'cdc', planId, 'ficha', indId], queryFn: () => api<Ficha>(`/planning/cdc/plans/${planId}/indicators/${indId}`) });
  if (q.isError) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  if (!q.data) return <p role="status">Cargando…</p>;
  const { indicator: i, medios } = q.data;
  const extra = Object.entries(i.extra ?? {}).filter(([, v]) => v != null && v !== '' && typeof v !== 'object');
  return (
    <Card title="Ficha del indicador">
      <p className="text-sm font-bold text-[var(--color-muted)]">{i.code}</p>
      <h2 className="mb-4 text-lg font-bold">{i.name}</h2>
      {i.objective && <Block title="Objetivo de gestión">{i.objective}</Block>}
      <Block title="Meta anual y ponderación">{i.goal ?? '—'} · {i.weight != null ? `${i.weight} %` : 'sin ponderación'}</Block>
      <Block title="Fórmula de cálculo">{i.formula ?? '—'}</Block>
      {(i.numeratorLabel || i.denominatorLabel) && <Block title="Numerador y denominador">Numerador: {i.numeratorLabel ?? '—'}{'\n'}Denominador: {i.denominatorLabel ?? '—'}{'\n'}Tipo de cálculo: {KIND[i.kind] ?? i.kind}</Block>}
      {(i.group || i.responsibleUnit) && <Block title="Equipo y unidad responsable">{[i.group, i.responsibleUnit].filter(Boolean).join(' · ')}</Block>}
      <Block title="Medios de verificación y notas técnicas">
        {medios.length === 0 && !i.verification && !i.notes && 'El convenio no registra medios de verificación para este indicador.'}
        {i.verification && <p className="mb-2">{i.verification}</p>}
        {medios.map((m) => (
          <p key={m.code} className="mb-2">
            <strong>{m.code}. {m.name}</strong>{'\n'}Periodicidad: {PERIODICITY[m.periodicity] ?? m.periodicity} · Plazos: {m.due.length ? m.due.map(fmtDate).join(', ') : 'sin plazos definidos'}{m.notes ? `\n${m.notes}` : ''}
          </p>
        ))}
        {i.notes && <p className="mt-2">{i.notes}</p>}
      </Block>
      {extra.length > 0 && <Block title="Otros datos del convenio">{extra.map(([k, v]) => `${k}: ${String(v)}`).join('\n')}</Block>}
      <p className="mb-3 text-sm text-[var(--color-muted)]">Lo que estés editando en el reporte mensual se conserva al volver.</p>
      <Button type="button" variant="secondary" onClick={back}>Volver a indicadores</Button>
    </Card>
  );
}
