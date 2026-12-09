import { describe, it, expect } from 'vitest';
import { isValidRun, normalizeRun, createMovementSchema, MODULES, canOpenModule, isSchoolOnly } from './index';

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

describe('acceso del personal de establecimientos', () => {
  const open = (roles: string[], disabled: string[] = []) => MODULES.filter((m) => canOpenModule(m, { roles, disabled: new Set(disabled), granted: new Set() })).map((m) => m.code).sort();
  it('solo es de establecimiento quien no tiene otro perfil', () => {
    expect(isSchoolOnly(['ESTABLECIMIENTO'])).toBe(true);
    expect(isSchoolOnly(['ESTABLECIMIENTO', 'FUNCIONARIO'])).toBe(false);
    expect(isSchoolOnly(['FUNCIONARIO'])).toBe(false);
    expect(isSchoolOnly([])).toBe(false);
  });
  it('abre solo Inicio, Mesa de ayuda y Mi establecimiento, y respeta los módulos apagados', () => {
    expect(open(['ESTABLECIMIENTO'])).toEqual(['establecimiento', 'inicio', 'mesa_ayuda']);
    expect(open(['ESTABLECIMIENTO'], ['mesa_ayuda'])).toEqual(['establecimiento', 'inicio']);
  });
  it('un funcionario no ve Mi establecimiento', () => {
    expect(open(['FUNCIONARIO'])).not.toContain('establecimiento');
    expect(open(['FUNCIONARIO'])).toContain('mesa_ayuda');
  });
});