import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactNode, useState } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { AppHeader, EmptyState, Sidebar } from '../components/ui';
import { AssetsPage } from '../features/assets/AssetsPage';
import { AuthProvider, LoginPage, RequireAuth, useMe } from '../features/auth/auth';
import { MovementsPage } from '../features/movements/MovementsPage';
import { NewMovementPage } from '../features/movements/NewMovementPage';

const NAV = [
  { to: '/inicio', label: 'Inicio' },
  { to: '/equipamiento', label: 'Equipamiento' },
  { to: '/equipamiento/activos', label: 'Activos' },
  { to: '/equipamiento/movimientos', label: 'Movimientos y actas' },
  { to: '/equipamiento/devoluciones', label: 'Devoluciones' },
  { to: '/administracion/usuarios', label: 'Administración' },
  { to: '/auditoria', label: 'Auditoría' },
];

function Shell() {
  const { me, logout } = useMe();
  const [open, setOpen] = useState(false);
  return (
    <>
      <a href="#contenido" className="skip-link">Saltar al contenido</a>
      <AppHeader userName={me?.fullName} onLogout={logout} onMenu={() => setOpen(!open)} />
      <div className="flex flex-col gap-4 p-4 md:flex-row">
        <Sidebar items={NAV} open={open} onClose={() => setOpen(false)} />
        <main id="contenido" className="min-w-0 flex-1"><Outlet /></main>
      </div>
    </>
  );
}

const Pending = ({ title }: { title: string }): ReactNode => (
  <>
    <h1 className="mb-4 text-2xl font-bold text-[var(--color-ink)]">{title}</h1>
    <EmptyState title="Pantalla pendiente">Se implementa en una fase posterior.</EmptyState>
  </>
);

export function App() {
  const [qc] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<RequireAuth><Shell /></RequireAuth>}>
              <Route index element={<Navigate to="/inicio" replace />} />
              <Route path="/inicio" element={<Pending title="Inicio" />} />
              <Route path="/equipamiento" element={<Navigate to="/equipamiento/activos" replace />} />
              <Route path="/equipamiento/activos" element={<AssetsPage />} />
              <Route path="/equipamiento/movimientos" element={<MovementsPage />} />
              <Route path="/equipamiento/movimientos/nuevo" element={<NewMovementPage />} />
              <Route path="/equipamiento/devoluciones" element={<Pending title="Devoluciones" />} />
              <Route path="/administracion/usuarios" element={<Pending title="Usuarios" />} />
              <Route path="/auditoria" element={<Pending title="Auditoría" />} />
            </Route>
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
