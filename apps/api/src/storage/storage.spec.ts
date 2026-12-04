import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import { mockClient } from 'aws-sdk-client-mock';
import { S3CompatibleStorage, assertSafeKey, sha256 } from './storage';

const s3 = mockClient(S3Client);
const storage = new S3CompatibleStorage(new S3Client({ region: 'us-east-1' }), 'slep-digital-documentos-prod');
const key = 'documentos/actas/2026/12/abc/v1/acta-original.pdf';

beforeEach(() => s3.reset());

describe('S3CompatibleStorage', () => {
  it('put envía bucket, clave, tipo y hash, sin ACL pública', async () => {
    s3.on(PutObjectCommand).resolves({});
    const data = Buffer.from('%PDF-1.4 x');
    const r = await storage.put(key, data, 'application/pdf');
    expect(r).toEqual({ key, sha256: sha256(data), size: data.length });
    const input = s3.commandCalls(PutObjectCommand)[0].args[0].input;
    expect(input).toMatchObject({ Bucket: 'slep-digital-documentos-prod', Key: key, ContentType: 'application/pdf', Metadata: { sha256: sha256(data) } });
    expect(input.ACL).toBeUndefined();
  });

  it('get devuelve el contenido', async () => {
    s3.on(GetObjectCommand).resolves({ Body: { transformToByteArray: async () => new Uint8Array(Buffer.from('hola')) } } as never);
    expect((await storage.get(key)).toString()).toBe('hola');
  });

  it('head devuelve null si no existe', async () => {
    s3.on(HeadObjectCommand).rejects(new S3ServiceException({ name: 'NotFound', $fault: 'client', $metadata: { httpStatusCode: 404 }, message: 'nf' }));
    expect(await storage.head(key)).toBeNull();
  });

  it('nunca elimina documentos firmados', async () => {
    s3.on(DeleteObjectCommand).resolves({});
    await expect(storage.delete('documentos/actas/2026/12/abc/v1/acta-firmada.pdf')).rejects.toThrow();
    await expect(storage.delete('documentos/actas/2026/12/abc/v1/acta-firmada-manuscrita.pdf')).rejects.toThrow();
    expect(s3.commandCalls(DeleteObjectCommand)).toHaveLength(0);
  });

  it('con prefijo de ambiente escribe y lee bajo "qa/" sin cambiar la clave lógica', async () => {
    s3.on(PutObjectCommand).resolves({});
    s3.on(HeadObjectCommand).resolves({ ContentLength: 3 });
    const qa = new S3CompatibleStorage(new S3Client({ region: 'us-east-1' }), 'slepv-digital-documentos-prod', 'qa/');
    const r = await qa.put(key, Buffer.from('abc'), 'application/pdf');
    expect(r.key).toBe(key);
    expect(s3.commandCalls(PutObjectCommand)[0].args[0].input.Key).toBe(`qa/${key}`);
    await qa.head(key);
    expect(s3.commandCalls(HeadObjectCommand)[0].args[0].input.Key).toBe(`qa/${key}`);
  });

  it('rechaza claves peligrosas', () => {
    for (const k of ['../x', '/abs', 'a//b', 'a/../b', 'a\\b', '']) expect(() => assertSafeKey(k)).toThrow();
    expect(() => assertSafeKey(key)).not.toThrow();
  });
});
