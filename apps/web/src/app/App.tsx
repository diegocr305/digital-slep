import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { isSchoolOnly } from '@slep/shared';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { Alert, AppFooter, AppHeader, EmptyState, Sidebar } from '../components/ui';
import { ModulesPage } from '../features/admin/ModulesPage';
import { OrgEtlPage } from '../features/admin/OrgEtlPage';
import { UsersPage } from '../features/admin/UsersPage';
import { StyleGuidePage } from '../features/design/StyleGuidePage';
import { AssetsPage } from '../features/assets/AssetsPage';
import { InventoryImportPage } from '../features/assets/InventoryImportPage';
import { RecoveryPage } from '../features/assets/RecoveryPage';
import { AuthProvider, LoginPage, RequireAuth, useMe } from '../features/auth/auth';
import { AttendanceGdpPage } from '../features/attendance/AttendanceGdpPage';
import { AttendancePage } from '../features/attendance/AttendancePage';
import { MemoPage } from '../features/attendance/MemoPage';
import { HomePage } from '../features/home/HomePage';
import { PendingPage, usePending } from '../features/home/PendingPage';
import { NewTicketPage } from '../features/tickets/NewTicketPage';
import { TicketAdminPage } from '../features/tickets/TicketAdminPage';
import { AgentSettingsPage, TicketReportPage } from '../features/tickets/AgentSettingsPage';
import { TicketDetailPage } from '../features/tickets/TicketDetailPage';
import { TicketsPage } from '../features/tickets/TicketsPage';
import { AdpEePage } from '../features/planning/AdpEePage';
import { AdpImportPage } from '../features/planning/AdpImportPage';
import { CatalogImportPage } from '../features/planning/CatalogImportPage';
import { CalendarPage } from '../features/planning/CalendarPage';
import { GrantsPage } from '../features/planning/GrantsPage';
import { InstrumentPending, PlanningHome, usePlanningMe } from '../features/planning/PlanningHome';
import { SchoolHome, SchoolPortalPage } from '../features/tickets/SchoolPortalPage';
import { SubrogationPage } from '../features/subrogation/SubrogationPage';
import { ProceduresPage } from '../features/procedures/ProceduresPage';
import { SolicitudesPage } from '../features/solicitudes/SolicitudesPage';
import { NewSolicitudPage } from '../features/solicitudes/NewSolicitudPage';
import { SolicitudDetailPage } from '../features/solicitudes/SolicitudDetailPage';
import { SolicitudesAdminPage } from '../features/solicitudes/SolicitudesAdminPage';
import { KioskPage } from '../features/marcaje/KioskPage';
import { KioskClaveUnicaPage } from '../features/marcaje/KioskClaveUnicaPage';
import { MarcajePage } from '../features/marcaje/MarcajePage';
import { MarcarQrPage } from '../features/marcaje/MarcarQrPage';
import { MarcajeAdminPage } from '../features/marcaje/MarcajeAdminPage';
import { OirsCasePage } from '../features/oirs/OirsCasePage';
import { OirsInboxPage } from '../features/oirs/OirsInboxPage';
import { OirsEntryPage, OirsLandingPage, OirsPrivacyPage, OirsTrackPage } from '../features/oirs/OirsPublicPages';
import { LegalAdminPage } from '../features/legal/LegalAdminPage';
import { LegalCasePage } from '../features/legal/LegalCasePage';
import { LegalListPage } from '../features/legal/LegalListPage';
import { SchoolsPage } from '../features/planning/SchoolsPage';
import { OrgChartPage } from '../features/org/OrgChartPage';
import { CdpDetailPage } from '../features/presupuesto/CdpDetailPage';
import { CdpFormPage } from '../features/presupuesto/CdpFormPage';
import { CdpListPage } from '../features/presupuesto/CdpListPage';
import { PresupuestoAdminPage } from '../features/presupuesto/PresupuestoAdminPage';
import { TrayPage } from '../features/presupuesto/TrayPage';
import { MovementDetailPage } from '../features/movements/MovementDetailPage';
import { MovementsPage } from '../features/movements/MovementsPage';
import { NewMovementPage } from '../features/movements/NewMovementPage';
import { NewPermitPage } from '../features/permits/NewPermitPage';
import { PermitDetailPage } from '../features/permits/PermitDetailPage';
import { PermitsPage } from '../features/permits/PermitsPage';
import { PersonasPage } from '../features/permits/PersonasPage';
import { ReturnsPage } from '../features/returns/ReturnsPage';
import { VerifyPage } from '../features/verify/VerifyPage';
import { AuthConfig, GDP_ROLES, READ_ALL, TI_STAFF, api, authApi, hasAny } from '../lib/api';
import { profileOf, useNavItems } from './nav';

function Shell() {
  const { me, logout } = useMe();
  const [open, setOpen] = useState(false);
  const planning = usePlanningMe(!isSchoolOnly(me?.roles ?? []));
  const { items } = useNavItems(me, !!planning.data && (planning.data.admin || planning.data.instruments.length > 0));
  // La campana avisa cuántas solicitudes esperan la firma de la persona conectada.
  const pending = usePending();
  return (
    <>
      <a href="#contenido" className="skip-link">Saltar al contenido</a>
      <AppHeader userName={me?.fullName} userRole={profileOf(me)} onLogout={logout} onMenu={() => setOpen(!open)} notifications={pending.data?.total ?? 0} notificationsTo="/pendientes" />
      <div className="flex flex-col md:flex-row">
        <Sidebar items={items} open={open} onClose={() => setOpen(false)} />
        <main id="contenido" className="min-w-0 flex-1 p-4 md:p-6">
          {!!me?.acting?.length && (
            <Alert tone="info" title="Está subrogando">
              Hoy actúa en lugar de {me.acting.map((a) => a.fullName).join(', ')}: ve y resuelve lo que le llegaba a esa jefatura. Sus firmas quedan registradas como subrogante.
            </Alert>
          )}
          {me?.replacedBy && (
            <Alert tone="warning" title="Su ausencia está registrada">
              Lo que llega a su nombre (firmas, visaciones y justificaciones) lo resuelve {me.replacedBy.fullName} mientras dure la subrogancia. Si ya volvió, termínela en <a className="underline" href="/subrogancias">Subrogancias</a>.
            </Alert>
          )}
          <Outlet />
        </main>
      </div>
      <AppFooter />
    </>
  );
}
/** Portada según el perfil: el personal de establecimientos tiene una propia y breve. */
function Home() {
  const { me } = useMe();
  return isSchoolOnly(me?.roles ?? []) ? <SchoolHome /> : <HomePage />;
}
function RequireRole({ roles, children }: { roles: string[]; children: ReactNode }) {
  const { me } = useMe();
  return hasAny(me, roles) ? <>{children}</> : <Alert tone="warning">No tiene permisos para acceder a esta sección.</Alert>;
}

/** Aviso permanente en ambientes que no son producción (QA): evita confundir datos o documentos de prueba. */
export function EnvironmentBanner() {
  const cfg = useQuery({ queryKey: ['auth-config'], queryFn: () => authApi<AuthConfig>('/config'), retry: false, staleTime: Infinity });
  const env = cfg.data?.deploymentEnv;
  const ref = useRef<HTMLDivElement>(null);
  const shown = !!env && env !== 'production';
  // Las pantallas que ocupan todo el alto (la tableta) descuentan el aviso para no quedar con scroll.
  useEffect(() => {
    if (!shown) return;
    document.documentElement.style.setProperty('--env-banner-h', `${ref.current?.offsetHeight ?? 0}px`);
    return () => { document.documentElement.style.removeProperty('--env-banner-h'); };
  }, [shown]);
  if (!shown) return null;
  return (
    <div ref={ref} role="note" className="bg-[var(--color-warning-bg)] px-4 py-1.5 text-center text-sm font-semibold text-[var(--color-warning)]">
      Ambiente {env === 'qa' ? 'QA' : 'de desarrollo'}: datos y documentos de prueba, sin validez.
    </div>
  );
}

const Pending = ({ title }: { title: string }) => (
  <>
    <h1 className="mb-4 text-[1.75rem] text-[var(--color-ink)]">{title}</h1>
    <EmptyState title="Pantalla pendiente">Se implementa en una fase posterior.</EmptyState>
  </>
);

export function App() {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  return (
    <QueryClientProvider client={qc}>
      <EnvironmentBanner />
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            {/* Pública: la abre el QR de las actas, sin iniciar sesión. */}
            <Route path="/verificar" element={<VerifyPage />} />
        <Route path="/tableta" element={<KioskPage />} />
            <Route path="/tableta/marcar" element={<RequireAuth><KioskClaveUnicaPage /></RequireAuth>} />
            <Route path="/verificar/:code" element={<VerifyPage />} />
            {/* Públicas: la ciudadanía no tiene usuario en la plataforma (correo verificado por código). */}
            <Route path="/oirs" element={<OirsLandingPage />} />
            <Route path="/oirs/ingresar" element={<OirsEntryPage />} />
            <Route path="/oirs/consultar" element={<OirsTrackPage />} />
            <Route path="/oirs/privacidad" element={<OirsPrivacyPage />} />
            <Route path="/guia-de-estilo" element={<StyleGuidePage />} />
            <Route element={<RequireAuth><Shell /></RequireAuth>}>
              <Route index element={<Navigate to="/inicio" replace />} />
              <Route path="/inicio" element={<Home />} />
              <Route path="/subrogancias" element={<SubrogationPage />} />
          <Route path="/procedimientos" element={<ProceduresPage />} />
          <Route path="/oirs/bandeja" element={<OirsInboxPage />} />
          <Route path="/oirs/casos/:id" element={<OirsCasePage />} />
          <Route path="/marcaje" element={<MarcajePage />} />
          <Route path="/marcar" element={<MarcarQrPage />} />
          <Route path="/marcaje/administrar" element={<MarcajeAdminPage />} />
          <Route path="/solicitudes" element={<SolicitudesPage />} />
          <Route path="/solicitudes/nueva" element={<NewSolicitudPage />} />
          <Route path="/solicitudes/administrar" element={<SolicitudesAdminPage />} />
          <Route path="/solicitudes/:id" element={<SolicitudDetailPage />} />
              <Route path="/juridica/sumarios" element={<LegalListPage module="juridica_sumarios" />} />
              <Route path="/juridica/recursos" element={<LegalListPage module="juridica_recursos" />} />
              <Route path="/juridica/judicial" element={<LegalListPage module="juridica_judicial" />} />
              <Route path="/juridica/expedientes/:id" element={<LegalCasePage />} />
              <Route path="/juridica/administrar" element={<LegalAdminPage />} />
              <Route path="/establecimiento" element={<RequireRole roles={['ESTABLECIMIENTO']}><SchoolPortalPage /></RequireRole>} />
              <Route path="/pendientes" element={<PendingPage />} />
              <Route path="/equipamiento" element={<Navigate to="/equipamiento/movimientos" replace />} />
              <Route path="/equipamiento/activos" element={<RequireRole roles={READ_ALL}><AssetsPage /></RequireRole>} />
              <Route path="/equipamiento/movimientos" element={<MovementsPage />} />
              <Route path="/equipamiento/movimientos/nuevo" element={<RequireRole roles={TI_STAFF}><NewMovementPage /></RequireRole>} />
              <Route path="/equipamiento/movimientos/:id" element={<MovementDetailPage />} />
              <Route path="/equipamiento/devoluciones" element={<RequireRole roles={TI_STAFF}><ReturnsPage /></RequireRole>} />
              <Route path="/equipamiento/recuperacion" element={<RequireRole roles={[...TI_STAFF, 'GESTION_PERSONAS']}><RecoveryPage /></RequireRole>} />
              <Route path="/equipamiento/cargar-inventario" element={<RequireRole roles={TI_STAFF}><InventoryImportPage /></RequireRole>} />
              <Route path="/permisos" element={<PermitsPage />} />
              <Route path="/permisos/nueva" element={<NewPermitPage />} />
              <Route path="/permisos/:id" element={<PermitDetailPage />} />
              <Route path="/planificacion" element={<PlanningHome />} />
              <Route path="/planificacion/adp-ee" element={<AdpEePage />} />
              <Route path="/planificacion/establecimientos" element={<SchoolsPage />} />
              <Route path="/planificacion/cargar-convenios" element={<AdpImportPage />} />
              <Route path="/planificacion/accesos" element={<GrantsPage />} />
<Route path="/planificacion/calendario" element={<CalendarPage />} />
              <Route path="/planificacion/cargar-catalogos" element={<CatalogImportPage />} />
              <Route path="/planificacion/:code" element={<InstrumentPending />} />
              <Route path="/asistencia" element={<AttendancePage />} />
              <Route path="/asistencia/gdp" element={<AttendanceGdpPage />} />
              <Route path="/asistencia/memo" element={<MemoPage />} />
              <Route path="/presupuesto" element={<CdpListPage />} />
              <Route path="/presupuesto/nueva" element={<CdpFormPage />} />
              <Route path="/presupuesto/solicitudes/:id" element={<CdpDetailPage />} />
              <Route path="/presupuesto/solicitudes/:id/editar" element={<CdpFormPage />} />
              <Route path="/presupuesto/bandeja" element={<RequireRole roles={['PRESUPUESTO', 'ADMIN_PLATAFORMA']}><TrayPage /></RequireRole>} />
              <Route path="/presupuesto/administrar" element={<RequireRole roles={['PRESUPUESTO', 'ADMIN_PLATAFORMA']}><PresupuestoAdminPage /></RequireRole>} />
              <Route path="/mesa-ayuda" element={<TicketsPage />} />
              <Route path="/mesa-ayuda/mi-configuracion" element={<AgentSettingsPage />} />
              <Route path="/mesa-ayuda/informe" element={<TicketReportPage />} />
              <Route path="/mesa-ayuda/nueva" element={<NewTicketPage />} />
              <Route path="/mesa-ayuda/administrar" element={<TicketAdminPage />} />
              <Route path="/mesa-ayuda/:id" element={<TicketDetailPage />} />
              <Route path="/personas/organigrama" element={<RequireRole roles={GDP_ROLES}><OrgChartPage /></RequireRole>} />
              <Route path="/personas" element={<RequireRole roles={GDP_ROLES}><PersonasPage /></RequireRole>} />
              <Route path="/administracion/modulos" element={<RequireRole roles={['ADMIN_PLATAFORMA', 'ADMIN_TI']}><ModulesPage /></RequireRole>} />
              <Route path="/administracion/usuarios" element={<RequireRole roles={['ADMIN_PLATAFORMA', 'ADMIN_TI']}><UsersPage /></RequireRole>} />
              <Route path="/administracion/organigrama" element={<RequireRole roles={GDP_ROLES}><OrgEtlPage /></RequireRole>} />
              <Route path="/auditoria" element={<RequireRole roles={['ADMIN_PLATAFORMA', 'AUDITOR']}><Pending title="Auditoría" /></RequireRole>} />
              <Route path="*" element={<EmptyState title="Página no encontrada" />} />
            </Route>
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
