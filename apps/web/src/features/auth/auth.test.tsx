import { render, screen } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { mockApi, renderApp } from '../../test-utils';
import { EnvironmentBanner } from '../../app/App';
import { ClaveUnicaButton, GoogleButton, LoginPage } from './auth';

afterEach(() => vi.restoreAllMocks());

describe('Botón oficial ClaveÚnica', () => {
  it('único método: texto "Iniciar sesión" y aria-label "Iniciar sesión con ClaveÚnica", navegación a pantalla completa', () => {
    render(<ClaveUnicaButton />);
    const link = screen.getByRole('link', { name: 'Iniciar sesión con ClaveÚnica' });
    expect(link).toHaveAttribute('href', '/auth/claveunica/login');
    expect(link).not.toHaveAttribute('target');
    expect(link.className).toContain('btn-cu');
    expect(link).toHaveTextContent('Iniciar sesión');
    // Marcado oficial de la guía (V 2.1, sección 06): ícono y texto en <span> ocultos a lectores de pantalla; sin estilos en línea ni clases ajenas.
    expect(link.className.split(/\s+/).sort()).toEqual(['btn-cu', 'btn-m', 'rounded-middle']);
    expect(link).not.toHaveAttribute('style');
    const spans = Array.from(link.children);
    expect(spans.map((e) => e.tagName)).toEqual(['SPAN', 'SPAN']);
    expect(spans[0]).toHaveClass('cl-claveunica');
    expect(spans[0]).toBeEmptyDOMElement();
    expect(spans[1]).toHaveClass('texto');
    expect(spans.every((e) => e.getAttribute('aria-hidden') === 'true')).toBe(true);
  });


  it('con otros métodos: texto "ClaveÚnica" y aria-label "Continuar con ClaveÚnica" (lineamientos p. 2)', () => {
    render(<ClaveUnicaButton only={false} />);
    const link = screen.getByRole('link', { name: 'Continuar con ClaveÚnica' });
    expect(link).toHaveTextContent('ClaveÚnica');
    expect(link).not.toHaveTextContent('Iniciar sesión');
  });
});

describe('Botón oficial de Google', () => {
  it('usa el recurso pre-aprobado, el nombre accesible coincide con el texto visible y abre a pantalla completa', () => {
    render(<GoogleButton />);
    const link = screen.getByRole('link', { name: 'Sign in with Google' });
    expect(link).toHaveAttribute('href', '/auth/google/login');
    expect(link).not.toHaveAttribute('target');
    expect(link.querySelector('img')).toHaveAttribute('src', '/google/signin-light.svg');
  });
});

describe('Pantalla de ingreso', () => {
  it('muestra ambos métodos con el texto correcto de ClaveÚnica y el aviso de ambiente QA', async () => {
    mockApi({
      '/api/v1/me': () => ({ status: 401, body: {} }),
      '/auth/config': { identityProvider: 'session', loginMethods: ['claveunica', 'google'], claveunicaEnv: 'qa' },
      '/auth/notice': { notice: 'dominio_no_permitido' },
    });
    renderApp(<LoginPage />);
    expect(await screen.findByRole('link', { name: 'Continuar con ClaveÚnica' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in with Google' })).toBeInTheDocument();
    expect(screen.getByText(/Ambiente de pruebas de ClaveÚnica \(qa\)/)).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(/cuenta institucional/);
  });

  it('con ?motivo=sesion_expirada informa que la sesión expiró', async () => {
    window.history.pushState({}, '', '/login?motivo=sesion_expirada');
    mockApi({
      '/api/v1/me': () => ({ status: 401, body: {} }),
      '/auth/config': { identityProvider: 'session', loginMethods: ['claveunica'], claveunicaEnv: 'qa' },
      '/auth/notice': { notice: null },
    });
    renderApp(<LoginPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/sesión expiró/);
    window.history.pushState({}, '', '/');
  });
  it('solo Google: no muestra ClaveÚnica', async () => {
    mockApi({
      '/api/v1/me': () => ({ status: 401, body: {} }),
      '/auth/config': { identityProvider: 'session', loginMethods: ['google'], claveunicaEnv: null },
      '/auth/notice': { notice: null },
    });
    renderApp(<LoginPage />);
    expect(await screen.findByRole('link', { name: 'Sign in with Google' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /ClaveÚnica/ })).not.toBeInTheDocument();
  });
});

describe('Aviso de ambiente', () => {
  it('QA muestra el aviso; producción no', async () => {
    mockApi({ '/auth/config': { identityProvider: 'session', deploymentEnv: 'qa', loginMethods: ['google'], claveunicaEnv: null } });
    const { unmount } = renderApp(<EnvironmentBanner />);
    expect(await screen.findByRole('note')).toHaveTextContent('Ambiente QA');
    unmount();
    vi.restoreAllMocks();
    mockApi({ '/auth/config': { identityProvider: 'session', deploymentEnv: 'production', loginMethods: ['google'], claveunicaEnv: null } });
    renderApp(<EnvironmentBanner />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });
});