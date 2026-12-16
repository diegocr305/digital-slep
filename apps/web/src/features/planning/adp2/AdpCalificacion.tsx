import { useQuery } from '@tanstack/react-query';
import { Alert, Card, DataTable } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { Calificacion, CalificacionRow, Cover, fmtDate, fmtNum } from './types';

const BASE = '/planning/adp-ii';
const pct = (n: number | null) => (n == null ? '—' : `${fmtNum(n)} %`);

const reglaTexto = (c: Calificacion) => {
  const como = c.rule.method === 'TODO_O_NADA' ? 'todo o nada: 100 % si el indicador alcanza la meta y 0 % si no'
    : c.rule.method === 'TRAMOS' ? 'por tramos de logro'
      : `proporcional a la meta, con tope de ${c.rule.cap} %`;
  return `Regla ${c.ruleConfigured ? 'configurada para el convenio' : 'provisoria, sin confirmar por Planificación'}: ${como}. Resultado final = suma de (ponderación × cumplimiento) ÷ suma de ponderaciones.`;
};

/** Lo que Planificación debe definir para pasar de esta versión de prueba a la calificación definitiva. */
function Pendientes({ c }: { c: Calificacion }) {
  return (
    <Alert tone="warning" title="Qué falta de Planificación para ajustar esta etapa">
      <p>Esta versión usa datos de prueba y una regla provisoria. Para dejarla definitiva, Planificación debe resolver:</p>
      <ol className="mt-2 list-decimal pl-5">
        {c.pendientes.map((p) => <li key={p.id} className="mb-1"><strong>{p.titulo}.</strong> {p.detalle}</li>)}
      </ol>
    </Alert>
  );
}

function Resultado({ c }: { c: Calificacion }) {
  const avisos: string[] = [];
  if (c.missing.length) avisos.push(`Faltan antecedentes de: ${c.missing.join(', ')}.`);
  if (!c.weightsOk) avisos.push(`Las ponderaciones suman ${fmtNum(c.totalWeight)} %, no 100 %.`);
  if (c.partialAccess) avisos.push('Solo se consideran los indicadores a los que usted tiene acceso.');
  return (
    <div className="mb-4">
      <p className="text-sm text-[var(--color-muted)]">Resultado final {c.complete ? 'provisorio' : 'parcial (provisorio)'}</p>
      <p className="text-3xl font-semibold">{c.final == null ? 'Sin datos para calcular' : pct(c.final)}</p>
      {avisos.map((a) => <p key={a} className="text-sm">{a}</p>)}
    </div>
  );
}

/**
 * Pestañas «Propuesta de calificación» y «Vista preliminar de la calificación». VERSIÓN DE PRUEBA, solo en QA: calcula con la regla provisoria lo que el
 * directivo informó y dice qué falta de Planificación. No guarda nada, no incluye evaluación de la jefatura ni firma.
 */
export function AdpCalificacion({ cover, mode }: { cover: Cover; mode: 'propuesta' | 'preliminar' }) {
  const q = useQuery({
    queryKey: ['adp2', cover.id, 'calificacion', cover.year, cover.hito],
    queryFn: () => api<Calificacion>(`${BASE}/plans/${cover.id}/calificacion?year=${cover.year}&hito=${cover.hito}`),
  });
  if (q.isError) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  if (!q.data) return <p role="status">Calculando…</p>;
  const c = q.data;
  const avisoHito = !c.annual && (
    <Alert tone="info" title={`Está viendo: ${c.hitoLabel}`}>
      En el hito de seis meses no se asigna calificación: este cálculo es solo referencial. Para ver la propuesta anual, cambie el hito a «Evaluación anual».
    </Alert>
  );
  const encabezado = (
    <Alert tone="info" title="Versión de prueba (solo ambiente QA)">
      Cálculo provisorio con datos de prueba, sin validez. No reemplaza la calificación oficial ni se guarda. {reglaTexto(c)}
    </Alert>
  );

  if (mode === 'propuesta') {
    return (
      <div className="grid gap-2">
        {encabezado}
        {avisoHito}
        <Card title="Propuesta de calificación (provisoria)">
          <Resultado c={c} />
          <DataTable<CalificacionRow> caption="Propuesta de calificación por indicador" rows={c.rows} rowKey={(r) => r.id} columns={[
            { header: 'Código', cell: (r) => <span className="font-mono font-semibold">{r.code}</span> },
            { header: 'Indicador', cell: (r) => r.name },
            { header: 'Ponderación', cell: (r) => pct(r.weight) },
            { header: `Meta del año ${c.year}`, cell: (r) => r.goalText ?? '—' },
            { header: 'Resultado informado', cell: (r) => pct(r.result) },
            { header: 'Logro', cell: (r) => pct(r.achievement) },
            { header: 'Cumplimiento (provisorio)', cell: (r) => <strong>{pct(r.compliance)}</strong> },
            { header: 'Observación', cell: (r) => r.note ?? '' },
          ]} />
        </Card>
        <Pendientes c={c} />
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      {encabezado}
      {avisoHito}
      <Card title="Vista preliminar de la calificación">
        <dl className="mb-4 grid gap-2 text-sm md:grid-cols-2">
          <div><dt className="font-semibold">Convenio</dt><dd>{cover.owner ?? cover.title}{cover.cargo ? `, ${cover.cargo}` : ''}</dd></div>
          <div><dt className="font-semibold">Año de gestión e hito</dt><dd>Año {c.year} · {c.hitoLabel}</dd></div>
          <div><dt className="font-semibold">Período evaluado</dt><dd>{fmtDate(cover.period.from)} al {fmtDate(cover.period.to)}</dd></div>
          <div><dt className="font-semibold">Estado de la entrega</dt><dd>{c.delivery.statusLabel}</dd></div>
        </dl>
        <Resultado c={c} />
        <DataTable<CalificacionRow> caption="Cumplimiento por indicador (vista preliminar)" rows={c.rows} rowKey={(r) => r.id} columns={[
          { header: 'Código', cell: (r) => <span className="font-mono font-semibold">{r.code}</span> },
          { header: 'Indicador', cell: (r) => r.name },
          { header: 'Ponderación', cell: (r) => pct(r.weight) },
          { header: 'Cumplimiento', cell: (r) => <strong>{pct(r.compliance)}</strong> },
        ]} />
        <p className="mt-3 text-sm">Documento preliminar, sin la evaluación de la jefatura ni la firma del Director Ejecutivo. No es la calificación oficial.</p>
      </Card>
      <Pendientes c={c} />
    </div>
  );
}
