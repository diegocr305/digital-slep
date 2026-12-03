/** Cliente de API. En desarrollo la identidad simulada viaja en x-dev-run; en producción será la cookie de sesión. */
const KEY = 'slep.dev.run';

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

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const run = import.meta.env.DEV ? devSession.get() : null;
  if (run) headers.set('x-dev-run', run);
  if (init.json !== undefined) headers.set('content-type', 'application/json');
  const res = await fetch(`/api/v1${path}`, { ...init, headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body, credentials: 'same-origin' });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
  return res.json() as Promise<T>;
}

export interface Me { id: string; run: string; fullName: string; roles: string[] }
