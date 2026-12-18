import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ReactNode, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, EmptyState, Fields, FormField, PageTitle, TextAreaField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { DemoNotice } from './OirsPublicPages';
import { ASSIGNMENT_LABEL, EVENT_LABEL, OirsAssignment, OirsDetail, daysLeftText, dmy, dmyTime, useOirsInfo } from './oirs';

interface Responder { id: string; fullName: string; position: string | null; kind: string }
interface Template { code: string; name: string; body: string; validated: boolean }
const KIND_LABEL: Record<string, string> = { AREA: 'Área', SUBDIRECCION: 'Subdirección', JEFATURA: 'Jefatura' };

/** Ejecuta una acción sobre el caso y refresca el detalle con lo que devuelve el servidor. */
function useAct(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, json }: { path: string; json?: unknown }) => api<OirsDetail>(`/oirs${path}`, { method: 'POST', json: json ?? {} }),
    onSuccess: (d) => { qc.setQueryData(['oirs', 'case', id], d); void qc.invalidateQueries({ queryKey: ['oirs', 'list'] }); },
  });
}
const Err = ({ m }: { m: { isError: boolean; error: unknown } }) => (m.isError ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null);

// ---------- derivar ----------
function AssignPanel({ d, act }: { d: OirsDetail; act: ReturnType<typeof useAct> }) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<{ p: Responder; instruction: string; reason: string }[]>([]);
  const found = useQuery({ queryKey: ['oirs', 'responders', d.category, query], queryFn: () => api<Responder[]>(`/oirs/responders?category=${d.category}&query=${encodeURIComponent(query)}`) });
  const busy = new Set(d.assignments.filter((a) => ['PENDIENTE', 'ACEPTADA', 'RESPONDIDA', 'OBSERVADA'].includes(a.status)).map((a) => a.assignee.id));
  const submit = () => act.mutate({ path: `/requests/${d.id}/assign`, json: { assignees: picked.map((x) => ({ userId: x.p.id, instruction: x.instruction, reason: x.reason || undefined })) } }, { onSuccess: () => setPicked([]) });
  return (
    <Card title="Derivar a una o más áreas">
      <div className="space-y-3">
        {d.category === 'RECLAMO' && <Alert tone="info">Un reclamo o denuncia se deriva a una subdirección. A una jefatura solo con fundamento.</Alert>}
        <FormField label="Buscar persona" value={query} onChange={(e) => setQuery(e.target.value)} hint="Nombre o cargo" />
        <ul className="max-h-48 space-y-1 overflow-auto">
          {(found.data ?? []).map((p) => {
            const added = picked.some((x) => x.p.id === p.id) || busy.has(p.id);
            return (
              <li key={p.id} className="flex items-center justify-between gap-2 rounded border border-[var(--color-card-border)] px-2 py-1 text-sm">
                <span>{p.fullName}<span className="block text-[var(--color-muted)]">{p.position ?? 'Sin cargo'} · {KIND_LABEL[p.kind]}</span></span>
                <Button type="button" variant="secondary" disabled={added} onClick={() => setPicked((x) => [...x, { p, instruction: '', reason: '' }])}>{busy.has(p.id) ? 'Ya derivado' : added ? 'Agregada' : 'Agregar'}</Button>
              </li>
            );
          })}
        </ul>
        {picked.map((x, i) => (
          <div key={x.p.id} className="space-y-2 rounded border border-[var(--color-card-border)] p-2">
            <p className="font-semibold">{x.p.fullName} <span className="text-sm font-normal text-[var(--color-muted)]">({KIND_LABEL[x.p.kind]})</span></p>
            <TextAreaField label="Instrucción" rows={3} value={x.instruction} onChange={(e) => setPicked((l) => l.map((y, j) => (j === i ? { ...y, instruction: e.target.value } : y)))} description="Qué necesita de esta persona (mínimo 5 caracteres)." />
            {x.p.kind === 'JEFATURA' && <FormField label="Fundamento de derivar a una jefatura" value={x.reason} onChange={(e) => setPicked((l) => l.map((y, j) => (j === i ? { ...y, reason: e.target.value } : y)))} />}
            <Button type="button" variant="tertiary" onClick={() => setPicked((l) => l.filter((_, j) => j !== i))}>Quitar</Button>
          </div>
        ))}
        <Err m={act} />
        <Button disabled={!picked.length || picked.some((x) => x.instruction.trim().length < 5) || act.isPending} onClick={submit}>Derivar a {picked.length || 'las personas elegidas'}</Button>
      </div>
    </Card>
  );
}

// ---------- responder (OIRS) ----------
function ResponsePanel({ d, act, mode }: { d: OirsDetail; act: ReturnType<typeof useAct>; mode: 'direct' | 'approve' }) {
  const templates = useQuery({ queryKey: ['oirs', 'templates'], queryFn: () => api<Template[]>('/oirs/templates') });
  const contributions = d.assignments.filter((a) => a.contribution && ['RESPONDIDA', 'OBSERVADA'].includes(a.status));
  const [body, setBody] = useState('');
  const [templateCode, setTemplateCode] = useState('');
  const [observe, setObserve] = useState<string[]>([]);
  const [observation, setObservation] = useState('');
  useEffect(() => { if (mode === 'approve' && !body) setBody(contributions.map((a) => a.contribution).join('\n\n')); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (code: string) => { setTemplateCode(code); const t = templates.data?.find((x) => x.code === code); if (t) setBody(t.body + (mode === 'approve' && contributions.length ? `\n\n${contributions.map((a) => a.contribution).join('\n\n')}` : '')); };
  const send = () => act.mutate({ path: `/requests/${d.id}/${mode === 'direct' ? 'direct-response' : 'approve'}`, json: { body, templateCode: templateCode || undefined } });
  return (
    <Card title={mode === 'direct' ? 'Responder directamente' : 'Revisar y enviar la respuesta final'}>
      <div className="space-y-3">
        {mode === 'approve' && (
          <>
            <p className="text-sm">Todas las áreas entregaron su aporte. Redacte una sola respuesta para la persona. El pie de firma incluye a quienes aportaron.</p>
            {contributions.map((a) => (
              <div key={a.id} className="rounded border border-[var(--color-card-border)] p-2 text-sm">
                <p className="font-semibold">{a.assignee.fullName}</p>
                <p className="whitespace-pre-line">{a.contribution}</p>
                {a.status === 'RESPONDIDA' && (
                  <label className="mt-1 flex items-center gap-2"><input type="checkbox" checked={observe.includes(a.id)} onChange={(e) => setObserve((l) => (e.target.checked ? [...l, a.id] : l.filter((x) => x !== a.id)))} />Pedir ajustes a este aporte</label>
                )}
              </div>
            ))}
            {observe.length > 0 && (
              <div className="space-y-2">
                <TextAreaField label="Observación para quienes deben ajustar" rows={3} value={observation} onChange={(e) => setObservation(e.target.value)} />
                <Button type="button" variant="secondary" disabled={observation.trim().length < 5 || act.isPending} onClick={() => act.mutate({ path: `/requests/${d.id}/observe`, json: { assignmentIds: observe, observation } }, { onSuccess: () => { setObserve([]); setObservation(''); } })}>Devolver para ajustar</Button>
              </div>
            )}
          </>
        )}
        <label className="block text-sm font-semibold" htmlFor="tpl">Plantilla (opcional)</label>
        <select id="tpl" className="min-h-[var(--target-min)] w-full rounded border border-[var(--color-card-border)] px-2" value={templateCode} onChange={(e) => pick(e.target.value)}>
          <option value="">Sin plantilla</option>
          {(templates.data ?? []).map((t) => <option key={t.code} value={t.code}>{t.name}{t.validated ? '' : ' (ejemplo)'}</option>)}
        </select>
        <TextAreaField label="Respuesta a la persona" rows={9} value={body} onChange={(e) => setBody(e.target.value)} />
        {d.deliveryMode === 'PRESENCIAL' && <Alert tone="info">Este caso se entrega en forma presencial: el contenido no se envía por correo; solo se avisa que está listo para retiro.</Alert>}
        <Err m={act} />
        <Button disabled={body.trim().length < 5 || act.isPending} onClick={send}>{mode === 'direct' ? 'Responder y cerrar' : 'Aprobar y enviar'}</Button>
      </div>
    </Card>
  );
}

// ---------- mi derivación ----------
function MyAssignment({ a, act }: { a: OirsAssignment; act: ReturnType<typeof useAct> }) {
  const [text, setText] = useState(a.contribution ?? '');
  const [reason, setReason] = useState('');
  const [returning, setReturning] = useState(false);
  const open = ['PENDIENTE', 'ACEPTADA', 'OBSERVADA'].includes(a.status);
  if (!open) return null;
  return (
    <Card title={`Su derivación n.° ${a.seq}`}>
      <div className="space-y-3">
        {a.observation && <Alert tone="warning" title="OIRS pide ajustar su aporte">{a.observation}</Alert>}
        <p className="whitespace-pre-line"><strong>Instrucción de OIRS:</strong> {a.instruction}</p>
        {a.status === 'PENDIENTE' && <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate({ path: `/assignments/${a.id}/accept` })}>Aceptar la derivación</Button>}
        <TextAreaField label="Su aporte para la respuesta" rows={7} value={text} onChange={(e) => setText(e.target.value)} description="Escriba lo que corresponde responder desde su área. OIRS lo integra en la respuesta final." />
        <Err m={act} />
        <div className="flex flex-wrap gap-2">
          <Button disabled={text.trim().length < 5 || act.isPending} onClick={() => act.mutate({ path: `/assignments/${a.id}/respond`, json: { contribution: text } })}>Entregar aporte</Button>
          <Button variant="secondary" onClick={() => setReturning((v) => !v)}>Devolver a OIRS</Button>
        </div>
        {returning && (
          <div className="space-y-2">
            <TextAreaField label="Motivo de la devolución" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
            <Button variant="danger" disabled={reason.trim().length < 5 || act.isPending} onClick={() => act.mutate({ path: `/assignments/${a.id}/return`, json: { reason } })}>Confirmar devolución</Button>
          </div>
        )}
      </div>
    </Card>
  );
}

export function OirsCasePage() {
  const { id = '' } = useParams();
  const { data: info } = useOirsInfo();
  const q = useQuery({ queryKey: ['oirs', 'case', id], queryFn: () => api<OirsDetail>(`/oirs/requests/${id}`) });
  const act = useAct(id);
  const [annul, setAnnul] = useState<{ id: string; reason: string } | null>(null);
  if (q.isError) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  const d = q.data;
  if (!d) return <EmptyState title="Cargando el caso…" />;
  const oirs = d.can.oirs;
  const active = d.assignments.filter((a) => ['PENDIENTE', 'ACEPTADA', 'RESPONDIDA', 'OBSERVADA'].includes(a.status));
  const row = (children: ReactNode) => <>{children}</>;
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'OIRS', to: '/oirs/bandeja' }, { label: d.code }]} />
      <PageTitle>{d.code} · {d.categoryLabel}</PageTitle>
      {oirs && <DemoNotice info={info} />}
      <div className="space-y-4">
        <Card title={d.subject}>
          <Fields items={[
            ['Estado', d.statusLabel],
            ['Plazo de respuesta', row(<>{dmy(d.dueAt)}{d.daysLeft !== null && <span className="ml-2 text-sm text-[var(--color-muted)]">{daysLeftText(d.daysLeft)}</span>}</>)],
            ['Plazo interno', dmy(d.internalDueAt)],
            ['Ingreso', dmyTime(d.createdAt)],
            ...(d.citizen ? ([['Persona', `${d.citizen.name}${d.citizen.run ? ` · ${d.citizen.run}` : ''}`], ['Correo', d.citizen.email], ['Teléfono', d.citizen.phone ?? 'No informado'], ['Identidad', d.identityValidated ? 'Validada con ClaveÚnica' : 'Correo verificado por código (identidad no validada)'], ['Entrega', d.deliveryMode === 'PRESENCIAL' ? `Presencial (${d.deliveryStatus === 'ENTREGADA' ? 'entregada' : 'pendiente de retiro'})` : 'Por correo']] as [string, ReactNode][]) : []),
          ]} />
          <p className="mt-3 whitespace-pre-line">{d.description}</p>
        </Card>

        {d.assignments.filter((a) => a.mine).map((a) => <MyAssignment key={a.id} a={a} act={act} />)}

        {d.assignments.length > 0 && (
          <Card title="Derivaciones">
            <ul className="space-y-2">
              {d.assignments.map((a) => (
                <li key={a.id} className="rounded border border-[var(--color-card-border)] p-2 text-sm">
                  <p className="font-semibold">{a.seq}. {a.assignee.fullName} <span className="font-normal text-[var(--color-muted)]">· {a.groupLabel} · {ASSIGNMENT_LABEL[a.status] ?? a.status} · plazo {dmy(a.dueAt)}</span></p>
                  {oirs && <p className="whitespace-pre-line">Instrucción: {a.instruction}</p>}
                  {a.authorizationReason && <p>Fundamento: {a.authorizationReason}</p>}
                  {a.returnReason && <p>Motivo: {a.returnReason}</p>}
                  {oirs && a.contribution && <p className="whitespace-pre-line">Aporte: {a.contribution}</p>}
                  {oirs && ['PENDIENTE', 'ACEPTADA', 'RESPONDIDA', 'OBSERVADA'].includes(a.status) && d.status !== 'CERRADA' && (
                    annul?.id === a.id ? (
                      <div className="mt-2 space-y-2">
                        <TextAreaField label="Motivo de la anulación" rows={2} value={annul.reason} onChange={(e) => setAnnul({ id: a.id, reason: e.target.value })} />
                        <Button variant="danger" disabled={annul.reason.trim().length < 5 || act.isPending} onClick={() => act.mutate({ path: `/assignments/${a.id}/annul`, json: { reason: annul.reason } }, { onSuccess: () => setAnnul(null) })}>Confirmar anulación</Button>
                      </div>
                    ) : <Button className="mt-1" variant="tertiary" onClick={() => setAnnul({ id: a.id, reason: '' })}>Anular derivación</Button>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}

        {oirs && d.status === 'ERROR_ENVIO' && (
          <Alert tone="danger" title="La respuesta no se pudo enviar">
            {d.responses[d.responses.length - 1]?.sendError ?? 'Error de envío.'} El caso sigue abierto.
            <div className="mt-2"><Button disabled={act.isPending} onClick={() => act.mutate({ path: `/requests/${d.id}/retry-send` })}>Reintentar el envío</Button></div>
          </Alert>
        )}
        {oirs && d.status === 'CERRADA' && d.deliveryMode === 'PRESENCIAL' && d.deliveryStatus === 'PENDIENTE_RETIRO' && (
          <Alert tone="info" title="Pendiente de retiro presencial">
            <div className="mt-1"><Button disabled={act.isPending} onClick={() => act.mutate({ path: `/requests/${d.id}/delivered`, json: {} })}>Registrar que se entregó</Button></div>
          </Alert>
        )}
        {oirs && d.can.assignable && <AssignPanel d={d} act={act} />}
        {oirs && d.status === 'EN_REVISION' && <ResponsePanel d={d} act={act} mode="approve" />}
        {oirs && d.can.assignable && d.status !== 'EN_REVISION' && active.length === 0 && <ResponsePanel d={d} act={act} mode="direct" />}

        {oirs && d.responses.length > 0 && (
          <Card title="Respuestas">
            {d.responses.map((r) => (
              <div key={r.id} className="mb-3 text-sm">
                <p className="font-semibold">{r.kind === 'DIRECTA' ? 'Respuesta directa' : 'Respuesta consolidada'} · {r.status === 'ENVIADA' ? `enviada ${dmyTime(r.sentAt ?? r.createdAt)}` : r.status === 'ERROR_ENVIO' ? 'con error de envío' : 'preparada'}</p>
                <p className="whitespace-pre-line">{r.body}</p>
                <p className="mt-1 whitespace-pre-line text-[var(--color-muted)]">{r.signature}</p>
              </div>
            ))}
          </Card>
        )}
        <Card title="Historial">
          <ol className="space-y-1 text-sm">
            {d.events.map((e, i) => <li key={i}><strong>{EVENT_LABEL[e.action] ?? e.action}</strong> · {e.actor} · {dmyTime(e.at)}{e.detail ? ` · ${e.detail}` : ''}</li>)}
          </ol>
        </Card>
      </div>
    </>
  );
}
