import { readFileSync } from 'node:fs';
import type { PoolConfig } from 'pg';

/**
 * Configuración de node-postgres a partir de DATABASE_URL (la misma que usa Prisma).
 * Se eliminan los parámetros ssl* de la URL porque pg y Prisma los interpretan distinto
 * (en pg, "sslcert" es un certificado de CLIENTE). TLS se configura explícitamente:
 * con DATABASE_CA_FILE se verifica el certificado del servidor; sin él, se respeta sslmode=disable/require.
 */
export function pgPoolConfig(databaseUrl: string, caFile?: string, max = 3): PoolConfig {
  const url = new URL(databaseUrl);
  const sslmode = url.searchParams.get('sslmode');
  for (const k of [...url.searchParams.keys()]) if (k.startsWith('ssl') || k === 'schema') url.searchParams.delete(k);
  const config: PoolConfig = { connectionString: url.toString(), max };
  if (caFile) config.ssl = { ca: readFileSync(caFile, 'utf8'), rejectUnauthorized: true };
  else if (sslmode && sslmode !== 'disable') config.ssl = { rejectUnauthorized: false };
  return config;
}