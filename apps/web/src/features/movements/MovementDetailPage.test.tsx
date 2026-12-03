import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { ME_FUNC, ME_TI, mockApi, renderApp } from '../../test-utils';
import { MovementDetailPage } from './MovementDetailPage';

const doc = (over: object = {}) => ({ id: 'd1', version: 1, status: 'FINAL', signatureStatus: 'PENDIENTE_FIRMA_MANUSCRITA', originalSha256: 'a'.repeat(64), signedSha256: null, createdAt: '2026-12-03T12:00:00Z', ...over });
const movement = (status: string, documents: object[] = []) => ({
  id: 'm1', type: 'ENTREGA_INICIAL', status, createdAt: '2026-12-03T12:00:00Z', recipientName: 'Funcionaria Uno', recipientRun: '10000003-2',
  items: [{ id: 'i1', position: 1, description: 'Notebook', brandModel: 'Lenovo E14', serialOrInventory: 'SN-1', condition: 'N', missing: false }],
  case: { documents, deadlines: [], tasks: [] },
});
const disabled = { signature: { provider: 'DISABLED', enabled: false, legallyValid: false } };
const show = (me: object, mv: object, cfg: object = disabled, extra: Record<string, unknown> = {}) => {
  const calls = mockApi({ '/api/v1/me': me, '/api/v1/config': cfg, '/api/v1/movements/m1': mv, ...extra });
  renderApp(<MovementDetailPage />, { path: '/equipamiento/movimientos/:id', route: '/equipamiento/movimientos/m1' });
  return calls;
};

afterEach(() => vi.restoreAllMocks());

describe('Detalle de movimiento', () => {
  it('con firma electrónica deshabilitada ofrece solo la vía manuscrita y lo explica', async () => {
    show(ME_TI, movement('LISTO_PARA_FIRMA'));
    expect(await screen.findByRole('button', { name: 'Generar acta final para firma manuscrita' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Firmar electrónicamente' })).not.toBeInTheDocument();
    expect(screen.getByText(/pendiente de integración/)).toBeInTheDocument();
  });

  it('con firma habilitada (simulación de desarrollo) muestra el botón y advierte que no tiene validez', async () => {
    show(ME_TI, movement('LISTO_PARA_FIRMA'), { signature: { provider: 'MOCK', enabled: true, legallyValid: false } });
    expect(await screen.findByRole('button', { name: 'Firmar electrónicamente' })).toBeInTheDocument();
    expect(screen.getByText(/SIMULACIÓN sin validez/)).toBeInTheDocument();
  });

  it('esperando la firma manuscrita pide el PDF escaneado y lo envía como multipart', async () => {
    const calls = show(ME_TI, movement('FIRMA_EN_PROCESO', [doc()]), disabled, {
      'POST /api/v1/movements/m1/documents/signed-scan': () => ({ body: { id: 'd1', signatureStatus: 'FIRMA_MANUSCRITA' } }),
    });
    const input = await screen.findByLabelText(/PDF escaneado del acta firmada/);
    const file = new File(['%PDF-1.4'], 'acta.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Subir acta firmada' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/signed-scan'))).toBe(true));
    const sent = calls.find((c) => c.url.endsWith('/signed-scan'))!;
    expect(sent.init?.body).toBeInstanceOf(FormData);
    expect((sent.init?.headers as Headers).get('x-requested-with')).toBe('slep-digital');
    expect(await screen.findByText(/custodia de los equipos quedó actualizada/)).toBeInTheDocument();
  });

  it('el funcionario ve su acta pero no las acciones de TI', async () => {
    show(ME_FUNC, movement('FIRMADO', [doc({ status: 'FIRMADO', signatureStatus: 'FIRMA_MANUSCRITA', signedSha256: 'b'.repeat(64) })]));
    expect(await screen.findByText('Notebook')).toBeInTheDocument();
    expect(screen.getByText('Firma manuscrita digitalizada')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Acciones' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Firmada' })).toBeInTheDocument();
  });
});
