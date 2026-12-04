import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import { Global, Module } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { loadEnv } from '../config/env';

export const DOCUMENT_STORAGE = Symbol('DOCUMENT_STORAGE');

export interface StoredObject {
  key: string;
  sha256: string;
  size: number;
}

/** Contrato de almacenamiento. Las claves son rutas lógicas, nunca URLs públicas. */
export interface DocumentStorage {
  put(key: string, data: Buffer, contentType: string): Promise<StoredObject>;
  get(key: string): Promise<Buffer>;
  head(key: string): Promise<{ size: number } | null>;
  /** Restringido por política: los documentos firmados no se eliminan. */
  delete(key: string): Promise<void>;
}

export function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Claves seguras: sin "..", sin barra inicial ni caracteres de control. */
export function assertSafeKey(key: string) {
  if (!key || key.startsWith('/') || key.split('/').some((p) => p === '..' || p === '') || /[\x00-\x1f\\]/.test(key)) {
    throw new Error('Clave de almacenamiento inválida');
  }
}

function assertDeletable(key: string) {
  if (key.includes('firmada')) throw new Error('No se permite eliminar documentos firmados');
}

/** Solo desarrollo: sistema de archivos local con datos ficticios. */
export class LocalDevStorage implements DocumentStorage {
  constructor(private readonly root: string) {}

  private resolve(key: string): string {
    assertSafeKey(key);
    const full = path.resolve(this.root, key);
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error('Clave de almacenamiento inválida');
    return full;
  }

  async put(key: string, data: Buffer): Promise<StoredObject> {
    const full = this.resolve(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data);
    return { key, sha256: sha256(data), size: data.length };
  }
  async get(key: string): Promise<Buffer> {
    return fs.readFile(this.resolve(key));
  }
  async head(key: string) {
    try {
      const s = await fs.stat(this.resolve(key));
      return { size: s.size };
    } catch {
      return null;
    }
  }
  async delete(key: string) {
    assertDeletable(key);
    await fs.rm(this.resolve(key), { force: true });
  }
}

/**
 * Bucket privado de Lightsail Object Storage (API compatible con S3).
 * Credenciales: si no hay claves de acceso, usa la cadena por defecto del SDK, que cubre el
 * "acceso a recursos" de Lightsail (instancia asociada al bucket, sin claves en el servidor).
 * Nunca genera URLs públicas: el backend descarga y entrega el archivo tras validar permisos.
 */
export class S3CompatibleStorage implements DocumentStorage {
  /** prefix separa ambientes que comparten el bucket (QA usa "qa/"); la clave lógica guardada en la base no lo incluye. */
  constructor(private readonly client: S3Client, private readonly bucket: string, private readonly prefix = '') {}

  private k(key: string) {
    assertSafeKey(key);
    return this.prefix + key;
  }

  static fromEnv(env: ReturnType<typeof loadEnv>) {
    const client = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: env.S3_ACCESS_KEY_ID ? { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY! } : undefined,
      maxAttempts: 3,
    });
    return new S3CompatibleStorage(client, env.S3_BUCKET!, env.STORAGE_PREFIX);
  }

  async put(key: string, data: Buffer, contentType: string): Promise<StoredObject> {
    const hash = sha256(data);
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket, Key: this.k(key), Body: data, ContentType: contentType, ContentLength: data.length,
      Metadata: { sha256: hash }, // el hash autoritativo está en PostgreSQL; este sirve para auditoría del bucket
    }));
    return { key, sha256: hash, size: data.length };
  }

  async get(key: string): Promise<Buffer> {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.k(key) }));
    if (!r.Body) throw new Error('Objeto vacío');
    return Buffer.from(await r.Body.transformToByteArray());
  }

  async head(key: string) {
    try {
      const r = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: this.k(key) }));
      return { size: Number(r.ContentLength ?? 0) };
    } catch (e) {
      if (e instanceof S3ServiceException && (e.$metadata.httpStatusCode === 404 || e.name === 'NotFound')) return null;
      throw e;
    }
  }

  async delete(key: string) {
    assertDeletable(key);
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: this.k(key) }));
  }
}

@Global()
@Module({
  providers: [
    {
      provide: DOCUMENT_STORAGE,
      useFactory: (): DocumentStorage => {
        const env = loadEnv();
        return env.STORAGE_PROVIDER === 's3' ? S3CompatibleStorage.fromEnv(env) : new LocalDevStorage(env.STORAGE_LOCAL_DIR);
      },
    },
  ],
  exports: [DOCUMENT_STORAGE],
})
export class StorageModule {}
