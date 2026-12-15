-- Empty on migration. The isolated synthetic runner provisions fixture rows;
-- normal application startup does not register the staging routes.
CREATE TABLE ordelan.staging_admission_guards (
  id uuid PRIMARY KEY,
  capacity integer NOT NULL CHECK (capacity > 0),
  lock_marker boolean NOT NULL DEFAULT true CHECK (lock_marker)
);
--> statement-breakpoint
CREATE TABLE ordelan.staging_visit_slots (
  id uuid PRIMARY KEY,
  service_id uuid NOT NULL,
  guard_id uuid NOT NULL REFERENCES ordelan.staging_admission_guards (id) ON DELETE RESTRICT,
  start_at timestamptz NOT NULL CHECK (isfinite(start_at)),
  end_at timestamptz NOT NULL CHECK (isfinite(end_at)),
  confirmation_deadline timestamptz NOT NULL CHECK (isfinite(confirmation_deadline)),
  price_paise bigint NOT NULL CHECK (price_paise >= 0),
  quote_ttl_seconds integer NOT NULL CHECK (quote_ttl_seconds > 0),
  CHECK (confirmation_deadline < start_at AND start_at < end_at)
);
--> statement-breakpoint
CREATE INDEX staging_visit_slots_guard_idx ON ordelan.staging_visit_slots (guard_id);
--> statement-breakpoint
CREATE TABLE ordelan.staging_quotes (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES ordelan.users (id) ON DELETE RESTRICT,
  slot_id uuid NOT NULL REFERENCES ordelan.staging_visit_slots (id) ON DELETE RESTRICT,
  version integer NOT NULL DEFAULT 1 CHECK (version = 1),
  service_id uuid NOT NULL,
  start_at timestamptz NOT NULL CHECK (isfinite(start_at)),
  end_at timestamptz NOT NULL CHECK (isfinite(end_at)),
  price_paise bigint NOT NULL CHECK (price_paise >= 0),
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
  CHECK (expires_at < start_at AND start_at < end_at),
  UNIQUE (id, customer_id)
);
--> statement-breakpoint
CREATE INDEX staging_quotes_slot_idx ON ordelan.staging_quotes (slot_id);
--> statement-breakpoint
CREATE INDEX staging_quotes_customer_idx ON ordelan.staging_quotes (customer_id);
--> statement-breakpoint
CREATE TABLE ordelan.staging_requested_bookings (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES ordelan.users (id) ON DELETE RESTRICT,
  quote_id uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1 CHECK (version = 1),
  service_id uuid NOT NULL,
  start_at timestamptz NOT NULL CHECK (isfinite(start_at)),
  end_at timestamptz NOT NULL CHECK (isfinite(end_at)),
  price_paise bigint NOT NULL CHECK (price_paise >= 0),
  confirmation_deadline timestamptz NOT NULL CHECK (isfinite(confirmation_deadline)),
  CHECK (confirmation_deadline < start_at AND start_at < end_at),
  FOREIGN KEY (quote_id, customer_id) REFERENCES ordelan.staging_quotes (id, customer_id) ON DELETE RESTRICT,
  UNIQUE (id, customer_id)
);
--> statement-breakpoint
CREATE INDEX staging_requested_bookings_customer_idx ON ordelan.staging_requested_bookings (customer_id);
--> statement-breakpoint
CREATE TABLE ordelan.staging_admission_records (
  booking_id uuid PRIMARY KEY REFERENCES ordelan.staging_requested_bookings (id) ON DELETE RESTRICT,
  generation integer NOT NULL DEFAULT 1 CHECK (generation = 1),
  guard_id uuid NOT NULL REFERENCES ordelan.staging_admission_guards (id) ON DELETE RESTRICT,
  deadline timestamptz NOT NULL CHECK (isfinite(deadline))
);
--> statement-breakpoint
CREATE INDEX staging_admission_records_guard_deadline_idx ON ordelan.staging_admission_records (guard_id, deadline);
--> statement-breakpoint
CREATE TABLE ordelan.staging_booking_request_keys (
  customer_id uuid NOT NULL REFERENCES ordelan.users (id) ON DELETE RESTRICT,
  request_key text NOT NULL CHECK (request_key ~ '^[A-Za-z0-9_-]{1,128}$'),
  request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  booking_id uuid,
  PRIMARY KEY (customer_id, request_key),
  FOREIGN KEY (booking_id, customer_id) REFERENCES ordelan.staging_requested_bookings (id, customer_id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX staging_booking_request_keys_booking_idx ON ordelan.staging_booking_request_keys (booking_id);
--> statement-breakpoint
REVOKE ALL ON ordelan.staging_admission_guards, ordelan.staging_visit_slots,
  ordelan.staging_quotes, ordelan.staging_requested_bookings, ordelan.staging_admission_records,
  ordelan.staging_booking_request_keys FROM PUBLIC, ordelan_probe, ordelan_runtime;
--> statement-breakpoint
GRANT SELECT ON ordelan.staging_admission_guards, ordelan.staging_visit_slots TO ordelan_runtime;
--> statement-breakpoint
GRANT UPDATE (lock_marker) ON ordelan.staging_admission_guards TO ordelan_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT ON ordelan.staging_quotes, ordelan.staging_requested_bookings,
  ordelan.staging_admission_records, ordelan.staging_booking_request_keys TO ordelan_runtime;
--> statement-breakpoint
GRANT UPDATE (booking_id) ON ordelan.staging_booking_request_keys TO ordelan_runtime;
