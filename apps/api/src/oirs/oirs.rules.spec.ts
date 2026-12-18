import {
  CODE_LIMITS, CITIZEN_TOKEN_TTL_MS, DEFAULT_POLICY, OirsError, assertAssignmentAction, assertRequestAction, buildSignature, codeMatches, codeSendDecision, deliveryFor, dueDates, formatTracking,
  groupKindFor, hashEmailCode, maskEmail, newEmailCode, newTrackingCode, normalizeCategory, normalizeTracking, requestStatusFromAssignments, requiredText, signCitizenToken, TRACKING_RE, verifyCitizenToken,
} from './oirs.rules';

const code = (fn: () => unknown) => { try { fn(); } catch (e) { return e instanceof OirsError ? e.code : 'OTRO'; } return null; };
const ID = '2b0e2d6e-6a7f-4a49-9c1f-0f1f2a3b4c5d';

describe('categoría', () => {
  it('acepta singular, plural y la forma de SIMPLE', () => {
    expect(normalizeCategory('Sugerencias')).toBe('SUGERENCIA');
    expect(normalizeCategory('reclamos_o_denuncias')).toBe('RECLAMO');
    expect(normalizeCategory('Felicitación')).toBe('FELICITACION');
    expect(normalizeCategory('denuncia')).toBe('RECLAMO');
  });
  it('rechaza lo desconocido', () => {
    expect(code(() => normalizeCategory('consulta'))).toBe('CATEGORIA_INVALIDA');
  });
});

describe('plazos', () => {
  const none = new Set<string>();
  it('cuenta días hábiles desde el ingreso (lunes a viernes)', () => {
    // 2027-01-04 es lunes: 5 días hábiles después es el lunes 11.
    expect(dueDates('2027-01-04', { days: 20, internalDays: 5, basis: '' }, none).internalDueAt).toBe('2027-01-11');
    expect(dueDates('2027-01-04', { days: 20, internalDays: 5, basis: '' }, none).dueAt).toBe('2027-02-01');
  });
  it('salta los feriados', () => {
    expect(dueDates('2027-01-04', { days: 20, internalDays: 5, basis: '' }, new Set(['2027-01-06'])).internalDueAt).toBe('2027-01-12');
  });
  it('el plazo interno nunca supera el de respuesta', () => {
    expect(dueDates('2027-01-04', { days: 3, internalDays: 5, basis: '' }, none).internalDueAt).toBe('2027-01-07');
  });
  it('reclamos tienen 10 días y el resto 20 (valores de V6, por validar)', () => {
    expect(DEFAULT_POLICY.RECLAMO.days).toBe(10);
    expect(DEFAULT_POLICY.SOLICITUD.days).toBe(20);
  });
});

describe('entrega', () => {
  it('sensible y sin identidad validada: presencial', () => {
    expect(deliveryFor(false, true)).toEqual({ mode: 'PRESENCIAL', status: 'PENDIENTE_RETIRO' });
  });
  it('con identidad validada o sin dato sensible: electrónica', () => {
    expect(deliveryFor(true, true).mode).toBe('ELECTRONICA');
    expect(deliveryFor(false, false).mode).toBe('ELECTRONICA');
  });
});

describe('derivación según el tipo', () => {
  it('solicitudes y sugerencias van al área, sin fundamento', () => {
    expect(groupKindFor('SOLICITUD', ['FUNCIONARIO'])).toEqual({ groupKind: 'AREA', reason: null });
  });
  it('un reclamo va a una subdirección', () => {
    expect(groupKindFor('RECLAMO', ['SUBDIRECTOR']).groupKind).toBe('SUBDIRECCION');
  });
  it('un reclamo a una jefatura exige fundamento', () => {
    expect(code(() => groupKindFor('RECLAMO', ['JEFATURA'], 'hola'))).toBe('FUNDAMENTO_OBLIGATORIO');
    expect(groupKindFor('RECLAMO', ['JEFATURA'], 'Subdirector con licencia').groupKind).toBe('JEFATURA');
  });
  it('un reclamo no se deriva a cualquier funcionario', () => {
    expect(code(() => groupKindFor('RECLAMO', ['FUNCIONARIO']))).toBe('GRUPO_NO_AUTORIZADO');
  });
  it('si la persona es subdirector y jefatura, vale como subdirección (ruta ordinaria)', () => {
    expect(groupKindFor('RECLAMO', ['JEFATURA', 'SUBDIRECTOR']).groupKind).toBe('SUBDIRECCION');
  });
  it('texto obligatorio con mínimo', () => {
    expect(code(() => requiredText('abc', 'Motivo', 5))).toBe('CAMPO_OBLIGATORIO');
    expect(requiredText('  abcde ', 'Motivo', 5)).toBe('abcde');
  });
});

describe('acciones sobre una derivación', () => {
  it('aceptar solo desde PENDIENTE', () => {
    expect(code(() => assertAssignmentAction('aceptar', 'PENDIENTE'))).toBeNull();
    expect(code(() => assertAssignmentAction('aceptar', 'ACEPTADA'))).toBe('TRANSICION_INVALIDA');
  });
  it('responder y devolver desde pendiente, aceptada u observada; no tras responder', () => {
    for (const s of ['PENDIENTE', 'ACEPTADA', 'OBSERVADA']) {
      expect(code(() => assertAssignmentAction('responder', s))).toBeNull();
      expect(code(() => assertAssignmentAction('devolver', s))).toBeNull();
    }
    expect(code(() => assertAssignmentAction('responder', 'RESPONDIDA'))).toBe('TRANSICION_INVALIDA');
    expect(code(() => assertAssignmentAction('devolver', 'DEVUELTA'))).toBe('TRANSICION_INVALIDA');
  });
});

describe('acciones de OIRS sobre el caso', () => {
  it('se puede derivar más veces mientras el caso esté abierto', () => {
    for (const s of ['INGRESADA', 'DERIVADA', 'EN_REVISION']) expect(code(() => assertRequestAction('derivar', s, []))).toBeNull();
    expect(code(() => assertRequestAction('derivar', 'CERRADA', []))).toBe('TRANSICION_INVALIDA');
  });
  it('responder directo exige que no haya derivaciones vigentes', () => {
    expect(code(() => assertRequestAction('responder_directo', 'INGRESADA', []))).toBeNull();
    expect(code(() => assertRequestAction('responder_directo', 'INGRESADA', ['DEVUELTA', 'ANULADA']))).toBeNull();
    expect(code(() => assertRequestAction('responder_directo', 'DERIVADA', ['ACEPTADA']))).toBe('ASIGNACION_ACTIVA');
  });
  it('aprobar exige revisión y que todos los aportes estén', () => {
    expect(code(() => assertRequestAction('aprobar', 'EN_REVISION', ['RESPONDIDA', 'RESPONDIDA']))).toBeNull();
    expect(code(() => assertRequestAction('aprobar', 'EN_REVISION', ['RESPONDIDA', 'ACEPTADA']))).toBe('APORTES_PENDIENTES');
    expect(code(() => assertRequestAction('aprobar', 'EN_REVISION', ['DEVUELTA']))).toBe('APORTES_PENDIENTES');
    expect(code(() => assertRequestAction('aprobar', 'DERIVADA', ['RESPONDIDA']))).toBe('TRANSICION_INVALIDA');
  });
  it('una derivación devuelta no impide aprobar si las demás respondieron', () => {
    expect(code(() => assertRequestAction('aprobar', 'EN_REVISION', ['RESPONDIDA', 'DEVUELTA']))).toBeNull();
  });
  it('el reintento de envío es solo para ERROR_ENVIO', () => {
    expect(code(() => assertRequestAction('reintentar_envio', 'ERROR_ENVIO', []))).toBeNull();
    expect(code(() => assertRequestAction('reintentar_envio', 'CERRADA', []))).toBe('TRANSICION_INVALIDA');
  });
});

describe('estado del caso según sus derivaciones', () => {
  it('con una derivación sin responder queda DERIVADA', () => {
    expect(requestStatusFromAssignments('INGRESADA', ['PENDIENTE'])).toBe('DERIVADA');
    expect(requestStatusFromAssignments('DERIVADA', ['RESPONDIDA', 'ACEPTADA'])).toBe('DERIVADA');
  });
  it('cuando todas las vigentes responden pasa a revisión de OIRS', () => {
    expect(requestStatusFromAssignments('DERIVADA', ['RESPONDIDA', 'RESPONDIDA', 'DEVUELTA'])).toBe('EN_REVISION');
  });
  it('si no queda ninguna vigente vuelve a INGRESADA', () => {
    expect(requestStatusFromAssignments('DERIVADA', ['DEVUELTA'])).toBe('INGRESADA');
    expect(requestStatusFromAssignments('DERIVADA', [])).toBe('INGRESADA');
  });
  it('una observación de OIRS devuelve el caso a DERIVADA', () => {
    expect(requestStatusFromAssignments('EN_REVISION', ['RESPONDIDA', 'OBSERVADA'])).toBe('DERIVADA');
  });
  it('un caso cerrado o con error de envío no cambia', () => {
    expect(requestStatusFromAssignments('CERRADA', ['PENDIENTE'])).toBe('CERRADA');
    expect(requestStatusFromAssignments('ERROR_ENVIO', ['RESPONDIDA'])).toBe('ERROR_ENVIO');
  });
});

describe('pie de firma', () => {
  it('lista a cada persona una vez y cierra con el Servicio', () => {
    const s = buildSignature([{ name: 'Ana Pérez', position: 'Jefa de Planificación', unit: 'Planificación' }, { name: 'ana pérez' }, { name: 'Luis Soto', position: 'Subdirector' }]);
    expect(s.split('\n')).toEqual(['Ana Pérez · Jefa de Planificación · Planificación', 'Luis Soto · Subdirector', 'Servicio Local de Educación Pública Valparaíso']);
  });
});

describe('código de seguimiento', () => {
  it('son 12 caracteres sin letras confusas y no se repite', () => {
    const a = newTrackingCode();
    expect(a).toMatch(TRACKING_RE);
    expect(newTrackingCode()).not.toBe(a);
  });
  it('se muestra agrupado y se acepta con guiones, espacios y minúsculas', () => {
    expect(formatTracking('ABCDEFGHJKMN')).toBe('ABCD-EFGH-JKMN');
    expect(normalizeTracking('abcd-efgh jkmn')).toBe('ABCDEFGHJKMN');
  });
});

describe('código por correo', () => {
  const secret = 'secreto-de-prueba-0123456789';
  it('son 6 dígitos', () => {
    for (let i = 0; i < 50; i++) expect(newEmailCode()).toMatch(/^\d{6}$/);
  });
  it('se compara sin importar mayúsculas del correo ni espacios del código', () => {
    const h = hashEmailCode(secret, 'Ana@Correo.cl', 'INGRESO', '123456');
    expect(codeMatches(h, secret, 'ana@correo.cl', 'INGRESO', ' 123456 ')).toBe(true);
  });
  it('no vale para otro correo, otro propósito ni otro código', () => {
    const h = hashEmailCode(secret, 'ana@correo.cl', 'INGRESO', '123456');
    expect(codeMatches(h, secret, 'luis@correo.cl', 'INGRESO', '123456')).toBe(false);
    expect(codeMatches(h, secret, 'ana@correo.cl', 'SEGUIMIENTO', '123456')).toBe(false);
    expect(codeMatches(h, secret, 'ana@correo.cl', 'INGRESO', '654321')).toBe(false);
  });
  it('el correo se enmascara', () => {
    expect(maskEmail('ana.perez@correo.cl')).toBe('an*******@correo.cl');
  });
});

describe('límite de envíos de código', () => {
  const now = new Date('2027-01-04T12:00:00Z');
  it('exige un minuto entre envíos', () => {
    const r = codeSendDecision({ lastSentAt: new Date(now.getTime() - 20_000), emailCountHour: 1, ipCountHour: 1, now });
    expect(r).toMatchObject({ ok: false, code: 'ESPERE_UN_MINUTO', retryAfterSec: 40 });
  });
  it('limita por correo y por IP', () => {
    expect(codeSendDecision({ lastSentAt: null, emailCountHour: CODE_LIMITS.perEmailHour, ipCountHour: 0, now })).toMatchObject({ ok: false, code: 'DEMASIADOS_CODIGOS' });
    expect(codeSendDecision({ lastSentAt: null, emailCountHour: 0, ipCountHour: CODE_LIMITS.perIpHour, now })).toMatchObject({ ok: false, code: 'DEMASIADOS_CODIGOS' });
  });
  it('permite el envío normal', () => {
    expect(codeSendDecision({ lastSentAt: null, emailCountHour: 2, ipCountHour: 3, now })).toEqual({ ok: true });
  });
});

describe('permiso temporal del ciudadano', () => {
  const secret = 'secreto-de-prueba-0123456789';
  it('se verifica y devuelve el código verificado', () => {
    expect(verifyCitizenToken(secret, signCitizenToken(secret, ID))).toBe(ID);
  });
  it('vence a los 30 minutos', () => {
    const t = signCitizenToken(secret, ID, 1_000_000);
    expect(verifyCitizenToken(secret, t, 1_000_000 + CITIZEN_TOKEN_TTL_MS - 1)).toBe(ID);
    expect(verifyCitizenToken(secret, t, 1_000_000 + CITIZEN_TOKEN_TTL_MS + 1)).toBeNull();
  });
  it('se rechaza si se altera o se firma con otro secreto', () => {
    const t = signCitizenToken(secret, ID);
    expect(verifyCitizenToken(secret, t.replace(ID, ID.replace('2b0e', '2b0f')))).toBeNull();
    expect(verifyCitizenToken('otro-secreto-0123456789-abcdef', t)).toBeNull();
    expect(verifyCitizenToken(secret, 'basura')).toBeNull();
  });
});
