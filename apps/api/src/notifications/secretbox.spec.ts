import { describe, expect, it } from 'vitest';
import { openSecret, sealSecret } from './secretbox';

describe('cifrado de secretos', () => {
  it('se abre lo que se cifró, y lo cifrado no contiene el texto original', () => {
    const s = sealSecret('abcdefghijklmnop');
    expect(s).not.toContain('abcdefghijklmnop');
    expect(s.startsWith('v1.')).toBe(true);
    expect(openSecret(s)).toBe('abcdefghijklmnop');
  });
  it('cada cifrado es distinto y uno adulterado no abre', () => {
    expect(sealSecret('igual')).not.toBe(sealSecret('igual'));
    const s = sealSecret('clave-de-prueba');
    const [v, iv, tag, ct] = s.split('.');
    expect(() => openSecret([v, iv, tag, Buffer.from('otra-cosa').toString('base64')].join('.'))).toThrow();
    expect(ct.length).toBeGreaterThan(0);
    expect(() => openSecret('v9.a.b.c')).toThrow();
  });
});
