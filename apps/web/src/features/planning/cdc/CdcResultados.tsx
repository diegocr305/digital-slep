import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, EmptyState } from '../../../components/ui';
import { api, downloadFile, errorMessage } from '../../../lib/api';
import { type CdcCover, type CdcResults, fmtDate, fmtResult, monthLabel } from './shared';

const pct = (v: number | null) => (v == null ? '—' : `${v.toLocaleString('es-CL', { maximumFractionDigits: 2 })} %`);

/**
 * Resultados y cumplimiento: resultado efectivo y avance acumulado de cada indicador, cumplimiento de la meta, cumplimiento ponderado y cumplimiento global del equipo.
 * Solo cuenta lo validado por Planificación; la evaluación final corresponde a Auditoría.
 */
export function CdcResultados({ cover, team }: { cover: CdcCover; team: string }) {
  const q = useQuery({ queryKey: ['planning', 'cdc', cover.id, 'results'], queryFn: () => api<CdcResults>(`/planning/cdc/plans/${cover.id}/results`) });
  if (q.isError) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  if (!q.data) return <p role="status">Cargando…</p>;
  const r = q.data;
  const teams = r.teams.filter((t) => !team || t.team === team);
  return (
    <>
      <Alert tone="info" title="Resultado referencial">{r.note} Al {fmtDate(r.asOf)}.</Alert>
      {cover.canAdmin && (
        <div className="my-3">
          <Button type="button" variant="secondary" onClick={() => downloadFile(`/api/v1/planning/cdc/plans/${cover.id}/dep-report`, `cdc-reporte-dep-${cover.code}.xlsx`)}>Descargar reporte consolidado para la DEP (Excel)</Button>
        </div>
      )}
      {!teams.length && <EmptyState title="Sin resultados">No hay indicadores para el equipo elegido.</EmptyState>}
      {teams.map((t) => {
        const rows = r.indicators.filter((i) => (i.group ?? 'Sin equipo') === t.team);
        return (
          <Card key={t.team} title={t.team}>
            <p className="mb-2 text-sm">
              Cumplimiento global del equipo: <strong>{pct(t.score)}</strong> · Indicadores con resultado validado: <strong>{t.withResult} de {t.indicators}</strong>
              {t.weightSum !== 100 && <> · <span className="text-[var(--color-danger,#c62828)]">Las ponderaciones suman {t.weightSum} %</span></>}
              {t.increment && <> · Tramo referencial del incremento: <strong>{t.increment}</strong></>}
              {!t.complete && <> · <span className="text-[var(--color-muted)]">Aún faltan resultados validados: el cumplimiento global es parcial.</span></>}
            </p>
            <div className="overflow-x-auto">
              <table className="tabla w-full text-left text-sm">
                <caption className="sr-only">Resultados de {t.team}</caption>
                <thead><tr><th scope="col">Indicador</th><th scope="col">Último mes validado</th><th scope="col">Numerador</th><th scope="col">Denominador</th><th scope="col">Resultado</th><th scope="col">Meta</th><th scope="col">Cumplimiento de la meta</th><th scope="col">Ponderación</th><th scope="col">Cumplimiento ponderado</th></tr></thead>
                <tbody>
                  {rows.map((i) => (
                    <tr key={i.id}>
                      <th scope="row" className="font-normal"><strong>{i.code}</strong><br />{i.name}</th>
                      <td>{i.lastPeriod ? monthLabel(`${i.lastPeriod}-01`) : 'Sin validar'}<br /><span className="text-xs text-[var(--color-muted)]">{i.monthsValidated} de {i.monthsDue} meses validados</span></td>
                      <td>{i.numerator ?? '—'}</td><td>{i.denominator ?? '—'}</td>
                      <td>{fmtResult(i.result, i.unit)}</td>
                      <td>{i.goal ?? '—'}</td>
                      <td>{pct(i.compliance)}</td>
                      <td>{i.weight != null ? `${i.weight} %` : '—'}</td>
                      <td>{pct(i.weighted)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-[var(--color-muted)]">
              Acumulado anual: por defecto es el último mes validado (el numerador de cada reporte ya acumula lo cumplido en el año); si el catálogo indica «SUMA», se suman los meses validados. Cumplimiento de la meta = resultado ÷ meta (máximo 100 %).
            </p>
          </Card>
        );
      })}
    </>
  );
}
