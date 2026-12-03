-- Crea la base slep_digital y sus roles en la instancia administrada slepv-pg-prod.
-- La ejecuta UNA VEZ el administrador con el usuario maestro (dbmasteruser), desde la instancia web:
--
--   psql "host=ENDPOINT_PRIVADO port=5432 dbname=postgres user=dbmasteruser sslmode=verify-full sslrootcert=/opt/slep-digital/certs/rds-global-bundle.pem" \
--        -v owner_pw="'...'" -v app_pw="'...'" -f 01-crear-base-y-roles.sql
--
-- No modifica otras bases (RGM, reservas, etc.). Contraseñas: openssl rand -base64 32 (no se guardan en este archivo).

\set ON_ERROR_STOP on

-- Rol dueño del esquema: solo para migraciones.
CREATE ROLE slep_owner LOGIN PASSWORD :owner_pw;
-- Rol de la aplicación: solo lectura/escritura de datos; no crea ni altera tablas.
CREATE ROLE slep_app LOGIN PASSWORD :app_pw CONNECTION LIMIT 20;

-- En RDS/Lightsail el maestro debe ser miembro del rol para asignarle la propiedad de la base.
GRANT slep_owner TO CURRENT_USER;
CREATE DATABASE slep_digital OWNER slep_owner ENCODING 'UTF8' TEMPLATE template0;
REVOKE CONNECT, TEMPORARY ON DATABASE slep_digital FROM PUBLIC;
GRANT CONNECT ON DATABASE slep_digital TO slep_owner, slep_app;

\connect slep_digital

REVOKE ALL ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO slep_owner;
GRANT USAGE ON SCHEMA public TO slep_app;

-- Privilegios por defecto sobre todo lo que cree slep_owner (migraciones presentes y futuras).
ALTER DEFAULT PRIVILEGES FOR ROLE slep_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO slep_app;
ALTER DEFAULT PRIVILEGES FOR ROLE slep_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO slep_app;
ALTER DEFAULT PRIVILEGES FOR ROLE slep_owner IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO slep_app;

-- El rol de aplicación no puede crear objetos ni usar otras bases por defecto.
ALTER ROLE slep_app SET search_path = public;
ALTER ROLE slep_app SET statement_timeout = '30s';
ALTER ROLE slep_app SET idle_in_transaction_session_timeout = '60s';

-- Quita la membresía explícita otorgada arriba. En PostgreSQL 16+ el creador conserva una membresía
-- administrativa automática sobre los roles que crea (comportamiento normal del motor).
REVOKE slep_owner FROM CURRENT_USER;
