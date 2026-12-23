import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ReactNode, createContext, useContext, useEffect, useState } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Alert, AppFooter, BrandLogo, Button, FormField, TopStripe } from '../../components/ui';
import { AuthConfig, Me, api, authApi, devSession } from '../../lib/api';
import { usePageMeta } from '../../lib/seo';
import { clearKioskCu, kioskCuPending } from '../marcaje/kioskCu';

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
  const here = useLocation();
  if (loading) return <p role="status" className="p-6">Cargando…</p>;
  // Quien llega por un enlace profundo (por ejemplo, el QR de marcaje) vuelve ahí después de ingresar.
  const back = here.pathname !== '/' && here.pathname !== '/inicio' ? `${here.pathname}${here.search}` : '';
  return me ? <>{children}</> : <Navigate to={back ? `/login?returnTo=${encodeURIComponent(back)}` : '/login'} replace />;
}

const NOTICES: Record<string, string> = {
  no_autorizado: 'Tu identidad fue validada con ClaveÚnica, pero no estás habilitado en SLEP Digital. Si corresponde, solicita acceso al Área de Tecnología e Informática.',
  no_autorizado_google: 'Tu cuenta de Google fue validada, pero su correo no corresponde a ninguna persona habilitada en SLEP Digital. Si corresponde, solicita acceso al Área de Tecnología e Informática.',
  correo_repetido: 'Tu correo está asociado a más de una persona habilitada en SLEP Digital, por lo que no es posible identificarte con Google. Ingresa con ClaveÚnica o pide al Área de Tecnología e Informática que corrija el registro.',
  estado_invalido: 'La solicitud de ingreso expiró o no es válida. Inicia sesión nuevamente.',
  error_claveunica: 'No fue posible completar el ingreso con ClaveÚnica. Intenta nuevamente en unos minutos.',
  error_google: 'No fue posible completar el ingreso con Google. Intenta nuevamente en unos minutos.',
  dominio_no_permitido: 'Debes ingresar con tu cuenta institucional del Servicio Local (no con una cuenta personal).',
  cancelado: 'El ingreso fue cancelado.',
  sesion_expirada: 'Tu sesión expiró o fue cerrada. Inicia sesión nuevamente para continuar.',
};

/**
 * Botón OFICIAL de ClaveÚnica (V 2.1 de la guía de Gobierno Digital, 23-11-2026): estilos cu.css sin modificar y marcado de la sección 06. Sin estilos en línea.
 * - ClaveÚnica es el único método: texto "Iniciar sesión", aria-label "Iniciar sesión con ClaveÚnica".
 * - Hay más métodos de ingreso: texto "ClaveÚnica", aria-label "Continuar con ClaveÚnica".
 * Enlace de navegación a pantalla completa: sin iframe ni popup (requisito de certificación).
 */
export function ClaveUnicaButton({ only = true, returnTo, onClick }: { only?: boolean; returnTo?: string; onClick?: () => void }) {
  return (
    <a className="btn-cu btn-m rounded-middle" href={withReturn('/auth/claveunica/login', returnTo)} onClick={onClick} aria-label={only ? 'Iniciar sesión con ClaveÚnica' : 'Continuar con ClaveÚnica'}>
      <span className="cl-claveunica" aria-hidden="true"></span>
      <span className="texto" aria-hidden="true">{only ? 'Iniciar sesión' : 'ClaveÚnica'}</span>
    </a>
  );
}

/**
 * Botón OFICIAL "Sign in with Google" (recurso pre-aprobado de Google, sin modificar; tema claro, rectangular).
 * Escalado al alto del botón ClaveÚnica (48 px) conservando la proporción: misma prominencia que el otro método.
 */
export function GoogleButton({ returnTo }: { returnTo?: string }) {
  return (
    <a href={withReturn('/auth/google/login', returnTo)} className="inline-block rounded-[4px] focus-visible:outline-4" aria-label="Sign in with Google" lang="en">
      <img src="/google/signin-light.svg" alt="" width={216} height={48} className="block h-12 w-auto" />
    </a>
  );
}
/** Solo rutas internas: evita enviar a otro sitio después de ingresar. */
const safeBack = (v: string | null) => (v && /^\/(?![\/\\])[\w\-\/.?=&%]{0,400}$/.test(v) ? v : undefined);
const withReturn = (base: string, returnTo?: string) => (returnTo ? `${base}?returnTo=${encodeURIComponent(returnTo)}` : base);
export function LoginPage() {
  const returnTo = safeBack(useSearchParams()[0].get('returnTo'));
  usePageMeta('Ingresar', '/login', 'Ingreso a SLEP Digital, la plataforma institucional del Servicio Local de Educación Pública Valparaíso, con ClaveÚnica o cuenta institucional.');
  const [run, setRun] = useState('');
  const cfg = useQuery({ queryKey: ['auth-config'], queryFn: () => authApi<AuthConfig>('/config'), retry: false });
  const notice = useQuery({ queryKey: ['auth-notice'], queryFn: () => authApi<{ notice: string | null }>('/notice'), retry: false, staleTime: Infinity });
  const devMode = import.meta.env.DEV && cfg.data?.identityProvider === 'dev';
  const methods = cfg.data?.identityProvider === 'session' ? cfg.data.loginMethods : [];
  const expired = new URLSearchParams(window.location.search).get('motivo') === 'sesion_expirada';
  const message = notice.data?.notice ? NOTICES[notice.data.notice] : expired ? NOTICES.sesion_expirada : null;
  // Tableta de la oficina: tras terminar con ClaveÚnica (o cerrar su sesión) vuelve sola a la pantalla de la tableta.
  const fromKiosk = kioskCuPending();
  useEffect(() => { if (fromKiosk && notice.isSuccess && !notice.data?.notice && !expired) { clearKioskCu(); window.location.replace('/tableta'); } }, [fromKiosk, notice.isSuccess, notice.data, expired]);
  return (
    <div className="flex min-h-screen flex-col bg-[#eef1f6]">
      <TopStripe />
      <main id="contenido" className="flex flex-1 flex-col items-center px-4 pt-14">
        <section className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-[0_8px_30px_rgba(24,37,89,0.18)]">
          <div className="border-b-4 border-[#e4332c] bg-[#1b2559] px-6 py-8 text-center text-white">
            <BrandLogo className="mx-auto h-14" />
            <h1 className="mt-6 font-sans text-3xl font-bold">SLEP Digital</h1>
            <p className="mt-1 text-sm text-white/80">Plataforma institucional de gestión</p>
          </div>
          <div className="p-6">
            {message && <Alert tone="warning" title="Sesión finalizada">{message}</Alert>}
            {fromKiosk && message && <p className="mb-4 text-center"><a className="underline" href="/tableta" onClick={() => clearKioskCu()}>Volver a la pantalla de la tableta</a></p>}
            <h2 className="text-center text-lg font-bold text-[var(--color-ink)]">Inicie sesión con su cuenta institucional</h2>
            <p className="mb-5 mt-1 text-center text-sm text-[var(--color-muted)]">El sistema reconoce su perfil automáticamente según su identidad.</p>
            {methods.length > 0 && (
              <div className="flex flex-col items-center gap-3">
                {methods.includes('claveunica') && <ClaveUnicaButton only={methods.length === 1} returnTo={returnTo} />}
                {methods.includes('google') && <GoogleButton returnTo={returnTo} />}
                {methods.includes('google') && <p className="text-center text-sm text-[var(--color-muted)]">Con Google, use su cuenta institucional @slepvalparaiso.cl.</p>}
                {cfg.data?.claveunicaEnv && cfg.data.claveunicaEnv !== 'production' && (
                  <p className="text-center text-sm text-[var(--color-muted)]">Ambiente de pruebas de ClaveÚnica ({cfg.data.claveunicaEnv}).</p>
                )}
              </div>
            )}
            {devMode && (
              <form aria-label="Ingreso simulado de desarrollo" className="mt-4 border-t border-[var(--color-border)] pt-4"
                onSubmit={(e) => { e.preventDefault(); devSession.set(run); window.location.assign('/inicio'); }}>
                <p className="mb-2 text-sm font-semibold text-[var(--color-warning)]">Solo desarrollo: identidad simulada (ClaveÚnica desactivada)</p>
                <FormField label="RUN de usuario de prueba" value={run} onChange={(e) => setRun(e.target.value)} hint="Ej.: 10000001-6 (administradora ficticia del seed)" />
                <Button type="submit" variant="secondary">Ingresar (simulado)</Button>
              </form>
            )}
          </div>
        </section>
        <p className="mt-6 text-center text-xs text-[var(--color-muted)]">© {new Date().getFullYear()} Servicio Local de Educación Pública Valparaíso. Todos los derechos reservados.</p>
      </main>
      <AppFooter />
    </div>
  );
}