import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, DataTable } from '../../../components/ui';
import { api, downloadFile, errorMessage } from '../../../lib/api';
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
 * Una sola vista que se adapta al hito: «Evaluación semestral» (interna, no se remite al Director Ejecutivo) o «Propuesta de calificación» anual.
 * Distingue lo informado por el directivo de lo evaluado por Planificación y muestra íntegros los comentarios. VERSIÓN DE PRUEBA, solo en QA.
 */
export function AdpCalificacion({ cover }: { cover: Cover }) {
  const qc = useQueryClient();
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const key = ['adp2', cover.id, 'calificacion', cover.year, cover.hito];
  const q = useQuery({ queryKey: key, queryFn: () => api<Calificacion & { proposalSent: { at: string; by: string; note: string | null } | null }>(`${BASE}/plans/${cover.id}/calificacion?year=${cover.year}&hito=${cover.hito}`) });
  const send = useMutation({
    mutationFn: () => api<Calificacion & { proposalSent: { at: string; by: string; note: string | null } | null }>(`${BASE}/plans/${cover.id}/calificacion/send`, { method: 'POST', json: { year: cover.year, hito: cover.hito } }),
    onSuccess: (r) => { qc.setQueryData(key, r); setMsg({ tone: 'success', text: 'Propuesta remitida al Director Ejecutivo. Quedó registrada con su usuario, la fecha y el documento.' }); qc.invalidateQueries({ queryKey: ['adp2', cover.id], predicate: (x) => x.queryKey[2] !== 'calificacion' }); },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  if (q.isError) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  if (!q.data) return <p role="status">Calculando…</p>;
  const c = q.data;
  const titulo = c.annual ? 'Propuesta de calificación' : 'Evaluación semestral';
  const verPdf = () => downloadFile(`/api/v1${BASE}/plans/${cover.id}/calificacion/pdf?year=${c.year}&hito=${c.hito}`, `ADP-II-${c.annual ? 'propuesta-anual' : 'evaluacion-semestral'}-${c.year}.pdf`).catch((e) => setMsg({ tone: 'danger', text: errorMessage(e) }));
  return (
    <div className="grid gap-2">
      <Alert tone="info" title="Versión de prueba (solo ambiente QA)">Cálculo provisorio con datos de prueba, sin validez. {reglaTexto(c)}</Alert>
      {c.annual
        ? <Alert tone="info" title="Hito anual">Esta es la propuesta de calificación. Cuando todos los indicadores estén evaluados, Planificación la remite al Director Ejecutivo para su decisión.</Alert>
        : <Alert tone="info" title="Evaluación semestral interna">Planificación evalúa los antecedentes del semestre. Esta evaluación se guarda internamente y <strong>no se remite al Director Ejecutivo</strong>.</Alert>}
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <Card title={titulo}>
        <dl className="mb-4 grid gap-2 text-sm md:grid-cols-2">
          <div><dt className="font-semibold">Convenio</dt><dd>{cover.owner ?? cover.title}{cover.cargo ? `, ${cover.cargo}` : ''}</dd></div>
          <div><dt className="font-semibold">Año de gestión e hito</dt><dd>Año {c.year} · {c.hitoLabel}</dd></div>
          <div><dt className="font-semibold">Período evaluado</dt><dd>{fmtDate(cover.period.from)} al {fmtDate(cover.period.to)}</dd></div>
          <div><dt className="font-semibold">Estado de la entrega</dt><dd>{c.delivery.statusLabel}</dd></div>
        </dl>
        <Resultado c={c} />
        <DataTable<CalificacionRow> caption={`${titulo} por indicador`} rows={c.rows} rowKey={(r) => r.id} columns={[
          { header: 'Código', cell: (r) => <span className="font-mono font-semibold">{r.code}</span> },
          { header: 'Indicador', cell: (r) => r.name },
          { header: 'Ponderación', cell: (r) => pct(r.weight) },
          { header: `Meta del año ${c.year}`, cell: (r) => r.goalText ?? '—' },
          { header: 'Informado por el directivo', cell: (r) => r.informed ? `${fmtNum(r.informed.numerator)} / ${fmtNum(r.informed.denominator)} = ${pct(r.informed.result)}` : '—' },
          { header: 'Evaluado por Planificación', cell: (r) => r.evaluated ? <strong>{`${fmtNum(r.evaluated.numerator)} / ${fmtNum(r.evaluated.denominator)} = ${pct(r.evaluated.result)}`}</strong> : <span className="text-[var(--color-muted)]">Sin evaluar</span> },
          { header: 'Cumplimiento (provisorio)', cell: (r) => <strong>{pct(r.compliance)}</strong> },
        ]} />
        <h3 className="mb-1 mt-4 font-semibold">Comentarios y fundamentos por indicador</h3>
        <ul className="space-y-2 text-sm">
          {c.rows.map((r) => (
            <li key={r.id} className="rounded border border-[var(--color-border)] p-2">
              <p className="font-semibold"><span className="font-mono">{r.code}</span> {r.name}</p>
              <p className="whitespace-pre-line"><strong>Comentario del informante:</strong> {r.comment || <span className="text-[var(--color-muted)]">Sin comentario.</span>}</p>
              <p className="whitespace-pre-line"><strong>Fundamento de la evaluación:</strong> {r.foundation || <span className="text-[var(--color-muted)]">Sin fundamento todavía.</span>}</p>
            </li>
          ))}
        </ul>
        {c.proposalSent && <Alert tone="success" title="Propuesta remitida">{c.proposalSent.by} la remitió al Director Ejecutivo el {new Date(c.proposalSent.at).toLocaleString('es-CL', { timeZone: 'America/Santiago' })}. {c.proposalSent.note}</Alert>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={verPdf}>Ver informe (PDF)</Button>
          {c.annual && !c.proposalSent && <Button type="button" disabled={send.isPending || !c.complete || !c.allEvaluated} onClick={() => { setMsg(null); if (window.confirm('¿Remitir la propuesta de calificación al Director Ejecutivo? Quedará registrada con su usuario y fecha.')) send.mutate(); }}>Enviar al Director Ejecutivo</Button>}
        </div>
        {c.annual && !c.proposalSent && (!c.complete || !c.allEvaluated) && <p className="mt-2 text-sm text-[var(--color-muted)]">El envío se habilita cuando Planificación guardó la evaluación de todos los indicadores.</p>}
      </Card>
      <Pendientes c={c} />
    </div>
  );
}