import { QR_TTL_MS, repeatMessage, checkPin, checkSequence, clientKey, csvCell, distanceMeters, evaluateGeofence, formatDeviceCode, hashPhoneKey, hashPin, phoneDecision, markHash, newDeviceToken, nextKind, normalizeDeviceCode, pinProblem, santiagoDay, signQr, verifyQr } from './marcaje.rules';

const SITE = { lat: -33.040410790736296, lng: -71.62572358824164, radiusM: 100, accuracyTolM: 50, maxAccuracyM: 150 };
/** Punto a `m` metros al norte del centro. */
const north = (m: number, accuracy: number | null = 10) => ({ lat: SITE.lat + m / 111_320, lng: SITE.lng, accuracy });

describe('geocerca', () => {
  it('mide la distancia en metros', () => {
    expect(distanceMeters(SITE, north(100))).toBeGreaterThan(98);
    expect(distanceMeters(SITE, north(100))).toBeLessThan(102);
    expect(distanceMeters(SITE, SITE)).toBe(0);
  });
  it('acepta dentro del radio y rechaza fuera', () => {
    expect(evaluateGeofence(SITE, north(30))).toMatchObject({ result: 'DENTRO', distanceM: 30 });
    expect(evaluateGeofence(SITE, north(150, 10))).toMatchObject({ result: 'FUERA' });
  });
  it('suma la imprecisión del GPS al radio, con tope, para no rechazar a quien está dentro', () => {
    expect(evaluateGeofence(SITE, north(120, 30)).result).toBe('DENTRO'); // 100 + 30
    expect(evaluateGeofence(SITE, north(120, 10)).result).toBe('FUERA'); // 100 + 10
    expect(evaluateGeofence(SITE, north(145, 140)).result).toBe('DENTRO'); // la tolerancia tiene tope de 50 → 150
    expect(evaluateGeofence(SITE, north(160, 140)).result).toBe('FUERA');
  });
  it('sin precisión suficiente no decide', () => {
    expect(evaluateGeofence(SITE, north(10, 400)).result).toBe('SIN_PRECISION');
    expect(evaluateGeofence(SITE, north(10, null)).result).toBe('SIN_PRECISION');
    expect(evaluateGeofence(SITE, { lat: NaN, lng: 0, accuracy: 5 }).result).toBe('SIN_PRECISION');
    expect(evaluateGeofence(SITE, { lat: 200, lng: 0, accuracy: 5 }).result).toBe('SIN_PRECISION');
  });
  it('Viña del Mar y Quillota quedan fuera', () => {
    expect(evaluateGeofence(SITE, { lat: -33.0245, lng: -71.5518, accuracy: 15 }).result).toBe('FUERA');
    expect(evaluateGeofence(SITE, { lat: -32.8803, lng: -71.2486, accuracy: 15 }).result).toBe('FUERA');
  });
});

describe('código QR firmado', () => {
  const secret = 'x'.repeat(40);
  it('se verifica mientras está vigente', () => {
    const t = signQr(secret, 'dev-1', 1_000_000);
    expect(verifyQr(secret, t, 1_000_000 + 10_000)).toMatchObject({ ok: true, payload: { d: 'dev-1' } });
  });
  it('vence y rechaza uno del futuro', () => {
    const t = signQr(secret, 'dev-1', 1_000_000);
    expect(verifyQr(secret, t, 1_000_000 + QR_TTL_MS + 1)).toEqual({ ok: false, code: 'QR_VENCIDO' });
    expect(QR_TTL_MS).toBe(120_000); // 2 minutos por defecto
    expect(verifyQr(secret, t, 1_000_000 + 119_000)).toMatchObject({ ok: true });
    expect(verifyQr(secret, t, 1_000_000 + 61_000, 60_000)).toEqual({ ok: false, code: 'QR_VENCIDO' }); // vigencia configurable
    expect(verifyQr(secret, t, 1_000_000 + 59_000, 60_000)).toMatchObject({ ok: true });
    expect(verifyQr(secret, t, 1_000_000 - 60_000)).toEqual({ ok: false, code: 'QR_VENCIDO' });
  });
  it('rechaza uno alterado, de otra clave o mal formado', () => {
    const t = signQr(secret, 'dev-1', 1_000_000);
    const [v, body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ d: 'dev-2', i: 1_000_000, n: 'abc' })).toString('base64url');
    expect(verifyQr(secret, `${v}.${forged}.${sig}`, 1_000_000)).toEqual({ ok: false, code: 'QR_INVALIDO' });
    expect(verifyQr('y'.repeat(40), t, 1_000_000)).toEqual({ ok: false, code: 'QR_INVALIDO' });
    expect(verifyQr(secret, 'basura', 1_000_000)).toEqual({ ok: false, code: 'QR_INVALIDO' });
    expect(verifyQr(secret, `${v}.${body}.`, 1_000_000)).toEqual({ ok: false, code: 'QR_INVALIDO' });
    expect(signQr(secret, 'dev-1', 1)).not.toBe(signQr(secret, 'dev-1', 1)); // cada código lleva un valor único
  });
});

describe('PIN', () => {
  it('exige 6 dígitos y descarta los previsibles', () => {
    expect(pinProblem('483920')).toBeNull();
    expect(pinProblem('12345')).not.toBeNull();
    expect(pinProblem('abcdef')).not.toBeNull();
    expect(pinProblem('111111')).not.toBeNull();
    expect(pinProblem('123456')).not.toBeNull();
    expect(pinProblem('654321')).not.toBeNull();
    expect(pinProblem('123456', '12345678-5')).not.toBeNull();
    expect(pinProblem('345678', '12345678-5')).not.toBeNull(); // termina el RUN
    expect(pinProblem('483920', '12345678-5')).toBeNull();
  });
  it('se guarda con hash y se compara sin revelar si el PIN existe', async () => {
    const h = await hashPin('483920');
    expect(h).not.toContain('483920');
    expect(await checkPin('483920', h)).toBe(true);
    expect(await checkPin('483921', h)).toBe(false);
    expect(await checkPin('483920', null)).toBe(false);
    expect(await hashPin('483920')).not.toBe(h); // sal distinta
  });
});

describe('secuencia del día', () => {
  const t0 = new Date('2026-12-14T11:00:00Z');
  const min = (n: number) => new Date(t0.getTime() + n * 60_000);
  const entry = [{ kind: 'ENTRADA', at: t0 }];
  it('la persona elige la marca: entrada, salida y de nuevo entrada, sin rechazo por el orden', () => {
    expect(checkSequence('ENTRADA', [], t0, 5)).toEqual({ ok: true, kind: 'ENTRADA', repeat: null });
    expect(checkSequence('SALIDA', entry, min(480), 5)).toEqual({ ok: true, kind: 'SALIDA', repeat: null });
    expect(checkSequence('ENTRADA', [...entry, { kind: 'SALIDA', at: min(240) }], min(300), 5)).toEqual({ ok: true, kind: 'ENTRADA', repeat: null });
  });
  it('una marca igual a la anterior se registra, pero con aviso', () => {
    expect(checkSequence('ENTRADA', entry, min(30), 5)).toEqual({ ok: true, kind: 'ENTRADA', repeat: { type: 'IGUAL', prevAt: t0 } });
    const exits = [...entry, { kind: 'SALIDA', at: min(60) }];
    expect(checkSequence('SALIDA', exits, min(120), 5)).toEqual({ ok: true, kind: 'SALIDA', repeat: { type: 'IGUAL', prevAt: min(60) } });
  });
  it('una salida sin ninguna marca antes se registra, con aviso', () => {
    expect(checkSequence('SALIDA', [], t0, 5)).toEqual({ ok: true, kind: 'SALIDA', repeat: { type: 'SIN_ENTRADA' } });
  });
  it('rechaza el doble toque (misma marca en menos de un minuto)', () => {
    expect(checkSequence('ENTRADA', entry, new Date(t0.getTime() + 20_000), 5)).toEqual({ ok: false, code: 'INTERVALO_MINIMO', minutesLeft: 1 });
  });
  it('respeta el intervalo mínimo entre la entrada y la salida', () => {
    expect(checkSequence('SALIDA', entry, min(2), 5)).toEqual({ ok: false, code: 'INTERVALO_MINIMO', minutesLeft: 3 });
    expect(checkSequence('SALIDA', entry, min(2), 0)).toEqual({ ok: true, kind: 'SALIDA', repeat: null });
  });
  it('redacta el aviso de la marca repetida', () => {
    expect(repeatMessage('ENTRADA', { type: 'IGUAL', prevAt: t0 })).toMatch(/Ya tenía una entrada registrada hoy a las \d\d:\d\d y esta se registró igualmente/);
    expect(repeatMessage('SALIDA', { type: 'SIN_ENTRADA' })).toMatch(/salida sin tener una entrada/);
  });
  it('sugiere la marca contraria a la última', () => {
    expect(nextKind([])).toBe('ENTRADA');
    expect(nextKind(entry)).toBe('SALIDA');
    expect(nextKind([...entry, { kind: 'SALIDA', at: min(60) }])).toBe('ENTRADA');
  });
});

describe('huella y utilidades', () => {
  it('la huella cambia si cambia cualquier dato o la marca anterior', () => {
    const base = { prevHash: null, userId: 'u', kind: 'ENTRADA', at: new Date('2026-12-14T11:00:00Z'), channel: 'TABLETA', deviceId: 'd', siteId: 's', authMethod: 'pin', status: 'VALIDA' };
    const h = markHash(base);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(markHash(base)).toBe(h);
    expect(markHash({ ...base, kind: 'SALIDA' })).not.toBe(h);
    expect(markHash({ ...base, prevHash: 'abc' })).not.toBe(h);
    expect(markHash({ ...base, at: new Date('2026-12-14T11:00:01Z') })).not.toBe(h);
  });
  it('día en hora de Santiago, equipo y CSV seguro', () => {
    expect(santiagoDay(new Date('2026-12-15T02:30:00Z'))).toBe('2026-12-14'); // 23:30 en Chile
    expect(clientKey('1.2.3.4', 'x')).toBe(clientKey('1.2.3.4', 'x'));
    expect(clientKey('1.2.3.4', 'x')).not.toBe(clientKey('1.2.3.5', 'x'));
    expect(csvCell('=SUMA(A1)')).toBe("'=SUMA(A1)");
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('di "hola"')).toBe('"di ""hola"""');
  });
});

describe('código de la tableta', () => {
  it('son 32 letras y números sin caracteres que se confunden, distintos cada vez', () => {
    const codes = Array.from({ length: 200 }, () => newDeviceToken());
    expect(codes.every((c) => /^[A-HJKMNP-Z2-9]{32}$/.test(c))).toBe(true);
    expect(new Set(codes).size).toBe(200);
    expect(codes.join('')).not.toMatch(/[ILO01]/);
  });
  it('se muestra con guiones y se acepta escrito a mano', () => {
    const c = 'ABCDEFGHJKMNPQRSTUVWXYZ234567892'.slice(0, 32);
    expect(formatDeviceCode(c)).toBe('ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2-3456-7892');
    expect(normalizeDeviceCode(' abcd-efgh jkmn-pqrs-tuvw-xyz2-3456-7892 ')).toBe(c);
  });
});
describe('celular de confianza', () => {
  const d = (o: Partial<Parameters<typeof phoneDecision>[0]>) => phoneDecision({ hasKey: true, mineActive: 1, matchesMine: false, usedByOthers: false, ...o });
  it('coincide o es el primero: válida; si no, observada con el motivo', () => {
    expect(d({ matchesMine: true })).toEqual({ check: 'COINCIDE', observed: null });
    expect(d({ mineActive: 0 })).toEqual({ check: 'PRIMERO', observed: null });
    expect(d({})).toEqual({ check: 'DISTINTO', observed: 'celular distinto al registrado' });
    expect(d({ hasKey: false, mineActive: 0 })).toEqual({ check: 'SIN_CLAVE', observed: 'celular sin identificar' });
    expect(d({ usedByOthers: true, mineActive: 0 })).toEqual({ check: 'DE_OTRA_PERSONA', observed: 'celular registrado por otra persona' });
  });
  it('la huella de la clave no se repite y no es la clave', () => {
    expect(hashPhoneKey('abcdefghijklmnopqrstuvwx')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashPhoneKey('abcdefghijklmnopqrstuvwx')).not.toBe(hashPhoneKey('abcdefghijklmnopqrstuvwy'));
  });
});
