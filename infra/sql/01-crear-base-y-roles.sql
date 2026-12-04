-- Crea una base de SLEP Digital y sus dos roles en la instancia administrada slepv-pg-prod.
-- Se ejecuta UNA VEZ por ambiente, con el usuario maestro (dbmasteruser), desde la instancia web:
--
--   Producción: -v db=slep_digital    -v owner=slep_owner    -v app=slep_app
--   QA:         -v db=slep_digital_qa -v owner=slep_qa_owner -v app=slep_qa_app
--
--   psql "host=ENDPOINT_PRIVADO port=5432 dbname=postgres user=dbmasteruser sslmode=verify-full sslrootcert=/opt/slep-digital/certs/rds-global-bundle.pem" \
--        -v db=slep_digital -v owner=slep_owner -v app=slep_app -v owner_pw="'...'" -v app_pw="'...'" -f 01-crear-base-y-roles.sql
--
-- No modifica otras bases (RGM, reservas, etc.). Contraseñas: openssl rand -base64 32 (no se guardan en este archivo).

\set ON_ERROR_STOP on

-- Rol dueño del esquema: solo para migraciones y respaldos.
CREATE ROLE :"owner" LOGIN PASSWORD :owner_pw;
-- Rol de la aplicación: solo lectura/escritura de datos; no crea ni altera tablas.
CREATE ROLE :"app" LOGIN PASSWORD :app_pw CONNECTION LIMIT 20;

-- En RDS/Lightsail el maestro debe ser miembro del rol para asignarle la propiedad de la base.
GRANT :"owner" TO CURRENT_USER;
CREATE DATABASE :"db" OWNER :"owner" ENCODING 'UTF8' TEMPLATE template0;
REVOKE CONNECT, TEMPORARY ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO :"owner", :"app";

\connect :db

REVOKE ALL ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO :"owner";
GRANT USAGE ON SCHEMA public TO :"app";

-- Privilegios por defecto sobre todo lo que cree el dueño (migraciones presentes y futuras).
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO :"app";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO :"app";

-- El rol de aplicación no puede crear objetos ni usar otras bases por defecto.
ALTER ROLE :"app" SET search_path = public;
ALTER ROLE :"app" SET statement_timeout = '30s';
ALTER ROLE :"app" SET idle_in_transaction_session_timeout = '60s';

-- Quita la membresía explícita otorgada arriba. En PostgreSQL 16+ el creador conserva una membresía
-- administrativa automática sobre los roles que crea (comportamiento normal del motor).
REVOKE :"owner" FROM CURRENT_USER;
