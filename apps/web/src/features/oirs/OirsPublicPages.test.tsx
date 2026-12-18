import { fireEvent, screen, waitFor } from '@testing-library/react';
import { OirsEntryPage, OirsLandingPage, OirsTrackPage } from './OirsPublicPages';
import { mockApi, renderApp } from '../../test-utils';

const INFO = {
  demo: true,
  environment: 'qa',
  pendingValidation: ['Plazos de respuesta y su base normativa', 'Aviso de privacidad (Jurídica)'],
  policy: { validated: false, categories: [{ code: 'SOLICITUD', label: 'Solicitud', days: 20 }, { code: 'RECLAMO', label: 'Reclamo o denuncia', days: 10 }] },
  contact: { email: 'oirs@slepvalparaiso.cl', phone: '', hours: 'Lunes a viernes', address: 'Blanco 937', note: '', validated: false },
};
const AUTH = { '/auth/config': { identityProvider: 'session', deploymentEnv: 'qa', loginMethods: ['google'], claveunicaEnv: null }, '/api/v1/me': () => ({ status: 401, body: {} }) };

describe('OIRS pública', () => {
  it('en QA avisa en pantalla qué es de ejemplo y marca los plazos por validar', async () => {
    mockApi({ ...AUTH, '/api/v1/oirs/public/info': INFO });
    renderApp(<OirsLandingPage />, { path: '/oirs', route: '/oirs' });
    expect(await screen.findByText('Ambiente de pruebas: contenido de ejemplo')).toBeInTheDocument();
    expect(screen.getByText('Plazos de respuesta y su base normativa')).toBeInTheDocument();
    expect(screen.getByText('Plazo máximo de respuesta: 10 días hábiles')).toBeInTheDocument();
    expect(screen.getAllByText('Ejemplo: por validar').length).toBeGreaterThan(0);
  });
  it('en producción no muestra avisos de ejemplo ni plazos sin validar', async () => {
    mockApi({
      ...AUTH,
      '/api/v1/oirs/public/info': { ...INFO, demo: false, pendingValidation: [], policy: { validated: false, categories: [{ code: 'SOLICITUD', label: 'Solicitud', days: null }] }, contact: null },
    });
    renderApp(<OirsLandingPage />, { path: '/oirs', route: '/oirs' });
    expect(await screen.findByText('Solicitud')).toBeInTheDocument();
    expect(screen.queryByText('Ambiente de pruebas: contenido de ejemplo')).not.toBeInTheDocument();
    expect(screen.queryByText(/Plazo máximo de respuesta/)).not.toBeInTheDocument();
    expect(screen.queryByText('Contacto y atención presencial')).not.toBeInTheDocument();
  });
  it('el ingreso lleva del correo al código, a los datos y al comprobante', async () => {
    const calls = mockApi({
      ...AUTH,
      '/api/v1/oirs/public/info': INFO,
      'POST /api/v1/oirs/public/code': { sent: true, maskedEmail: 've***@slepvalparaiso.cl', devCode: '123456' },
      'POST /api/v1/oirs/public/verify': { token: 'permiso' },
      'POST /api/v1/oirs/public/requests': () => ({ status: 201, body: { code: 'OIRS-2027-0001', trackingCode: 'ABCD-EFGH-JKMN', dueAt: '2027-02-01', deliveryMode: 'ELECTRONICA' } }),
    });
    renderApp(<OirsEntryPage />, { path: '/oirs/ingresar', route: '/oirs/ingresar' });
    fireEvent.change(await screen.findByLabelText('Correo electrónico'), { target: { value: 'vecina@slepvalparaiso.cl' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
    expect(await screen.findByText(/Su código es/)).toHaveTextContent('123456');
    fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verificar' }));
    fireEvent.change(await screen.findByLabelText('Nombre completo'), { target: { value: 'Vecina de Prueba' } });
    fireEvent.change(screen.getByLabelText('Asunto'), { target: { value: 'Certificado de matrícula' } });
    fireEvent.change(screen.getByLabelText('Descripción'), { target: { value: 'Necesito un certificado de matrícula.' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /aviso de privacidad/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
    expect(await screen.findByText('OIRS-2027-0001')).toBeInTheDocument();
    expect(screen.getByText('ABCD-EFGH-JKMN')).toBeInTheDocument();
    const sent = JSON.parse(String(calls.find((c) => c.method === 'POST' && c.url.endsWith('/requests'))?.init?.body));
    expect(sent).toMatchObject({ token: 'permiso', category: 'SOLICITUD', consent: true, sensitive: false });
    expect(sent.run).toBeUndefined();
  });
  it('envía el campo trampa vacío cuando una persona escribe', async () => {
    const calls = mockApi({ ...AUTH, '/api/v1/oirs/public/info': INFO, 'POST /api/v1/oirs/public/code': { sent: true, maskedEmail: 'x' } });
    renderApp(<OirsEntryPage />, { path: '/oirs/ingresar', route: '/oirs/ingresar' });
    fireEvent.change(await screen.findByLabelText('Correo electrónico'), { target: { value: 'a@slepvalparaiso.cl' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')?.init?.body)).website).toBe('');
  });
  it('la consulta muestra el estado y la respuesta', async () => {
    mockApi({
      ...AUTH,
      '/api/v1/oirs/public/info': INFO,
      'POST /api/v1/oirs/public/track/code': { sent: true, maskedEmail: 've***@slepvalparaiso.cl' },
      'POST /api/v1/oirs/public/track': { code: 'OIRS-2027-0001', category: 'Solicitud', subject: 'Certificado', status: 'Respondida', createdAt: '2027-01-04T12:00:00Z', dueAt: null, timeline: [{ label: 'Recibida', at: '2027-01-04T12:00:00Z' }], deliveryMode: 'ELECTRONICA', deliveryStatus: 'NO_APLICA', response: { body: 'Su certificado está disponible.', signature: 'Servicio Local', at: '2027-01-10T12:00:00Z' }, pickupNote: null },
    });
    renderApp(<OirsTrackPage />, { path: '/oirs/consultar', route: '/oirs/consultar' });
    fireEvent.change(await screen.findByLabelText('Código de seguimiento'), { target: { value: 'abcd-efgh-jkmn' } });
    fireEvent.change(screen.getByLabelText('Correo con el que hizo la solicitud'), { target: { value: 'vecina@slepvalparaiso.cl' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar código a mi correo' }));
    fireEvent.change(await screen.findByLabelText('Código de 6 dígitos'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ver el estado' }));
    expect(await screen.findByText('Su certificado está disponible.')).toBeInTheDocument();
    expect(screen.getByText('Respondida')).toBeInTheDocument();
  });
});
