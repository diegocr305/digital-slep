import { fireEvent, screen } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { VerifyPage } from './VerifyPage';

const sha = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

const verification = (signedSha256: string, originalSha256: string) => ({
  valid: true, code: 'ABCD-EFGH-JKMN-PQRS', environment: { production: true, note: null }, institution: 'Servicio Local de Educación Pública de Valparaíso',
  document: {
    title: 'Formulario Único Entrega - Recepción Equipamiento Tecnológico', movementType: 'Entrega inicial', actaId: 'm1', version: 1, template: 't v1',
    generatedAt: '2026-12-03T12:00:00Z', movementStatus: 'FIRMADO', items: { total: 1, descriptions: ['NOTEBOOK'], pendingReturn: 0 },
    recipient: { name: 'Funcionaria Uno', runMasked: '***003-2', unit: 'Área TI' },
  },
  signature: {
    type: 'Firma electrónica simple', state: 'firmado', status: 'FIRMA_ELECTRONICA_SIMPLE', originalSha256, signedSha256,
    signers: [{ role: 'Funcionario/a', name: 'Funcionaria Uno', runMasked: '***003-2', status: 'FIRMADO', signedAt: '2026-12-03T12:05:00Z', authMethod: 'ClaveÚnica' }],
  },
  events: [{ at: '2026-12-03T12:06:00Z', label: 'Firmas completas: documento firmado' }],
});

afterEach(() => vi.restoreAllMocks());

describe('Verificación pública', () => {
  it('muestra estado, firmantes y compara el hash de un archivo en el navegador', async () => {
    const signed = await sha('pdf firmado');
    mockApi({ '/api/v1/me': () => ({ status: 401, body: {} }), '/api/v1/public/verify/ABCD-EFGH-JKMN-PQRS': verification(signed, await sha('pdf original')) });
    renderApp(<VerifyPage />, { path: '/verificar/:code', route: '/verificar/ABCD-EFGH-JKMN-PQRS' });

    expect(await screen.findByText('Documento firmado y registrado en SLEP Digital')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Funcionaria Uno' })).toBeInTheDocument();
    expect(screen.getAllByText('***003-2').length).toBeGreaterThan(0);

    const input = screen.getByLabelText('Archivo PDF');
    fireEvent.change(input, { target: { files: [new File(['pdf firmado'], 'a.pdf', { type: 'application/pdf' })] } });
    expect(await screen.findByText('El archivo corresponde exactamente al documento firmado registrado.')).toBeInTheDocument();
    fireEvent.change(input, { target: { files: [new File(['otro contenido'], 'b.pdf', { type: 'application/pdf' })] } });
    expect(await screen.findByText(/NO corresponde a este documento/)).toBeInTheDocument();
  });

  it('código inexistente: lo informa y permite escribir otro', async () => {
    mockApi({ '/api/v1/me': () => ({ status: 401, body: {} }), '/api/v1/public/verify/XXXX': () => ({ status: 404, body: { valid: false } }) });
    renderApp(<VerifyPage />, { path: '/verificar/:code', route: '/verificar/XXXX' });
    expect(await screen.findByText(/No existe un documento con ese código/)).toBeInTheDocument();
    expect(screen.getByLabelText('Código de verificación')).toHaveValue('XXXX');
  });
});
