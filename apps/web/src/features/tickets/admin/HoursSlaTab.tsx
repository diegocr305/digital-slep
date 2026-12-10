import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { PRIORITY_LABEL } from '../TicketsPage';
import { WEEKDAYS, humanMinutes, minToTime, timeToMin } from '../ticketTypes';
import { AdminQueue } from './adminTypes';

/** Horario de atención (los plazos corren solo dentro de él) y plazos por prioridad. */
export function HoursSlaTab({ q, onSaved }: { q: AdminQueue; onSaved: () => void }) {
  const [days, setDays] = useState(() => Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => { const h = q.hours.find((x) => x.weekday === d); return [d, { open: !!h, start: minToTime(h?.startMin ?? 450), end: minToTime(h?.endMin ?? 1140) }]; })));
  const [sla, setSla] = useState(() => Object.fromEntries(q.sla.map((s) => [s.priority, { first: String(s.firstResponseMin), res: String(s.resolutionMin) }])));
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const saveHours = useMutation({
    mutationFn: () => api(`/ticket-admin/queues/${q.id}/hours`, { method: 'POST', json: { days: Object.entries(days).filter(([, d]) => d.open).map(([weekday, d]) => ({ weekday: Number(weekday), startMin: timeToMin(d.start), endMin: timeToMin(d.end) })) } }),
    onSuccess: () => { setMsg({ tone: 'success', text: 'Horario guardado. Los tickets nuevos usan este horario.' }); onSaved(); }, onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const saveSla = useMutation({
    mutationFn: () => api(`/ticket-admin/queues/${q.id}/sla`, { method: 'POST', json: { policies: Object.entries(sla).map(([priority, s]) => ({ priority, firstResponseMin: Number(s.first), resolutionMin: Number(s.res) })) } }),
    onSuccess: () => { setMsg({ tone: 'success', text: 'Plazos guardados. Los tickets nuevos usan estos plazos.' }); onSaved(); }, onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const suggested = useMutation({
    mutationFn: () => api<{ priorities: number; categories: number }>(`/ticket-admin/queues/${q.id}/sla/defaults`, { method: 'POST', json: {} }),
    onSuccess: (r) => { setMsg({ tone: 'success', text: `Plazos sugeridos aplicados: ${r.priorities} prioridades y ${r.categories} tipos de solicitud.` }); onSaved(); }, onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  return (
    <>
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <Card title="Horario de atención">
        <p className="mb-2 text-sm text-[var(--color-muted)]">Los plazos solo corren dentro de este horario y no cuentan los feriados cargados en Gestión de Personas. {q.hoursIsDefault && <strong>Todavía no se ha guardado un horario: se usa lunes a viernes de 07:30 a 19:00.</strong>}</p>
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Horario por día</caption>
          <thead><tr><th className="p-1">Día</th><th className="p-1">Atiende</th><th className="p-1">Desde</th><th className="p-1">Hasta</th></tr></thead>
          <tbody>
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <tr key={d}>
                <td className="p-1">{WEEKDAYS[d]}</td>
                <td className="p-1"><input type="checkbox" aria-label={`Atiende el ${WEEKDAYS[d].toLowerCase()}`} checked={days[d].open} onChange={(e) => setDays({ ...days, [d]: { ...days[d], open: e.target.checked } })} /></td>
                <td className="p-1"><input type="time" aria-label={`Desde el ${WEEKDAYS[d].toLowerCase()}`} className="rounded border p-1" disabled={!days[d].open} value={days[d].start} onChange={(e) => setDays({ ...days, [d]: { ...days[d], start: e.target.value } })} /></td>
                <td className="p-1"><input type="time" aria-label={`Hasta el ${WEEKDAYS[d].toLowerCase()}`} className="rounded border p-1" disabled={!days[d].open} value={days[d].end} onChange={(e) => setDays({ ...days, [d]: { ...days[d], end: e.target.value } })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3"><Button type="button" disabled={saveHours.isPending} onClick={() => saveHours.mutate()}>Guardar horario</Button></div>
      </Card>
      <Card title="Plazos por prioridad (SLA)">
        <p className="mb-2 text-sm text-[var(--color-muted)]">
          En minutos <strong>hábiles</strong>. «Primera respuesta» es lo que tarda el equipo en responder por primera vez; «Solución» es lo que tarda en resolver. El plazo se detiene mientras se espera la respuesta de la persona.
          Cada tipo de solicitud puede tener un plazo propio. {q.sla.some((s) => s.isDefault) && <strong>Los plazos marcados como «propuesta» son provisorios, mientras no se guarden.</strong>}
        </p>
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Plazos por prioridad</caption>
          <thead><tr><th className="p-1">Prioridad</th><th className="p-1">Primera respuesta (min)</th><th className="p-1">Solución (min)</th><th className="p-1">En palabras</th></tr></thead>
          <tbody>
            {q.sla.map((s) => (
              <tr key={s.priority}>
                <td className="p-1">{PRIORITY_LABEL[s.priority]}{s.isDefault && <em className="ml-1 text-[var(--color-muted)]">(propuesta)</em>}</td>
                <td className="p-1"><input type="number" min={5} aria-label={`Primera respuesta ${PRIORITY_LABEL[s.priority]}`} className="w-28 rounded border p-1" value={sla[s.priority].first} onChange={(e) => setSla({ ...sla, [s.priority]: { ...sla[s.priority], first: e.target.value } })} /></td>
                <td className="p-1"><input type="number" min={5} aria-label={`Solución ${PRIORITY_LABEL[s.priority]}`} className="w-28 rounded border p-1" value={sla[s.priority].res} onChange={(e) => setSla({ ...sla, [s.priority]: { ...sla[s.priority], res: e.target.value } })} /></td>
                <td className="p-1 text-[var(--color-muted)]">responde en {humanMinutes(Number(sla[s.priority].first) || 0)}, resuelve en {humanMinutes(Number(sla[s.priority].res) || 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" disabled={saveSla.isPending} onClick={() => saveSla.mutate()}>Guardar plazos</Button>
          <Button type="button" variant="secondary" disabled={suggested.isPending} onClick={() => { if (window.confirm('Esto reemplaza los plazos por prioridad y los plazos propios de los tipos de solicitud del catálogo de TI. ¿Continuar?')) suggested.mutate(); }}>Usar los plazos sugeridos</Button>
        </div>
      </Card>
    </>
  );
}
