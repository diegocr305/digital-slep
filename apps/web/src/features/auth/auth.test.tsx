import { render, screen } from '@testing-library/react';
import { ClaveUnicaButton } from './auth';

describe('Botón oficial ClaveÚnica', () => {
  it('cumple los lineamientos: clases oficiales, texto "Iniciar sesión", aria-label y navegación a pantalla completa', () => {
    render(<ClaveUnicaButton />);
    const link = screen.getByRole('link', { name: 'Iniciar sesión con ClaveÚnica' });
    expect(link).toHaveAttribute('href', '/auth/claveunica/login');
    expect(link).not.toHaveAttribute('target'); // sin popup ni pestaña nueva
    expect(link.className).toContain('btn-cu');
    expect(link.className).toContain('btn-color-estandar');
    expect(link).toHaveTextContent('Iniciar sesión');
    expect(link.querySelector('.cl-claveunica')).toHaveAttribute('aria-hidden', 'true');
  });
});
