-- Platform receipts keep the event UUID independently of the outbox row's lifetime.
CREATE TABLE ordelan.consumed_events (
  consumer text NOT NULL CHECK (btrim(consumer) <> ''),
  event_id uuid NOT NULL,
  PRIMARY KEY (consumer, event_id)
);
--> statement-breakpoint
REVOKE ALL ON TABLE ordelan.consumed_events FROM PUBLIC, ordelan_probe, ordelan_runtime;
