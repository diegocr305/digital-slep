import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { InstallApp } from './InstallApp';

afterEach(() => vi.restoreAllMocks());
describe('instalar la app', () => {
  it('sin el aviso del navegador indica cómo instalarla desde el menú', () => {
    render(<InstallApp />);
    expect(screen.getByText('Tenga la app en su celular')).toBeInTheDocument();
    expect(screen.getByText(/Instalar aplicación/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Instalar la app' })).not.toBeInTheDocument();
  });
  it('cuando el navegador la ofrece, muestra el botón y la instala', async () => {
    render(<InstallApp />);
    const prompt = vi.fn(() => Promise.resolve());
    const evt = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' as const }) });
    act(() => { window.dispatchEvent(evt); });
    fireEvent.click(await screen.findByRole('button', { name: 'Instalar la app' }));
    await vi.waitFor(() => expect(prompt).toHaveBeenCalled());
    await vi.waitFor(() => expect(screen.queryByText('Tenga la app en su celular')).not.toBeInTheDocument());
  });
  it('si ya se abrió como app instalada, no se muestra', () => {
    Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: true }), configurable: true, writable: true });
    try {
      render(<InstallApp />);
      expect(screen.queryByText('Tenga la app en su celular')).not.toBeInTheDocument();
    } finally { delete (window as { matchMedia?: unknown }).matchMedia; }
  });
  it('en iPhone explica los pasos de Safari', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/605.1');
    render(<InstallApp />);
    expect(screen.getByText(/Agregar a la pantalla de inicio/)).toBeInTheDocument();
  });
});