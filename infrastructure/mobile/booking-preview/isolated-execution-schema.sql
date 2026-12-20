-- Synthetic-only, after isolated-dispatch-schema.sql in the same fresh seed transaction.
DO $setup$
BEGIN
  IF current_database() <> 'ordelan_local'
    OR session_user <> 'ordelan_migrator' OR current_user <> session_user
    OR current_setting('ordelan.synthetic_dispatch_fixture', true) IS DISTINCT FROM 'on'
    OR to_regclass('ordelan.synthetic_dispatch_reservations') IS NULL
    OR EXISTS (SELECT 1 FROM ordelan.users)
    OR EXISTS (SELECT 1 FROM ordelan.staging_visit_slots)
    OR EXISTS (SELECT 1 FROM ordelan.staging_admission_guards)
    OR EXISTS (SELECT 1 FROM ordelan.outbox_events)
    OR EXISTS (SELECT 1 FROM ordelan.synthetic_dispatch_reservations)
  THEN
    RAISE EXCEPTION 'Expected fresh disposable execution fixture';
  END IF;
END
$setup$;

CREATE TABLE ordelan.synthetic_execution_history (
  booking_id uuid NOT NULL REFERENCES ordelan.synthetic_dispatch_reservations (booking_id) ON DELETE RESTRICT,
  version integer NOT NULL,
  previous_version integer GENERATED ALWAYS AS (CASE WHEN version > 3 THEN version - 1 END) STORED,
  status text NOT NULL,
  actor_id uuid NOT NULL REFERENCES ordelan.users (id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL CHECK (isfinite(recorded_at)),
  PRIMARY KEY (booking_id, version),
  FOREIGN KEY (booking_id, previous_version) REFERENCES ordelan.synthetic_execution_history (booking_id, version) ON DELETE RESTRICT,
  CHECK ((version, status) IN ((3, 'EN_ROUTE'), (4, 'ARRIVED'),
    (5, 'IN_PROGRESS'), (6, 'AWAITING_CONFIRMATION'), (7, 'COMPLETED')))
);

CREATE TABLE ordelan.synthetic_execution_commands (
  actor_id uuid NOT NULL REFERENCES ordelan.users (id) ON DELETE RESTRICT,
  operation text NOT NULL CHECK (operation IN ('en-route', 'arrive', 'start', 'submit-completion', 'confirm-completion')),
  request_key text NOT NULL CHECK (request_key ~ '^[A-Za-z0-9_-]{1,128}$'),
  request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  booking_id uuid,
  version integer,
  PRIMARY KEY (actor_id, operation, request_key),
  UNIQUE (booking_id, version),
  CHECK ((booking_id IS NULL) = (version IS NULL)),
  FOREIGN KEY (booking_id, version) REFERENCES ordelan.synthetic_execution_history (booking_id, version) ON DELETE RESTRICT
);
REVOKE ALL ON ordelan.synthetic_execution_history, ordelan.synthetic_execution_commands
  FROM PUBLIC, ordelan_probe, ordelan_runtime;
GRANT SELECT, INSERT ON ordelan.synthetic_execution_history, ordelan.synthetic_execution_commands TO ordelan_runtime;
GRANT UPDATE (booking_id, version) ON ordelan.synthetic_execution_commands TO ordelan_runtime;
