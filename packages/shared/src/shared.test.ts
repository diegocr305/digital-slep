import { describe, it, expect } from 'vitest';
import { isValidRun, normalizeRun, createMovementSchema, MODULES, canOpenModule, isSchoolOnly, addBusinessDays, businessDaysLeft, deadlineDays, LEGAL_TYPES, MILESTONES, DEADLINE_RULES, LEGAL_STAGES, OPENING_DEADLINES } from './index';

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

describe('plazos en días hábiles de Jurídica', () => {
  const none = new Set<string>();
  it('cuenta desde el día siguiente, salta fines de semana y festivos', () => {
    expect(addBusinessDays('2026-12-07', 5, none)).toBe('2026-12-14'); // lunes + 5 hábiles = lunes siguiente
    expect(addBusinessDays('2026-12-11', 1, none)).toBe('2026-12-14'); // viernes + 1 = lunes
    expect(addBusinessDays('2026-12-07', 5, new Set(['2026-12-09']))).toBe('2026-12-15');
    expect(addBusinessDays('2026-12-12', 1, none)).toBe('2026-12-14'); // desde un sábado
    expect(addBusinessDays('2026-12-07', 0, none)).toBe('2026-12-07');
  });
  it('los días que faltan son negativos si ya venció', () => {
    expect(businessDaysLeft('2026-12-07', '2026-12-07', none)).toBe(0);
    expect(businessDaysLeft('2026-12-07', '2026-12-10', none)).toBe(3);
    expect(businessDaysLeft('2026-12-10', '2026-12-07', none)).toBe(-3);
    expect(businessDaysLeft('2026-12-11', '2026-12-14', none)).toBe(1);
  });
  it('los plazos del manual (REX 3494, tabla 2) son los de cada procedimiento', () => {
    expect(['INVESTIGACION', 'DESCARGOS', 'PRUEBA', 'REPOSICION'].map((c) => deadlineDays('SUMARIO', c))).toEqual([20, 5, 20, 5]);
    expect(['INVESTIGACION', 'DESCARGOS', 'PRUEBA', 'REPOSICION'].map((c) => deadlineDays('INVESTIGACION_SUMARIA', c))).toEqual([5, 2, 3, 2]);
    expect(deadlineDays('JUDICIAL', 'DESCARGOS')).toBeNull();
  });
  it('cada hito apunta a etapas y plazos que existen', () => {
    const codes = new Set(DEADLINE_RULES.map((r) => r.code));
    for (const type of LEGAL_TYPES) {
      const stages = new Set(LEGAL_STAGES[type].map((s) => s.code));
      for (const m of MILESTONES[type]) {
        if (m.toStage) expect(stages.has(m.toStage), type + '.' + m.code + ' -> ' + m.toStage).toBe(true);
        for (const c of [...(m.completes ?? []), ...(m.starts ?? [])]) expect(codes.has(c), type + '.' + m.code + ' usa ' + c).toBe(true);
      }
      expect(stages.has('CERRADO')).toBe(true);
      expect(MILESTONES[type].some((m) => m.closes)).toBe(true);
      for (const c of OPENING_DEADLINES[type]) expect(deadlineDays(type, c)).not.toBeNull();
    }
  });
  it('los submódulos de Jurídica son del equipo y de la administración, no de todos', () => {
    const open = (roles: string[]) => MODULES.filter((m) => canOpenModule(m, { roles, disabled: new Set(), granted: new Set() })).map((m) => m.code).filter((c) => c.startsWith('juridica'));
    expect(open(['FUNCIONARIO'])).toEqual([]);
    expect(open(['JURIDICA'])).toEqual([]);
    expect(open(['JURIDICA_ADMIN']).sort()).toEqual(['juridica_admin', 'juridica_judicial', 'juridica_recursos', 'juridica_sumarios']);
    expect(open(['ESTABLECIMIENTO'])).toEqual([]);
    const granted = MODULES.filter((m) => canOpenModule(m, { roles: ['JURIDICA'], disabled: new Set(), granted: new Set(['juridica_sumarios']) })).map((m) => m.code);
    expect(granted).toContain('juridica_sumarios');
    expect(granted).not.toContain('juridica_recursos');
  });
});
