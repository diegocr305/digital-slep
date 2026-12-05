import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { ME_FUNC, mockApi, renderApp } from '../../test-utils';
import { NewPermitPage, buildBody } from './NewPermitPage';
import { PermitDetailPage } from './PermitDetailPage';
import { PermitsPage } from './PermitsPage';
import { PersonasPage } from './PersonasPage';

const SHA = 'b'.repeat(64);
const signers = (current: string, signed: string[] = []) => ['SOLICITANTE', 'JEFATURA', 'GDP'].map((role) => ({
  role, roleLabel: { SOLICITANTE: 'Solicitante', JEFATURA: 'Jefatura directa', GDP: 'Gestión de Personas' }[role], name: `Persona ${role}`,
  status: signed.includes(role) ? 'FIRMADO' : 'PENDIENTE', signedAt: signed.includes(role) ? '2026-12-05T12:00:00Z' : null, current: role === current,
}));
const permit = (over: object = {}) => ({
  id: 'p1', kind: 'PERMISO_ADMINISTRATIVO', kindLabel: 'Permiso Administrativo', unit: 'días', status: 'PENDIENTE_SOLICITANTE',
  requester: { id: 'u-f', name: 'Funcionaria Uno', runMasked: '***3-2' }, startDate: '2026-12-14', endDate: '2026-12-14', amount: 1, balanceAtRequest: 6,
  reason: 'Trámites personales', rejection: null, createdAt: '2026-12-05T12:00:00Z',
  document: { id: 'd1', sha256: SHA, verificationCode: 'ABCD-EFGH-JKMN-PQRS', signatureStatus: 'PENDIENTE_FES' },
  signers: signers('SOLICITANTE'), canSign: true, canReject: false, canCancel: true, ...over,
});
const CHAIN = { manager: { fullName: 'Jefe Directo' }, subdirector: null, responsible: { fullName: 'Subdirectora Área' } };
afterEach(() => vi.restoreAllMocks());

describe('buildBody', () => {
  const f = { kind: 'FERIADO_LEGAL', startDate: '', endDate: '', days: '1', dayPart: '', hours: '1', startTime: '', endTime: '', reason: '', exceptionReason: '' } as const;
  it('espera los datos mínimos de cada tipo', () => {
    expect(buildBody({ ...f })).toBeNull();
    expect(buildBody({ ...f, startDate: '2026-12-14' })).toBeNull(); // falta "hasta"
    expect(buildBody({ ...f, startDate: '2026-12-14', endDate: '2026-12-18' })).toMatchObject({ kind: 'FERIADO_LEGAL', endDate: '2026-12-18' });
    expect(buildBody({ ...f, kind: 'PERMISO_ADMINISTRATIVO', startDate: '2026-12-14', days: '0,5', dayPart: 'TARDE' })).toMatchObject({ days: 0.5, dayPart: 'TARDE' });
    expect(buildBody({ ...f, kind: 'PERMISO_COMPENSATORIO', startDate: '2026-12-14', hours: '2,5' })).toMatchObject({ hours: 2.5 });
  });
});

describe('Mis permisos', () => {
  it('muestra la cadena de aprobación, el saldo y las solicitudes', async () => {
    mockApi({
      '/api/v1/me': ME_FUNC,
      '/api/v1/permits/mine': [permit()], '/api/v1/permits/inbox': [], '/api/v1/me/approval-chain': CHAIN,
      '/api/v1/permits/balances': [{ kind: 'PERMISO_ADMINISTRATIVO', year: 2026, unit: 'días', base: 6, used: 1, available: 5 }, { kind: 'FERIADO_LEGAL', year: 2026, unit: 'días', base: null, used: 0, available: null }],
    });
    renderApp(<PermitsPage />);
    expect(await screen.findByText(/Jefe Directo/)).toBeInTheDocument();
    expect(screen.getByText(/Subdirectora Área/)).toBeInTheDocument();
    expect(await screen.findByText('5 días')).toBeInTheDocument();
    expect(screen.getByText('No informado')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Permiso Administrativo' })).toHaveAttribute('href', '/permisos/p1');
  });
  it('avisa si no hay jefatura registrada', async () => {
    mockApi({ '/api/v1/me': ME_FUNC, '/api/v1/permits/mine': [], '/api/v1/permits/inbox': [], '/api/v1/permits/balances': [], '/api/v1/me/approval-chain': { manager: null, subdirector: null, responsible: null } });
    renderApp(<PermitsPage />);
    expect(await screen.findByText(/No tienes una jefatura directa registrada/)).toBeInTheDocument();
  });
});

describe('Nueva solicitud', () => {
  it('calcula con la API, muestra el saldo y bloquea si hay problemas', async () => {
    let issue = true;
    const calls = mockApi({
      '/api/v1/me': ME_FUNC, '/api/v1/me/approval-chain': CHAIN,
      'POST /api/v1/permits/preview': () => ({ body: issue
        ? { computed: { amount: 7, startDate: '2026-12-14', endDate: '2026-12-22', needsException: false, dayPart: null }, issues: [{ code: 'SALDO', message: 'Saldo insuficiente: solicita 7 días y dispone de 5.' }], balance: { kind: 'PERMISO_ADMINISTRATIVO', year: 2026, unit: 'días', base: 6, used: 1, available: 5 } }
        : { computed: { amount: 1, startDate: '2026-12-14', endDate: '2026-12-14', needsException: false, dayPart: null }, issues: [], balance: { kind: 'PERMISO_ADMINISTRATIVO', year: 2026, unit: 'días', base: 6, used: 1, available: 5 } } }),
      'POST /api/v1/permits': () => ({ status: 201, body: { id: 'p9' } }),
    });
    renderApp(<NewPermitPage />);
    fireEvent.change(await screen.findByLabelText('A contar de'), { target: { value: '2026-12-14' } });
    expect(await screen.findByText(/Saldo insuficiente/, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear solicitud y revisar documento' })).toBeDisabled();
    issue = false;
    fireEvent.change(screen.getByLabelText('Cantidad de días'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'Trámite notarial' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crear solicitud y revisar documento' })).toBeEnabled(), { timeout: 3000 });
    expect(await screen.findByText(/quedarían 4/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/permits/preview'))).toBe(true);
  });

  it('exige explicar la excepción de las 48 horas antes de permitir crear', async () => {
    mockApi({
      '/api/v1/me': ME_FUNC, '/api/v1/me/approval-chain': CHAIN,
      // Como el servidor: informa la excepción hasta que la solicitud trae un motivo de al menos 10 caracteres.
      'POST /api/v1/permits/preview': (init?: RequestInit) => {
        const reason = JSON.parse(String(init?.body)).exceptionReason as string | undefined;
        return { body: { computed: { amount: 1, startDate: '2026-12-07', endDate: '2026-12-07', needsException: true, dayPart: null }, issues: reason && reason.length >= 10 ? [] : [{ code: 'EXCEPCION', message: 'x' }], balance: null } };
      },
    });
    renderApp(<NewPermitPage />);
    fireEvent.change(await screen.findByLabelText('A contar de'), { target: { value: '2026-12-07' } });
    const area = await screen.findByLabelText(/Motivo de la excepción/, {}, { timeout: 3000 });
    expect(screen.getByRole('button', { name: 'Crear solicitud y revisar documento' })).toBeDisabled();
    fireEvent.change(area, { target: { value: 'Trámite notarial urgente' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crear solicitud y revisar documento' })).toBeEnabled(), { timeout: 3000 });
  });
});

describe('Detalle de solicitud', () => {
  it('quien debe firmar acepta la declaración y se envía el hash exacto que revisó', async () => {
    const calls = mockApi({
      '/api/v1/me': ME_FUNC, '/api/v1/permits/p1': permit(),
      'POST /api/v1/permits/p1/sign': () => ({ body: permit({ status: 'PENDIENTE_JEFATURA', canSign: false, signers: signers('JEFATURA', ['SOLICITANTE']) }) }),
    });
    renderApp(<PermitDetailPage />, { path: '/permisos/:id', route: '/permisos/p1' });
    const btn = await screen.findByRole('button', { name: 'Firmar y enviar a mi jefatura' });
    expect(btn).toBeDisabled();
    expect(screen.getByText(SHA)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(btn);
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/sign'))).toBeTruthy());
    const sent = JSON.parse(String(calls.find((c) => c.url.endsWith('/sign'))!.init!.body));
    expect(sent).toEqual({ accept: true, documentSha256: SHA });
  });

  it('si la sesión es antigua ofrece volver a ingresar', async () => {
    mockApi({
      '/api/v1/me': ME_FUNC, '/api/v1/permits/p1': permit(),
      'POST /api/v1/permits/p1/sign': () => ({ status: 401, body: { code: 'REAUTH_REQUIRED', message: 'Para firmar debe volver a ingresar.' } }),
    });
    renderApp(<PermitDetailPage />, { path: '/permisos/:id', route: '/permisos/p1' });
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Firmar y enviar a mi jefatura' }));
    expect(await screen.findByRole('link', { name: /Volver a ingresar con ClaveÚnica/ })).toBeInTheDocument();
  });

  it('la jefatura puede rechazar solo con un motivo', async () => {
    const calls = mockApi({
      '/api/v1/me': ME_FUNC,
      '/api/v1/permits/p1': permit({ status: 'PENDIENTE_JEFATURA', canReject: true, signers: signers('JEFATURA', ['SOLICITANTE']), canCancel: false }),
      'POST /api/v1/permits/p1/reject': () => ({ body: permit({ status: 'RECHAZADA', canSign: false, canReject: false }) }),
    });
    renderApp(<PermitDetailPage />, { path: '/permisos/:id', route: '/permisos/p1' });
    fireEvent.click(await screen.findByRole('button', { name: 'Rechazar solicitud…' }));
    const confirm = screen.getByRole('button', { name: 'Confirmar rechazo' });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Motivo del rechazo/), { target: { value: 'Hay cierre de proyecto' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/reject'))!.init!.body))).toEqual({ reason: 'Hay cierre de proyecto' }));
  });

  it('aprobada: ofrece descargar el documento firmado y muestra las firmas', async () => {
    mockApi({
      '/api/v1/me': ME_FUNC,
      '/api/v1/permits/p1': permit({ status: 'APROBADA', canSign: false, canCancel: false, signers: signers('', ['SOLICITANTE', 'JEFATURA', 'GDP']), document: { id: 'd1', sha256: SHA, signedSha256: 'c'.repeat(64), verificationCode: 'ABCD-EFGH-JKMN-PQRS', signatureStatus: 'FIRMA_ELECTRONICA_SIMPLE' } }),
    });
    renderApp(<PermitDetailPage />, { path: '/permisos/:id', route: '/permisos/p1' });
    expect(await screen.findByRole('button', { name: 'Descargar documento firmado' })).toBeInTheDocument();
    expect(screen.getByText(/aprobada con las cuatro firmas/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Firmar/ })).not.toBeInTheDocument();
  });
});

describe('Gestión de Personas', () => {
  const GDP = { id: 'g', run: '1-9', fullName: 'Gestora', roles: ['GESTION_PERSONAS'], authMethod: 'claveunica' };
  it('carga de saldos: la vista previa muestra el resumen y solo sin errores habilita Importar', async () => {
    const calls = mockApi({
      '/api/v1/me': GDP, '/api/v1/permits/all': { total: 0, pageSize: 25, data: [] },
      '/api/v1/personas/balances': { total: 0, pageSize: 25, data: [] },
      'POST /api/v1/personas/balances/import': () => ({ body: {
        dryRun: true, applied: false, summary: { total: 2, validas: 1, errores: 1, saldos: 3 },
        rows: [{ line: 2, run: '12345678-5', fullName: 'María Pérez', errors: [], balances: [{ kind: 'FERIADO_LEGAL', value: 15 }] }, { line: 3, run: '', fullName: '', errors: ['RUN inválido'], balances: [] }],
      } }),
    });
    renderApp(<PersonasPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Saldos' }));
    fireEvent.change(await screen.findByLabelText('Archivo CSV de saldos'), { target: { files: [new File(['run;anio'], 's.csv', { type: 'text/csv' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText(/1 válidas \(3 saldos\), 1 con errores/)).toBeInTheDocument();
    expect(screen.getByText('RUN inválido')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Importar' })).not.toBeInTheDocument();
    await waitFor(() => expect(calls.find((c) => c.url.includes('/balances/import'))?.url).toContain('dryRun=true'));
  });
});
