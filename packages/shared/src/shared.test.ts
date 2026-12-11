import { describe, it, expect } from 'vitest';
import { isValidRun, normalizeRun, createMovementSchema, MODULES, canOpenModule, isSchoolOnly, richBlocks, sanitizeRich, plainToHtml, toRichHtml, richToText, isRich, addBusinessDays, businessDaysLeft, deadlineDays, LEGAL_TYPES, MILESTONES, DEADLINE_RULES, LEGAL_STAGES, OPENING_DEADLINES } from './index';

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
  it('abre solo Inicio, Mesa de ayuda, Solicitudes y Mi establecimiento, y respeta los módulos apagados', () => {
    expect(open(['ESTABLECIMIENTO'])).toEqual(['establecimiento', 'inicio', 'mesa_ayuda', 'solicitudes']);
    expect(open(['ESTABLECIMIENTO'], ['mesa_ayuda'])).toEqual(['establecimiento', 'inicio', 'solicitudes']);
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

describe('texto con formato de los documentos', () => {
  it('convierte texto plano en párrafos y deja en negrita los títulos en mayúsculas', () => {
    expect(plainToHtml('ACTA DE CAREO\nTexto con <b> & más\n\nFin')).toBe('<p><strong>ACTA DE CAREO</strong></p><p>Texto con &lt;b&gt; &amp; más</p><p></p><p>Fin</p>');
    expect(isRich('<p>x</p>')).toBe(true);
    expect(isRich('Texto plano')).toBe(false);
    expect(toRichHtml('Hola')).toBe('<p>Hola</p>');
  });
  it('sanea: solo quedan las etiquetas permitidas y la alineación', () => {
    const dirty = '<p style="color:red; text-align: center" onclick="x()">Hola <b>mundo</b><script>alert(1)</script> <a href="javascript:x">enlace</a></p><img src=x onerror=y><iframe src="z">no</iframe>';
    expect(sanitizeRich(dirty)).toBe('<p style="text-align: center">Hola <strong>mundo</strong> enlace</p>');
    expect(sanitizeRich('<p>abierto <strong>sin cerrar')).toBe('<p>abierto <strong>sin cerrar</strong></p>');
    expect(sanitizeRich('solo texto')).toBe('<p>solo texto</p>');
    expect(sanitizeRich('<p>a</p></li></ul>')).toBe('<p>a</p>');
    expect(sanitizeRich('<p>a</p>\nsuelto <strong>fuerte</strong><h2>T</h2>')).toBe('<p>a</p><p>suelto <strong>fuerte</strong></p><h2>T</h2>');
  });
  it('arma los bloques del PDF con sus marcas, listas y alineación', () => {
    const b = richBlocks('<h2 style="text-align: center">Título</h2><p>Uno <strong>dos</strong> <em><u>tres</u></em></p><ul><li><p>a</p></li><li><p>b</p></li></ul><ol><li><p>x</p></li></ol><hr><p></p>');
    expect(b.map((x) => x.kind)).toEqual(['h2', 'p', 'li', 'li', 'li', 'hr', 'p']);
    expect(b[0].align).toBe('center');
    expect(b[1].runs.map((r) => [r.text, !!r.bold, !!r.italic, !!r.underline])).toEqual([['Uno ', false, false, false], ['dos', true, false, false], [' ', false, false, false], ['tres', false, true, true]]);
    expect(b.filter((x) => x.kind === 'li').map((x) => x.bullet)).toEqual(['•', '•', '1.']);
    expect(b[6].runs).toEqual([]);
  });
  it('mide el texto sin etiquetas y respeta saltos de línea', () => {
    expect(richToText('<p>Uno &amp; dos</p><p>Tres<br>cuatro</p>')).toBe('Uno & dos\nTres\ncuatro');
  });
});