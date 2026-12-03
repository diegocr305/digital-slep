/**
 * Cliente de API. Con ClaveÚnica la identidad viaja en la cookie de sesión HttpOnly (el frontend no la ve).
 * En modo de desarrollo "dev" se usa la cabecera x-dev-run, que el backend ignora en modo claveunica.
 */
const KEY = 'slep.dev.run';
/** Debe coincidir con CSRF_HEADER / CSRF_VALUE del backend (apps/api/src/app.setup.ts). */
export const CSRF_HEADERS = { 'x-requested-with': 'slep-digital' };

export const devSession = {
  get: () => sessionStorage.getItem(KEY),
  set: (run: string) => sessionStorage.setItem(KEY, run),
  clear: () => sessionStorage.removeItem(KEY),
};

export class ApiError extends Error {
  constructor(public status: number, public body: { code?: string; message?: string; issues?: { path: string; message: string }[] }) {
    super(body?.message ?? `Error ${status}`);
  }
}

async function request<T>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  for (const [k, v] of Object.entries(CSRF_HEADERS)) headers.set(k, v);
  const run = import.meta.env.DEV ? devSession.get() : null;
  if (run) headers.set('x-dev-run', run);
  if (init.json !== undefined) headers.set('content-type', 'application/json');
  const res = await fetch(url, { ...init, headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body, credentials: 'same-origin' });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
  return res.json() as Promise<T>;
}

export const api = <T>(path: string, init?: RequestInit & { json?: unknown }) => request<T>(`/api/v1${path}`, init);
export const authApi = <T>(path: string, init?: RequestInit & { json?: unknown }) => request<T>(`/auth${path}`, init);

export interface Me { id: string; run: string; fullName: string; roles: string[] }
export interface AuthConfig { identityProvider: 'dev' | 'claveunica'; claveunicaEnv: 'sandbox' | 'qa' | 'production' | null }
