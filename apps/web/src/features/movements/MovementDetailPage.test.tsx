import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { ME_FUNC, ME_TI, mockApi, renderApp } from '../../test-utils';
import { MovementDetailPage } from './MovementDetailPage';

const SHA = 'a'.repeat(64);
const doc = (over: object = {}) => ({ id: 'd1', version: 1, status: 'FINAL', signatureStatus: 'PENDIENTE_FIRMA_MANUSCRITA', originalSha256: SHA, signedSha256: null, createdAt: '2026-12-03T12:00:00Z', verificationCode: 'ABCDEFGHJKMNPQRS', ...over });
const fesDoc = (signers: object[]) => doc({ signatureStatus: 'PENDIENTE_FES', signatureRequests: [{ provider: 'FES', status: 'PENDIENTE', signers }] });
const movement = (status: string, documents: object[] = []) => ({
  id: 'm1', type: 'ENTREGA_INICIAL', status, createdAt: '2026-12-03T12:00:00Z', recipientName: 'Funcionaria Uno', recipientRun: '10000003-2',
  items: [{ id: 'i1', position: 1, description: 'Notebook', brandModel: 'Lenovo E14', serialOrInventory: 'SN-1', condition: 'N', missing: false }],
  case: { documents, deadlines: [], tasks: [] },
});
const disabled = { signature: { simple: true, provider: 'DISABLED', enabled: false, legallyValid: false } };
const show = (me: object, mv: object, cfg: object = disabled, extra: Record<string, unknown> = {}) => {
  const calls = mockApi({ '/api/v1/me': me, '/api/v1/config': cfg, '/api/v1/movements/m1': mv, ...extra });
  renderApp(<MovementDetailPage />, { path: '/equipamiento/movimientos/:id', route: '/equipamiento/movimientos/m1' });
  return calls;
};

afterEach(() => vi.restoreAllMocks());

describe('Detalle de movimiento', () => {
  it('listo para firma: la vía principal es la firma electrónica simple y la manuscrita queda como alternativa', async () => {
    show(ME_TI, movement('LISTO_PARA_FIRMA'));
    expect(await screen.findByRole('button', { name: 'Iniciar firma electrónica simple' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Firma electrónica avanzada' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Generar acta final para firma manuscrita' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Usar firma manuscrita (alternativa)' }));
    expect(screen.getByRole('button', { name: 'Generar acta final para firma manuscrita' })).toBeInTheDocument();
  });

  it('con FEA habilitada (simulación de desarrollo) la ofrece y advierte que no tiene validez', async () => {
    show(ME_TI, movement('LISTO_PARA_FIRMA'), { signature: { simple: true, provider: 'MOCK', enabled: true, legallyValid: false } });
    expect(await screen.findByRole('button', { name: 'Firma electrónica avanzada' })).toBeInTheDocument();
    expect(screen.getByText(/SIMULACIÓN sin validez/)).toBeInTheDocument();
  });

  it('firmante pendiente: debe aceptar la declaración y envía el hash exacto que revisó', async () => {
    const calls = show(ME_FUNC, movement('FIRMA_EN_PROCESO', [fesDoc([
      { id: 's1', role: 'FUNCIONARIO', signerName: 'Funcionaria Uno', userId: ME_FUNC.id, status: 'PENDIENTE' },
      { id: 's2', role: 'TI', signerName: 'Operador TI', userId: ME_TI.id, status: 'PENDIENTE' },
    ])]), disabled, { 'POST /api/v1/movements/m1/simple-signature/sign': () => ({ body: { id: 'd1', signatureStatus: 'PENDIENTE_FES' } }) });

    const btn = await screen.findByRole('button', { name: 'Firmar con firma electrónica simple' });
    expect(btn).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /Declaro haber revisado/ }));
    fireEvent.click(btn);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/simple-signature/sign'))).toBe(true));
    const body = JSON.parse(String(calls.find((c) => c.url.endsWith('/simple-signature/sign'))!.init!.body));
    expect(body).toEqual({ accept: true, documentSha256: SHA });
    expect(await screen.findByText('Tu firma quedó registrada.')).toBeInTheDocument();
  });

  it('si la autenticación no es reciente ofrece volver a ingresar y regresar al acta', async () => {
    show(ME_FUNC, movement('FIRMA_EN_PROCESO', [fesDoc([{ id: 's1', role: 'FUNCIONARIO', signerName: 'Funcionaria Uno', userId: ME_FUNC.id, status: 'PENDIENTE' }])]), disabled, {
      'POST /api/v1/movements/m1/simple-signature/sign': () => ({ status: 401, body: { code: 'REAUTH_REQUIRED', message: 'Para firmar debe volver a ingresar con ClaveÚnica.' } }),
    });
    fireEvent.click(await screen.findByRole('checkbox', { name: /Declaro haber revisado/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Firmar con firma electrónica simple' }));
    const link = await screen.findByRole('link', { name: 'Volver a ingresar con ClaveÚnica' });
    expect(link).toHaveAttribute('href', '/auth/claveunica/login?returnTo=%2Fequipamiento%2Fmovimientos%2Fm1');
  });

  it('quien no es firmante no ve el espacio de firma', async () => {
    show(ME_FUNC, movement('FIRMA_EN_PROCESO', [fesDoc([{ id: 's2', role: 'TI', signerName: 'Operador TI', userId: ME_TI.id, status: 'PENDIENTE' }])]));
    expect(await screen.findByText('Firmantes (firma electrónica simple)')).toBeInTheDocument();
    expect(screen.queryByText('Tu firma')).not.toBeInTheDocument();
  });

  it('esperando la firma manuscrita pide el PDF escaneado y lo envía como multipart', async () => {
    const calls = show(ME_TI, movement('FIRMA_EN_PROCESO', [doc()]), disabled, {
      'POST /api/v1/movements/m1/documents/signed-scan': () => ({ body: { id: 'd1', signatureStatus: 'FIRMA_MANUSCRITA' } }),
    });
    const input = await screen.findByLabelText(/PDF escaneado del acta firmada/);
    fireEvent.change(input, { target: { files: [new File(['%PDF-1.4'], 'acta.pdf', { type: 'application/pdf' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Subir acta firmada' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/signed-scan'))).toBe(true));
    const sent = calls.find((c) => c.url.endsWith('/signed-scan'))!;
    expect(sent.init?.body).toBeInstanceOf(FormData);
    expect((sent.init?.headers as Headers).get('x-requested-with')).toBe('slep-digital');
    expect(await screen.findByText(/custodia de los equipos quedó actualizada/)).toBeInTheDocument();
  });

  it('el funcionario ve su acta firmada, el enlace de verificación y no las acciones de TI', async () => {
    show(ME_FUNC, movement('FIRMADO', [doc({ status: 'FIRMADO', signatureStatus: 'FIRMA_ELECTRONICA_SIMPLE', signedSha256: 'b'.repeat(64) })]));
    expect(await screen.findByText('Notebook')).toBeInTheDocument();
    expect(screen.getByText('Firma electrónica simple')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Acciones' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Descargar acta firmada v1' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ABCD-EFGH-JKMN-PQRS' })).toHaveAttribute('href', '/verificar/ABCD-EFGH-JKMN-PQRS');
  });
});
