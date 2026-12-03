import { jwtVerify } from 'jose';
import { createHash } from 'node:crypto';
import { FIRMAGOB_TEST_SANDBOX, FIRMAGOB_URL, FirmaGobClient, FirmaGobError, chileIso, firmaGobToken } from './firmagob.client';

const pdf = Buffer.from('%PDF-1.4\n% acta de prueba\n%%EOF\n');
const signed = Buffer.from('%PDF-1.4\n/ByteRange [0 1 2 3]\n%%EOF\n');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const cfg = { env: 'test' as const, apiTokenKey: FIRMAGOB_TEST_SANDBOX.apiTokenKey, secret: FIRMAGOB_TEST_SANDBOX.secret, entity: FIRMAGOB_TEST_SANDBOX.entity };

function fakeFetch(status: number, body: object) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

describe('token FirmaGob (JWT HS256)', () => {
  it('lleva run sin DV, entity, purpose y expiración en hora chilena, verificable con el secreto', async () => {
    const now = new Date('2026-12-03T18:00:00Z');
    const token = firmaGobToken(cfg.secret, { run: '22222222', entity: cfg.entity, purpose: 'Desatendido' }, now, 5);
    const { payload, protectedHeader } = await jwtVerify(token, new TextEncoder().encode(cfg.secret), { currentDate: now });
    expect(protectedHeader.alg).toBe('HS256');
    expect(payload).toEqual({ run: '22222222', entity: cfg.entity, purpose: 'Desatendido', expiration: chileIso(new Date(now.getTime() + 5 * 60_000)) });
    expect(payload.expiration).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  });
  it('rechaza RUN con DV o puntos y expiraciones mayores a 30 minutos', () => {
    expect(() => firmaGobToken(cfg.secret, { run: '22.222.222-2', entity: 'x', purpose: 'y' })).toThrow();
    expect(() => firmaGobToken(cfg.secret, { run: '22222222', entity: 'x', purpose: 'y' }, new Date(), 31)).toThrow();
  });
});

describe('FirmaGobClient.signPdf', () => {
  it('envía el cuerpo del manual al ambiente TEST, con OTP solo en firma atendida', async () => {
    const f = fakeFetch(200, { files: [{ status: 'OK', content: signed.toString('base64'), checksum_original: sha(pdf) }], idSolicitud: 570880299954241865 });
    const r = await new FirmaGobClient(cfg, f.fn).signPdf({ run: '11111111', purpose: 'Propósito General', otp: '123456', pdf, description: 'Acta' });
    expect(f.calls[0].url).toBe(FIRMAGOB_URL.test);
    expect((f.calls[0].init.headers as Record<string, string>).OTP).toBe('123456');
    const body = JSON.parse(String(f.calls[0].init.body));
    expect(body.api_token_key).toBe('sandbox');
    expect(body.files).toEqual([{ 'content-type': 'application/pdf', content: pdf.toString('base64'), description: 'Acta', checksum: sha(pdf) }]);
    expect(Buffer.compare(r.signedPdf, signed)).toBe(0);
    expect(r.requestId).toBeDefined();

    const g = fakeFetch(200, { files: [{ status: 'OK', content: signed.toString('base64'), checksum_original: sha(pdf) }] });
    await new FirmaGobClient(cfg, g.fn).signPdf({ run: '22222222', purpose: 'Desatendido', pdf, description: 'Acta' });
    expect((g.calls[0].init.headers as Record<string, string>).OTP).toBeUndefined();
  });

  it('no acepta un documento que no corresponde al enviado ni una respuesta sin firma', async () => {
    const wrong = fakeFetch(200, { files: [{ status: 'OK', content: signed.toString('base64'), checksum_original: 'f'.repeat(64) }] });
    await expect(new FirmaGobClient(cfg, wrong.fn).signPdf({ run: '22222222', purpose: 'Desatendido', pdf, description: 'x' })).rejects.toThrow(/no corresponde/);
    const unsigned = fakeFetch(200, { files: [{ status: 'OK', content: pdf.toString('base64'), checksum_original: sha(pdf) }] });
    await expect(new FirmaGobClient(cfg, unsigned.fn).signPdf({ run: '22222222', purpose: 'Desatendido', pdf, description: 'x' })).rejects.toThrow(/PDF firmado/);
  });

  it('propaga los errores documentados (p. ej. OTP inválido) y respeta el máximo de 5 MB', async () => {
    const otp = fakeFetch(400, { status: 400, error: 'Debe ingresar un código OTP Válido' });
    await expect(new FirmaGobClient(cfg, otp.fn).signPdf({ run: '11111111', purpose: 'Propósito General', otp: '000000', pdf, description: 'x' }))
      .rejects.toMatchObject({ status: 400, reason: 'Debe ingresar un código OTP Válido' } satisfies Partial<FirmaGobError>);
    const big = Buffer.concat([pdf, Buffer.alloc(5 * 1024 * 1024)]);
    await expect(new FirmaGobClient(cfg, otp.fn).signPdf({ run: '1', purpose: 'p', pdf: big, description: 'x' })).rejects.toThrow(/5 MB/);
  });
});
