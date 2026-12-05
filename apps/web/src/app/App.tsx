import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { ReactNode, useState } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { Alert, AppFooter, AppHeader, EmptyState, IconName, Sidebar } from '../components/ui';
import { OrgEtlPage } from '../features/admin/OrgEtlPage';
import { UsersPage } from '../features/admin/UsersPage';
import { StyleGuidePage } from '../features/design/StyleGuidePage';
import { AssetsPage } from '../features/assets/AssetsPage';
import { AuthProvider, LoginPage, RequireAuth, useMe } from '../features/auth/auth';
import { HomePage } from '../features/home/HomePage';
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

/** Menú según rol. La autorización real la hace el servidor; esto solo evita mostrar opciones no disponibles. */
const NAV: { to: string; label: string; icon: IconName; roles?: string[] }[] = [
  { to: '/inicio', label: 'Inicio', icon: 'home' },
  { to: '/equipamiento/activos', label: 'Activos', icon: 'laptop', roles: READ_ALL },
  { to: '/equipamiento/movimientos', label: 'Movimientos y actas', icon: 'assignment' },
  { to: '/equipamiento/devoluciones', label: 'Devoluciones', icon: 'swap', roles: TI_STAFF },
  { to: '/permisos', label: 'Permisos y feriados', icon: 'event' },
  { to: '/personas', label: 'Gestión de Personas', icon: 'people', roles: GDP_ROLES },
  { to: '/administracion/usuarios', label: 'Usuarios', icon: 'person', roles: ['ADMIN_PLATAFORMA'] },
  { to: '/administracion/organigrama', label: 'Cargar organigrama', icon: 'upload', roles: GDP_ROLES },
  { to: '/auditoria', label: 'Auditoría', icon: 'history', roles: ['ADMIN_PLATAFORMA', 'AUDITOR'] },
];
function Shell() {
  const { me, logout } = useMe();
  const [open, setOpen] = useState(false);
  const items = NAV.filter((n) => !n.roles || hasAny(me, n.roles));
  // La campana avisa cuántas solicitudes esperan la firma de la persona conectada.
  const inbox = useQuery({ queryKey: ['permits', 'inbox'], queryFn: () => api<unknown[]>('/permits/inbox'), retry: false, refetchInterval: 120_000 });
  return (
    <>
      <a href="#contenido" className="skip-link">Saltar al contenido</a>
      <AppHeader userName={me?.fullName} onLogout={logout} onMenu={() => setOpen(!open)} notifications={inbox.data?.length ?? 0} />
      <div className="flex flex-col md:flex-row">
        <Sidebar items={items} open={open} onClose={() => setOpen(false)} />
        <main id="contenido" className="min-w-0 flex-1 p-4 md:p-6"><Outlet /></main>
      </div>
      <AppFooter />
    </>
  );
}
function RequireRole({ roles, children }: { roles: string[]; children: ReactNode }) {
  const { me } = useMe();
  return hasAny(me, roles) ? <>{children}</> : <Alert tone="warning">No tiene permisos para acceder a esta sección.</Alert>;
}

/** Aviso permanente en ambientes que no son producción (QA): evita confundir datos o documentos de prueba. */
export function EnvironmentBanner() {
  const cfg = useQuery({ queryKey: ['auth-config'], queryFn: () => authApi<AuthConfig>('/config'), retry: false, staleTime: Infinity });
  const env = cfg.data?.deploymentEnv;
  if (!env || env === 'production') return null;
  return (
    <div role="note" className="bg-[var(--color-warning-bg)] px-4 py-1.5 text-center text-sm font-semibold text-[var(--color-warning)]">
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
            <Route path="/verificar/:code" element={<VerifyPage />} />
            <Route path="/guia-de-estilo" element={<StyleGuidePage />} />
            <Route element={<RequireAuth><Shell /></RequireAuth>}>
              <Route index element={<Navigate to="/inicio" replace />} />
              <Route path="/inicio" element={<HomePage />} />
              <Route path="/equipamiento" element={<Navigate to="/equipamiento/movimientos" replace />} />
              <Route path="/equipamiento/activos" element={<RequireRole roles={READ_ALL}><AssetsPage /></RequireRole>} />
              <Route path="/equipamiento/movimientos" element={<MovementsPage />} />
              <Route path="/equipamiento/movimientos/nuevo" element={<RequireRole roles={TI_STAFF}><NewMovementPage /></RequireRole>} />
              <Route path="/equipamiento/movimientos/:id" element={<MovementDetailPage />} />
              <Route path="/equipamiento/devoluciones" element={<RequireRole roles={TI_STAFF}><ReturnsPage /></RequireRole>} />
              <Route path="/permisos" element={<PermitsPage />} />
              <Route path="/permisos/nueva" element={<NewPermitPage />} />
              <Route path="/permisos/:id" element={<PermitDetailPage />} />
              <Route path="/personas" element={<RequireRole roles={GDP_ROLES}><PersonasPage /></RequireRole>} />
              <Route path="/administracion/usuarios" element={<RequireRole roles={['ADMIN_PLATAFORMA']}><UsersPage /></RequireRole>} />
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
