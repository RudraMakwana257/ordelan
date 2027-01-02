import type { Pool } from "pg";
import type {
  ApplicationRole,
  CurrentApplicationSession,
  ProviderSession,
  TrustedAuthState,
} from "./trusted-auth-state.js";

/**
 * Check the authoritative session against all three provider identifiers.
 * Return false for absent, mismatched, expired or revoked sessions.
 * Reject when the session source cannot make that determination.
 */
export type CheckProviderSession = (
  session: ProviderSession,
) => Promise<boolean>;

interface IdentityRoleRow {
  user_id: string;
  role_code: string | null;
}

function isApplicationRole(code: string | null): code is ApplicationRole {
  return code === "customer" || code === "partner" || code === "admin";
}

export class PostgresAuthState implements TrustedAuthState {
  constructor(
    private readonly database: Pick<Pool, "query">,
    private readonly checkSession: CheckProviderSession,
  ) {}

  async lookup(
    session: ProviderSession,
  ): Promise<CurrentApplicationSession | null> {
    // Complete the session-source call before querying the caller-owned runtime connection.
    if ((await this.checkSession(session)) !== true) return null;

    const { rows } = await this.database.query<IdentityRoleRow>(
      `SELECT u.id AS user_id, r.code AS role_code
       FROM ordelan.auth_identities AS identity
       JOIN ordelan.users AS u ON u.id = identity.user_id
       LEFT JOIN ordelan.user_roles AS ur ON ur.user_id = u.id
       LEFT JOIN ordelan.roles AS r ON r.id = ur.role_id
       WHERE identity.issuer = $1 AND identity.subject = $2 AND u.status = 'active'`,
      [session.issuer, session.subject],
    );

    const account = rows[0];
    if (!account) return null;
    if (rows.some((row) => row.user_id !== account.user_id)) {
      throw new Error("Inconsistent application identity rows");
    }
    return {
      userId: account.user_id,
      roles: rows.map((row) => row.role_code).filter(isApplicationRole),
    };
  }
}
