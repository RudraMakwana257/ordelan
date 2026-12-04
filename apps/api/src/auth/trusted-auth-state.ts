export type ApplicationRole = "customer" | "partner" | "admin";

export interface ProviderSession {
  readonly issuer: string;
  readonly subject: string;
  readonly sessionId: string;
}

export interface CurrentApplicationSession {
  readonly userId: string;
  readonly roles: readonly ApplicationRole[];
}

export interface TrustedAuthState {
  /**
   * Resolve the exact issuer, subject and session together. Return current application
   * identity and permissions only for an active, bound session. Return null for missing,
   * expired or revoked state, and reject when the authoritative state is unavailable.
   */
  lookup(session: ProviderSession): Promise<CurrentApplicationSession | null>;
}
