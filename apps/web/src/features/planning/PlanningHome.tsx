import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Alert, Breadcrumb, Card, EmptyState, LinkButton, PageTitle } from '../../components/ui';
import { CdcPage } from './cdc/CdcPage';
import { MONITORED_ROUTES, MonitoringPage } from './MonitoringPage';
import { api } from '../../lib/api';
import { AdpIiPage } from './adp2/AdpIiPage';

export interface PlanningMe { admin: boolean; instruments: { code: string; label: string; loaded?: boolean }[] }
export const usePlanningMe = (enabled = true) => useQuery({ queryKey: ['planning', 'me'], queryFn: () => api<PlanningMe>('/planning/me'), retry: false, enabled });

const GROUPS: { title: string; items: { code: string; short: string; text: string; to?: string }[] }[] = [
  { title: 'Convenios directivos', items: [
    { code: 'CGE', short: 'CGE', text: 'Convenio de Gestión Educacional' },
    { code: 'ADP_II', short: 'ADP II', text: 'Segundo nivel jerárquico' },
    { code: 'ADP_EE', short: 'ADP EE', text: 'Directores de establecimientos', to: '/planificacion/adp-ee' },
  ] },
  { title: 'Planificación y resultados', items: [
    { code: 'FH', short: 'FH', text: 'Indicadores estratégicos' },
    { code: 'PAL', short: 'PAL', text: 'Plan Anual Local' },
    { code: 'PEL', short: 'PEL', text: 'Plan Estratégico Local' },
  ] },
  { title: 'Incentivos al desempeño', items: [
    { code: 'CDC', short: 'CDC', text: 'Convenio de Desempeño Colectivo' },
    { code: 'PMG', short: 'PMG', text: 'Programa de Mejoramiento de la Gestión' },
  ] },
];

export function PlanningHome() {
  const q = usePlanningMe();
  if (q.isLoading) return <p role="status">Cargando…</p>;
  if (q.isError || !q.data) return <Alert tone="warning">No tiene acceso al módulo de Planificación y Control de Gestión. Solicítelo a la administración.</Alert>;
  const { admin, instruments } = q.data;
  const allowed = new Set(instruments.map((i) => i.code));
  const loaded = new Set(instruments.filter((i) => i.loaded).map((i) => i.code));
  return (
    <>
      <Breadcrumb items={[{ label: 'Planificación y Control de Gestión' }]} />
      <PageTitle>Gestión y seguimiento institucional</PageTitle>
      {admin && (
        <Card title="Administración del módulo">
          <div className="flex flex-wrap gap-2">
            <LinkButton to="/planificacion/establecimientos" variant="secondary">Establecimientos y directores</LinkButton>
            <LinkButton to="/planificacion/cargar-convenios" variant="secondary">Cargar convenios ADP EE</LinkButton>
            <LinkButton to="/planificacion/cargar-catalogos" variant="secondary">Cargar catálogos FH, PAL, PEL, CDC y ADP II</LinkButton>
            <LinkButton to="/planificacion/calendario" variant="secondary" icon="event">Calendario de actividades</LinkButton>
            <LinkButton to="/planificacion/accesos" variant="secondary">Accesos por instrumento</LinkButton>
          </div>
        </Card>
      )}
      {GROUPS.map((g) => {
        const items = g.items.filter((i) => allowed.has(i.code));
        if (!items.length) return null;
        return (
          <section key={g.title} className="mb-6" aria-labelledby={`g-${g.title}`}>
            <h2 id={`g-${g.title}`} className="mb-2 text-lg font-semibold uppercase text-[var(--color-ink)]">{g.title}</h2>
            <ul className="grid gap-3 md:grid-cols-3">
              {items.map((i) => (
                <li key={i.code}>
                  <Link to={i.to ?? `/planificacion/${i.code.toLowerCase()}`} className="block rounded border border-[var(--color-border)] bg-white p-4 hover:shadow">
                    <span className="block text-2xl font-bold text-[var(--color-ink)]">{i.short}</span>
                    <span className="text-[var(--color-muted)]">{i.text}</span>
                    {!i.to && !loaded.has(i.code) && <span className="mt-1 block text-sm text-[var(--color-muted)]">En construcción</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {!instruments.length && <EmptyState title="Aún no tiene instrumentos asignados" />}
    </>
  );
}

/** Instrumentos de Planificación: los de monitoreo de indicadores abren su pantalla; el resto, «en construcción». */
export function InstrumentPending() {
  const { code = '' } = useParams();
  const instrument = MONITORED_ROUTES[code];
  if (code === 'adp_ii') return <AdpIiPage />;
  if (code === 'cdc') return <CdcPage />;
  if (instrument) return <MonitoringPage instrument={instrument} />;
  const label = GROUPS.flatMap((g) => g.items).find((i) => i.code.toLowerCase() === code)?.short ?? 'Instrumento';
  return (
    <>
      <Breadcrumb items={[{ label: 'Planificación y Control de Gestión', to: '/planificacion' }, { label }]} />
      <PageTitle>{label}</PageTitle>
      <EmptyState title="En construcción">Este instrumento se incorpora cuando esté disponible su matriz de indicadores.</EmptyState>
      <LinkButton to="/planificacion" variant="secondary">Volver a la portada</LinkButton>
    </>
  );
}