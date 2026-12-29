import { loadEnv } from './env';
describe('clave de correo (SMTP)', () => {
  const base = { ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv;
  it('ignora los espacios de la clave de aplicación de Google, tal como se muestra al crearla', () => {
    const env = loadEnv({ ...base, SMTP_USER: '  digital@slepvalparaiso.cl ', SMTP_PASS: 'abcd efgh ijkl mnop' });
    expect(env.SMTP_PASS).toBe('abcdefghijklmnop');
    expect(env.SMTP_USER).toBe('digital@slepvalparaiso.cl');
  });
  it('sin clave, queda sin configurar', () => {
    expect(loadEnv({ ...base, SMTP_PASS: undefined }).SMTP_PASS).toBeUndefined();
  });
});