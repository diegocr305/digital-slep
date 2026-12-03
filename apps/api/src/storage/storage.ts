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
  /** Restringido por política: los originales firmados no se eliminan. */
  delete(key: string): Promise<void>;
}

export function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Solo desarrollo: sistema de archivos local con datos ficticios. */
export class LocalDevStorage implements DocumentStorage {
  constructor(private readonly root: string) {}

  private resolve(key: string): string {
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
    if (key.includes('firmada')) throw new Error('No se permite eliminar documentos firmados');
    await fs.rm(this.resolve(key), { force: true });
  }
}

@Global()
@Module({
  providers: [
    {
      provide: DOCUMENT_STORAGE,
      useFactory: (): DocumentStorage => {
        const env = loadEnv();
        if (env.STORAGE_PROVIDER === 'local') return new LocalDevStorage(env.STORAGE_LOCAL_DIR);
        throw new Error('S3CompatibleStorage pendiente: el bucket de Lightsail aún no existe');
      },
    },
  ],
  exports: [DOCUMENT_STORAGE],
})
export class StorageModule {}
