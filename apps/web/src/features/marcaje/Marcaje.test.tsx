import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, vi } from 'vitest';
import { AuthProvider, LoginPage, RequireAuth } from '../auth/auth';
import { mockApi, renderApp } from '../../test-utils';
import { KioskPage } from './KioskPage';
import { KioskClaveUnicaPage } from './KioskClaveUnicaPage';
import { MarcarQrPage } from './MarcarQrPage';
import { MarcajeAdminPage } from './MarcajeAdminPage';
import { MarcajePage } from './MarcajePage';
import { phoneKey, tokenFromQr } from './phoneKey';
import { QrScanner } from './QrScanner';

const ME = { id: 'u-1', run: '12345678-5', fullName: 'Funcionaria Uno', roles: ['FUNCIONARIO'], authMethod: 'claveunica' };
const GDP = { ...ME, roles: ['GESTION_PERSONAS', 'FUNCIONARIO'] };
const today = (over: object = {}) => ({ day: '2026-12-14', serverNow: '2026-12-14T11:00:00Z', marks: [], next: 'ENTRADA', hasPin: false, pinUpdatedAt: null, ...over });
const body = (c: { init?: RequestInit }) => JSON.parse(String(c.init!.body));
const header = (c: { init?: RequestInit }, k: string) => new Headers(c.init!.headers).get(k);
const TOKEN = 'T'.repeat(43);
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe('Marcar asistencia (celular y computador)', () => {
  it('muestra el estado de hoy y guarda el PIN solo si son 6 dígitos y coinciden', async () => {
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/marcaje/me/today': today({ marks: [{ kind: 'ENTRADA', at: '2026-12-14T11:30:00Z', time: '08:30', channel: 'QR', status: 'VALIDA' }], next: 'SALIDA' }),
      '/api/v1/marcaje/me/marks': { month: '2026-12', days: [{ day: '2026-12-14', entry: { kind: 'ENTRADA', at: '', time: '08:30', channel: 'QR', status: 'VALIDA', geo: 'DENTRO', distanceM: 20, accuracyM: 8 }, exit: { kind: 'SALIDA', at: '', time: '17:40', channel: 'TABLETA', status: 'VALIDA', geo: 'NA', distanceM: null, accuracyM: null } }] },
      'POST /api/v1/marcaje/me/pin': () => ({ body: { ok: true } }),
    });
    renderApp(<MarcajePage />);
    expect(await screen.findByText('08:30')).toBeInTheDocument();
    expect(screen.getByText(/Usted elige si registra una/)).toHaveTextContent('puede marcar más de una vez al día');
    expect(screen.getByText(/Todavía no tiene PIN/)).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Guardar PIN' });
    fireEvent.change(screen.getByLabelText('Nuevo PIN de 6 dígitos'), { target: { value: '48392' } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Nuevo PIN de 6 dígitos'), { target: { value: '483920' } });
    fireEvent.change(screen.getByLabelText('Repita el PIN'), { target: { value: '483921' } });
    expect(screen.getByText('Los PIN no coinciden')).toBeInTheDocument();
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Repita el PIN'), { target: { value: '483920' } });
    fireEvent.click(save);
    expect(await screen.findByText(/PIN guardado/)).toBeInTheDocument();
    expect(body(calls.find((c) => c.method === 'POST')!)).toEqual({ pin: '483920' });
    const month = screen.getByRole('table', { name: 'Mis marcas del mes' });
    expect(within(month).getByText('Dentro del área, a unos 20 m de la sede (precisión ±8 m)')).toBeInTheDocument();
    expect(within(month).getByText('Tableta de la oficina (no usa la ubicación)')).toBeInTheDocument();
  });
});

describe('Marcar con ClaveÚnica en la tableta', () => {
  const qr = { url: 'https://x/marcar?t=1', image: 'data:image/png;base64,AAAA', rotateSeconds: 25, serverNow: '2026-12-14T11:00:00Z', siteName: 'Blanco 937, Valparaíso', deviceName: 'Recepción', pinEnabled: true };
  it('la tableta ofrece el botón de ClaveÚnica sin quitar el QR', async () => {
    localStorage.setItem('slep-tableta', TOKEN);
    mockApi({ '/api/v1/marcaje/kiosk/qr': qr });
    render(<QueryClientProvider client={new QueryClient()}><KioskPage /></QueryClientProvider>);
    const link = await screen.findByRole('link', { name: 'Iniciar sesión con ClaveÚnica' });
    expect(link).toHaveAttribute('href', '/auth/claveunica/login?returnTo=%2Ftableta%2Fmarcar');
    expect(await screen.findByAltText('Código QR para marcar desde el celular')).toBeInTheDocument();
    fireEvent.click(link);
    expect(localStorage.getItem('slep-tableta-cu')).toBeTruthy();
  });
  it('registra la marca con el código de la tableta y cierra la sesión', async () => {
    localStorage.setItem('slep-tableta', TOKEN);
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/marcaje/me/today': today(), 'POST /api/v1/marcaje/mark/tablet': () => ({ body: { name: 'Funcionaria Uno', kind: 'ENTRADA', at: '', time: '08:31', message: 'Entrada registrada a las 08:31.' } }), 'POST /auth/logout': () => ({ body: { redirect: '/login' } }) });
    renderApp(<KioskClaveUnicaPage />, { path: '/tableta/marcar', route: '/tableta/marcar' });
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar entrada' }));
    expect(await screen.findByText(/Entrada registrada a las 08:31/)).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST' && c.url.includes('mark/tablet'))!;
    expect(header(post, 'x-device-token')).toBe(TOKEN);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión ahora' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'));
    vi.unstubAllGlobals();
  });
  it('si la persona cancela, cierra la sesión sin marcar', async () => {
    localStorage.setItem('slep-tableta', TOKEN);
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/marcaje/me/today': today(), 'POST /auth/logout': () => ({ body: { redirect: '/login' } }) });
    renderApp(<KioskClaveUnicaPage />, { path: '/tableta/marcar', route: '/tableta/marcar' });
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar y cerrar sesión' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'));
    expect(calls.some((c) => c.url.includes('mark/tablet'))).toBe(false);
    vi.unstubAllGlobals();
  });
});
describe('Marca por QR', () => {
  const geo = (impl: (ok: PositionCallback, err: PositionErrorCallback) => void) => Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: impl } });
  const open = (route = '/marcar?t=v1.abc.def') => renderApp(<MarcarQrPage />, { path: '/marcar', route });
  it('pide la ubicación solo al marcar y registra la marca con el tipo que corresponde', async () => {
    geo((ok) => ok({ coords: { latitude: -33.0404, longitude: -71.6257, accuracy: 18 } } as GeolocationPosition));
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/marcaje/me/today': today(), 'POST /api/v1/marcaje/mark/qr': () => ({ body: { kind: 'ENTRADA', at: '', time: '08:31', message: 'Entrada registrada a las 08:31.' } }) });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar entrada' }));
    expect(await screen.findByText(/Entrada registrada a las 08:31/)).toBeInTheDocument();
    const sent = body(calls.find((c) => c.method === 'POST')!);
    expect(sent).toMatchObject({ token: 'v1.abc.def', kind: 'ENTRADA', lat: -33.0404, lng: -71.6257, accuracy: 18 });
    expect(sent.phoneKey).toMatch(/^[A-Za-z0-9_-]{22,64}$/);
    expect(sent.phoneKey).toBe(localStorage.getItem('slep.marcaje.celular')); // la misma clave en cada marca
  });
  it('«Cambiar de persona» muestra de quién es la sesión y la cierra para que otra persona escanee el QR', async () => {
    geo((ok) => ok({ coords: { latitude: -33.0404, longitude: -71.6257, accuracy: 18 } } as GeolocationPosition));
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/marcaje/me/today': today(), 'POST /auth/logout': () => ({ body: { redirect: '/login' } }) });
    open();
    expect(await screen.findByText('Funcionaria Uno')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar de persona' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'));
    expect(calls.some((c) => c.method === 'POST' && c.url.includes('/auth/logout'))).toBe(true);
    vi.unstubAllGlobals();
  });
  it('con una sesión de Google dice que debe usar ClaveÚnica y ofrece cerrar la sesión (no el aviso genérico de permisos)', async () => {
    geo((ok) => ok({ coords: { latitude: -33.0404, longitude: -71.6257, accuracy: 18 } } as GeolocationPosition));
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const calls = mockApi({
      '/api/v1/me': { ...ME, authMethod: 'google' }, '/api/v1/marcaje/me/today': today(),
      'POST /api/v1/marcaje/mark/qr': () => ({ status: 403, body: { code: 'METODO_NO_PERMITIDO', message: 'Para marcar use su ClaveÚnica. Cierre esta sesión e ingrese con ClaveÚnica.' } }),
      'POST /auth/logout': () => ({ body: { redirect: '/login' } }),
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar entrada' }));
    expect(await screen.findByText(/Para marcar use su ClaveÚnica/)).toBeInTheDocument();
    expect(screen.queryByText(/No tiene permisos/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión e ingresar con ClaveÚnica' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'));
    expect(calls.some((c) => c.url.includes('/auth/logout'))).toBe(true);
    vi.unstubAllGlobals();
  });
  it('fuera del área muestra el motivo y la distancia, sin registrar', async () => {
    geo((ok) => ok({ coords: { latitude: -33.02, longitude: -71.55, accuracy: 20 } } as GeolocationPosition));
    mockApi({ '/api/v1/me': ME, '/api/v1/marcaje/me/today': today(), 'POST /api/v1/marcaje/mark/qr': () => ({ status: 422, body: { code: 'FUERA_DEL_AREA', message: 'Está fuera del área del Servicio: no se puede registrar la marca desde el celular.', distanceM: 8123 } }) });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar entrada' }));
    expect(await screen.findByText(/Está fuera del área del Servicio.*8\.123 metros/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Marcar entrada' })).toBeInTheDocument(); // puede reintentar
  });
  it('si no da permiso de ubicación, explica qué hacer y no llama al servidor', async () => {
    geo((_ok, err) => err({ code: 1, message: 'denied' } as GeolocationPositionError));
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/marcaje/me/today': today() });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar entrada' }));
    expect(await screen.findByText(/no dio permiso/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
  it('antes de marcar explica el permiso de ubicación: por pedir, activo o bloqueado', async () => {
    const perm = (state: string) => Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: () => Promise.resolve({ state, addEventListener: () => undefined, removeEventListener: () => undefined }) } });
    try {
      perm('prompt');
      mockApi({ '/api/v1/me': ME, '/api/v1/marcaje/me/today': today() });
      const a = open();
      expect(await screen.findByText('Se pedirá su ubicación')).toBeInTheDocument();
      a.unmount();
      perm('granted');
      const b = open();
      expect(await screen.findByText('Permiso de ubicación activo')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Marcar entrada' })).toBeEnabled();
      b.unmount();
      perm('denied');
      open();
      expect(await screen.findByText('La ubicación está bloqueada para este sitio')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Marcar entrada' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Ya lo activé, comprobar de nuevo' })).toBeInTheDocument();
    } finally { delete (navigator as { permissions?: unknown }).permissions; }
  });
  it('ofrece los dos botones: entrada en verde y salida en rojo, y marca lo que la persona elige', async () => {
    const calls = mockApi({ '/api/v1/me': ME, '/api/v1/marcaje/me/today': today({ marks: [{ kind: 'ENTRADA', at: '', time: '08:30', channel: 'QR', status: 'VALIDA' }], next: 'SALIDA' }), 'POST /api/v1/marcaje/mark/qr': () => ({ body: { kind: 'ENTRADA', at: '', time: '08:40', message: 'Entrada registrada a las 08:40.', repeatNotice: 'Ya tenía una entrada registrada hoy a las 08:30 y esta se registró igualmente.' } }) });
    geo((ok) => ok({ coords: { latitude: -33.0404, longitude: -71.6257, accuracy: 18 } } as GeolocationPosition));
    open('/marcar?t=v1.abc.def');
    const entrada = await screen.findByRole('button', { name: 'Marcar entrada' });
    expect(screen.getByRole('button', { name: 'Marcar salida' })).toBeInTheDocument();
    expect(entrada.className).toMatch(/15803d/);
    expect(screen.getByRole('button', { name: 'Marcar salida' }).className).toMatch(/b91c1c/);
    fireEvent.click(entrada); // aunque lo sugerido sea la salida, manda la persona
    expect(await screen.findByText(/Entrada registrada a las 08:40/)).toBeInTheDocument();
    expect(screen.getByText(/Ya tenía una entrada registrada hoy a las 08:30/)).toBeInTheDocument();
    expect(screen.getByText(/rectifíquelo en la justificación/)).toBeInTheDocument();
    expect(body(calls.find((c) => c.url.endsWith('/mark/qr'))!)).toMatchObject({ kind: 'ENTRADA' });
  });
  it('sin código QR avisa que hay que escanear el de la tableta; no depende de lo que ya marcó', async () => {
    mockApi({ '/api/v1/me': ME, '/api/v1/marcaje/me/today': today({ next: null }) });
    open('/marcar');
    expect(await screen.findByText(/Escanee el código QR que muestra la tableta/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Escanear el QR de la tableta' })).toBeInTheDocument();
  });
});

describe('Tableta de la oficina', () => {
  const qr = { url: 'https://x/marcar?t=1', image: 'data:image/png;base64,AAAA', rotateSeconds: 25, serverNow: '2026-12-14T11:00:00Z', siteName: 'Blanco 937, Valparaíso', deviceName: 'Recepción', pinEnabled: true };
  it('se inscribe con el código de la tableta, una sola vez', async () => {
    const calls = mockApi({ '/api/v1/marcaje/kiosk/qr': qr });
    render(<QueryClientProvider client={new QueryClient()}><KioskPage /></QueryClientProvider>);
    const button = screen.getByRole('button', { name: 'Inscribir tableta' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Código de la tableta'), { target: { value: TOKEN } });
    fireEvent.click(button);
    expect(await screen.findByAltText('Código QR para marcar desde el celular')).toBeInTheDocument();
    expect(localStorage.getItem('slep-tableta')).toBe(TOKEN);
    expect(header(calls[0], 'x-device-token')).toBe(TOKEN);
  });
  it('muestra reloj y QR, y marca con RUN y PIN enviando el código de la tableta', async () => {
    localStorage.setItem('slep-tableta', TOKEN);
    const calls = mockApi({ '/api/v1/marcaje/kiosk/qr': qr, 'POST /api/v1/marcaje/kiosk/mark': () => ({ body: { name: 'Funcionaria Uno', kind: 'ENTRADA', at: '', time: '08:31', message: 'Entrada registrada a las 08:31.' } }) });
    render(<QueryClientProvider client={new QueryClient()}><KioskPage /></QueryClientProvider>);
    expect(await screen.findByText('Blanco 937, Valparaíso')).toBeInTheDocument();
    const entrada = screen.getByRole('button', { name: 'Marcar entrada' });
    expect(entrada).toBeDisabled();
    fireEvent.change(screen.getByLabelText('RUN'), { target: { value: '12.345.678-5' } });
    fireEvent.change(screen.getByLabelText('PIN de 6 dígitos'), { target: { value: '48a392b0' } }); // solo dígitos
    expect(screen.getByLabelText('PIN de 6 dígitos')).toHaveValue('483920');
    fireEvent.click(entrada);
    const status = await screen.findByRole('status');
    expect(within(status).getByText('Funcionaria Uno')).toBeInTheDocument();
    expect(within(status).getByText('Entrada registrada a las 08:31.')).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST')!;
    expect(body(post)).toEqual({ run: '12.345.678-5', pin: '483920', kind: 'ENTRADA' });
    expect(header(post, 'x-device-token')).toBe(TOKEN);
    expect(header(post, 'x-requested-with')).toBe('slep-digital');
  });
  it('con el PIN desactivado por Gestión de Personas la tableta solo ofrece el QR', async () => {
    localStorage.setItem('slep-tableta', TOKEN);
    mockApi({ '/api/v1/marcaje/kiosk/qr': { ...qr, pinEnabled: false } });
    render(<QueryClientProvider client={new QueryClient()}><KioskPage /></QueryClientProvider>);
    expect(await screen.findByAltText('Código QR para marcar desde el celular')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByLabelText('PIN de 6 dígitos')).not.toBeInTheDocument());
    expect(screen.getByText(/Escanee el código con la cámara de su celular/)).toBeInTheDocument();
    expect(screen.getByText(/¿No tiene su celular\?/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Iniciar sesión con ClaveÚnica' })).toBeInTheDocument();
  });
  it('un PIN incorrecto muestra el mensaje, limpia el PIN y no cierra nada', async () => {
    localStorage.setItem('slep-tableta', TOKEN);
    mockApi({ '/api/v1/marcaje/kiosk/qr': qr, 'POST /api/v1/marcaje/kiosk/mark': () => ({ status: 401, body: { code: 'CREDENCIALES', message: 'RUN o PIN incorrectos.' } }) });
    render(<QueryClientProvider client={new QueryClient()}><KioskPage /></QueryClientProvider>);
    await screen.findByText('Blanco 937, Valparaíso');
    fireEvent.change(screen.getByLabelText('RUN'), { target: { value: '12.345.678-5' } });
    fireEvent.change(screen.getByLabelText('PIN de 6 dígitos'), { target: { value: '000001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Marcar entrada' }));
    expect(await screen.findByText('RUN o PIN incorrectos.')).toBeInTheDocument();
    expect(screen.getByLabelText('PIN de 6 dígitos')).toHaveValue('');
    expect(localStorage.getItem('slep-tableta')).toBe(TOKEN);
  });
  it('si la tableta fue desactivada, ofrece inscribirla de nuevo', async () => {
    localStorage.setItem('slep-tableta', TOKEN);
    mockApi({ '/api/v1/marcaje/kiosk/qr': () => ({ status: 401, body: { code: 'TABLETA_NO_AUTORIZADA', message: 'Esta tableta no está inscrita o fue desactivada.' } }) });
    render(<QueryClientProvider client={new QueryClient()}><KioskPage /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Volver a inscribir' }));
    expect(await screen.findByRole('button', { name: 'Inscribir tableta' })).toBeInTheDocument();
    expect(localStorage.getItem('slep-tableta')).toBeNull();
  });
});

describe('Administrar marcaje', () => {
  const summary = { date: '2026-12-14', rows: [{ userId: 'u1', name: 'Funcionaria Uno', run: '***678-5', entry: { kind: 'ENTRADA', at: '2026-12-14T11:30:00Z', time: '08:30', channel: 'QR', status: 'VALIDA', geo: 'DENTRO', distanceM: 35, accuracyM: 12 }, exit: undefined, minutes: null, flags: ['Mismo celular que otra persona'] }], withoutEntry: [{ userId: 'u2', name: 'Funcionario Dos' }], rejections: [{ at: '2026-12-14T12:00:00Z', time: '09:00', name: 'Funcionario Dos', code: 'FUERA_DEL_AREA', distanceM: 42110, accuracyM: 15 }], pinFailures: [{ userId: 'u2', name: 'Funcionario Dos', count: 2 }], pinStats: { withPin: 4, initial: 3 }, totals: { people: 1, marks: 1, rejected: 1 } };
  it('lista todas las marcas del día de cada persona, no solo la primera entrada y la última salida', async () => {
    const mk = (id: string, kind: string, time: string) => ({ id, kind, at: `2027-01-01T${time}:00Z`, time, channel: 'TABLETA', status: 'VALIDA', geo: null, distanceM: null, accuracyM: null, phone: null, review: null });
    const all = [mk('m1', 'SALIDA', '11:05'), mk('m2', 'ENTRADA', '11:06'), mk('m3', 'SALIDA', '11:07')];
    const s = { ...summary, rows: [{ userId: 'u9', name: 'Diego Prueba', run: '***623-8', entry: all[1], exit: all[2], all, minutes: 1, flags: [] }] };
    mockApi({ '/api/v1/me': GDP, '/api/v1/marcaje/admin/summary': s });
    renderApp(<MarcajeAdminPage />);
    const table = await screen.findByRole('table', { name: 'Marcas del día' });
    expect(within(table).getByText('3 marcas (1 entrada, 2 salidas)')).toBeInTheDocument();
    const items = within(table).getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual(['Salida 11:05 · Tableta', 'Entrada 11:06 · Tableta', 'Salida 11:07 · Tableta']);
  });  it('muestra las marcas del día con sus avisos y quién no ha marcado', async () => {
    mockApi({ '/api/v1/me': GDP, '/api/v1/marcaje/admin/summary': summary });
    renderApp(<MarcajeAdminPage />);
    const table = await screen.findByRole('table', { name: 'Marcas del día' });
    expect(within(table).getByText('Funcionaria Uno')).toBeInTheDocument();
    expect(within(table).getByText(/08:30 · Celular \(QR\)/)).toBeInTheDocument();
    expect(within(table).getByText('Dentro del área, a unos 35 m de la sede (precisión ±12 m)')).toBeInTheDocument();
    const rej = screen.getByRole('table', { name: 'Intentos rechazados del día' });
    expect(within(rej).getByText('Fuera del área')).toBeInTheDocument();
    expect(within(rej).getByText('42.110 m')).toBeInTheDocument();
    expect(screen.getByText('Intentos rechazados del día (1)')).toBeInTheDocument();
    expect(screen.getByText(/3 de 4 personas con PIN siguen con el/)).toBeInTheDocument();
    expect(screen.getByText(/Funcionario Dos \(2\)/)).toBeInTheDocument();
    expect(within(table).getByText('Mismo celular que otra persona')).toBeInTheDocument();
    expect(document.body).toHaveTextContent(/Sin entrada este día.*Funcionario Dos/);
  });
  it('crea la sede inicial, inscribe una tableta y muestra su código una sola vez', async () => {
    const site = { id: 's1', name: 'Blanco 937, Valparaíso', lat: -33.0404, lng: -71.6257, radiusM: 100, accuracyTolM: 50, maxAccuracyM: 150, minIntervalMin: 5, kioskPinEnabled: true, receiptEmail: true, active: true };
    let sites: object[] = [];
    const calls = mockApi({
      '/api/v1/me': GDP, '/api/v1/marcaje/admin/summary': summary, '/api/v1/marcaje/admin/sites': () => ({ body: sites }), '/api/v1/marcaje/admin/devices': [],
      'POST /api/v1/marcaje/admin/defaults': () => { sites = [site]; return { body: { created: 1 } }; },
      'POST /api/v1/marcaje/admin/devices': () => ({ body: { id: 'd1', token: TOKEN } }),
    });
    renderApp(<MarcajeAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Sede y geocerca' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Crear la sede inicial' }));
    expect(await screen.findByLabelText('Radio de la geocerca (metros)')).toHaveValue(100);
    fireEvent.click(screen.getByRole('tab', { name: 'Tabletas' }));
    fireEvent.change(await screen.findByLabelText('Nombre de la tableta'), { target: { value: 'Recepción' } });
    await waitFor(() => expect(screen.getByLabelText('Sede')).toHaveValue('s1'));
    fireEvent.click(screen.getByRole('button', { name: 'Crear tableta y código' }));
    expect(await screen.findByTestId('device-token')).toHaveTextContent(TOKEN);
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    fireEvent.click(screen.getByRole('button', { name: 'Copiar código' }));
    expect(await screen.findByText('Código copiado.')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(TOKEN);
    expect(body(calls.find((c) => c.url.endsWith('/devices') && c.method === 'POST')!)).toEqual({ siteId: 's1', name: 'Recepción' });
  });
  it('Gestión de Personas revisa una marca observada con motivo y ve el código del celular', async () => {
    const obs = { id: 'm1', kind: 'ENTRADA', at: '2026-12-14T11:30:00Z', time: '08:30', channel: 'QR', status: 'OBSERVADA', geo: 'DENTRO', distanceM: 10, accuracyM: 8, phone: '3F9A21', review: null };
    const summary = { date: '2026-12-14', rows: [{ userId: 'u2', name: 'Funcionario Dos', run: '***678-5', entry: obs, exit: undefined, minutes: null, flags: ['Marca observada (celular registrado por otra persona)', 'Celular 3F9A21 también usado por Funcionaria Uno (entrada 08:12)', 'ALERTA: el celular 3F9A21 marcó por Funcionaria Uno a las 08:12 y por Funcionario Dos a las 08:30 (18 min de diferencia)'] }], withoutEntry: [], rejections: [], pinFailures: [], pinStats: { withPin: 0, initial: 0 }, totals: { people: 1, marks: 1, rejected: 0, pendingReview: 1 } };
    const calls = mockApi({ '/api/v1/me': GDP, '/api/v1/marcaje/admin/summary': summary, 'POST /api/v1/marcaje/admin/marks/m1/review': () => ({ body: { id: 'r1' } }) });
    renderApp(<MarcajeAdminPage />);
    expect(await screen.findByText(/Hay 1 marca\(s\) observada\(s\) por revisar/)).toBeInTheDocument();
    expect(screen.getByText('Celular 3F9A21')).toBeInTheDocument();
    expect(screen.getByText(/Celular 3F9A21 también usado por Funcionaria Uno \(entrada 08:12\)/)).toBeInTheDocument();
    expect(screen.getByText(/ALERTA: el celular 3F9A21/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Revisar entrada' }));
    const save = await screen.findByRole('button', { name: 'Guardar la revisión' });
    expect(save).toBeDisabled(); // pide el motivo
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'Era el celular de su pareja' } });
    fireEvent.change(screen.getByLabelText('Resultado'), { target: { value: 'OBJETADA' } });
    fireEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST')!)).toEqual({ result: 'OBJETADA', reason: 'Era el celular de su pareja' });
  });
  it('el panel de celulares compartidos lista las personas y permite quitar el celular registrado', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const shared = [{ code: '3F9A21', marks: 3, lastAt: '2026-12-14T11:30:00Z', people: [{ userId: 'u1', name: 'Funcionaria Uno', active: true, marks: 2, lastAt: '2026-12-14T11:12:00Z', phoneId: 'p1' }, { userId: 'u2', name: 'Funcionario Dos', active: true, marks: 1, lastAt: '2026-12-14T11:30:00Z', phoneId: null }] }];
    const calls = mockApi({
      '/api/v1/me': GDP, '/api/v1/marcaje/admin/summary': { date: '2026-12-14', rows: [], withoutEntry: [], rejections: [], pinFailures: [], pinStats: { withPin: 0, initial: 0 }, totals: { people: 0, marks: 0, rejected: 0, pendingReview: 0 } },
      '/api/v1/marcaje/admin/phones/shared': shared, 'POST /api/v1/marcaje/admin/phones/p1/remove': () => ({ body: [] }),
    });
    renderApp(<MarcajeAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Celulares compartidos' }));
    expect(await screen.findByRole('heading', { name: /Celular 3F9A21 · 3 marca\(s\)/ })).toBeInTheDocument();
    expect(screen.getByText('Funcionario Dos')).toBeInTheDocument();
    expect(screen.getByText('No lo tiene registrado')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar el celular 3F9A21 de Funcionaria Uno' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/phones/p1/remove'))).toBe(true));
  });
  it('Gestión de Personas activa o apaga el comprobante por correo de cada marca', async () => {
    const site = { id: 's1', name: 'Blanco 937, Valparaíso', lat: -33.0404, lng: -71.6257, radiusM: 100, accuracyTolM: 50, maxAccuracyM: 150, minIntervalMin: 5, kioskPinEnabled: true, receiptEmail: true, active: true };
    const calls = mockApi({
      '/api/v1/me': GDP, '/api/v1/marcaje/admin/summary': { date: '2026-12-14', rows: [], withoutEntry: [], rejections: [], pinFailures: [], pinStats: { withPin: 0, initial: 0 }, totals: { people: 0, marks: 0, rejected: 0 } },
      '/api/v1/marcaje/admin/sites': [site], 'POST /api/v1/marcaje/admin/sites/s1': () => ({ body: { id: 's1' } }),
    });
    renderApp(<MarcajeAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Sede y geocerca' }));
    const box = await screen.findByLabelText('Enviar por correo el comprobante de cada marca');
    expect(box).toBeChecked();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar la sede' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST')!)).toMatchObject({ receiptEmail: false, kioskPinEnabled: true });
  });
  it('la sede guarda su casilla de envío sin mostrar la clave, y se puede agregar una sede nueva', async () => {
    const site = { id: 's1', name: 'Blanco 937, Valparaíso', lat: -33.0404, lng: -71.6257, radiusM: 100, accuracyTolM: 50, maxAccuracyM: 150, minIntervalMin: 5, kioskPinEnabled: true, receiptEmail: true, active: true, mailUser: null, mailFromName: null, mailConfigured: false };
    const calls = mockApi({
      '/api/v1/me': GDP, '/api/v1/marcaje/admin/summary': { date: '2026-12-14', rows: [], withoutEntry: [], rejections: [], pinFailures: [], pinStats: { withPin: 0, initial: 0 }, totals: { people: 0, marks: 0, rejected: 0 } },
      '/api/v1/marcaje/admin/sites': [site], 'POST /api/v1/marcaje/admin/sites/s1': () => ({ body: { id: 's1' } }), 'POST /api/v1/marcaje/admin/sites': () => ({ body: { id: 's2' } }),
    });
    renderApp(<MarcajeAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Sede y geocerca' }));
    const sede = await screen.findByRole('form', { name: 'Sede Blanco 937, Valparaíso' });
    fireEvent.change(within(sede).getByLabelText('Correo de la casilla'), { target: { value: 'asistencia.blanco@slepvalparaiso.cl' } });
    fireEvent.change(within(sede).getByLabelText('Clave de aplicación de Google'), { target: { value: 'abcd efgh ijkl mnop' } });
    expect(within(sede).getByLabelText('Clave de aplicación de Google')).toHaveAttribute('type', 'password');
    fireEvent.click(within(sede).getByRole('button', { name: 'Guardar la sede' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/sites/s1'))).toBe(true));
    expect(body(calls.find((c) => c.url.endsWith('/sites/s1'))!)).toMatchObject({ mailUser: 'asistencia.blanco@slepvalparaiso.cl', mailPass: 'abcd efgh ijkl mnop' });
    // sede nueva: solo nombre y ubicación son obligatorios
    const nueva = screen.getByRole('form', { name: 'Agregar una sede' });
    expect(within(nueva).getByRole('button', { name: 'Agregar la sede' })).toBeDisabled();
    fireEvent.change(within(nueva).getByLabelText('Nombre del establecimiento o sede'), { target: { value: 'Escuela América' } });
    fireEvent.change(within(nueva).getByLabelText('Latitud del punto central'), { target: { value: '-33,05' } });
    fireEvent.change(within(nueva).getByLabelText('Longitud del punto central'), { target: { value: '-71,6' } });
    fireEvent.click(within(nueva).getByRole('button', { name: 'Agregar la sede' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/marcaje/admin/sites'))).toBe(true));
    expect(body(calls.find((c) => c.method === 'POST' && c.url.endsWith('/marcaje/admin/sites'))!)).toEqual({ name: 'Escuela América', lat: -33.05, lng: -71.6, mailUser: null, mailFromName: null });
  });
  it('registra una marca de contingencia con motivo y restablece un PIN', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const calls = mockApi({
      '/api/v1/me': GDP, '/api/v1/marcaje/admin/summary': summary, '/api/v1/marcaje/admin/people': [{ id: 'u2', fullName: 'Funcionario Dos', position: 'Analista' }],
      'POST /api/v1/marcaje/admin/manual': () => ({ body: { id: 'm1' } }), 'POST /api/v1/marcaje/admin/users/u2/pin/reset': () => ({ body: { ok: true } }),
    });
    renderApp(<MarcajeAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Contingencia y PIN' }));
    const form = await screen.findByRole('form', { name: 'Marca de contingencia' });
    fireEvent.change(within(form).getByLabelText('Persona'), { target: { value: 'Dos' } });
    fireEvent.click(await within(form).findByRole('option', { name: /Funcionario Dos/ }));
    const submit = within(form).getByRole('button', { name: 'Registrar la marca' });
    expect(submit).toBeDisabled();
    fireEvent.change(within(form).getByLabelText('Motivo (mínimo 10 caracteres)'), { target: { value: 'Se cayó internet en la tableta' } });
    fireEvent.click(submit);
    expect(await screen.findByText(/Marca de contingencia registrada/)).toBeInTheDocument();
    expect(body(calls.find((c) => c.url.endsWith('/manual'))!)).toMatchObject({ userId: 'u2', kind: 'ENTRADA', time: '08:30', reason: 'Se cayó internet en la tableta' });
  });
});

describe('Ingreso por el QR', () => {
  const Probe = () => { const l = useLocation(); return <p data-testid="where">{l.pathname}{l.search}</p>; };
  const shell = (route: string, el: React.ReactNode) => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[route]}><AuthProvider><Routes><Route path="/marcar" element={<RequireAuth><p>privado</p></RequireAuth>} /><Route path="/login" element={el} /><Route path="/otra" element={<RequireAuth><p>otra</p></RequireAuth>} /></Routes></AuthProvider></MemoryRouter>
    </QueryClientProvider>,
  );
  it('quien llega sin sesión al enlace del QR pasa por el ingreso y vuelve a ese mismo enlace', async () => {
    mockApi({ '/api/v1/me': () => ({ status: 401, body: {} }), '/auth/config': { identityProvider: 'session', loginMethods: ['claveunica', 'google'], claveunicaEnv: 'qa' }, '/auth/notice': { notice: null } });
    shell('/marcar?t=v1.abc.def', <><Probe /><LoginPage /></>);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/login?returnTo=%2Fmarcar%3Ft%3Dv1.abc.def'));
  });
  it('los botones de ingreso conservan el destino', async () => {
    mockApi({ '/api/v1/me': () => ({ status: 401, body: {} }), '/auth/config': { identityProvider: 'session', loginMethods: ['claveunica', 'google'], claveunicaEnv: 'qa' }, '/auth/notice': { notice: null } });
    renderApp(<LoginPage />, { path: '/login', route: '/login?returnTo=%2Fmarcar%3Ft%3Dv1.abc.def' });
    expect(await screen.findByRole('link', { name: 'Continuar con ClaveÚnica' })).toHaveAttribute('href', '/auth/claveunica/login?returnTo=%2Fmarcar%3Ft%3Dv1.abc.def');
    expect(screen.getByRole('link', { name: 'Sign in with Google' })).toHaveAttribute('href', '/auth/google/login?returnTo=%2Fmarcar%3Ft%3Dv1.abc.def');
  });
  it('la tableta vuelve a su pantalla al cerrar la sesión, incluso si el cierre llega como sesión expirada', async () => {
    localStorage.setItem('slep-tableta', TOKEN);
    localStorage.setItem('slep-tableta-cu', String(Date.now()));
    const replace = vi.fn();
    vi.stubGlobal('location', { ...window.location, replace, assign: vi.fn() });
    mockApi({ '/api/v1/me': () => ({ status: 401, body: {} }), '/auth/config': { identityProvider: 'session', loginMethods: ['claveunica', 'google'], claveunicaEnv: 'qa' }, '/auth/notice': { notice: null } });
    renderApp(<LoginPage />, { path: '/login', route: '/login?motivo=sesion_expirada' });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/tableta'));
    expect(localStorage.getItem('slep-tableta-cu')).toBeNull();
    vi.unstubAllGlobals();
  });
  it('un destino que no es interno se ignora', async () => {
    mockApi({ '/api/v1/me': () => ({ status: 401, body: {} }), '/auth/config': { identityProvider: 'session', loginMethods: ['claveunica'], claveunicaEnv: 'qa' }, '/auth/notice': { notice: null } });
    renderApp(<LoginPage />, { path: '/login', route: '/login?returnTo=https%3A%2F%2Fmalo.example%2F' });
    expect(await screen.findByRole('link', { name: 'Iniciar sesión con ClaveÚnica' })).toHaveAttribute('href', '/auth/claveunica/login');
  });
});
beforeEach(() => localStorage.clear());

describe('Celular de confianza y escáner', () => {
  it('la clave del celular se crea una vez y se conserva', () => {
    const k = phoneKey();
    expect(k).toMatch(/^[A-Za-z0-9_-]{22,64}$/);
    expect(phoneKey()).toBe(k);
  });
  it('el escáner solo acepta QR de una tableta de este mismo sitio', () => {
    const o = 'https://digital.slepvalparaiso.gob.cl';
    expect(tokenFromQr(`${o}/marcar?t=v1.abcdefghijk.firma_123`, o)).toBe('v1.abcdefghijk.firma_123');
    expect(tokenFromQr('https://otro-sitio.cl/marcar?t=v1.abcdefghijk.firma', o)).toBeNull();
    expect(tokenFromQr(`${o}/login?t=v1.abcdefghijk.firma`, o)).toBeNull();
    expect(tokenFromQr(`${o}/marcar?t=otra-cosa`, o)).toBeNull();
    expect(tokenFromQr('no es un enlace', o)).toBeNull();
  });
  it('sin acceso a la cámara lo dice y ofrece cerrar', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    const close = vi.fn();
    render(<QrScanner onToken={() => undefined} onClose={close} />);
    expect(await screen.findByText(/no permite usar la cámara/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(close).toHaveBeenCalled();
  });
  it('si la marca queda observada, la persona lo ve con el motivo', async () => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: -33.0404, longitude: -71.6257, accuracy: 10 } } as GeolocationPosition) } });
    mockApi({ '/api/v1/me': ME, '/api/v1/marcaje/me/today': today(), 'POST /api/v1/marcaje/mark/qr': () => ({ body: { kind: 'ENTRADA', at: '', time: '08:31', message: 'Entrada registrada a las 08:31.', phoneRegistered: false, observation: 'Su marca quedó observada: celular distinto al registrado. Gestión de Personas la revisará.' } }) });
    renderApp(<MarcarQrPage />, { path: '/marcar', route: '/marcar?t=v1.abc.def' });
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar entrada' }));
    expect(await screen.findByText('Marca observada')).toBeInTheDocument();
    expect(screen.getByText(/celular distinto al registrado/)).toBeInTheDocument();
  });
  it('en «Marcar asistencia» ve sus celulares, sabe cuál es este y registra este celular con un nombre', async () => {
    const key = phoneKey();
    const calls = mockApi({
      '/api/v1/me': ME, '/api/v1/marcaje/me/today': today(), '/api/v1/marcaje/me/marks': { month: '2026-12', days: [] },
      '/api/v1/marcaje/me/phones': { phones: [{ id: 'p1', name: 'Mi Samsung', createdAt: '2026-12-10T12:00:00Z', lastUsedAt: '2026-12-14T11:30:00Z', current: false }], max: 2, currentRegistered: false },
      'POST /api/v1/marcaje/me/phones': () => ({ body: { phones: [{ id: 'p1', name: 'Mi Samsung', createdAt: '', lastUsedAt: null, current: false }, { id: 'p2', name: 'Celular de reemplazo', createdAt: '', lastUsedAt: null, current: true }], max: 2, currentRegistered: true } }),
    });
    renderApp(<MarcajePage />);
    const list = await screen.findByRole('list', { name: 'Celulares registrados' });
    expect(within(list).getByText('Mi Samsung')).toBeInTheDocument();
    expect(header(calls.find((c) => c.url.endsWith('/me/phones'))!, 'x-phone-key')).toBe(key);
    expect(screen.getByRole('button', { name: 'Escanear el QR de la tableta' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nombre para este celular'), { target: { value: 'Celular de reemplazo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar este celular' }));
    expect(await screen.findByText('Celular guardado.')).toBeInTheDocument();
    expect(body(calls.find((c) => c.method === 'POST' && c.url.endsWith('/me/phones'))!)).toEqual({ key, name: 'Celular de reemplazo' });
    expect(screen.getByText('Este celular')).toBeInTheDocument();
  });
  it('Gestión de Personas ve y quita los celulares de una persona', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const calls = mockApi({
      '/api/v1/me': GDP, '/api/v1/marcaje/admin/summary': { date: '2026-12-14', rows: [], withoutEntry: [], rejections: [], pinFailures: [], pinStats: { withPin: 0, initial: 0 }, totals: { people: 0, marks: 0, rejected: 0 } },
      '/api/v1/marcaje/admin/people': [{ id: 'u2', fullName: 'Funcionario Dos', position: 'Analista' }],
      '/api/v1/marcaje/admin/users/u2/phones': [{ id: 'p9', name: 'Mi Samsung', createdAt: '2026-12-10T12:00:00Z', lastUsedAt: null, current: false }],
      'POST /api/v1/marcaje/admin/phones/p9/remove': () => ({ body: [] }),
    });
    renderApp(<MarcajeAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Contingencia y PIN' }));
    expect(await screen.findByText('Celulares registrados de una persona')).toBeInTheDocument();
    const inputs = screen.getAllByLabelText('Persona');
    fireEvent.change(inputs[inputs.length - 1], { target: { value: 'Dos' } });
    fireEvent.click(await screen.findByRole('option', { name: /Funcionario Dos/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar Mi Samsung' }));
    expect(await screen.findByText(/Celular quitado/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/phones/p9/remove'))).toBe(true);
  });
});