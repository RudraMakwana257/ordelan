-- Executed inside the fresh disposable runner's provisioning transaction,
-- immediately before seeding. Never part of normal schema migration history.
DO $setup$
BEGIN
  IF current_database() <> 'ordelan_local'
    OR session_user <> 'ordelan_migrator'
    OR current_user <> session_user
    OR current_setting('ordelan.synthetic_dispatch_fixture', true) IS DISTINCT FROM 'on'
    OR EXISTS (SELECT 1 FROM ordelan.users)
    OR EXISTS (SELECT 1 FROM ordelan.staging_visit_slots)
    OR EXISTS (SELECT 1 FROM ordelan.staging_admission_guards)
    OR EXISTS (SELECT 1 FROM ordelan.outbox_events)
  THEN
    RAISE EXCEPTION 'Expected fresh disposable dispatch fixture';
  END IF;
END
$setup$;

CREATE TABLE ordelan.synthetic_dispatch_offers (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL UNIQUE REFERENCES ordelan.staging_requested_bookings (id) ON DELETE RESTRICT,
  partner_id uuid NOT NULL REFERENCES ordelan.users (id) ON DELETE RESTRICT,
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
  UNIQUE (id, booking_id, partner_id)
);

CREATE TABLE ordelan.synthetic_dispatch_reservations (
  offer_id uuid PRIMARY KEY,
  booking_id uuid NOT NULL UNIQUE,
  partner_id uuid NOT NULL,
  start_at timestamptz NOT NULL CHECK (isfinite(start_at)),
  end_at timestamptz NOT NULL CHECK (isfinite(end_at)),
  accepted_at timestamptz NOT NULL CHECK (isfinite(accepted_at)),
  CHECK (accepted_at < start_at AND start_at < end_at),
  FOREIGN KEY (offer_id, booking_id, partner_id)
    REFERENCES ordelan.synthetic_dispatch_offers (id, booking_id, partner_id) ON DELETE RESTRICT,
  CONSTRAINT synthetic_dispatch_exclude_partner_overlap EXCLUDE USING gist
    (partner_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
);

CREATE TABLE ordelan.synthetic_dispatch_commands (
  actor_id uuid NOT NULL REFERENCES ordelan.users (id) ON DELETE RESTRICT,
  operation text NOT NULL CHECK (operation IN ('offer', 'accept')),
  request_key text NOT NULL CHECK (request_key ~ '^[A-Za-z0-9_-]{1,128}$'),
  request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  offer_id uuid REFERENCES ordelan.synthetic_dispatch_offers (id) ON DELETE RESTRICT,
  PRIMARY KEY (actor_id, operation, request_key)
);

REVOKE ALL ON ordelan.synthetic_dispatch_offers, ordelan.synthetic_dispatch_reservations,
  ordelan.synthetic_dispatch_commands FROM PUBLIC, ordelan_probe, ordelan_runtime;
GRANT SELECT, INSERT ON ordelan.synthetic_dispatch_offers, ordelan.synthetic_dispatch_reservations,
  ordelan.synthetic_dispatch_commands TO ordelan_runtime;
GRANT UPDATE (offer_id) ON ordelan.synthetic_dispatch_commands TO ordelan_runtime;
-- Available only in this disposable database for acceptance's guarded release.
GRANT DELETE ON ordelan.staging_admission_records TO ordelan_runtime;
