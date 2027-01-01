import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, EmptyState, LinkButton, PageTitle, SelectField, Tabs } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { usePlanningMe } from '../PlanningHome';
import { CdcConvenio } from './CdcConvenio';
import { CdcFicha } from './CdcFicha';
import { CdcHistorial } from './CdcHistorial';
import { CdcIndicators } from './CdcIndicators';
import { CdcMedios } from './CdcMedios';
import { CdcReporte } from './CdcReporte';
import { CdcResultados } from './CdcResultados';
import { CdcRevision } from './CdcRevision';
import { type CdcCover, type CdcPlanRow, fmtDate } from './shared';

type Tab = 'antecedentes' | 'revision' | 'resultados' | 'convenio' | 'historial';
export type Go = (patch: Record<string, string | null>) => void;
/** Borradores sin guardar del reporte mensual, por indicador: sobreviven al abrir la ficha y volver. */
export type DraftStore = React.MutableRefObject<Record<string, Record<string, { numerator: string; denominator: string; comment: string }>>>;

/**
 * Convenio de Desempeño Colectivo. Carátula fija (convenio, año, equipo) y tres pestañas: cargar antecedentes (listado → ficha, reporte mensual y medios de
 * verificación), revisión de Planificación (revisión por medio y monitoreo mensual) e historial del indicador. La pantalla se guarda en la URL.
 */
export function CdcPage() {
  const [params, setParams] = useSearchParams();
  const me = usePlanningMe();
  const drafts: DraftStore = useRef({});
  const [showRex, setShowRex] = useState(false);
  const plans = useQuery({ queryKey: ['planning', 'cdc', 'plans'], queryFn: () => api<CdcPlanRow[]>('/planning/cdc/plans'), retry: false });
  const planId = params.get('plan') || plans.data?.[0]?.id || '';
  const cover = useQuery({ queryKey: ['planning', 'cdc', planId], enabled: !!planId, queryFn: () => api<CdcCover>(`/planning/cdc/plans/${planId}`) });
  const c = cover.data;
  const tab = (params.get('tab') as Tab) || 'antecedentes';
  const vista = params.get('vista') || 'lista';
  const ind = params.get('ind') || '';
  const team = params.get('equipo') || '';
  const go: Go = (patch) => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v) n.set(k, v); else n.delete(k); }
    setParams(n);
  };
  const isPlanner = c?.profile === 'PLANIFICACION';
  const tabs: { id: Tab; label: string }[] = [{ id: 'antecedentes', label: 'Cargar antecedentes' }, ...(isPlanner ? [{ id: 'revision' as Tab, label: 'Revisión de Planificación' }] : []), { id: 'resultados', label: 'Resultados' }, { id: 'convenio', label: 'Convenio y parámetros' }, { id: 'historial', label: 'Historial' }];
  const current = c?.items.find((i) => i.id === ind);
  const open = (v: string) => go({ vista: v === 'lista' ? null : v });
  return (
    <>
      <Breadcrumb items={[{ label: 'Planificación y Control de Gestión', to: '/planificacion' }, { label: 'Convenios de Desempeño Colectivo' }]} />
      <PageTitle actions={<LinkButton to="/planificacion" variant="secondary">Inicio de Planificación</LinkButton>}>Convenios de Desempeño Colectivo</PageTitle>
      {plans.isError && <Alert tone="warning">No tienes acceso a este convenio. Solicítalo a la administración de Planificación.</Alert>}
      {plans.data && !plans.data.length && <EmptyState title="Aún no hay un convenio cargado">La administración de Planificación debe cargar el catálogo del CDC (Planificación → Cargar catálogos).</EmptyState>}
      {plans.data && plans.data.length > 0 && (
        <Card>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-[var(--color-muted)]">Convenio: <strong>Convenio de Desempeño Colectivo</strong></p>
            {c && <p className="text-sm text-[var(--color-muted)]">Perfil: <strong>{isPlanner ? 'Planificación' : 'Responsable de reporte'}</strong></p>}
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <SelectField label="Año de evaluación" value={planId} onChange={(e) => { drafts.current = {}; setParams(new URLSearchParams({ plan: e.target.value })); }}>
              {plans.data.map((p) => <option key={p.id} value={p.id}>{p.year}</option>)}
            </SelectField>
            <SelectField label="Equipo responsable" value={team} onChange={(e) => go({ equipo: e.target.value || null })}>
              <option value="">Todos los equipos</option>
              {(c?.teams ?? []).map((t) => <option key={t} value={t}>{t}</option>)}
            </SelectField>
          </div>
          {c?.settings && (
            <p className="mt-2 text-sm text-[var(--color-muted)]">
              Reporte mensual a mes vencido, con plazo el día {c.settings.reportDeadlineDay} del mes siguiente. Antecedentes (reportes y medios) hasta el {fmtDate(c.settings.closingDate)}{c.closed ? ' · plazo de entrega terminado' : ''}.
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" variant="secondary" aria-expanded={showRex} onClick={() => setShowRex((v) => !v)}>Ver resolución (REX)</Button>
          </div>
          {showRex && (
            <div className="mt-2" role="region" aria-label="Resolución del convenio">
              {c?.resolution ? <Alert tone="info" title="Resolución que fija el convenio">{c.resolution}</Alert> : <Alert tone="warning">Aún no se registró el número de la resolución. Planificación adjunta el PDF en la pestaña «Convenio y parámetros» (tarjeta «Resolución del convenio y sus modificaciones»).</Alert>}
            </div>
          )}
        </Card>
      )}
      {cover.isError && <Alert tone="danger">{errorMessage(cover.error)}</Alert>}
      {c && (
        <>
          <div className="mt-4"><Tabs label="Secciones del convenio" tabs={tabs} value={tab} onChange={(t) => go({ tab: t === 'antecedentes' ? null : t, vista: null, ind: t === 'antecedentes' ? null : ind || null })} /></div>
          {tab === 'antecedentes' && vista === 'lista' && <CdcIndicators cover={c} team={team} go={go} admin={!!me.data?.admin} />}
          {tab === 'antecedentes' && vista === 'ficha' && current && <CdcFicha planId={c.id} indId={current.id} back={() => open(params.get('desde') || 'lista')} />}
          {tab === 'antecedentes' && vista === 'reporte' && current && <CdcReporte planId={c.id} item={current} drafts={drafts} go={go} onFicha={() => go({ vista: 'ficha', desde: 'reporte' })} />}
          {tab === 'antecedentes' && vista === 'medios' && current && <CdcMedios planId={c.id} item={current} go={go} onFicha={() => go({ vista: 'ficha', desde: 'medios' })} />}
          {tab === 'antecedentes' && vista !== 'lista' && !current && <Alert tone="warning">Elige un indicador desde el listado.</Alert>}
          {tab === 'revision' && isPlanner && <CdcRevision cover={c} team={team} go={go} initialMonth={params.get('mes') || ''} onFicha={(id) => go({ tab: 'antecedentes', vista: 'ficha', ind: id, desde: 'lista' })} />}
          {tab === 'resultados' && <CdcResultados cover={c} team={team} />}
          {tab === 'convenio' && <CdcConvenio cover={c} />}
          {tab === 'historial' && <CdcHistorial cover={c} team={team} indId={ind} go={go} />}
        </>
      )}
    </>
  );
}
