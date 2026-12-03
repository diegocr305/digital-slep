-- Ajustes de privilegios DESPUÉS de cada `prisma migrate deploy`. Lo ejecuta deploy.sh con el rol slep_owner.
\set ON_ERROR_STOP on

-- Auditoría append-only: además del trigger, la aplicación no tiene UPDATE ni DELETE sobre la tabla.
REVOKE UPDATE, DELETE, TRUNCATE ON "AuditEvent" FROM slep_app;
-- La tabla de migraciones de Prisma es solo del dueño.
REVOKE ALL ON "_prisma_migrations" FROM slep_app;
