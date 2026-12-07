-- Platform storage. The aggregate transaction supplies its own sequence.
CREATE TABLE ordelan.outbox_events (
  event_id uuid PRIMARY KEY,
  aggregate_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK (sequence > 0),
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT outbox_events_aggregate_sequence_key UNIQUE (aggregate_id, sequence),
  CONSTRAINT outbox_events_payload_envelope CHECK ((
    jsonb_typeof(payload) = 'object'
    AND jsonb_typeof(payload -> 'type') = 'string'
    AND btrim(payload ->> 'type') <> ''
    AND jsonb_typeof(payload -> 'version') = 'number'
    AND (payload ->> 'version') ~ '^[1-9][0-9]*$'
    AND jsonb_typeof(payload -> 'data') = 'object'
  ) IS TRUE)
);
--> statement-breakpoint
REVOKE ALL ON TABLE ordelan.outbox_events FROM PUBLIC, ordelan_probe, ordelan_runtime;
--> statement-breakpoint
GRANT INSERT ON TABLE ordelan.outbox_events TO ordelan_runtime;
