\getenv app_password ORDELAN_LOCAL_DB_APP_PASSWORD
\getenv migrator_password ORDELAN_LOCAL_DB_MIGRATOR_PASSWORD
\getenv runtime_password ORDELAN_LOCAL_DB_RUNTIME_PASSWORD

BEGIN;
SELECT format('CREATE ROLE ordelan_probe LOGIN PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ordelan_probe') \gexec
ALTER ROLE ordelan_probe LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD :'app_password';
SELECT format('CREATE ROLE ordelan_migrator LOGIN PASSWORD %L', :'migrator_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ordelan_migrator') \gexec
ALTER ROLE ordelan_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD :'migrator_password';
SELECT format('CREATE ROLE ordelan_runtime LOGIN PASSWORD %L', :'runtime_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ordelan_runtime') \gexec
ALTER ROLE ordelan_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD :'runtime_password';

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS btree_gist;
REVOKE CONNECT ON DATABASE ordelan_local, postgres, template1 FROM PUBLIC;
REVOKE TEMPORARY ON DATABASE ordelan_local FROM PUBLIC;
GRANT CONNECT ON DATABASE ordelan_local TO ordelan_probe, ordelan_migrator, ordelan_runtime;
GRANT CREATE ON DATABASE ordelan_local TO ordelan_migrator;
CREATE SCHEMA IF NOT EXISTS ordelan AUTHORIZATION ordelan_migrator;
CREATE SCHEMA IF NOT EXISTS ordelan_meta AUTHORIZATION ordelan_migrator;
ALTER SCHEMA ordelan OWNER TO ordelan_migrator;
ALTER SCHEMA ordelan_meta OWNER TO ordelan_migrator;
ALTER TABLE IF EXISTS ordelan_meta.migration_journal OWNER TO ordelan_migrator;
REVOKE ALL ON SCHEMA ordelan, ordelan_meta FROM PUBLIC;
GRANT USAGE ON SCHEMA ordelan TO ordelan_runtime;
COMMIT;
