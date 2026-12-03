import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import { AuthProvider } from './features/auth/auth';

type Handler = (init?: RequestInit) => { status?: number; body: unknown };

/** Simula la API: cada clave es "MÉTODO /ruta" (sin query) o "/ruta" para GET. */
export function mockApi(routes: Record<string, Handler | unknown>) {
  const calls: { method: string; url: string; init?: RequestInit }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ method, url, init });
    const path = url.split('?')[0];
    const route = routes[`${method} ${path}`] ?? (method === 'GET' ? routes[path] : undefined);
    if (route === undefined) return new Response(JSON.stringify({ message: `sin mock: ${method} ${url}` }), { status: 404 });
    const r = typeof route === 'function' ? (route as Handler)(init) : { body: route };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  });
  return calls;
}

export function renderApp(ui: ReactNode, { path = '/', route = '/' }: { path?: string; route?: string } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>
        <AuthProvider>
          <Routes><Route path={path} element={ui} /></Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

export const ME_TI = { id: 'u-ti', run: '10000002-4', fullName: 'Operador TI', roles: ['OPERADOR_TI', 'ADMIN_TI'], authMethod: 'claveunica' };
export const ME_FUNC = { id: 'u-f', run: '10000003-2', fullName: 'Funcionaria Uno', roles: ['FUNCIONARIO'], authMethod: 'claveunica' };
