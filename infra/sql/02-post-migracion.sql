-- Ajustes de privilegios DESPUÉS de cada `prisma migrate deploy`. Lo ejecuta deploy.sh con el rol dueño.
--   psql -v app=slep_app -f 02-post-migracion.sql        (QA: -v app=slep_qa_app)
\set ON_ERROR_STOP on

-- Auditoría append-only: además del trigger, la aplicación no tiene UPDATE ni DELETE sobre la tabla.
REVOKE UPDATE, DELETE, TRUNCATE ON "AuditEvent" FROM :"app";
-- La tabla de migraciones de Prisma es solo del dueño.
REVOKE ALL ON "_prisma_migrations" FROM :"app";
