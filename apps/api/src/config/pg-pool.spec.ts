import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pgPoolConfig } from './pg-pool';

describe('pgPoolConfig', () => {
  it('local sin TLS: conserva credenciales y quita schema', () => {
    const c = pgPoolConfig('postgresql://u:p@localhost:5433/db?schema=public');
    expect(c.connectionString).toBe('postgresql://u:p@localhost:5433/db');
    expect(c.ssl).toBeUndefined();
  });
  it('con CA: verifica el servidor y elimina parámetros ssl de Prisma', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ca-'));
    const ca = join(dir, 'ca.pem');
    writeFileSync(ca, '-----BEGIN CERTIFICATE-----\nX\n-----END CERTIFICATE-----\n');
    const c = pgPoolConfig('postgresql://u:p@db.internal:5432/slep_digital?sslmode=require&sslcert=/app/certs/rds.pem&sslaccept=strict', ca);
    expect(c.connectionString).toBe('postgresql://u:p@db.internal:5432/slep_digital');
    expect(c.ssl).toMatchObject({ rejectUnauthorized: true });
    expect((c.ssl as { ca: string }).ca).toContain('BEGIN CERTIFICATE');
  });
});