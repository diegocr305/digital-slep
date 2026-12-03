/**
 * Carga apps/api/.env si existe, ANTES de importar cualquier otro módulo (debe ser el primer import de main.ts).
 * No sobrescribe variables ya definidas: en producción vienen del entorno del contenedor.
 */
try {
  process.loadEnvFile('.env');
} catch {
  /* sin archivo .env */
}