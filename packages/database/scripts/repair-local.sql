\getenv app_password ORDELAN_LOCAL_DB_APP_PASSWORD
\getenv migrator_password ORDELAN_LOCAL_DB_MIGRATOR_PASSWORD
\getenv runtime_password ORDELAN_LOCAL_DB_RUNTIME_PASSWORD

\set worker_password ''
\getenv worker_password ORDELAN_LOCAL_DB_WORKER_PASSWORD
\set bootstrap_password ''
\getenv bootstrap_password POSTGRES_PASSWORD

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

SELECT :'worker_password' <> '' AS worker_enabled,
       :'worker_password' IN (:'bootstrap_password', :'app_password', :'migrator_password', :'runtime_password') AS worker_password_reused \gset
\if :worker_enabled
  \if :worker_password_reused
    DO $$ BEGIN RAISE EXCEPTION 'Use a separate local worker password'; END $$;
  \endif
  -- Refresh a known connection-only role. Refuse to activate a role with unrelated grants or ownership.
  DO $$
  BEGIN
    IF EXISTS (
      SELECT FROM pg_roles r
      WHERE r.rolname = 'ordelan_worker' AND (
        r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolinherit OR r.rolreplication OR r.rolbypassrls
        OR EXISTS (SELECT FROM pg_auth_members m WHERE r.oid IN (m.member, m.roleid))
        OR EXISTS (
          SELECT FROM pg_shdepend d
          WHERE d.refclassid = 'pg_authid'::regclass AND d.refobjid = r.oid
            AND NOT (d.dbid = 0 AND d.classid = 'pg_database'::regclass AND d.deptype = 'a'
                     AND d.objid = (SELECT oid FROM pg_database WHERE datname = 'ordelan_local'))
        )
        OR EXISTS (
          SELECT FROM pg_database db, LATERAL aclexplode(db.datacl) acl
          WHERE db.datname = 'ordelan_local' AND acl.grantee = r.oid
            AND (acl.privilege_type <> 'CONNECT' OR acl.is_grantable)
        )
      )
    ) THEN
      RAISE EXCEPTION 'Existing ordelan_worker is not a connection-only role';
    END IF;
  END $$;
  SELECT 'CREATE ROLE ordelan_worker NOINHERIT'
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ordelan_worker') \gexec
  ALTER ROLE ordelan_worker LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD :'worker_password';
  GRANT CONNECT ON DATABASE ordelan_local TO ordelan_worker;
\endif

CREATE SCHEMA IF NOT EXISTS ordelan AUTHORIZATION ordelan_migrator;
CREATE SCHEMA IF NOT EXISTS ordelan_meta AUTHORIZATION ordelan_migrator;
ALTER SCHEMA ordelan OWNER TO ordelan_migrator;
ALTER SCHEMA ordelan_meta OWNER TO ordelan_migrator;
ALTER TABLE IF EXISTS ordelan_meta.migration_journal OWNER TO ordelan_migrator;
REVOKE ALL ON SCHEMA ordelan, ordelan_meta FROM PUBLIC;
GRANT USAGE ON SCHEMA ordelan TO ordelan_runtime;
COMMIT;
