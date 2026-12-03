import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ReactNode, createContext, useContext } from 'react';
import { Navigate } from 'react-router-dom';
import { Button, FormField } from '../../components/ui';
import { Me, api, devSession } from '../../lib/api';
import { useState } from 'react';

const Ctx = createContext<{ me: Me | null; loading: boolean; logout: () => void }>({ me: null, loading: true, logout: () => {} });
export const useMe = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me'), retry: false });
  const logout = () => {
    devSession.clear();
    qc.clear();
    window.location.assign('/login');
  };
  return <Ctx.Provider value={{ me: q.data ?? null, loading: q.isLoading, logout }}>{children}</Ctx.Provider>;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { me, loading } = useMe();
  if (loading) return <p role="status" className="p-6">Cargando…</p>;
  return me ? <>{children}</> : <Navigate to="/login" replace />;
}

export function LoginPage() {
  const [run, setRun] = useState('');
  return (
    <main className="mx-auto mt-16 max-w-md rounded-[var(--radius)] bg-white p-6 shadow-[var(--shadow-card)]">
      <h1 className="mb-1 text-2xl font-bold text-[var(--color-ink)]">Ingreso a SLEP Digital</h1>
      <p className="mb-4 text-[var(--color-muted)]">El ingreso oficial con ClaveÚnica está pendiente de integración (Fase D).</p>
      <Button disabled className="mb-6 w-full">Ingresar con ClaveÚnica (pendiente)</Button>
      {import.meta.env.DEV && (
        <form
          aria-label="Ingreso simulado de desarrollo"
          className="border-t border-[var(--color-border)] pt-4"
          onSubmit={(e) => { e.preventDefault(); devSession.set(run); window.location.assign('/inicio'); }}
        >
          <p className="mb-2 text-sm font-semibold text-[var(--color-warning)]">Solo desarrollo: identidad simulada</p>
          <FormField label="RUN de usuario de prueba" value={run} onChange={(e) => setRun(e.target.value)} hint="Ej.: 10000001-6 (administrador ficticio del seed)" />
          <Button type="submit" variant="secondary">Ingresar (simulado)</Button>
        </form>
      )}
    </main>
  );
}
