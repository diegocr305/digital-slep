import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, DataTable, EmptyState, PageTitle, SelectField } from '../../../components/ui';
import { api, downloadFile, errorMessage } from '../../../lib/api';
import { AdpAdmin } from './AdpAdmin';
import { AdpDocumentos } from './AdpDocumentos';
import { AdpCalificacion } from './AdpCalificacion';
import { AdpEntryForm } from './AdpEntryForm';
import { AdpReview } from './AdpReview';
import { AdpSheet } from './AdpSheet';
import { Convenio, Cover, CoverItem, fmtDate } from './types';

const BASE = '/planning/adp-ii';
type Tab = 'cargar' | 'revision' | 'documentos' | 'admin' | 'propuesta';

/** ADP II: carátula del convenio con año de gestión e hito, y las pestañas del proceso de cada entrega. */
export function AdpIiPage() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const plans = useQuery({ queryKey: ['adp2', 'plans'], queryFn: () => api<Convenio[]>(`${BASE}/plans`) });
  const planId = params.get('convenio') || plans.data?.[0]?.id || '';
  const year = params.get('anio') ?? '';
  const hito = params.get('hito') ?? '';
  const tab = (params.get('tab') as Tab) || 'cargar';
  const indicador = params.get('indicador');
  const ficha = params.get('ficha');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger' | 'warning'; text: string } | null>(null);
  const cover = useQuery({
    queryKey: ['adp2', planId, 'cover', year, hito], enabled: !!planId,
    queryFn: () => api<Cover>(`${BASE}/plans/${planId}?${new URLSearchParams({ ...(year && { year }), ...(hito && { hito }) }).toString()}`),
  });
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    setParams(next, { replace: false });
  };
  const refresh = () => qc.invalidateQueries({ queryKey: ['adp2', planId, 'cover'] });
  const send = useMutation({
    mutationFn: () => api<{ status: string; incomplete: { code: string; missingMedia: number; noResult: boolean }[] }>(`${BASE}/plans/${planId}/send`, { method: 'POST', json: { year: cover.data!.year, hito: cover.data!.hito } }),
    onSuccess: (r) => {
      setMsg(r.incomplete.length
        ? { tone: 'warning', text: `Entrega enviada a Planificación. Quedaron pendientes: ${r.incomplete.map((x) => `${x.code}${x.missingMedia ? ` (${x.missingMedia} medio(s) sin archivo)` : ''}${x.noResult ? ' (sin resultado)' : ''}`).join('; ')}.` }
        : { tone: 'success', text: 'Entrega enviada a Planificación.' });
      qc.invalidateQueries({ queryKey: ['adp2'] });
    },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const reopen = useMutation({
    mutationFn: () => api(`${BASE}/plans/${planId}/reopen`, { method: 'POST', json: { year: cover.data!.year, hito: cover.data!.hito } }),
    onSuccess: () => { setMsg({ tone: 'success', text: 'Entrega reabierta: vuelve a «En preparación» y lo cargado se conserva.' }); qc.invalidateQueries({ queryKey: ['adp2'] }); },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const c = cover.data;
  const profile = !c ? '' : c.can.admin ? 'Administración de Planificación' : c.can.review ? 'Revisión de Planificación' : 'Directivo informante';
  const rexLink = !c?.rex ? <span className="text-[var(--color-muted)]">Sin resolución registrada</span>
    : c.rex.hasFile ? <button type="button" className="underline" onClick={() => downloadFile(`/api/v1/planning/adp-ii/plans/${c.id}/rex`, `REX-${c.rex!.number}.pdf`).catch((e) => setMsg({ tone: 'danger', text: errorMessage(e) }))}>Ver resolución (REX {c.rex.number})</button>
      : <span title="Planificación aún no sube el PDF">REX {c.rex.number} (sin archivo)</span>;
  /** Propuesta y vista preliminar: versión de prueba solo en QA y solo para quien administra o revisa. En producción siguen desactivadas. */
  const trial = !!c && c.simulation && (c.can.admin || c.can.review);
  const tabs: { id: Tab; label: string }[] = [
    { id: 'cargar', label: 'Cargar antecedentes' }, { id: 'revision', label: 'Revisión de Planificación' }, ...(c && (c.can.admin || c.can.review) ? [{ id: 'documentos' as Tab, label: 'Documentos' }] : []), ...(c?.can.admin ? [{ id: 'admin' as Tab, label: 'Medios de verificación' }] : []),
    ...(trial ? [{ id: 'propuesta' as Tab, label: c?.hito === '6M' ? 'Evaluación semestral' : 'Propuesta de calificación' }] : []),
  ];
  const observations = c?.delivery.status === 'DEVUELTA' ? c.events.filter((e) => e.kind === 'OBSERVACION') : [];
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'Planificación', to: '/planificacion' }, { label: 'ADP II' }]} />
      <PageTitle>ADP II · Segundo nivel jerárquico</PageTitle>
      {plans.isError && <Alert tone="danger">{errorMessage(plans.error)}</Alert>}
      {plans.data && !plans.data.length && <EmptyState title="No tiene convenios ADP II asignados">Planificación asigna quién informa y quién revisa cada convenio.</EmptyState>}
      {plans.data && !!plans.data.length && (
        <Card>
          <div className="grid gap-x-4 md:grid-cols-2 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.1fr)]">
            <SelectField label="Convenio" value={planId} onChange={(e) => set({ convenio: e.target.value, anio: null, hito: null, indicador: null, ficha: null })}>
              {plans.data.map((p) => <option key={p.id} value={p.id}>{p.owner ?? p.title}</option>)}
            </SelectField>
            {c && (
              <>
                <SelectField label="Año de gestión" value={String(c.year)} onChange={(e) => set({ anio: e.target.value, indicador: null, ficha: null })}>
                  {c.years.map((y) => <option key={y.year} value={y.year}>Año {y.year} · {y.from.slice(0, 4)}–{y.to.slice(0, 4)}</option>)}
                </SelectField>
                <SelectField label="Hito de revisión" value={c.hito} onChange={(e) => set({ hito: e.target.value, indicador: null, ficha: null })}>
                  {c.years.find((y) => y.year === c.year)!.hitos.map((h) => <option key={h.hito} value={h.hito}>{h.label}</option>)}
                </SelectField>
                <div className="field mb-4"><span className="field-label">Perfil</span><div className="field-static text-sm"><p className="font-semibold">{profile}</p><p>{rexLink}</p></div></div>
              </>
            )}
          </div>
          {c && <p className="text-sm text-[var(--color-muted)]">Período evaluado: {fmtDate(c.period.from)} al {fmtDate(c.period.to)} · fecha del hito: {fmtDate(c.period.due)} · convenio de {c.owner ?? '—'}{c.cargo ? `, ${c.cargo}` : ''}.</p>}
        </Card>
      )}
      {cover.isError && <Alert tone="danger">{errorMessage(cover.error)}</Alert>}
      {c && (
        <div className="mt-4">
          {c.simulation && c.can.admin && (
            <Alert tone="warning" title="Ambiente de pruebas: modo simulación">
              Como administración puede cargar antecedentes como si fuera el directivo, enviar la entrega y revisarla, para probar el proceso completo. En producción solo carga el directivo titular.
              {c.can.reopen && <div className="mt-2"><Button type="button" variant="secondary" disabled={reopen.isPending} onClick={() => { setMsg(null); if (window.confirm('¿Reabrir esta entrega para seguir probando? Vuelve a «En preparación» y lo cargado se conserva.')) reopen.mutate(); }}>Reabrir entrega para seguir probando</Button></div>}
            </Alert>
          )}
          <Alert tone={c.delivery.status === 'DEVUELTA' ? 'warning' : c.delivery.status === 'REVISADA' ? 'success' : 'info'} title={`Estado de la entrega: ${c.delivery.statusLabel}`}>
            {c.delivery.status === 'DEVUELTA' && observations.length > 0 ? `Planificación dejó ${observations.length} observación(es). Revise cada indicador, corrija y vuelva a enviar.` : c.delivery.status === 'BORRADOR' ? 'Guarde los antecedentes de cada indicador y luego envíe la entrega a revisión.' : c.delivery.status === 'ENVIADA' ? 'La entrega está en revisión de Planificación. No se puede modificar mientras tanto.' : 'La revisión de esta entrega finalizó.'}
          </Alert>
          {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
          <div role="tablist" aria-label="Proceso de la entrega" className="mb-3 flex flex-wrap gap-2">
            {tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`btn ${tab === t.id ? 'btn-primary' : 'btn-secondary'}`} onClick={() => set({ tab: t.id === 'cargar' ? null : t.id, indicador: null, ficha: null })}>{t.label}</button>)}
            {!trial && [c?.hito === '6M' ? 'Evaluación semestral' : 'Propuesta de calificación'].map((l) => <button key={l} type="button" role="tab" aria-selected={false} aria-disabled="true" title="Se habilita cuando Planificación defina las reglas de cumplimiento" className="btn btn-secondary opacity-60" onClick={(e) => e.preventDefault()}>{l}</button>)}
          </div>
          {ficha && <div className="mb-4"><AdpSheet planId={c.id} indicatorId={ficha} year={c.year} onClose={() => set({ ficha: null })} /></div>}
          {tab === 'cargar' && indicador && <AdpEntryForm planId={c.id} indicatorId={indicador} year={c.year} hito={c.hito} rexLink={rexLink} onSheet={() => set({ ficha: indicador })} onBack={() => set({ indicador: null, ficha: null })} onChanged={refresh} />}
          {tab === 'cargar' && !indicador && (
            <Card title="Indicadores del hito seleccionado">
              <div className="mb-3 flex justify-end">
                <Button type="button" variant="secondary" onClick={() => downloadFile(`/api/v1/planning/monitoring/plans/${c.id}/export`, `matriz-${c.code}.csv`).catch((e) => setMsg({ tone: 'danger', text: errorMessage(e) }))}>Descargar matriz (Excel)</Button>
              </div>
              <DataTable<CoverItem> caption="Indicadores del hito seleccionado" rows={c.items} rowKey={(i) => i.id} columns={[
                { header: 'Código', cell: (i) => <><span className="font-mono font-semibold">{i.code}</span><button type="button" className="ml-2 text-sm text-[var(--color-link,#0b57d0)] underline" onClick={() => set({ ficha: i.id })}>Ficha del indicador</button></> },
                { header: 'Indicador', cell: (i) => i.name },
                { header: `Meta del año ${c.year}`, cell: (i) => i.goal ?? '—' },
                { header: 'Acción', cell: (i) => <><Button type="button" variant="secondary" onClick={() => set({ indicador: i.id })}>{c.editable && i.canReport ? 'Cargar antecedentes' : 'Ver antecedentes'}</Button>{i.observations > 0 && c.delivery.status === 'DEVUELTA' && <span className="mt-1 block text-sm font-semibold text-[var(--color-danger)]">{i.observations} observación(es)</span>}</> },
              ]} />
              {c.can.report && c.editable && (
                <div className="mt-4"><Button type="button" disabled={send.isPending} onClick={() => { setMsg(null); if (window.confirm('¿Enviar la entrega a revisión de Planificación? Después no podrá modificarla hasta que se la devuelvan.')) send.mutate(); }}>Enviar entrega a revisión</Button></div>
              )}
            </Card>
          )}
          {tab === 'revision' && <AdpReview cover={c} onChanged={refresh} />}
          {tab === 'admin' && c.can.admin && <AdpAdmin cover={c} onChanged={refresh} />}
          {tab === 'documentos' && (c.can.admin || c.can.review) && <AdpDocumentos cover={c} />}
          {trial && tab === 'propuesta' && <AdpCalificacion cover={c} />}
        </div>
      )}
    </>
  );
}
