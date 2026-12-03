import { describe, it, expect } from 'vitest';
import { isValidRun, normalizeRun, createMovementSchema } from './index';

describe('RUN', () => {
  it('valida dígito verificador', () => {
    expect(isValidRun('12.345.678-5')).toBe(true);
    expect(isValidRun('12345678-4')).toBe(false);
    expect(isValidRun('abc')).toBe(false);
  });
  it('normaliza', () => expect(normalizeRun('12.345.678-5')).toBe('12345678-5'));
});

describe('createMovementSchema', () => {
  const base = { type: 'ENTREGA_INICIAL', recipientRun: '12345678-5', items: [{ description: 'Notebook', condition: 'N' }] };
  it('acepta entrega válida', () => expect(createMovementSchema.safeParse(base).success).toBe(true));
  it('exige detalle si estado D', () => {
    const r = createMovementSchema.safeParse({ ...base, items: [{ description: 'Mouse', condition: 'D' }] });
    expect(r.success).toBe(false);
  });
  it('exige fecha en préstamo', () => {
    expect(createMovementSchema.safeParse({ ...base, type: 'PRESTAMO_TEMPORAL' }).success).toBe(false);
  });
});
