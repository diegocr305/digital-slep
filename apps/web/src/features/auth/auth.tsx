import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ReactNode, createContext, useContext, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Button, FormField } from '../../components/ui';
import { AuthConfig, Me, api, authApi, devSession } from '../../lib/api';

const Ctx = createContext<{ me: Me | null; loading: boolean; logout: () => void }>({ me: null, loading: true, logout: () => {} });
export const useMe = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me'), retry: false });

  /** Cierre de sesión: destruye la sesión propia y luego navega (pantalla completa) al logout oficial de ClaveÚnica. */
  const logout = async () => {
    devSession.clear();
    let redirect = '/login';
    try {
      redirect = (await authApi<{ redirect: string }>('/logout', { method: 'POST' })).redirect;
    } finally {
      qc.clear();
      window.location.assign(redirect);
    }
  };
  return <Ctx.Provider value={{ me: q.data ?? null, loading: q.isLoading, logout }}>{children}</Ctx.Provider>;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { me, loading } = useMe();
  if (loading) return <p role="status" className="p-6">Cargando…</p>;
  return me ? <>{children}</> : <Navigate to="/login" replace />;
}

const NOTICES: Record<string, string> = {
  no_autorizado: 'Tu identidad fue validada con ClaveÚnica, pero no estás habilitado en SLEP Digital. Si corresponde, solicita acceso al Área de Tecnología e Informática.',
  estado_invalido: 'La solicitud de ingreso expiró o no es válida. Inicia sesión nuevamente.',
  error_claveunica: 'No fue posible completar el ingreso con ClaveÚnica. Intenta nuevamente en unos minutos.',
  error_google: 'No fue posible completar el ingreso con Google. Intenta nuevamente en unos minutos.',
  dominio_no_permitido: 'Debes ingresar con tu cuenta institucional del Servicio Local (no con una cuenta personal).',
  cancelado: 'El ingreso fue cancelado.',
};

/**
 * Botón OFICIAL de ClaveÚnica (estilos cu.css sin modificar, ícono cu-blanco.svg). Lineamientos Botón ClaveÚnica, p. 2:
 * - ClaveÚnica es el único método: texto "Iniciar sesión", aria-label "Iniciar sesión con ClaveÚnica".
 * - Hay más métodos de ingreso: texto "ClaveÚnica", aria-label "Continuar con ClaveÚnica".
 * Enlace de navegación a pantalla completa: sin iframe ni popup (requisito de certificación).
 */
export function ClaveUnicaButton({ only = true }: { only?: boolean }) {
  return (
    <a className="btn-cu btn-m btn-color-estandar rounded-middle" href="/auth/claveunica/login" aria-label={only ? 'Iniciar sesión con ClaveÚnica' : 'Continuar con ClaveÚnica'}>
      <span className="cl-claveunica" aria-hidden="true"></span>
      <span className="text" aria-hidden="true">{only ? 'Iniciar sesión' : 'ClaveÚnica'}</span>
    </a>
  );
}

/**
 * Botón OFICIAL "Sign in with Google" (recurso pre-aprobado de Google, sin modificar; tema claro, rectangular).
 * Escalado al alto del botón ClaveÚnica (48 px) conservando la proporción: misma prominencia que el otro método.
 */
export function GoogleButton() {
  return (
    <a href="/auth/google/login" className="inline-block rounded-[4px] focus-visible:outline-4" aria-label="Sign in with Google" lang="en">
      <img src="/google/signin-light.svg" alt="" width={216} height={48} className="block h-12 w-auto" />
    </a>
  );
}
export function LoginPage() {
  const [run, setRun] = useState('');
  const cfg = useQuery({ queryKey: ['auth-config'], queryFn: () => authApi<AuthConfig>('/config'), retry: false });
  const notice = useQuery({ queryKey: ['auth-notice'], queryFn: () => authApi<{ notice: string | null }>('/notice'), retry: false, staleTime: Infinity });
  const devMode = import.meta.env.DEV && cfg.data?.identityProvider === 'dev';
  const methods = cfg.data?.identityProvider === 'session' ? cfg.data.loginMethods : [];
  const message = notice.data?.notice ? NOTICES[notice.data.notice] : null;

  return (
    <main className="mx-auto mt-16 max-w-md rounded-[var(--radius)] bg-white p-6 shadow-[var(--shadow-card)]">
      <img src="/logos/slep-valparaiso.png" alt="Servicio Local de Educación Pública Valparaíso | Juan Fernández" className="mb-6 h-14" />
      <h1 className="mb-1 text-2xl font-bold text-[var(--color-ink)]">Ingreso a SLEP Digital</h1>
      <p className="mb-5 text-[var(--color-muted)]">Plataforma institucional para funcionarios del Servicio Local de Educación Pública de Valparaíso.</p>

      {message && <p role="alert" className="mb-4 rounded border border-[var(--color-warning)] bg-[#fff3d6] p-3 text-sm">{message}</p>}

      {methods.length > 0 && (
        <div className="flex flex-col items-start gap-3">
          {methods.includes('claveunica') && <ClaveUnicaButton only={methods.length === 1} />}
          {methods.includes('google') && <GoogleButton />}
          {methods.includes('google') && <p className="text-sm text-[var(--color-muted)]">Con Google, usa tu cuenta institucional del Servicio Local.</p>}
          {cfg.data?.claveunicaEnv && cfg.data.claveunicaEnv !== 'production' && (
            <p className="text-sm text-[var(--color-muted)]">Ambiente de pruebas de ClaveÚnica ({cfg.data.claveunicaEnv}).</p>
          )}
        </div>
      )}
      {devMode && (
        <form aria-label="Ingreso simulado de desarrollo" className="border-t border-[var(--color-border)] pt-4"
          onSubmit={(e) => { e.preventDefault(); devSession.set(run); window.location.assign('/inicio'); }}>
          <p className="mb-2 text-sm font-semibold text-[var(--color-warning)]">Solo desarrollo: identidad simulada (ClaveÚnica desactivada)</p>
          <FormField label="RUN de usuario de prueba" value={run} onChange={(e) => setRun(e.target.value)} hint="Ej.: 10000001-6 (administradora ficticia del seed)" />
          <Button type="submit" variant="secondary">Ingresar (simulado)</Button>
        </form>
      )}
    </main>
  );
}
