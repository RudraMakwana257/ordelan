CREATE TABLE ordelan.users (
  id uuid PRIMARY KEY,
  status text NOT NULL CHECK (btrim(status) <> '')
);
--> statement-breakpoint
CREATE TABLE ordelan.auth_identities (
  user_id uuid NOT NULL REFERENCES ordelan.users (id) ON DELETE RESTRICT,
  issuer text NOT NULL CHECK (btrim(issuer) <> ''),
  subject text NOT NULL CHECK (btrim(subject) <> ''),
  PRIMARY KEY (issuer, subject)
);
--> statement-breakpoint
CREATE INDEX auth_identities_user_id_idx ON ordelan.auth_identities (user_id);
--> statement-breakpoint
CREATE TABLE ordelan.roles (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE CHECK (btrim(code) <> '')
);
--> statement-breakpoint
CREATE TABLE ordelan.user_roles (
  user_id uuid NOT NULL REFERENCES ordelan.users (id) ON DELETE RESTRICT,
  role_id uuid NOT NULL REFERENCES ordelan.roles (id) ON DELETE RESTRICT,
  PRIMARY KEY (user_id, role_id)
);
--> statement-breakpoint
CREATE INDEX user_roles_role_id_idx ON ordelan.user_roles (role_id);
--> statement-breakpoint
REVOKE ALL ON TABLE ordelan.users, ordelan.auth_identities, ordelan.roles, ordelan.user_roles
  FROM PUBLIC, ordelan_probe, ordelan_runtime;
--> statement-breakpoint
GRANT SELECT ON TABLE ordelan.users, ordelan.auth_identities, ordelan.roles, ordelan.user_roles
  TO ordelan_runtime;
