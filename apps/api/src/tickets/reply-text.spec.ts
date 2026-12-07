import { computeRunDv } from '@slep/shared';
import { answerVars, fieldsSchema, validateAnswers } from './ticket-fields';
import { countSecretTokens, generatePassword, protectSecrets, purgeExpired, renderVariables, revealSecrets } from './reply-text';

const NOW = new Date('2026-12-07T13:00:00Z');
const RUN = `12345678-${computeRunDv(12345678)}`;

describe('variables de las respuestas', () => {
  it('reemplaza las conocidas, deja las desconocidas visibles y las informa', () => {
    const r = renderVariables('Hola {{nombre}}, ticket {{ ticket }} para {{datos.cuenta}} y {{datos.otra}}', { nombre: 'Ana', ticket: 'MA-2026-0001', 'datos.cuenta': 'ana@x.cl' });
    expect(r.text).toBe('Hola Ana, ticket MA-2026-0001 para ana@x.cl y {{datos.otra}}');
    expect(r.missing).toEqual(['datos.otra']);
  });
  it('no toca la clave provisoria: se genera aparte', () => {
    const r = renderVariables('Su clave es {{clave_provisoria}}', {});
    expect(r.text).toBe('Su clave es {{clave_provisoria}}');
    expect(r.missing).toEqual([]);
    expect(countSecretTokens('{{clave_provisoria}} y {{ CLAVE_PROVISORIA }}')).toBe(2);
  });
});

describe('claves provisorias', () => {
  it('cada clave generada es distinta, de 12 caracteres y con las cuatro clases', () => {
    const set = new Set(Array.from({ length: 200 }, generatePassword));
    expect(set.size).toBe(200);
    for (const p of set) {
      expect(p).toHaveLength(12);
      expect(p).toMatch(/[A-Z]/); expect(p).toMatch(/[a-z]/); expect(p).toMatch(/[0-9]/); expect(p).toMatch(/[#$%&*+\-?@]/);
      expect(p).not.toMatch(/[0OIl1]/); // sin caracteres que se confunden
    }
  });
  it('se guardan aparte del texto, se muestran mientras vigen y después se enmascaran y se purgan', () => {
    const { body, secrets } = protectSecrets('Cuenta a: Xk7#mPq2wZ8a y cuenta b: Qw3&rTy9uLp4', ['Xk7#mPq2wZ8a', 'Qw3&rTy9uLp4'], 24, NOW);
    expect(body).toBe('Cuenta a: [[clave:1]] y cuenta b: [[clave:2]]');
    expect(body).not.toContain('Xk7');
    expect(revealSecrets(body, secrets, new Date(NOW.getTime() + 3_600_000))).toBe('Cuenta a: Xk7#mPq2wZ8a y cuenta b: Qw3&rTy9uLp4');
    const later = new Date(NOW.getTime() + 25 * 3_600_000);
    expect(revealSecrets(body, secrets, later)).toBe('Cuenta a: [clave provisoria vencida] y cuenta b: [clave provisoria vencida]');
    expect(purgeExpired(secrets, new Date(NOW.getTime() + 3_600_000))).toBeNull();
    expect(purgeExpired(secrets, later)!.every((s) => s.value === null)).toBe(true);
    expect(purgeExpired(purgeExpired(secrets, later)!, later)).toBeNull(); // ya purgado
  });
  it('rechaza una clave que no está en el mensaje o es demasiado corta', () => {
    expect(() => protectSecrets('sin clave', ['Xk7#mPq2wZ8a'], 24, NOW)).toThrow();
    expect(() => protectSecrets('abc', ['abc'], 24, NOW)).toThrow();
  });
});

describe('campos de una categoría', () => {
  const defs = fieldsSchema.parse([
    { key: 'nombre', label: 'Nombre completo', type: 'text', required: true },
    { key: 'rut', label: 'RUN', type: 'rut', required: true },
    { key: 'escuela', label: 'Escuela o jardín', type: 'school', required: true },
    { key: 'correo_alternativo', label: 'Correo alternativo', type: 'email', required: true },
    { key: 'motivo', label: 'Motivo', type: 'select', options: ['Olvidó la clave', 'Cuenta bloqueada'], required: false },
  ]);
  const school = async (rbd: string) => (rbd === '1511' ? { rbd, name: 'Escuela Reino de Suecia' } : null);
  it('acepta respuestas válidas, normaliza y arma el texto para quien atiende', async () => {
    const r = await validateAnswers(defs, { nombre: ' Ana Pérez ', rut: RUN, escuela: '1511', correo_alternativo: 'ANA@GMAIL.COM' }, school);
    expect(r.errors).toEqual([]);
    expect(r.data).toMatchObject({ nombre: 'Ana Pérez', correo_alternativo: 'ana@gmail.com', escuela: { rbd: '1511', name: 'Escuela Reino de Suecia' } });
    expect(r.schoolRbd).toBe('1511');
    expect(r.text).toContain('Escuela o jardín: Escuela Reino de Suecia (RBD 1511)');
    expect(answerVars(r.data)).toMatchObject({ 'datos.nombre': 'Ana Pérez', establecimiento: 'Escuela Reino de Suecia', 'datos.correo_alternativo': 'ana@gmail.com' });
  });
  it('señala lo que falta o está mal', async () => {
    const r = await validateAnswers(defs, { nombre: 'Ana', rut: '1-1', escuela: '9999', correo_alternativo: 'no-es-correo', motivo: 'Otra cosa' }, school);
    expect(r.errors.map((e) => e.field).sort()).toEqual(['correo_alternativo', 'escuela', 'motivo', 'rut']);
    const empty = await validateAnswers(defs, {}, school);
    expect(empty.errors).toHaveLength(4); // el motivo no es obligatorio
  });
  it('rechaza definiciones con claves repetidas o un selector sin opciones', () => {
    expect(fieldsSchema.safeParse([{ key: 'a', label: 'Uno', type: 'text' }, { key: 'a', label: 'Dos', type: 'text' }]).success).toBe(false);
    expect(fieldsSchema.safeParse([{ key: 'a', label: 'Uno', type: 'select' }]).success).toBe(false);
    expect(fieldsSchema.safeParse([{ key: 'Mala Clave', label: 'Uno', type: 'text' }]).success).toBe(false);
  });
});
