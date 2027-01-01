import { createRemoteJWKSet, customFetch, errors, jwtVerify } from "jose";
import type { JWTVerifyGetKey } from "jose";
import type { ProviderSession } from "./trusted-auth-state.js";

const allowedAlgorithms = ["ES256", "RS256"];
const uuid =
  /^(?!00000000-0000-0000-0000-000000000000$)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export class KeySourceUnavailable extends Error {}

export interface VerifiedAccessToken {
  readonly session: ProviderSession;
  readonly hasAal2: boolean;
}

export class AccessTokenVerifier {
  private readonly issuer: string;
  private readonly getKey: JWTVerifyGetKey;

  constructor(
    supabaseUrl: string | undefined,
    fetchJwks: typeof fetch = fetch,
  ) {
    let origin: URL;
    try {
      origin = new URL(supabaseUrl ?? "");
    } catch {
      throw new Error("SUPABASE_URL must be an HTTPS project origin");
    }
    if (
      origin.protocol !== "https:" ||
      origin.username ||
      origin.password ||
      origin.pathname !== "/" ||
      origin.search ||
      origin.hash
    ) {
      throw new Error("SUPABASE_URL must be an HTTPS project origin");
    }

    this.issuer = `${origin.origin}/auth/v1`;
    const remoteKeys = createRemoteJWKSet(
      new URL(`${this.issuer}/.well-known/jwks.json`),
      {
        timeoutDuration: 3000,
        cooldownDuration: 30_000,
        cacheMaxAge: 600_000,
        [customFetch]: async (url, options) => {
          try {
            const response = await fetchJwks(url, {
              ...options,
              redirect: "error",
            });
            if (
              response.status === 200 &&
              !response.redirected &&
              (response.url === "" || response.url === url)
            )
              return response;
          } catch {
            throw new KeySourceUnavailable();
          }
          throw new KeySourceUnavailable();
        },
      },
    );
    this.getKey = async (header, token) => {
      if (typeof header.kid !== "string" || header.kid.length === 0) {
        throw new errors.JWSInvalid();
      }
      try {
        return await remoteKeys(header, token);
      } catch (error) {
        if (
          !(error instanceof errors.JOSEError) ||
          error instanceof errors.JWKSInvalid ||
          error instanceof errors.JWKSTimeout ||
          error.code === "ERR_JOSE_GENERIC"
        ) {
          throw new KeySourceUnavailable();
        }
        throw error;
      }
    };
  }

  async verify(token: string): Promise<VerifiedAccessToken> {
    const { payload } = await jwtVerify(token, this.getKey, {
      issuer: this.issuer,
      audience: "authenticated",
      algorithms: allowedAlgorithms,
      requiredClaims: ["sub", "session_id", "iat", "exp"],
    });

    if (
      typeof payload.sub !== "string" ||
      !uuid.test(payload.sub) ||
      typeof payload.session_id !== "string" ||
      !uuid.test(payload.session_id) ||
      typeof payload.iat !== "number" ||
      !Number.isSafeInteger(payload.iat) ||
      payload.iat <= 0 ||
      payload.iat > Math.floor(Date.now() / 1000) ||
      typeof payload.exp !== "number" ||
      !Number.isSafeInteger(payload.exp) ||
      payload.exp <= payload.iat ||
      payload.is_anonymous === true
    ) {
      throw new errors.JWTInvalid();
    }

    return {
      session: {
        issuer: this.issuer,
        subject: payload.sub,
        sessionId: payload.session_id,
      },
      hasAal2: payload.aal === "aal2",
    };
  }
}
